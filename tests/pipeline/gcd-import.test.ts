import { describe, expect, it } from "vitest";
import { openDb } from "../../pipeline/db.ts";
import { importGcd, characterSlug } from "../../pipeline/sources/gcd/import.ts";
import {
  publicationDates,
  publicationInterval,
} from "../../pipeline/sources/gcd/dates.ts";
import { buildScreenInput, screenAll } from "../../pipeline/screen/run.ts";
import { gcdFixture } from "./gcd-fixture.ts";
const retrievedAt = "2026-11-06T00:00:00.000Z";

describe("GCD SQLite normalization", () => {
  it("imports only US comics through 1963, with structured credits/aliases and no inferred origin country", () => {
    const source = gcdFixture();
    const db = openDb(":memory:");
    try {
      const counts = importGcd(source, db, { retrievedAt });
      expect(counts).toEqual({
        publishers: 1,
        series: 1,
        issues: 4,
        stories: 3,
        creators: 1,
        credits: 2,
        characters: 2,
        appearances: 4,
        conflicts: 1,
      });
      expect(
        db
          .prepare(
            "SELECT slug, origin_country FROM characters ORDER BY gcd_id",
          )
          .all(),
      ).toEqual([
        { slug: "test-hero", origin_country: null },
        { slug: "test-hero-gcd-2", origin_country: null },
      ]);
      expect(db.prepare("SELECT name FROM creators").get()).toEqual({
        name: "Fixture Creator",
      });
      expect(
        db.prepare("SELECT role FROM story_credits ORDER BY story_id").all(),
      ).toEqual([{ role: "script" }, { role: "script (uncertain)" }]);
      expect(
        db.prepare("SELECT alias FROM character_aliases ORDER BY alias").all(),
      ).toEqual([
        { alias: "Other Test Hero" },
        { alias: "Test Alias" },
        { alias: "Test Hero" },
      ]);
      expect(db.prepare("SELECT COUNT(*) AS n FROM screens").get()).toEqual({
        n: 0,
      });
      expect(importGcd(source, db, { retrievedAt })).toEqual(counts);
    } finally {
      source.close();
      db.close();
    }
  });
  it("keeps printed cover, sale and key dates separate without promoting sortable zeroes to dates", () => {
    const source = gcdFixture();
    const db = openDb(":memory:");
    try {
      importGcd(source, db, { retrievedAt });
      expect(
        db
          .prepare(
            "SELECT cover_date,on_sale_date,key_date,year,date_precision,kind FROM issues WHERE gcd_id=100",
          )
          .get(),
      ).toEqual({
        cover_date: "January 1940",
        on_sale_date: "1939-12-01",
        key_date: "1940-01-00",
        year: 1940,
        date_precision: "month",
        kind: "other",
      });
      expect(
        db.prepare("SELECT date_precision FROM issues WHERE gcd_id=105").get(),
      ).toEqual({ date_precision: "disputed" });
    } finally {
      source.close();
      db.close();
    }
    expect(
      publicationDates({
        publication_date: "1940–1941",
        key_date: "1940-00-00",
      }).precision,
    ).toBe("disputed");
    expect(
      publicationInterval(
        publicationDates({ publication_date: "1940", key_date: "1940.00.00" }),
      ),
    ).toEqual(["1940-01-01", "1940-12-31"]);
  });
  it("retains tied first-appearance candidates and declared-year disagreements for the screen", () => {
    const source = gcdFixture();
    const db = openDb(":memory:");
    try {
      importGcd(source, db, { retrievedAt });
      const rows = db
        .prepare("SELECT id,gcd_id FROM characters ORDER BY gcd_id")
        .all() as { id: number; gcd_id: number }[];
      const second = rows[1]!.id;
      const signal = db
        .prepare("SELECT detail FROM character_signals WHERE character_id=?")
        .get(second) as { detail: string };
      const detail = JSON.parse(signal.detail);
      expect(detail.declaredYear).toBe(1939);
      expect(
        detail.candidates.map((c: { issueGcdId: number }) => c.issueGcdId),
      ).toEqual([100, 102]);
      expect(buildScreenInput(db, second).signals[0]?.kind).toBe(
        "conflicting-records",
      );
      const results = screenAll(db, { year: 2026, now: retrievedAt });
      expect(results.get(second)?.tier).toBe("complicated");
      expect(
        db
          .prepare("SELECT is_first FROM appearances WHERE character_id=?")
          .all(second),
      ).toEqual([{ is_first: 0 }, { is_first: 0 }]);
    } finally {
      source.close();
      db.close();
    }
  });
  it("writes source, record id and retrieval provenance for every normalized row/field", () => {
    const source = gcdFixture();
    const db = openDb(":memory:");
    try {
      importGcd(source, db, { retrievedAt });
      for (const table of [
        "publishers",
        "series",
        "issues",
        "stories",
        "creators",
        "characters",
      ]) {
        for (const row of db.prepare(`SELECT * FROM ${table}`).all()) {
          for (const [field, value] of Object.entries(row)) {
            if (field === "id" || value === null || field === "fixture")
              continue;
            expect(
              db
                .prepare(
                  "SELECT source_id,source_record_id,retrieved_at FROM provenance WHERE entity=? AND entity_id=? AND field=?",
                )
                .get(table, String(row.id), field),
            ).toMatchObject({ source_id: "gcd", retrieved_at: retrievedAt });
          }
        }
      }
      expect(
        db
          .prepare(
            "SELECT source_record_id FROM provenance WHERE entity='issues' AND field='cover_date' LIMIT 1",
          )
          .get(),
      ).toEqual({ source_record_id: "gcd_issue:100;gcd_series:10" });
    } finally {
      source.close();
      db.close();
    }
  });
  it("rolls back malformed snapshots and refuses mixed snapshot runs", () => {
    const source = gcdFixture();
    const db = openDb(":memory:");
    try {
      source.exec("UPDATE gcd_series SET publisher_id=999 WHERE id=10");
      expect(() => importGcd(source, db, { retrievedAt })).toThrow(
        "Missing active publisher",
      );
      expect(db.prepare("SELECT count(*) AS n FROM sources").get()).toEqual({
        n: 0,
      });
      source.exec("UPDATE gcd_series SET publisher_id=1 WHERE id=10");
      importGcd(source, db, { retrievedAt });
      expect(() =>
        importGcd(source, db, { retrievedAt: "2026-11-07T00:00:00Z" }),
      ).toThrow("fresh pipeline database");
    } finally {
      source.close();
      db.close();
    }
  });
  it("makes deterministic kebab slugs without guessing identities", () => {
    expect(characterSlug("The Ōgon Bat!", 1)).toBe("the-ogon-bat");
    expect(characterSlug("??", 8)).toBe("gcd-character-8");
  });
});
