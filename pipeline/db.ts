/**
 * Database access for the pipeline and the site build. Uses node:sqlite
 * (built into Node 22+); no ORM, no extra dependency (ADR 0002).
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Tier } from "./screen/index.ts";

export const SCHEMA_VERSION = 2;
const SCHEMA_SQL = readFileSync(
  new URL("./schema.sql", import.meta.url),
  "utf8",
);

/** Open (or create) a database and apply the schema. ":memory:" works for tests. */
export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  migrate(db);
  return db;
}

export function migrate(db: DatabaseSync): void {
  const current = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number })
      .user_version,
  );
  if (current > SCHEMA_VERSION)
    throw new Error(
      `Database schema v${current} is newer than this code (v${SCHEMA_VERSION}).`,
    );
  db.exec(SCHEMA_SQL);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

// ---------------------------------------------------------------------------
// Row types (keep in sync with schema.sql)
// ---------------------------------------------------------------------------

export interface CharacterRow {
  id: number;
  slug: string;
  name: string;
  gcd_id: number | null;
  wikidata_qid: string | null;
  origin_country: string | null;
  first_issue_id: number | null;
  fixture: number;
}

export interface IssueRow {
  id: number;
  gcd_id: number | null;
  series_id: number | null;
  number: string | null;
  cover_date: string | null;
  on_sale_date: string | null;
  key_date: string | null;
  year: number | null;
  date_precision: "day" | "month" | "year" | "approximate" | "disputed" | null;
  country: string | null;
  kind: "periodical" | "annual" | "reprint" | "giveaway" | "one-shot" | "other";
}

export interface ScreenRow {
  character_id: number;
  tier: Tier;
  rule_ids_json: string;
  reasons_json: string;
  inputs_json: string;
  standard_version: string;
  screened_at: string;
}

export interface DescriptionRow {
  character_id: number;
  kind: "facts" | "prose";
  pitch: string;
  overview: string;
  grounding_hash: string;
  author: string;
  generated_at: string;
}

/** Joined, page-ready view of one character. */
export interface CharacterSummary {
  id: number;
  slug: string;
  name: string;
  originCountry: string | null;
  firstIssue: {
    series: string | null;
    number: string | null;
    coverDate: string | null;
    year: number | null;
    publisher: string | null;
  } | null;
  tier: Tier | null;
  ruleIds: string[];
  reasons: string[];
  pitch: string | null;
  fixture: boolean;
}

const SUMMARY_SQL = `
  SELECT c.id, c.slug, c.name, c.origin_country, c.fixture,
         i.number, i.cover_date, i.year, s.name AS series, p.name AS publisher,
         sc.tier, sc.rule_ids_json, sc.reasons_json, d.pitch
  FROM characters c
  LEFT JOIN issues i ON i.id = c.first_issue_id
  LEFT JOIN series s ON s.id = i.series_id
  LEFT JOIN publishers p ON p.id = s.publisher_id
  LEFT JOIN screens sc ON sc.character_id = c.id
  LEFT JOIN descriptions d ON d.character_id = c.id`;

type SummaryRow = {
  id: number;
  slug: string;
  name: string;
  origin_country: string | null;
  fixture: number;
  number: string | null;
  cover_date: string | null;
  year: number | null;
  series: string | null;
  publisher: string | null;
  tier: Tier | null;
  rule_ids_json: string | null;
  reasons_json: string | null;
  pitch: string | null;
};

function toSummary(r: SummaryRow): CharacterSummary {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    originCountry: r.origin_country,
    firstIssue:
      r.year === null && r.series === null
        ? null
        : {
            series: r.series,
            number: r.number,
            coverDate: r.cover_date,
            year: r.year,
            publisher: r.publisher,
          },
    tier: r.tier,
    ruleIds: r.rule_ids_json ? (JSON.parse(r.rule_ids_json) as string[]) : [],
    reasons: r.reasons_json ? (JSON.parse(r.reasons_json) as string[]) : [],
    pitch: r.pitch,
    fixture: r.fixture === 1,
  };
}

/** Characters that may be published: screened into a listed tier. */
export function listedCharacters(
  db: DatabaseSync,
  opts: { includeFixtures?: boolean } = {},
): CharacterSummary[] {
  const rows = db
    .prepare(
      `${SUMMARY_SQL} WHERE sc.tier IS NOT NULL AND sc.tier != 'not-public'
              ${opts.includeFixtures ? "" : "AND c.fixture = 0"} ORDER BY c.name COLLATE NOCASE`,
    )
    .all() as SummaryRow[];
  return rows.map(toSummary);
}

export function characterBySlug(
  db: DatabaseSync,
  slug: string,
): CharacterSummary | null {
  const row = db.prepare(`${SUMMARY_SQL} WHERE c.slug = ?`).get(slug) as
    SummaryRow | undefined;
  return row ? toSummary(row) : null;
}
