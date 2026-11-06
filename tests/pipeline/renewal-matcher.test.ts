import { describe, expect, it } from "vitest";
import {
  matchRenewal,
  normalizeIssue,
  normalizeTitle,
} from "../../pipeline/sources/renewals/matcher.ts";
import type { MatchIssue } from "../../pipeline/sources/renewals/matcher.ts";
import type { RenewalRecord } from "../../pipeline/sources/renewals/types.ts";
import { DEFAULT_THRESHOLDS } from "../../pipeline/screen/index.ts";
const issue: MatchIssue = {
  series: "The Fixture & Friends",
  publisher: "Fixture Press",
  number: "09",
  year: 1931,
  coverDate: "1931-02",
  storyTitles: ["The beginning"],
};
const record: RenewalRecord = {
  entryRef: "synthetic R12345",
  renewalYear: 1959,
  category: "periodical",
  title: "Fixture and Friends",
  originalDate: "1931-01-15",
  claimant: null,
  rawText: "Fixture and Friends. © 15Jan31; R12345.",
};
describe("renewal matcher", () => {
  it("normalizes punctuation/articles and issue variants without merging distinct titles", () => {
    expect(normalizeTitle("The Fixture & Friends")).toBe("fixture and friends");
    expect(normalizeIssue("No. 009")).toBe("9");
    expect(matchRenewal(issue, record, "cce-fixture")).toMatchObject({
      disposition: "match",
      score: 0.9,
      thresholds: DEFAULT_THRESHOLDS,
    });
  });
  it("rejects false friends and known issue/publisher/year conflicts", () => {
    expect(
      matchRenewal(
        { ...issue, series: "Action Comics" },
        { ...record, title: "Exciting Comics" },
        "cce-fixture",
      ).disposition,
    ).toBe("noise");
    expect(
      matchRenewal(issue, { ...record, issueNumber: "8" }, "cce-fixture").score,
    ).toBe(0);
    expect(
      matchRenewal(
        issue,
        { ...record, publisher: "Different Press" },
        "cce-fixture",
      ).score,
    ).toBe(0);
    expect(
      matchRenewal(issue, { ...record, originalDate: "1932" }, "cce-fixture")
        .score,
    ).toBe(0);
  });
  it("retains title typos and unknown dates as candidates, rejects the wrong renewal window", () => {
    expect(
      matchRenewal(
        issue,
        { ...record, title: "Fixture and Frendz" },
        "cce-fixture",
      ).disposition,
    ).toBe("candidate");
    expect(
      matchRenewal(issue, { ...record, originalDate: null }, "cce-fixture")
        .disposition,
    ).toBe("candidate");
    expect(
      matchRenewal(issue, { ...record, renewalYear: 1960 }, "cce-fixture")
        .score,
    ).toBe(0);
  });
  it("Penn summaries never become registration matches, and the first-renewal month must agree", () => {
    expect(
      matchRenewal(
        issue,
        { ...record, originalDate: "1931-02" },
        "penn-firstperiod",
      ).disposition,
    ).toBe("candidate");
    expect(matchRenewal(issue, record, "penn-firstperiod").score).toBe(0);
  });
  it("a common story title cannot override a conflicting periodical container", () => {
    expect(
      matchRenewal(
        issue,
        {
          ...record,
          category: "contribution",
          title: "The beginning",
          rawText:
            "The beginning. (In Different Magazine, February 1931) © 15Jan31; R12345.",
        },
        "cce-fixture",
      ).score,
    ).toBe(0);
    expect(
      matchRenewal(
        issue,
        {
          ...record,
          category: "contribution",
          title: "The beginning",
          rawText:
            "The beginning. (In Fixture and Friends, February 1931) © 15Jan31; R12345.",
        },
        "cce-fixture",
      ).disposition,
    ).toBe("match");
  });
});
