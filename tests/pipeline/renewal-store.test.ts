import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "../../pipeline/db.ts";
import { screenAll } from "../../pipeline/screen/run.ts";
import { coverageMap } from "../../pipeline/sources/renewals/coverage.ts";
import {
  importRenewals,
  matchRenewals,
  writeCoverage,
} from "../../pipeline/sources/renewals/store.ts";
import type {
  RenewalRecord,
  SourceSnapshot,
} from "../../pipeline/sources/renewals/types.ts";
const record: RenewalRecord = {
  entryRef: "synthetic volume p1 R12345",
  renewalYear: 1959,
  category: "periodical",
  title: "Fixture Adventures",
  claimant: null,
  originalDate: "1931",
  rawText: "Fixture Adventures. © 1931; renewed 1959; R12345.",
};
const snapshot: SourceSnapshot = {
  id: "cce-fixture",
  name: "Synthetic CCE excerpt",
  url: "https://example.invalid/fixture",
  retrievedAt: "2026-11-06T00:00:00Z",
  sha256: "a".repeat(64),
  licence: "public-record",
};
const dbs: ReturnType<typeof openDb>[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});
function fixture() {
  const db = openDb(":memory:");
  dbs.push(db);
  db.exec(
    `INSERT INTO publishers(id,name,country) VALUES(1,'Fixture Press','US'); INSERT INTO series(id,name,publisher_id) VALUES(1,'Fixture Adventures',1); INSERT INTO issues(id,series_id,number,year,country) VALUES(1,1,'1',1931,'US'); INSERT INTO characters(id,slug,name,first_issue_id,fixture) VALUES(1,'fixture-hero','Synthetic Hero',1,1);`,
  );
  return db;
}
describe("renewal database stage", () => {
  it("writes field-level provenance and replaces a cached source idempotently", () => {
    const db = fixture();
    importRenewals(db, snapshot, { records: [record], rejected: [] });
    importRenewals(db, snapshot, { records: [record], rejected: [] });
    expect(
      db.prepare("SELECT count(*) AS n FROM renewals").get(),
    ).toMatchObject({ n: 1 });
    const rows = db
      .prepare(
        "SELECT field,source_record_id,retrieved_at FROM provenance WHERE entity='renewals'",
      )
      .all() as {
      field: string;
      source_record_id: string;
      retrieved_at: string;
    }[];
    expect(rows.map((r) => r.field).sort()).toEqual(
      [
        "id",
        "source_id",
        "entry_ref",
        "renewal_year",
        "category",
        "title",
        "claimant",
        "original_date",
        "raw_text",
      ].sort(),
    );
    expect(
      rows.every(
        (r) =>
          r.source_record_id.includes("R12345") &&
          r.retrieved_at === snapshot.retrievedAt,
      ),
    ).toBe(true);
  });
  it("feeds scores into the existing screen, removes stale matches on refresh", () => {
    const db = fixture();
    importRenewals(db, snapshot, { records: [record], rejected: [] });
    expect(matchRenewals(db).matches).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM screens").get()).toMatchObject(
      { n: 0 },
    );
    const results = screenAll(db, { year: 2026, now: snapshot.retrievedAt });
    expect(results.get(1)?.tier).toBe("not-public");
    importRenewals(
      db,
      { ...snapshot, sha256: "b".repeat(64) },
      { records: [], rejected: [] },
    );
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM renewal_matches").get(),
    ).toMatchObject({ n: 0 });
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM provenance WHERE entity='renewal_matches'",
        )
        .get(),
    ).toMatchObject({ n: 0 });
  });
  it("writes all 68 coverage cells with provenance and never infers complete from a positive list", () => {
    const db = fixture();
    importRenewals(db, snapshot, { records: [record], rejected: [] });
    writeCoverage(db, snapshot.retrievedAt);
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM renewal_coverage").get(),
    ).toMatchObject({ n: 68 });
    expect(
      db
        .prepare(
          "SELECT status FROM renewal_coverage WHERE renewal_year=1959 AND category='periodical'",
        )
        .get(),
    ).toMatchObject({ status: "partial" });
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM renewal_coverage WHERE status='complete'",
        )
        .get(),
    ).toMatchObject({ n: 0 });
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM provenance WHERE entity='renewal_coverage'",
        )
        .get(),
    ).toMatchObject({ n: 272 });
  });
  it("requires both audited halves, exact section counts and no rejected rows for completeness", () => {
    const half = {
      sourceId: "synthetic",
      renewalYear: 1959,
      category: "periodical" as const,
      part: "jan-jun" as const,
      locator: "Synthetic volume pp1-9",
      expectedEntries: 10,
      parsedEntries: 10,
      rejectedEntries: 0,
      audited: true,
    };
    const find = (parts: Parameters<typeof coverageMap>[1]) =>
      coverageMap([], parts).find(
        (r) => r.renewalYear === 1959 && r.category === "periodical",
      )?.status;
    expect(find([half])).toBe("partial");
    expect(
      find([{ ...half, sourceId: "penn-firstperiod", part: "annual" }]),
    ).toBe("partial");
    expect(find([half, { ...half, part: "jul-dec" }])).toBe("complete");
    expect(find([half, { ...half, part: "jul-dec", rejectedEntries: 1 }])).toBe(
      "partial",
    );
    expect(find([half, { ...half, part: "jul-dec", audited: false }])).toBe(
      "partial",
    );
  });
});
