import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { coverageMap } from "./coverage.ts";
import type { CoveragePart } from "./coverage.ts";
import { matchRenewal } from "./matcher.ts";
import type {
  Category,
  ParseResult,
  RenewalRecord,
  SourceSnapshot,
} from "./types.ts";

const importedFields = [
  "source_id",
  "entry_ref",
  "renewal_year",
  "category",
  "title",
  "claimant",
  "original_date",
  "raw_text",
] as const;
function provenance(
  db: DatabaseSync,
  entity: string,
  id: string,
  field: string,
  sourceId: string,
  recordId: string,
  at: string,
): void {
  db.prepare(
    `INSERT INTO provenance (entity,entity_id,field,source_id,source_record_id,retrieved_at) VALUES (?,?,?,?,?,?) ON CONFLICT(entity,entity_id,field,source_id) DO UPDATE SET source_record_id=excluded.source_record_id,retrieved_at=excluded.retrieved_at`,
  ).run(entity, id, field, sourceId, recordId, at);
}
function writeSource(db: DatabaseSync, snapshot: SourceSnapshot): void {
  db.prepare(
    `INSERT INTO sources (id,name,url,licence,retrieved_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,url=excluded.url,licence=excluded.licence,retrieved_at=excluded.retrieved_at`,
  ).run(
    snapshot.id,
    snapshot.name,
    snapshot.url,
    snapshot.licence,
    snapshot.retrievedAt,
  );
  for (const field of ["name", "url", "licence", "retrieved_at"])
    provenance(
      db,
      "sources",
      snapshot.id,
      field,
      snapshot.id,
      `${snapshot.url}; SHA-256 ${snapshot.sha256}`,
      snapshot.retrievedAt,
    );
}
/** Replace one source snapshot atomically; stale rows/matches never survive a refresh. */
export function importRenewals(
  db: DatabaseSync,
  snapshot: SourceSnapshot,
  result: ParseResult,
): { imported: number; rejected: number } {
  if (
    !/^[a-z0-9][a-z0-9-]*$/.test(snapshot.id) ||
    !/^[0-9a-f]{64}$/.test(snapshot.sha256) ||
    !Number.isFinite(Date.parse(snapshot.retrievedAt))
  )
    throw new Error(
      "Source snapshot needs an id, SHA-256 and retrieval timestamp",
    );
  db.exec("BEGIN");
  try {
    writeSource(db, snapshot);
    const old = db
      .prepare("SELECT id FROM renewals WHERE source_id=?")
      .all(snapshot.id) as { id: number }[];
    for (const row of old) {
      const matches = db
        .prepare("SELECT issue_id FROM renewal_matches WHERE renewal_id=?")
        .all(row.id) as { issue_id: number }[];
      for (const match of matches)
        db.prepare(
          "DELETE FROM provenance WHERE entity='renewal_matches' AND entity_id=?",
        ).run(`${match.issue_id}:${row.id}`);
      db.prepare("DELETE FROM renewal_matches WHERE renewal_id=?").run(row.id);
      db.prepare(
        "DELETE FROM provenance WHERE entity='renewals' AND entity_id=?",
      ).run(String(row.id));
    }
    db.prepare("DELETE FROM renewals WHERE source_id=?").run(snapshot.id);
    const insert = db.prepare(
      `INSERT INTO renewals(id,source_id,entry_ref,renewal_year,category,title,claimant,original_date,raw_text) VALUES (?,?,?,?,?,?,?,?,?)`,
    );
    const seen = new Set<string>();
    for (const record of result.records) {
      if (seen.has(record.entryRef)) continue;
      seen.add(record.entryRef);
      const id = parseInt(
        createHash("sha256")
          .update(`${snapshot.id}\0${record.entryRef}`)
          .digest("hex")
          .slice(0, 12),
        16,
      );
      insert.run(
        id,
        snapshot.id,
        record.entryRef,
        record.renewalYear,
        record.category,
        record.title,
        record.claimant,
        record.originalDate,
        record.rawText,
      );
      for (const field of ["id", ...importedFields])
        provenance(
          db,
          "renewals",
          String(id),
          field,
          snapshot.id,
          `${record.entryRef}; SHA-256 ${snapshot.sha256}`,
          snapshot.retrievedAt,
        );
    }
    db.exec("COMMIT");
    return { imported: seen.size, rejected: result.rejected.length };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
type RenewalRow = {
  id: number;
  source_id: string;
  entry_ref: string;
  renewal_year: number;
  category: Category;
  title: string;
  claimant: string | null;
  original_date: string | null;
  raw_text: string;
  retrieved_at: string;
};
function toRecord(r: RenewalRow): RenewalRecord {
  return {
    entryRef: r.entry_ref,
    renewalYear: r.renewal_year,
    category: r.category,
    title: r.title,
    claimant: r.claimant,
    originalDate: r.original_date,
    rawText: r.raw_text,
  };
}
/** Scores only. The screen is the sole writer of badges. */
export function matchRenewals(db: DatabaseSync): {
  matches: number;
  candidates: number;
  noise: number;
} {
  const issues = db
    .prepare(
      `SELECT i.id,i.number,i.year,i.cover_date,s.name AS series,p.name AS publisher FROM issues i JOIN series s ON s.id=i.series_id LEFT JOIN publishers p ON p.id=s.publisher_id WHERE i.country='US' AND i.year BETWEEN 1931 AND 1963`,
    )
    .all() as {
    id: number;
    number: string | null;
    year: number;
    cover_date: string | null;
    series: string;
    publisher: string | null;
  }[];
  const records = db
    .prepare(
      `SELECT r.*,s.retrieved_at FROM renewals r JOIN sources s ON s.id=r.source_id`,
    )
    .all() as RenewalRow[];
  const tally = { matches: 0, candidates: 0, noise: 0 };
  db.exec("BEGIN");
  try {
    // Clear only rows belonging to renewal sources handled by this stage.
    for (const r of records) {
      const old = db
        .prepare("SELECT issue_id FROM renewal_matches WHERE renewal_id=?")
        .all(r.id) as { issue_id: number }[];
      for (const row of old)
        db.prepare(
          "DELETE FROM provenance WHERE entity='renewal_matches' AND entity_id=?",
        ).run(`${row.issue_id}:${r.id}`);
      db.prepare("DELETE FROM renewal_matches WHERE renewal_id=?").run(r.id);
    }
    const byYear = new Map<number, RenewalRow[]>();
    for (const record of records) {
      const bucket = byYear.get(record.renewal_year) ?? [];
      bucket.push(record);
      byYear.set(record.renewal_year, bucket);
    }
    for (const issue of issues) {
      const titles = (
        db
          .prepare(
            "SELECT title FROM stories WHERE issue_id=? AND title IS NOT NULL",
          )
          .all(issue.id) as { title: string }[]
      ).map((r) => r.title);
      for (const row of [
        ...(byYear.get(issue.year + 27) ?? []),
        ...(byYear.get(issue.year + 28) ?? []),
      ]) {
        const result = matchRenewal(
          {
            series: issue.series,
            publisher: issue.publisher,
            number: issue.number,
            year: issue.year,
            coverDate: issue.cover_date,
            storyTitles: titles,
          },
          toRecord(row),
          row.source_id,
        );
        if (result.disposition === "noise") {
          tally.noise++;
          continue;
        }
        tally[result.disposition === "match" ? "matches" : "candidates"]++;
        const method = JSON.stringify({
          version: 1,
          disposition: result.disposition,
          thresholds: result.thresholds,
          reasons: result.reasons,
        });
        db.prepare(
          "INSERT INTO renewal_matches(issue_id,renewal_id,score,method) VALUES (?,?,?,?)",
        ).run(issue.id, row.id, result.score, method);
        for (const field of ["issue_id", "renewal_id", "score", "method"])
          provenance(
            db,
            "renewal_matches",
            `${issue.id}:${row.id}`,
            field,
            row.source_id,
            row.entry_ref,
            row.retrieved_at,
          );
      }
    }
    db.exec("COMMIT");
    return tally;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function writeCoverage(
  db: DatabaseSync,
  now: string,
  parts: readonly CoveragePart[] = [],
): void {
  const rows = db.prepare("SELECT * FROM renewals").all() as RenewalRow[];
  const coverage = coverageMap(rows.map(toRecord), parts);
  const snapshot: SourceSnapshot = {
    id: "renewal-coverage-audit",
    name: "Vacant Mantle renewal coverage audit",
    url: "https://github.com/fenndev/vacantmantle/blob/main/docs/research/RENEWAL_SOURCES.md",
    licence: "CC-BY-4.0",
    retrievedAt: now,
    sha256: createHash("sha256")
      .update(JSON.stringify({ coverage, parts }))
      .digest("hex"),
  };
  db.exec("BEGIN");
  try {
    writeSource(db, snapshot);
    for (const row of coverage) {
      db.prepare(
        `INSERT INTO renewal_coverage(renewal_year,category,status,note) VALUES (?,?,?,?) ON CONFLICT(renewal_year,category) DO UPDATE SET status=excluded.status,note=excluded.note`,
      ).run(row.renewalYear, row.category, row.status, row.note);
      for (const field of ["renewal_year", "category", "status", "note"])
        provenance(
          db,
          "renewal_coverage",
          `${row.renewalYear}:${row.category}`,
          field,
          snapshot.id,
          `coverage:${row.renewalYear}:${row.category}; SHA-256 ${snapshot.sha256}`,
          now,
        );
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
