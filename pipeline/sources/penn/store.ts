import type { DatabaseSync } from "node:sqlite";
import { SERIAL_SOURCE_ID } from "../../screen/run.ts";
import type { CachedText } from "../renewals/fetch.ts";
import { matchIssue, type Serial } from "./parse.ts";
export function cite(
  db: DatabaseSync,
  entity: string,
  id: string,
  fields: readonly string[],
  snapshot: CachedText,
  locator: string,
) {
  const stmt = db.prepare(
    `INSERT INTO provenance(entity,entity_id,field,source_id,source_record_id,retrieved_at) VALUES(?,?,?,?,?,?) ON CONFLICT(entity,entity_id,field,source_id) DO UPDATE SET source_record_id=excluded.source_record_id,retrieved_at=excluded.retrieved_at`,
  );
  for (const field of fields)
    stmt.run(
      entity,
      id,
      field,
      SERIAL_SOURCE_ID,
      `${snapshot.url}#${locator}; SHA-256 ${snapshot.sha256}`,
      snapshot.retrievedAt,
    );
}
export function source(db: DatabaseSync, snapshot: CachedText) {
  db.prepare(
    `INSERT INTO sources(id,name,url,licence,retrieved_at) VALUES(?,? ,?,'CC0-1.0',?) ON CONFLICT(id) DO UPDATE SET retrieved_at=excluded.retrieved_at`,
  ).run(
    SERIAL_SOURCE_ID,
    "Penn's periodical renewal inventory",
    "https://onlinebooks.library.upenn.edu/cce/firstperiod.html",
    snapshot.retrievedAt,
  );
  cite(
    db,
    "sources",
    SERIAL_SOURCE_ID,
    ["id", "name", "url", "licence", "retrieved_at"],
    snapshot,
    "inventory",
  );
}
export function importIndex(
  db: DatabaseSync,
  rows: readonly { slug: string; title: string }[],
  snapshot: CachedText,
) {
  db.exec("BEGIN");
  try {
    source(db, snapshot);
    for (const row of rows) {
      const inserted = db
        .prepare(
          `INSERT OR IGNORE INTO serial_inventory(slug,title,source_id,retrieved_at) VALUES(?,?,?,?)`,
        )
        .run(row.slug, row.title, SERIAL_SOURCE_ID, snapshot.retrievedAt);
      if (inserted.changes)
        cite(
          db,
          "serial_inventory",
          row.slug,
          ["slug", "title", "source_id", "retrieved_at"],
          snapshot,
          row.slug,
        );
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function importSerial(
  db: DatabaseSync,
  serial: Serial,
  snapshot: CachedText,
) {
  db.exec("BEGIN");
  try {
    source(db, snapshot);
    db.prepare(`DELETE FROM serial_issue_matches WHERE slug=?`).run(
      serial.slug,
    );
    db.prepare(`DELETE FROM serial_renewed_issues WHERE slug=?`).run(
      serial.slug,
    );
    // JSON compound IDs give exact, collision-free provenance cleanup.
    for (const entity of ["serial_renewed_issues", "serial_issue_matches"])
      db.prepare(
        `DELETE FROM provenance WHERE entity=? AND json_extract(entity_id,'$[0]')=? AND source_id=?`,
      ).run(entity, serial.slug, SERIAL_SOURCE_ID);
    db.prepare(
      `INSERT INTO serial_inventory(slug,title,gcd_series_id,first_renewed_issue,first_renewed_contribution,issue_completeness,source_id,retrieved_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(slug) DO UPDATE SET title=excluded.title,gcd_series_id=excluded.gcd_series_id,first_renewed_issue=excluded.first_renewed_issue,first_renewed_contribution=excluded.first_renewed_contribution,issue_completeness=excluded.issue_completeness,source_id=excluded.source_id,retrieved_at=excluded.retrieved_at`,
    ).run(
      serial.slug,
      serial.title,
      serial.gcdSeriesId,
      serial.firstRenewedIssue,
      serial.firstRenewedContribution,
      serial.completeness,
      SERIAL_SOURCE_ID,
      snapshot.retrievedAt,
    );
    cite(
      db,
      "serial_inventory",
      serial.slug,
      [
        "slug",
        "title",
        "gcd_series_id",
        "first_renewed_issue",
        "first_renewed_contribution",
        "issue_completeness",
        "source_id",
        "retrieved_at",
      ],
      snapshot,
      serial.slug,
    );
    for (const r of serial.renewed) {
      db.prepare(
        `INSERT OR IGNORE INTO serial_renewed_issues(slug,issue_date,volume,number) VALUES(?,?,?,?)`,
      ).run(serial.slug, r.date, r.volume ?? "", r.number ?? "");
      cite(
        db,
        "serial_renewed_issues",
        JSON.stringify([serial.slug, r.date, r.volume ?? "", r.number ?? ""]),
        ["slug", "issue_date", "volume", "number"],
        snapshot,
        `${serial.slug}:renewed-issues`,
      );
    }
    const issues = db
      .prepare(
        `SELECT i.id,i.cover_date,i.number,s.gcd_id FROM issues i JOIN series s ON s.id=i.series_id WHERE s.gcd_id=?`,
      )
      .all(serial.gcdSeriesId) as {
      id: number;
      cover_date: string | null;
      number: string | null;
      gcd_id: number;
    }[];
    const tally = { renewed: 0, "not-renewed": 0, unmatched: 0 };
    for (const i of issues) {
      // GCD's global issue number is not Penn's volume-relative number. Without
      // an explicit vol/no pair, only an unambiguous exact month can match.
      const pair = i.number?.match(
        /^v\.?\s*(\d+)\s*[,;]\s*(?:no\.?)?\s*(\d+)$/i,
      );
      const m = matchIssue(
        {
          gcdSeriesId: i.gcd_id,
          date: i.cover_date,
          volume: pair?.[1] ?? null,
          number: pair?.[2] ?? null,
        },
        serial,
      );
      db.prepare(
        `INSERT INTO serial_issue_matches(issue_id,slug,status,method) VALUES(?,?,?,?)`,
      ).run(i.id, serial.slug, m.status, m.method);
      cite(
        db,
        "serial_issue_matches",
        JSON.stringify([serial.slug, i.id]),
        ["issue_id", "slug", "status", "method"],
        snapshot,
        `${serial.slug}:issue-${i.id}`,
      );
      tally[m.status]++;
    }
    db.exec("COMMIT");
    return tally;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
