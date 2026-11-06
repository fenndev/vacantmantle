import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { createFixtureDb } from "../../pipeline/fixtures/fixture";
import { serialEvidence } from "../../pipeline/screen/run";
import {
  parseSerial,
  matchIssue,
  parseIndex,
} from "../../pipeline/sources/penn/parse";
import { importIndex, importSerial } from "../../pipeline/sources/penn/store";
const fixture = (slug: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../pipeline/sources/penn/fixtures/${slug}.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  ) as unknown;
const serial = parseSerial("excitingcomics", fixture("excitingcomics")).serial!;
const snapshot = {
  url: "https://onlinebooks.library.upenn.edu/webbin/cinfo/excitingcomics?format=json",
  text: JSON.stringify(fixture("excitingcomics")),
  sha256: "a".repeat(64),
  retrievedAt: "2026-11-06T00:00:00Z",
};
describe("Penn real snapshots", () => {
  it("reads Exciting, Thrilling, and a no-renewed-issues serial without title inference", () => {
    expect(serial.gcdSeriesId).toBe(167);
    expect(serial.renewed).toContainEqual({
      date: "1941-05",
      volume: "3",
      number: "3",
    });
    expect(
      parseSerial("thrillingcomics", fixture("thrillingcomics")).serial
        ?.gcdSeriesId,
    ).toBe(169);
    expect(
      parseSerial("fantasticc1939", fixture("fantasticc1939")).serial
        ?.firstRenewedIssue,
    ).toBe("none");
  });
  it("queues malformed/ambiguous facts and disables negative scope for incomplete parsed rows", () => {
    const r = parseSerial("x", {
      title: "Serial",
      contents: [
        { url: "https://www.comics.org/series/1/" },
        { url: "https://www.comics.org/series/2/" },
      ],
      "renewed-issue-completeness": "active/end",
      "renewed-issues": [{ "issue-date": "19??" }],
    });
    expect(r.serial?.gcdSeriesId).toBeNull();
    expect(r.serial?.completeness).toBeNull();
    expect(r.review).toHaveLength(2);
    expect(parseSerial("x", {}).serial).toBeNull();
  });
  it("only uses direct GCD series URLs; does not infer IDs from other contents", () => {
    expect(
      parseSerial("x", {
        title: "Serial",
        contents: [{ url: "https://www.comics.org/issue/167/" }],
      }).serial?.gcdSeriesId,
    ).toBeNull();
  });
  it("parses canonical index titles as unknown stubs", () => {
    expect(
      parseIndex(
        '<li><a href="https://onlinebooks.library.upenn.edu/webbin/cinfo/x"><cite>A &amp; B</cite></a>',
      ),
    ).toEqual([{ slug: "x", title: "A & B" }]);
  });
});
describe("conservative issue matching", () => {
  it("matches exact month plus supplied vol/no, or an unambiguous month alone", () => {
    expect(
      matchIssue(
        { gcdSeriesId: 167, date: "1941-05", volume: "3", number: "3" },
        serial,
      ),
    ).toMatchObject({ status: "renewed", method: "date+vol/no" });
    expect(matchIssue({ gcdSeriesId: 167, date: "1941-05" }, serial)).toEqual({
      status: "renewed",
      method: "date",
    });
  });
  it("does not call a conflict or multiple same-month issues unrenewed", () => {
    expect(
      matchIssue(
        { gcdSeriesId: 167, date: "1941-05", volume: "3", number: "99" },
        serial,
      ).status,
    ).toBe("unmatched");
    expect(
      matchIssue({ gcdSeriesId: 167, date: "1940-07", number: "3" }, serial)
        .status,
    ).toBe("unmatched");
  });
  it("makes negative findings only inside checked complete active/end renewal-era bounds", () => {
    expect(
      matchIssue({ gcdSeriesId: 167, date: "1943-05" }, serial).status,
    ).toBe("not-renewed");
    for (const date of ["1939-05", "1950-05", null, "1941"])
      expect(matchIssue({ gcdSeriesId: 167, date }, serial).status).toBe(
        "unmatched",
      );
    expect(
      matchIssue(
        { gcdSeriesId: 167, date: "1943-05" },
        { ...serial, completeness: null },
      ).status,
    ).toBe("unmatched");
  });
  it("does not extend negative coverage to a serial's later printed issues", () => {
    const extended = { ...serial, completeness: "active/end", last: "1955-12" };
    expect(
      matchIssue({ gcdSeriesId: 167, date: "1948-05" }, extended).status,
    ).toBe("not-renewed");
    for (const date of ["1950-01", "1952-05", "1955-12"])
      expect(matchIssue({ gcdSeriesId: 167, date }, extended)).toEqual({
        status: "unmatched",
        method: "outside-inventory-coverage",
      });
  });
  it("never title-matches unlinked series or matches unreadable designation fields", () => {
    expect(
      matchIssue({ gcdSeriesId: null, date: "1941-05" }, serial).status,
    ).toBe("unmatched");
    expect(
      matchIssue(
        { gcdSeriesId: 167, date: "1941-05", volume: "3", number: "3" },
        {
          ...serial,
          renewed: [{ date: "1941-05", volume: null, number: "3" }],
        },
      ).status,
    ).toBe("unmatched");
  });
});
it("imports with field provenance, replays cleanly, and feeds issue-renewed for the May1941 debut", () => {
  const db = createFixtureDb();
  try {
    db.exec(
      `INSERT INTO series(id,gcd_id,name) VALUES(20,167,'Exciting Comics'); INSERT INTO issues(id,series_id,number,cover_date,year,country) VALUES(30,20,'9','1941-05',1941,'US');`,
    );
    importIndex(
      db,
      [
        { slug: "excitingcomics", title: "Exciting Comics" },
        { slug: "unfetched", title: "Listed but not fetched" },
      ],
      snapshot,
    );
    importSerial(db, serial, snapshot);
    expect(serialEvidence(db, 30)?.issues).toBe("issue-renewed");
    expect(
      db
        .prepare(
          "SELECT COUNT(*) n FROM provenance WHERE entity='serial_renewed_issues'",
        )
        .get()?.n,
    ).toBe(serial.renewed.length * 4);
    importSerial(db, serial, snapshot);
    expect(
      db.prepare("SELECT COUNT(*) n FROM serial_issue_matches").get()?.n,
    ).toBe(1);
    expect(
      db
        .prepare(
          "SELECT first_renewed_issue FROM serial_inventory WHERE slug='unfetched'",
        )
        .get()?.first_renewed_issue,
    ).toBeNull();
  } finally {
    db.close();
  }
});
