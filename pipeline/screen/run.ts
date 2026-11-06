/**
 * Glue between the database and the pure rules engine: builds a ScreenInput
 * per character from stored facts, runs `screen`, and writes `screens` rows.
 */
import type { DatabaseSync } from "node:sqlite";
import { normalizeTitle } from "../sources/renewals/matcher.ts";
import {
  DEFAULT_THRESHOLDS,
  renewalWindow,
  screen,
  type IssueKind,
  type SerialEvidence,
  type ScreenInput,
  type ScreenResult,
  type SignalKind,
  type Thresholds,
} from "./index.ts";

/** Combine coverage of both renewal years × both categories into one status. */
export function windowCoverage(
  db: DatabaseSync,
  publicationYear: number,
): ScreenInput["renewal"]["coverage"] {
  const [a, b] = renewalWindow(publicationYear);
  const rows = db
    .prepare(
      `SELECT renewal_year, category, status FROM renewal_coverage
       WHERE renewal_year IN (?, ?)`,
    )
    .all(a, b) as { renewal_year: number; category: string; status: string }[];
  const statuses: string[] = [];
  for (const year of [a, b])
    for (const category of ["periodical", "contribution"])
      statuses.push(
        rows.find((r) => r.renewal_year === year && r.category === category)
          ?.status ?? "missing",
      );
  if (statuses.every((s) => s === "complete")) return "complete";
  if (statuses.every((s) => s === "missing")) return "missing";
  return "partial";
}

/** Source id under which Penn's per-serial inventory snapshot is recorded. */
export const SERIAL_SOURCE_ID = "penn-serials";
const SERIAL_SOURCE_NAME = "Penn's periodical renewal inventory";

/**
 * Issue-level periodical renewal evidence for an issue, or undefined when the
 * inventory has not been loaded. Never guesses: an unlinked series with a
 * same-title inventory entry is "unmatched", not "series-not-listed".
 */
export function serialEvidence(
  db: DatabaseSync,
  issueId: number,
): SerialEvidence | undefined {
  const loaded = db
    .prepare(`SELECT 1 FROM sources WHERE id = ?`)
    .get(SERIAL_SOURCE_ID);
  if (!loaded) return undefined;
  const series = db
    .prepare(
      `SELECT s.gcd_id, s.name FROM issues i JOIN series s ON s.id = i.series_id WHERE i.id = ?`,
    )
    .get(issueId) as { gcd_id: number | null; name: string } | undefined;
  if (!series) return undefined;

  type Inv = {
    slug: string;
    title: string;
    first_renewed_issue: string | null;
    first_renewed_contribution: string | null;
  };
  let inv =
    series.gcd_id === null
      ? undefined
      : (db
          .prepare(
            `SELECT slug, title, first_renewed_issue, first_renewed_contribution FROM serial_inventory WHERE gcd_series_id = ?`,
          )
          .get(series.gcd_id) as Inv | undefined);
  if (!inv) {
    const wanted = normalizeTitle(series.name);
    const sameTitle = (
      db
        .prepare(
          `SELECT slug, title, first_renewed_issue, first_renewed_contribution FROM serial_inventory`,
        )
        .all() as Inv[]
    ).find((r) => normalizeTitle(r.title) === wanted);
    if (sameTitle)
      return {
        issues: "unmatched",
        contributions: "unknown",
        source: SERIAL_SOURCE_NAME,
      };
    return {
      issues: "series-not-listed",
      contributions: "unknown",
      source: SERIAL_SOURCE_NAME,
    };
  }
  const contributions: SerialEvidence["contributions"] =
    inv.first_renewed_contribution === "none"
      ? "none-found"
      : inv.first_renewed_contribution
        ? "renewed"
        : "unknown";
  const match = db
    .prepare(
      `SELECT status FROM serial_issue_matches WHERE issue_id = ? AND slug = ?`,
    )
    .get(issueId, inv.slug) as
    { status: "renewed" | "not-renewed" | "unmatched" } | undefined;
  const issues: SerialEvidence["issues"] =
    match?.status === "renewed"
      ? "issue-renewed"
      : match?.status === "not-renewed"
        ? "issue-not-renewed"
        : inv.first_renewed_issue === "none"
          ? "no-issue-renewals"
          : "unmatched";
  return { issues, contributions, source: SERIAL_SOURCE_NAME };
}

/**
 * Later appearances (not the first-appearance issue) whose issues the serial
 * inventory shows as not renewed. Only issue-level evidence counts; an issue
 * with no match row is unknown and is not counted.
 */
export function unrenewedLaterAppearances(
  db: DatabaseSync,
  characterId: number,
  firstIssueId: number,
): number {
  const row = db
    .prepare(
      `SELECT COUNT(DISTINCT a.issue_id) AS n FROM appearances a
       JOIN serial_issue_matches m ON m.issue_id = a.issue_id AND m.status = 'not-renewed'
       WHERE a.character_id = ? AND a.issue_id <> ?`,
    )
    .get(characterId, firstIssueId) as { n: number };
  return row.n;
}

export function buildScreenInput(
  db: DatabaseSync,
  characterId: number,
): ScreenInput {
  const fa = db
    .prepare(
      `SELECT i.id, i.year, i.country, i.kind FROM characters c
       LEFT JOIN issues i ON i.id = c.first_issue_id WHERE c.id = ?`,
    )
    .get(characterId) as {
    id: number | null;
    year: number | null;
    country: string | null;
    kind: IssueKind | null;
  };

  const claimed = (
    db
      .prepare(
        `SELECT year FROM first_appearance_claims WHERE character_id = ? AND year IS NOT NULL`,
      )
      .all(characterId) as {
      year: number;
    }[]
  ).map((r) => r.year);
  const years =
    claimed.length > 0 ? claimed : fa.year !== null ? [fa.year] : [];

  const best =
    fa.id === null
      ? null
      : ((
          db
            .prepare(
              `SELECT MAX(score) AS s FROM renewal_matches WHERE issue_id = ?`,
            )
            .get(fa.id) as { s: number | null }
        ).s ?? null);

  const signals = db
    .prepare(
      `SELECT kind, detail FROM character_signals WHERE character_id = ? ORDER BY kind, detail`,
    )
    .all(characterId) as { kind: SignalKind; detail: string }[];

  const earliest = years.length ? Math.min(...years) : null;
  const serial = fa.id === null ? undefined : serialEvidence(db, fa.id);
  const laterFree =
    fa.id === null ? 0 : unrenewedLaterAppearances(db, characterId, fa.id);
  return {
    firstAppearance: {
      country: fa.country,
      years,
      kind: fa.kind ?? "periodical",
    },
    renewal: {
      coverage: earliest === null ? "missing" : windowCoverage(db, earliest),
      bestScore: best,
      ...(serial ? { serial } : {}),
      ...(laterFree > 0 ? { unrenewedLaterAppearances: laterFree } : {}),
    },
    signals,
  };
}

/** Screen every character and replace its `screens` row. Returns results by id. */
export function screenAll(
  db: DatabaseSync,
  opts: { year: number; now: string; thresholds?: Thresholds },
): Map<number, ScreenResult> {
  const thresholds = opts.thresholds ?? DEFAULT_THRESHOLDS;
  const ids = (
    db.prepare(`SELECT id FROM characters ORDER BY id`).all() as {
      id: number;
    }[]
  ).map((r) => r.id);
  const upsert = db.prepare(
    `INSERT INTO screens (character_id, tier, rule_ids_json, reasons_json, inputs_json, standard_version, screened_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(character_id) DO UPDATE SET tier = excluded.tier, rule_ids_json = excluded.rule_ids_json,
       reasons_json = excluded.reasons_json, inputs_json = excluded.inputs_json,
       standard_version = excluded.standard_version, screened_at = excluded.screened_at`,
  );
  const out = new Map<number, ScreenResult>();
  db.exec("BEGIN");
  try {
    for (const id of ids) {
      const input = buildScreenInput(db, id);
      const result = screen(input, { year: opts.year, thresholds });
      upsert.run(
        id,
        result.tier,
        JSON.stringify(result.ruleIds),
        JSON.stringify(result.reasons),
        JSON.stringify({ ...input, cutoffYear: result.cutoffYear, thresholds }),
        result.standardVersion,
        opts.now,
      );
      out.set(id, result);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return out;
}
