import { describe, expect, it } from "vitest";
import { createFixtureDb } from "../pipeline/fixtures/fixture";
import {
  readDatabaseExclusions,
  databaseSelection,
  readDatabaseCharacters,
} from "../src/lib/database";
import {
  applyEditorialFields,
  databaseRosterEntry,
  mergeDatabaseRoster,
} from "../src/lib/database-roster";
import { sampleRoutes } from "../e2e/routes";

describe("database content boundary", () => {
  it("does not publish fixture rows without explicit preview, or renewed/unscreened records", () => {
    const db = createFixtureDb();
    try {
      expect(readDatabaseCharacters(db)).toEqual([]);
      const records = readDatabaseCharacters(db, true);
      expect(records).toHaveLength(7);
      expect(readDatabaseExclusions(db, true)).toContain(
        "fixture-renewed-rocket",
      );
      expect(records.some((c) => c.slug === "fixture-renewed-rocket")).toBe(
        false,
      );
      db.prepare(
        "INSERT INTO characters(slug,name,fixture) VALUES ('unknown','Unknown',0)",
      ).run();
      expect(readDatabaseCharacters(db, true)).toHaveLength(7);
      const stored = db.prepare(
        "SELECT tier FROM screens WHERE character_id=?",
      );
      for (const c of records)
        expect(c.verification.tier).toBe(stored.get(c.id)?.tier);
    } finally {
      db.close();
    }
  });
  it("preserves separate dates, uncertainty, contributor credits and per-field provenance", () => {
    const db = createFixtureDb();
    try {
      db.exec(`UPDATE issues SET cover_date='December 1929', on_sale_date='1929-11-05',key_date='1929-12-00',date_precision='disputed' WHERE id=1;
      INSERT INTO provenance VALUES ('issues','1','cover_date','fixture','issue:91','2026-11-06T00:00:00Z');
      INSERT INTO provenance VALUES ('creators','1','name','fixture','creator:1','2026-11-06T00:00:00Z');
      INSERT INTO provenance VALUES ('character_aliases','[1,"The Dawn"]','alias','fixture','alias:1','2026-11-06T00:00:00Z');
      INSERT INTO character_aliases VALUES(1,'The Dawn','en','fixture');
      INSERT INTO stories(id,issue_id,title) VALUES(1,1,'Fixture story');
      INSERT INTO creators(id,name) VALUES(1,'Fixture Contributor');
      INSERT INTO story_credits VALUES(1,1,'script');
      UPDATE appearances SET story_id=1 WHERE character_id=1;`);
      const c = readDatabaseCharacters(db, true).find((r) => r.id === 1)!;
      expect(c.debut).toMatchObject({
        coverDate: "December 1929",
        onSaleDate: "1929-11-05",
        keyDate: "1929-12-00",
        datePrecision: "disputed",
      });
      expect(c.aliases).toEqual(["The Dawn"]);
      expect(c.provenance.some((p) => p.entity === "character_aliases")).toBe(
        true,
      );
      expect(c.provenance.some((p) => p.entity === "creators")).toBe(true);
      db.prepare("UPDATE sources SET url=? WHERE id='fixture'").run(
        "javascript:alert(1)",
      );
      expect(() => readDatabaseCharacters(db, true)).toThrow();
      expect(c.creators).toEqual([
        { name: "Fixture Contributor", role: "script" },
      ]);
      expect(c.provenance).toContainEqual(
        expect.objectContaining({
          entity: "issues",
          field: "cover_date",
          sourceRecordId: "issue:91",
        }),
      );
    } finally {
      db.close();
    }
  });
  it("applies editorial fields individually without changing computed verification", () => {
    const db = createFixtureDb();
    try {
      const original = readDatabaseCharacters(db, true)[0]!;
      const overlay = applyEditorialFields(original, {
        name: "Editorial name",
        pitch: "Editorial pitch",
      });
      expect(overlay.name).toBe("Editorial name");
      expect(overlay.description?.pitch).toBe("Editorial pitch");
      expect(overlay.description?.generatedAt).toBeNull();
      expect(original.verification.inputs.thresholds?.match).toBe(0.85);
      expect(overlay.description?.overview).toBe(
        original.description?.overview,
      );
      expect(overlay.verification).toBe(original.verification);
      expect(overlay.debut).toBe(original.debut);
      const entry = databaseRosterEntry(original);
      const merged = mergeDatabaseRoster(
        [original],
        [
          {
            ...entry,
            name: "Editorial title",
            assessments: [{ territory: "US", status: "archive-supported" }],
          },
        ],
      );
      expect(merged).toHaveLength(1);
      expect(merged[0]?.name).toBe("Editorial title");
      expect(merged[0]?.verification).toEqual(original.verification);
      expect(
        mergeDatabaseRoster([original], [entry], new Set([original.slug])),
      ).toEqual([]);
    } finally {
      db.close();
    }
  });
  it("never silently substitutes a fixture for a missing explicit release", () => {
    expect(() =>
      databaseSelection({
        VACANTMANTLE_DB: "/missing/release.sqlite",
        VACANTMANTLE_FIXTURE: "1",
      }),
    ).toThrow("Database not found");
    expect(databaseSelection({}, "/nonexistent")).toBeNull();
    expect(
      databaseSelection({ VACANTMANTLE_FIXTURE: "1" }, "/nonexistent")?.fixture,
    ).toBe(true);
  });
  it("bounds browser sampling while preserving every non-character page and pilot", () => {
    const routes = [
      "/",
      "/verification/",
      "/characters/black-terror/",
      ...Array.from({ length: 5000 }, (_, i) => `/characters/entry-${i}/`),
    ];
    const sample = sampleRoutes(routes);
    expect(sample).toContain("/verification/");
    expect(sample).toContain("/characters/black-terror/");
    expect(sample.length).toBeLessThanOrEqual(14);
    expect(sampleRoutes([...routes].reverse())).toEqual(sample);
  });
});
