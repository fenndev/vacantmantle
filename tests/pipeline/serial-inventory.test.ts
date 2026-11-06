import { describe, expect, it } from "vitest";
import { openDb } from "../../pipeline/db.ts";
import {
  screen,
  type ScreenInput,
  type SerialEvidence,
} from "../../pipeline/screen/index.ts";
import {
  buildScreenInput,
  SERIAL_SOURCE_ID,
  serialEvidence,
} from "../../pipeline/screen/run.ts";

const PENN = "Penn's periodical renewal inventory";
const input = (
  year: number,
  serial: SerialEvidence | undefined,
  coverage: ScreenInput["renewal"]["coverage"] = "missing",
): ScreenInput => ({
  firstAppearance: { country: "US", years: [year], kind: "periodical" },
  renewal: { coverage, bestScore: null, ...(serial ? { serial } : {}) },
  signals: [],
});
const run = (i: ScreenInput) => screen(i, { year: 2026 });
const ev = (
  issues: SerialEvidence["issues"],
  contributions: SerialEvidence["contributions"] = "none-found",
): SerialEvidence => ({
  issues,
  contributions,
  source: PENN,
});

describe("rules: Penn serial inventory", () => {
  it("a renewed first-appearance issue is not public (Exciting Comics #9, May 1941)", () => {
    const r = run(input(1941, ev("issue-renewed")));
    expect(r.tier).toBe("not-public");
    expect(r.ruleIds[0]).toBe("not-public.issue-renewed");
  });

  it("a renewed debut with unrenewed later appearances is It's Complicated", () => {
    const i = input(1941, ev("issue-renewed"));
    const r = run({
      ...i,
      renewal: { ...i.renewal, unrenewedLaterAppearances: 3 },
    });
    expect(r.tier).toBe("complicated");
    expect(r.ruleIds[0]).toBe("complicated.debut-renewed");
    expect(r.reasons[0]).toContain("protected until the end of 2036");
    expect(r.reasons[0]).toContain("3 later appearances were not renewed");
  });

  it("a matched renewal registration with unrenewed later appearances is also It's Complicated", () => {
    const r = run({
      firstAppearance: { country: "US", years: [1941], kind: "periodical" },
      renewal: {
        coverage: "complete",
        bestScore: 0.95,
        unrenewedLaterAppearances: 1,
      },
      signals: [],
    });
    expect(r.tier).toBe("complicated");
    expect(r.reasons[0]).toContain("1 later appearance was not renewed");
  });

  it("a renewed debut never yields a public-leaning tier, whatever the coverage", () => {
    const r = run(input(1941, ev("issue-renewed"), "complete"));
    expect(r.ruleIds).not.toContain("probably.no-renewal");
    expect(r.ruleIds).not.toContain("probably.serial-inventory");
  });

  it("clears 1931–1949 issues with no issue or contribution renewals (Fantastic Comics #1, 1939)", () => {
    const r = run(input(1939, ev("no-issue-renewals")));
    expect(r.tier).toBe("probably");
    expect(r.ruleIds[0]).toBe("probably.serial-inventory");
    expect(r.reasons[0]).toContain("reports no issue renewals");
  });

  it.each(["issue-not-renewed", "series-not-listed"] as const)(
    "%s → probably",
    (s) => {
      expect(run(input(1945, ev(s))).tier).toBe("probably");
    },
  );

  it("series-not-listed may have unknown contributions (the inventory covers both)", () => {
    expect(run(input(1945, ev("series-not-listed", "unknown"))).tier).toBe(
      "probably",
    );
  });

  it("contribution renewals keep the work at Maybe", () => {
    const r = run(input(1940, ev("no-issue-renewals", "renewed")));
    expect(r.tier).toBe("maybe");
    expect(r.ruleIds).toContain("maybe.contribution-renewals");
  });

  it("an unmatched issue in a series with renewals is Maybe", () => {
    const r = run(input(1942, ev("unmatched", "none-found")));
    expect(r.tier).toBe("maybe");
    expect(r.ruleIds).toContain("maybe.serial-unmatched");
  });

  it("does not extend to 1950 or later (renewal window reaches into 1978)", () => {
    expect(run(input(1950, ev("series-not-listed"))).tier).toBe("maybe");
    expect(run(input(1955, ev("no-issue-renewals"))).ruleIds).toContain(
      "maybe.coverage-gap",
    );
  });

  it("is irrelevant once the term has expired", () => {
    expect(run(input(1929, ev("issue-renewed"))).tier).toBe("verified");
  });

  it("still yields to It's Complicated signals", () => {
    const i = {
      ...input(1939, ev("no-issue-renewals")),
      signals: [{ kind: "name-collision" as const, detail: "x" }],
    };
    expect(run(i).tier).toBe("complicated");
  });

  it("leaves results unchanged when the inventory is not loaded", () => {
    expect(run(input(1940, undefined)).ruleIds).toContain("maybe.coverage-gap");
  });
});

describe("runner: serialEvidence from the database", () => {
  function setup() {
    const db = openDb(":memory:");
    db.exec(`
      INSERT INTO sources (id, name, url, licence, retrieved_at) VALUES ('gcd','GCD','https://www.comics.org/','CC-BY-SA-4.0','2026-11-06');
      INSERT INTO publishers (id, name, country) VALUES (1, 'Better Publications', 'US');
      INSERT INTO series (id, gcd_id, publisher_id, name, country) VALUES
        (1, 167, 1, 'Exciting Comics', 'US'), (2, 999, 1, 'Fantastic Comics', 'US'),
        (3, 555, 1, 'Unlisted Wonder', 'US'), (4, NULL, 1, 'Thrilling Comics', 'US');
      INSERT INTO issues (id, series_id, number, cover_date, year, country) VALUES
        (1, 1, '9', '1941-05', 1941, 'US'), (2, 2, '1', '1939-12', 1939, 'US'),
        (3, 3, '1', '1940', 1940, 'US'), (4, 4, '2', '1940-03', 1940, 'US'), (5, 1, '10', '1941-06', 1941, 'US');
    `);
    return db;
  }
  function loadPenn(db: ReturnType<typeof setup>) {
    db.exec(`
      INSERT INTO sources (id, name, url, licence, retrieved_at) VALUES ('${SERIAL_SOURCE_ID}','Penn','https://onlinebooks.library.upenn.edu/cce/firstperiod.html','CC0-1.0','2026-11-06');
      INSERT INTO serial_inventory (slug, title, gcd_series_id, first_renewed_issue, first_renewed_contribution, issue_completeness, source_id, retrieved_at) VALUES
        ('excitingcomics','Exciting Comics',167,'1940-04','none','active/end','${SERIAL_SOURCE_ID}','2026-11-06'),
        ('fantasticcomics','Fantastic Comics',999,'none','none',NULL,'${SERIAL_SOURCE_ID}','2026-11-06'),
        ('thrillingcomics','Thrilling Comics',NULL,'1940-02','none','active/end','${SERIAL_SOURCE_ID}','2026-11-06');
      INSERT INTO serial_issue_matches (issue_id, slug, status, method) VALUES (1,'excitingcomics','renewed','date+vol/no');
    `);
  }

  it("returns undefined until the inventory snapshot is loaded", () => {
    const db = setup();
    expect(serialEvidence(db, 1)).toBeUndefined();
  });

  it("maps matches, no-renewal series, unlisted series and unlinked same-title series", () => {
    const db = setup();
    loadPenn(db);
    expect(serialEvidence(db, 1)).toMatchObject({
      issues: "issue-renewed",
      contributions: "none-found",
    });
    expect(serialEvidence(db, 2)).toMatchObject({
      issues: "no-issue-renewals",
      contributions: "none-found",
    });
    expect(serialEvidence(db, 3)).toMatchObject({
      issues: "series-not-listed",
    });
    // No GCD link but an identical inventory title: conservative, never "not listed".
    expect(serialEvidence(db, 4)).toMatchObject({ issues: "unmatched" });
    // Series with renewals, issue never matched: unmatched, not "not renewed".
    expect(serialEvidence(db, 5)).toMatchObject({ issues: "unmatched" });
  });

  it("flows into the screen input end to end", () => {
    const db = setup();
    loadPenn(db);
    db.exec(
      `INSERT INTO characters (id, slug, name, first_issue_id) VALUES (1,'black-terror','Black Terror',1),(2,'stardust','Stardust',2)`,
    );
    expect(screen(buildScreenInput(db, 1), { year: 2026 }).tier).toBe(
      "not-public",
    );
    expect(screen(buildScreenInput(db, 2), { year: 2026 }).tier).toBe(
      "probably",
    );
  });

  it("counts only later issues the inventory shows as not renewed", () => {
    const db = setup();
    loadPenn(db);
    db.exec(`
      INSERT INTO characters (id, slug, name, first_issue_id) VALUES (1,'black-terror','Black Terror',1);
      INSERT INTO appearances (character_id, issue_id, is_first, source_id) VALUES (1,1,1,'gcd'),(1,5,0,'gcd'),(1,3,0,'gcd');
    `);
    // Issue 5 has no match row yet: unknown, so still not public.
    expect(screen(buildScreenInput(db, 1), { year: 2026 }).tier).toBe(
      "not-public",
    );
    db.exec(
      `INSERT INTO serial_issue_matches (issue_id, slug, status, method) VALUES (5,'excitingcomics','not-renewed','date+vol/no')`,
    );
    const input = buildScreenInput(db, 1);
    expect(input.renewal.unrenewedLaterAppearances).toBe(1);
    expect(screen(input, { year: 2026 }).tier).toBe("complicated");
  });
});
