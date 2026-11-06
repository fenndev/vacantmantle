/** Build-time SQLite → page contract. Reads stored screens; never assigns tiers. */
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "astro/zod";
import { createFixtureDb } from "../../pipeline/fixtures/fixture";
import { SCHEMA_VERSION, listedCharacters } from "../../pipeline/db";

const screenSchema = z.object({
  tier: z.enum(["verified", "probably", "maybe", "complicated"]),
  ruleIds: z.array(z.string()).min(1),
  reasons: z.array(z.string()).min(1),
  inputs: z.object({
    firstAppearance: z.object({
      country: z.string().nullable(),
      years: z.array(z.number().int()),
      kind: z.enum([
        "periodical",
        "annual",
        "reprint",
        "giveaway",
        "one-shot",
        "other",
      ]),
    }),
    renewal: z.object({
      coverage: z.enum(["complete", "partial", "missing"]),
      bestScore: z.number().min(0).max(1).nullable(),
    }),
    signals: z.array(
      z.object({
        kind: z.enum([
          "name-collision",
          "active-revival",
          "later-defining-traits",
          "non-comic-origin",
          "conflicting-records",
        ]),
        detail: z.string(),
      }),
    ),
    cutoffYear: z.number().int().optional(),
    thresholds: z
      .object({
        match: z.number().min(0).max(1),
        noise: z.number().min(0).max(1),
      })
      .optional(),
  }),
  screenedAt: z.string(),
  standardVersion: z.string(),
});
export type VerificationScreen = z.infer<typeof screenSchema>;

export const DatabaseCharacterSchema = z.object({
  id: z.number().int(),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string(),
  originCountry: z.string().nullable(),
  fixture: z.boolean(),
  aliases: z.array(z.string()),
  debut: z
    .object({
      id: z.number(),
      gcdId: z.number().nullable(),
      series: z.string().nullable(),
      number: z.string().nullable(),
      publisher: z.string().nullable(),
      coverDate: z.string().nullable(),
      onSaleDate: z.string().nullable(),
      keyDate: z.string().nullable(),
      year: z.number().nullable(),
      datePrecision: z.string().nullable(),
    })
    .nullable(),
  creators: z.array(z.object({ name: z.string(), role: z.string() })),
  description: z
    .object({
      pitch: z.string(),
      overview: z.string(),
      kind: z.enum(["facts", "prose"]),
      generatedAt: z.string().nullable(),
    })
    .nullable(),
  verification: screenSchema,
  provenance: z.array(
    z.object({
      entity: z.string(),
      entityId: z.string(),
      field: z.string(),
      sourceId: z.string(),
      sourceRecordId: z.string().nullable(),
      retrievedAt: z.string(),
      sourceName: z.string(),
      sourceUrl: z
        .url()
        .refine(
          (value) => ["https:", "http:"].includes(new URL(value).protocol),
          "Only HTTP(S) source URLs are allowed",
        ),
      licence: z.string(),
    }),
  ),
});
export type DatabaseCharacter = z.infer<typeof DatabaseCharacterSchema>;

/** Explicit missing release paths fail; fixtures require an explicit preview flag. */
export function databaseSelection(
  env: Record<string, string | undefined>,
  cwd = process.cwd(),
) {
  const explicit = env.VACANTMANTLE_DB;
  const path = resolve(cwd, explicit ?? "data/vacantmantle.sqlite");
  if (existsSync(path)) return { path, fixture: false };
  if (explicit) throw new Error(`Database not found: ${path}`);
  return env.VACANTMANTLE_FIXTURE === "1"
    ? { path: resolve(cwd, "pipeline/fixtures/fixture.sqlite"), fixture: true }
    : null;
}

/** Batched joins build a snapshot once, rather than opening SQLite per page. */
export function readDatabaseCharacters(
  db: DatabaseSync,
  includeFixtures = false,
): DatabaseCharacter[] {
  const summaries = listedCharacters(db, { includeFixtures });
  const aliases = db
    .prepare("SELECT character_id, alias FROM character_aliases ORDER BY alias")
    .all() as { character_id: number; alias: string }[];
  const credits = db
    .prepare(
      `SELECT DISTINCT a.character_id, c.id AS creatorId, sc.story_id AS storyId, c.name, sc.role FROM appearances a JOIN characters ch ON ch.id=a.character_id AND ch.first_issue_id=a.issue_id JOIN story_credits sc ON sc.story_id = a.story_id JOIN creators c ON c.id = sc.creator_id ORDER BY c.name, sc.role`,
    )
    .all() as {
    character_id: number;
    creatorId: number;
    storyId: number;
    name: string;
    role: string;
  }[];
  const aliasMap = new Map<number, string[]>();
  for (const a of aliases)
    aliasMap.set(a.character_id, [
      ...(aliasMap.get(a.character_id) ?? []),
      a.alias,
    ]);
  const creditRows = new Map<number, typeof credits>();
  for (const credit of credits)
    creditRows.set(credit.character_id, [
      ...(creditRows.get(credit.character_id) ?? []),
      credit,
    ]);
  const creditMap = new Map<number, { name: string; role: string }[]>();
  for (const c of credits)
    creditMap.set(c.character_id, [
      ...(creditMap.get(c.character_id) ?? []),
      { name: c.name, role: c.role },
    ]);
  const detail = db.prepare(
    `SELECT c.first_issue_id, i.gcd_id, i.number, i.cover_date, i.on_sale_date, i.key_date, i.year, i.date_precision, s.id AS series_id, s.name AS series, p.id AS publisher_id, p.name AS publisher FROM characters c LEFT JOIN issues i ON i.id=c.first_issue_id LEFT JOIN series s ON s.id=i.series_id LEFT JOIN publishers p ON p.id=s.publisher_id WHERE c.id=?`,
  );
  const screen = db.prepare("SELECT * FROM screens WHERE character_id=?");
  const description = db.prepare(
    "SELECT * FROM descriptions WHERE character_id=?",
  );
  const extraProvenance = db.prepare(
    `SELECT p.entity, p.entity_id AS entityId, p.field, p.source_id AS sourceId, p.source_record_id AS sourceRecordId, p.retrieved_at AS retrievedAt, s.name AS sourceName, s.url AS sourceUrl, s.licence FROM provenance p JOIN sources s ON s.id=p.source_id WHERE p.entity=? AND p.entity_id=? ORDER BY p.field,p.source_id`,
  );
  const extraCache = new Map<string, unknown[]>();
  const extra = (entity: string, id: string) => {
    const key = entity + ":" + id;
    if (!extraCache.has(key))
      extraCache.set(key, extraProvenance.all(entity, id));
    return extraCache.get(key)!;
  };
  const signals = db.prepare(
    "SELECT kind,detail FROM character_signals WHERE character_id=?",
  );
  const claims = db.prepare(
    "SELECT source_id FROM first_appearance_claims WHERE character_id=?",
  );
  const matches = db.prepare(
    "SELECT renewal_id FROM renewal_matches WHERE issue_id=?",
  );
  const provenance = db.prepare(
    `SELECT p.entity, p.entity_id AS entityId, p.field, p.source_id AS sourceId, p.source_record_id AS sourceRecordId, p.retrieved_at AS retrievedAt, s.name AS sourceName, s.url AS sourceUrl, s.licence FROM provenance p JOIN sources s ON s.id=p.source_id WHERE (p.entity='characters' AND p.entity_id=?) OR (p.entity='issues' AND p.entity_id=?) OR (p.entity='series' AND p.entity_id=?) OR (p.entity='publishers' AND p.entity_id=?) ORDER BY p.entity,p.field,p.source_id`,
  );
  return summaries.map((c) => {
    const d = detail.get(c.id) as {
      first_issue_id: number | null;
      gcd_id: number | null;
      number: string | null;
      cover_date: string | null;
      on_sale_date: string | null;
      key_date: string | null;
      year: number | null;
      date_precision: string | null;
      series_id: number | null;
      series: string | null;
      publisher_id: number | null;
      publisher: string | null;
    };
    const sc = screen.get(c.id) as {
      tier: string;
      rule_ids_json: string;
      reasons_json: string;
      inputs_json: string;
      screened_at: string;
      standard_version: string;
    };
    const desc = description.get(c.id) as
      | { pitch: string; overview: string; kind: string; generated_at: string }
      | undefined;
    const supporting: unknown[] = [...extra("descriptions", String(c.id))];
    for (const alias of aliasMap.get(c.id) ?? [])
      supporting.push(
        ...extra("character_aliases", JSON.stringify([c.id, alias])),
      );
    for (const credit of creditRows.get(c.id) ?? []) {
      supporting.push(
        ...extra("creators", String(credit.creatorId)),
        ...extra("stories", String(credit.storyId)),
        ...extra(
          "story_credits",
          JSON.stringify([credit.storyId, credit.creatorId, credit.role]),
        ),
      );
    }
    for (const signal of signals.all(c.id) as {
      kind: string;
      detail: string;
    }[])
      supporting.push(
        ...extra(
          "character_signals",
          JSON.stringify([c.id, signal.kind, signal.detail]),
        ),
      );
    for (const claim of claims.all(c.id) as { source_id: string }[])
      supporting.push(
        ...extra(
          "first_appearance_claims",
          JSON.stringify([c.id, claim.source_id]),
        ),
      );
    if (d.first_issue_id !== null) {
      for (const match of matches.all(d.first_issue_id) as {
        renewal_id: number;
      }[])
        supporting.push(
          ...extra("renewals", String(match.renewal_id)),
          ...extra(
            "renewal_matches",
            JSON.stringify([d.first_issue_id, match.renewal_id]),
          ),
        );
    }
    const screenInputs = JSON.parse(
      sc.inputs_json,
    ) as VerificationScreen["inputs"];
    for (const year of screenInputs.firstAppearance.years)
      for (const renewalYear of [year + 27, year + 28])
        for (const category of ["periodical", "contribution"])
          supporting.push(
            ...extra(
              "renewal_coverage",
              JSON.stringify([renewalYear, category]),
            ),
          );
    const result = DatabaseCharacterSchema.parse({
      id: c.id,
      slug: c.slug,
      name: c.name,
      originCountry: c.originCountry,
      fixture: c.fixture,
      aliases: aliasMap.get(c.id) ?? [],
      creators: creditMap.get(c.id) ?? [],
      debut:
        d.first_issue_id === null
          ? null
          : {
              id: d.first_issue_id,
              gcdId: d.gcd_id,
              series: d.series,
              number: d.number,
              publisher: d.publisher,
              coverDate: d.cover_date,
              onSaleDate: d.on_sale_date,
              keyDate: d.key_date,
              year: d.year,
              datePrecision: d.date_precision,
            },
      description: desc
        ? {
            pitch: desc.pitch,
            overview: desc.overview,
            kind: desc.kind,
            generatedAt: desc.generated_at,
          }
        : null,
      verification: {
        tier: sc.tier,
        ruleIds: JSON.parse(sc.rule_ids_json),
        reasons: JSON.parse(sc.reasons_json),
        inputs: JSON.parse(sc.inputs_json),
        screenedAt: sc.screened_at,
        standardVersion: sc.standard_version,
      },
      provenance: [
        ...provenance.all(
          String(c.id),
          String(d.first_issue_id),
          String(d.series_id),
          String(d.publisher_id),
        ),
        ...supporting,
      ],
    });
    result.provenance = [
      ...new Map(
        result.provenance.map((p) => [
          JSON.stringify([p.entity, p.entityId, p.field, p.sourceId]),
          p,
        ]),
      ).values(),
    ];
    return result;
  });
}

export function loadDatabaseSnapshot(env = process.env): DatabaseCharacter[] {
  const selection = databaseSelection(env);
  if (!selection) return [];
  if (selection.fixture && !existsSync(selection.path))
    createFixtureDb(selection.path).close();
  const db = new DatabaseSync(selection.path, { readOnly: true });
  try {
    const version = db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    if (version.user_version !== SCHEMA_VERSION)
      throw new Error(
        `Unsupported database schema ${version.user_version}; expected ${SCHEMA_VERSION}`,
      );
    return readDatabaseCharacters(db, selection.fixture);
  } finally {
    db.close();
  }
}

/** Tombstones keep an editorial override from relisting a screened-out identity. */
export function readDatabaseExclusions(
  db: DatabaseSync,
  includeFixtures = false,
): string[] {
  return (
    db
      .prepare(
        `SELECT c.slug FROM characters c LEFT JOIN screens s ON s.character_id=c.id WHERE (s.tier IS NULL OR s.tier='not-public') ${includeFixtures ? "" : "AND c.fixture=0"} ORDER BY c.slug`,
      )
      .all() as { slug: string }[]
  ).map((row) => row.slug);
}
export function loadDatabaseExclusions(env = process.env): string[] {
  const selection = databaseSelection(env);
  if (!selection) return [];
  if (selection.fixture && !existsSync(selection.path))
    createFixtureDb(selection.path).close();
  const db = new DatabaseSync(selection.path, { readOnly: true });
  try {
    return readDatabaseExclusions(db, selection.fixture);
  } finally {
    db.close();
  }
}
