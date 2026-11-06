import { describe, expect, it } from "vitest";
import {
  parseCceText,
  parseCopyrightExport,
  parsePennFirstPeriod,
  parsePrintedDate,
} from "../../pipeline/sources/renewals/parsers.ts";

// Small public-record excerpts; no assertion that this fixture is complete coverage.
const penn = `<li><a href="https://onlinebooks.library.upenn.edu/webbin/cinfo/excitingcomics"><cite>Exciting Comics</cite></a>: issues actively renewed from April 1940 (v. 1 no. 1); see 1967; no contribution renewals found in CCE
<li><cite>Example with unknown renewal year</cite>: issues renewed from January 1951; see CPRS
<li><cite>Example absent</cite>: no issue renewals found in CCE; no contribution renewals found in CCE`;
const cce = `<pb id='002.png' n='1958_h1/A/0713' />
ADAMS, SAMUEL HOPKINS.

  The fairy princess. (In Illustrated
    love, Feb. 1931) © 15Jan31;
    B104999. Samuel Hopkins Adams
    (A); 28Feb58; R210195.

A.L.R. CUMULATIVE INDEX; digest for
  the years 1929-1930. Vol. 58-69.
  © 2Feb31; A34165.
  Lawyers Co-operative Pub. Co.;
  28Apr58; R214012.
`;
describe("renewal source parsers", () => {
  it("Penn retains one earliest positive entry, not every later issue or a negative finding", () => {
    const r = parsePennFirstPeriod(penn);
    expect(r.records).toHaveLength(1);
    expect(r.rejected).toHaveLength(2);
    expect(r.records[0]).toMatchObject({
      title: "Exciting Comics",
      renewalYear: 1967,
      category: "periodical",
      originalDate: "1940-04",
      claimant: null,
    });
    expect(r.records[0]?.rawText).toContain("v. 1 no. 1");
  });
  it("DP/CCE keeps the page and registration, while excluding books from contribution rows", () => {
    const r = parseCceText(cce, {
      title: "CCE 1958 Jan–June Part 1",
      renewalYear: 1958,
      section: "books-contributions",
    });
    expect(r.records).toHaveLength(1);
    expect(r.rejected).toHaveLength(1);
    expect(r.records[0]).toMatchObject({
      title: "The fairy princess",
      renewalYear: 1958,
      category: "contribution",
      claimant: "Samuel Hopkins Adams (A)",
      originalDate: "1931-01-15",
    });
    expect(r.records[0]?.entryRef).toContain("1958_h1/A/0713; R210195");
    expect(r.records[0]?.rawText).toContain("Illustrated\n    love");
  });
  it("parses identified periodical sections, quarantines a conflicting renewal date", () => {
    const text = `<pb n='fixture/177' />\nFixture Adventures.\n© 1Jan31; B12345. Fixture Press (PCW); 2Feb58; R234567.\n\nWrong year. © 1Jan31; B12346. 2Feb59; R234568.\n`;
    const r = parseCceText(text, {
      title: "Synthetic periodical section",
      renewalYear: 1958,
      section: "periodicals",
    });
    expect(r.records).toHaveLength(1);
    expect(r.records[0]?.category).toBe("periodical");
    expect(r.rejected).toHaveLength(1);
  });
  it("preserves only printed dates, never derives +28 or invents unknown months", () => {
    expect(parsePrintedDate("15Jan31")).toBe("1931-01-15");
    expect(parsePrintedDate("Fall 1940 (v.1 no.1)")).toBe("1940");
    expect(parsePrintedDate("See CPRS")).toBeNull();
    expect(parsePrintedDate("31Feb31")).toBeNull();
    expect(parsePrintedDate("99Jan31")).toBeNull();
    expect(parsePrintedDate("February 31, 1931")).toBeNull();
  });
  it("accepts explicitly mapped permitted exports, rejecting originals and unspecified categories", () => {
    const fields = {
      entryRef: "ref",
      title: "name",
      registrationType: "type",
      renewalDate: "date",
      originalDate: "original",
      claimant: "owner",
      category: "kind",
    };
    const rows = [
      {
        ref: "RE-fixture",
        name: "Fixture Adventures",
        type: "Renewal",
        date: "1980-02-01",
        original: "1952",
        owner: "Fixture Press",
        kind: "periodical",
      },
      {
        ref: "TX-fixture",
        name: "Other",
        type: "Original",
        date: "1980-02-01",
        kind: "periodical",
      },
    ];
    const r = parseCopyrightExport(rows, fields);
    expect(r.records).toHaveLength(1);
    expect(r.rejected).toHaveLength(1);
    expect(r.records[0]?.rawText).toContain("RE-fixture");
  });
});
