/**
 * Synthetic fixture database for developing the site before real data exists
 * (WP-30). Every character is invented, flagged `fixture = 1`, and named
 * "(fixture)" so it can never be mistaken for a real record.
 */
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "../db.ts";
import { screenAll } from "../screen/run.ts";

export interface FixtureCharacter {
  slug: string;
  name: string;
  year: number;
  country?: string;
  kind?: string;
  /** Years claimed by additional sources (date conflicts). */
  extraYears?: number[];
  renewalScore?: number;
  signals?: { kind: string; detail: string }[];
  expectedTier: string;
}

/** One character per rule path; expectations assume screening year 2026. */
export const FIXTURE_CHARACTERS: FixtureCharacter[] = [
  {
    slug: "fixture-dawn-ranger",
    name: "Dawn Ranger (fixture)",
    year: 1929,
    expectedTier: "verified",
  },
  {
    slug: "fixture-copper-comet",
    name: "Copper Comet (fixture)",
    year: 1940,
    expectedTier: "probably",
  },
  {
    slug: "fixture-gaslight-ghost",
    name: "Gaslight Ghost (fixture)",
    year: 1944,
    expectedTier: "maybe",
  },
  {
    slug: "fixture-twin-dates",
    name: "Twin Dates (fixture)",
    year: 1941,
    extraYears: [1942],
    expectedTier: "maybe",
  },
  {
    slug: "fixture-almost-renewed",
    name: "Almost Renewed (fixture)",
    year: 1942,
    renewalScore: 0.7,
    expectedTier: "maybe",
  },
  {
    slug: "fixture-daring-dart",
    name: "Daring Dart (fixture)",
    year: 1941,
    signals: [
      {
        kind: "name-collision",
        detail: "a later Daring Dart owned by an active publisher (fixture)",
      },
    ],
    expectedTier: "complicated",
  },
  {
    slug: "fixture-overseas-owl",
    name: "Overseas Owl (fixture)",
    year: 1939,
    country: "GB",
    expectedTier: "complicated",
  },
  {
    slug: "fixture-renewed-rocket",
    name: "Renewed Rocket (fixture)",
    year: 1943,
    renewalScore: 0.95,
    expectedTier: "not-public",
  },
];

const NOW = "2026-11-06T00:00:00Z";

export function populateFixture(
  db: DatabaseSync,
  opts: { year?: number } = {},
): void {
  db.exec(`
    INSERT OR IGNORE INTO sources (id, name, url, licence, retrieved_at) VALUES
      ('fixture', 'Synthetic fixture data', 'https://example.invalid/fixture', 'CC0-1.0', '${NOW}');
    INSERT OR IGNORE INTO publishers (id, name, country) VALUES (1, 'Fixture Comics (fixture)', 'US');
    INSERT OR IGNORE INTO series (id, publisher_id, name, year_began, country, language)
      VALUES (1, 1, 'Fixture Adventures (fixture)', 1929, 'US', 'en');
  `);
  // Complete renewal coverage for 1967-1969 (works from 1940-1941); 1971-1972 partial.
  const cov = db.prepare(
    `INSERT OR REPLACE INTO renewal_coverage (renewal_year, category, status, note) VALUES (?, ?, ?, ?)`,
  );
  for (const y of [1966, 1967, 1968, 1969])
    for (const c of ["periodical", "contribution"])
      cov.run(y, c, "complete", "fixture");
  for (const c of ["periodical", "contribution"])
    cov.run(1971, c, "partial", "fixture");

  const issue = db.prepare(
    `INSERT INTO issues (series_id, number, cover_date, year, date_precision, country, kind) VALUES (1, ?, ?, ?, 'year', ?, ?)`,
  );
  const character = db.prepare(
    `INSERT INTO characters (slug, name, origin_country, first_issue_id, fixture) VALUES (?, ?, ?, ?, 1)`,
  );
  const claim = db.prepare(
    `INSERT INTO first_appearance_claims (character_id, issue_id, year, source_id) VALUES (?, ?, ?, ?)`,
  );
  const appear = db.prepare(
    `INSERT INTO appearances (character_id, issue_id, is_first, source_id) VALUES (?, ?, 1, 'fixture')`,
  );
  const signal = db.prepare(
    `INSERT INTO character_signals (character_id, kind, detail, source_id) VALUES (?, ?, ?, 'fixture')`,
  );
  const renewal = db.prepare(
    `INSERT INTO renewals (source_id, entry_ref, renewal_year, category, title, raw_text) VALUES ('fixture', ?, ?, 'periodical', ?, ?)`,
  );
  const match = db.prepare(
    `INSERT INTO renewal_matches (issue_id, renewal_id, score, method) VALUES (?, ?, ?, 'fixture')`,
  );
  const desc = db.prepare(
    `INSERT INTO descriptions (character_id, kind, pitch, overview, grounding_hash, author, generated_at) VALUES (?, 'facts', ?, ?, 'fixture', 'template', ?)`,
  );

  FIXTURE_CHARACTERS.forEach((f, i) => {
    const country = f.country ?? "US";
    const issueId = Number(
      issue.run(
        String(i + 1),
        String(f.year),
        f.year,
        country,
        f.kind ?? "periodical",
      ).lastInsertRowid,
    );
    const charId = Number(
      character.run(f.slug, f.name, country, issueId).lastInsertRowid,
    );
    appear.run(charId, issueId);
    claim.run(charId, issueId, f.year, "fixture");
    f.extraYears?.forEach((y, j) => {
      const src = `fixture-alt-${j}`;
      db.prepare(
        `INSERT OR IGNORE INTO sources (id, name, url, licence) VALUES (?, 'Alternate fixture source', 'https://example.invalid/alt', 'CC0-1.0')`,
      ).run(src);
      claim.run(charId, issueId, y, src);
    });
    for (const s of f.signals ?? []) signal.run(charId, s.kind, s.detail);
    if (f.renewalScore !== undefined) {
      const rid = Number(
        renewal.run(`fixture-${i}`, f.year + 28, f.name, "fixture renewal")
          .lastInsertRowid,
      );
      match.run(issueId, rid, f.renewalScore);
    }
    desc.run(
      charId,
      `A synthetic test character first published in ${f.year}.`,
      "Synthetic fixture text for layout testing. Not a real character.",
      NOW,
    );
  });

  screenAll(db, { year: opts.year ?? 2026, now: NOW });
}

/** Create a fixture database file (or ":memory:"). */
export function createFixtureDb(
  path = ":memory:",
  opts: { year?: number } = {},
): DatabaseSync {
  const db = openDb(path);
  populateFixture(db, opts);
  return db;
}

// CLI: node pipeline/fixtures/fixture.ts <out.sqlite>
if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2] ?? "pipeline/fixtures/fixture.sqlite";
  createFixtureDb(out).close();
  console.log(`Wrote ${out}`);
}
