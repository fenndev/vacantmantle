import { describe, expect, it } from "vitest";
import {
  characterBySlug,
  listedCharacters,
  migrate,
  openDb,
  SCHEMA_VERSION,
} from "../../pipeline/db.ts";
import {
  createFixtureDb,
  FIXTURE_CHARACTERS,
} from "../../pipeline/fixtures/fixture.ts";
import { windowCoverage } from "../../pipeline/screen/run.ts";

describe("schema", () => {
  it("migrates idempotently and records the version", () => {
    const db = openDb(":memory:");
    migrate(db);
    const v = (
      db.prepare("PRAGMA user_version").get() as { user_version: number }
    ).user_version;
    expect(v).toBe(SCHEMA_VERSION);
  });
  it("refuses a newer schema", () => {
    const db = openDb(":memory:");
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    expect(() => migrate(db)).toThrow(/newer/);
  });
  it("enforces tier values", () => {
    const db = openDb(":memory:");
    db.exec(`INSERT INTO characters (id, slug, name) VALUES (1, 'x', 'X')`);
    expect(() =>
      db.exec(
        `INSERT INTO screens VALUES (1, 'cleared', '[]', '[]', '{}', 'v', 'now')`,
      ),
    ).toThrow();
  });
});

describe("fixture database", () => {
  const db = createFixtureDb();

  it("screens every fixture character into its expected tier", () => {
    for (const f of FIXTURE_CHARACTERS) {
      const c = characterBySlug(db, f.slug);
      expect(c?.tier, f.slug).toBe(f.expectedTier);
    }
  });

  it("covers all four listed tiers plus not-public", () => {
    const tiers = new Set(FIXTURE_CHARACTERS.map((f) => f.expectedTier));
    expect([...tiers].sort()).toEqual([
      "complicated",
      "maybe",
      "not-public",
      "probably",
      "verified",
    ]);
  });

  it("never lists fixtures by default, and never lists not-public", () => {
    expect(listedCharacters(db)).toEqual([]);
    const listed = listedCharacters(db, { includeFixtures: true });
    expect(listed.map((c) => c.slug)).not.toContain("fixture-renewed-rocket");
    expect(listed).toHaveLength(FIXTURE_CHARACTERS.length - 1);
    expect(listed.every((c) => c.fixture && c.name.endsWith("(fixture)"))).toBe(
      true,
    );
  });

  it("returns page-ready summaries with reasons", () => {
    const c = characterBySlug(db, "fixture-copper-comet");
    expect(c).toMatchObject({
      tier: "probably",
      firstIssue: { year: 1940, publisher: "Fixture Comics (fixture)" },
    });
    expect(c?.reasons[0]).toContain("1967–1968");
    expect(characterBySlug(db, "nobody")).toBeNull();
  });

  it("combines window coverage across years and categories", () => {
    expect(windowCoverage(db, 1940)).toBe("complete"); // 1967-1968
    expect(windowCoverage(db, 1942)).toBe("partial"); // 1969 complete, 1970 missing
    expect(windowCoverage(db, 1950)).toBe("missing"); // 1977-1978
  });
});
