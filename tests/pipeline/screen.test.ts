import { describe, expect, it } from "vitest";
import {
  cutoffYear,
  renewalWindow,
  screen,
  TIER_LABELS,
  type ScreenInput,
} from "../../pipeline/screen/index.ts";

const base = (
  patch: Partial<{
    years: number[];
    country: string | null;
    kind: ScreenInput["firstAppearance"]["kind"];
    coverage: ScreenInput["renewal"]["coverage"];
    bestScore: number | null;
    signals: ScreenInput["signals"];
  }> = {},
): ScreenInput => ({
  firstAppearance: {
    country: patch.country === undefined ? "US" : patch.country,
    years: patch.years ?? [1940],
    kind: patch.kind ?? "periodical",
  },
  renewal: {
    coverage: patch.coverage ?? "complete",
    bestScore: patch.bestScore ?? null,
  },
  signals: patch.signals ?? [],
});

const run = (patch: Parameters<typeof base>[0] = {}, year = 2026) =>
  screen(base(patch), { year });

describe("cutoff and windows", () => {
  it("rolls forward every year", () => {
    expect(cutoffYear(2026)).toBe(1930);
    expect(cutoffYear(2027)).toBe(1931);
    expect(cutoffYear(2034)).toBe(1938);
  });
  it("computes the 28th-year renewal window", () => {
    expect(renewalWindow(1940)).toEqual([1967, 1968]);
  });
  it("labels every tier", () => {
    expect(Object.keys(TIER_LABELS)).toHaveLength(5);
    expect(TIER_LABELS.complicated).toBe("It's Complicated");
  });
});

describe("Verified Public", () => {
  it("applies when every source year is on or before the cutoff", () => {
    const r = run({ years: [1929, 1930], coverage: "missing" });
    expect(r.tier).toBe("verified");
    expect(r.ruleIds[0]).toBe("verified.term-expired");
  });
  it("is not blocked by a renewal match once the term has expired", () => {
    expect(run({ years: [1930], bestScore: 0.99 }).tier).toBe("verified");
  });
  it("tracks the rolling cutoff: 1931 is verified in 2027, not in 2026", () => {
    expect(run({ years: [1931] }, 2026).tier).toBe("probably");
    expect(run({ years: [1931] }, 2027).tier).toBe("verified");
  });
});

describe("Probably Public", () => {
  it("needs complete coverage, a single year and no candidate", () => {
    const r = run({ years: [1940] });
    expect(r.tier).toBe("probably");
    expect(r.reasons[0]).toContain("1967–1968");
  });
  it("tolerates candidates below the noise floor", () => {
    expect(run({ bestScore: 0.3 }).tier).toBe("probably");
  });
});

describe("Maybe Public", () => {
  it.each([
    [{ coverage: "partial" as const }, "maybe.coverage-gap"],
    [{ coverage: "missing" as const }, "maybe.coverage-gap"],
    [{ bestScore: 0.6 }, "maybe.near-match"],
    [{ years: [1940, 1941] }, "maybe.date-conflict"],
    [{ years: [1930, 1931] }, "maybe.date-conflict"],
    [{ years: [1963, 1964] }, "maybe.date-conflict"],
    [{ kind: "annual" as const }, "maybe.unusual-format"],
    [{ kind: "giveaway" as const }, "maybe.unusual-format"],
  ])("%o → %s", (patch, rule) => {
    const r = run(patch);
    expect(r.tier).toBe("maybe");
    expect(r.ruleIds).toContain(rule);
  });
  it("lists every gap that applies", () => {
    expect(run({ coverage: "partial", bestScore: 0.6 }).ruleIds).toEqual([
      "maybe.coverage-gap",
      "maybe.near-match",
    ]);
  });
});

describe("It's Complicated", () => {
  it("flags a Daredevil-style name collision even when renewal data is clean", () => {
    const r = run({
      years: [1940],
      signals: [{ kind: "name-collision", detail: "Daredevil (Marvel, 1964)" }],
    });
    expect(r.tier).toBe("complicated");
    expect(r.ruleIds[0]).toBe("complicated.name-collision");
    expect(r.reasons[0]).toContain("Daredevil (Marvel, 1964)");
    // The underlying renewal finding is still reported, after the deciding rule.
    expect(r.ruleIds).toContain("probably.no-renewal");
  });
  it.each([
    ["active-revival", "complicated.active-revival"],
    ["later-defining-traits", "complicated.later-traits"],
    ["non-comic-origin", "complicated.non-comic-origin"],
    ["conflicting-records", "complicated.conflicting-records"],
  ] as const)("signal %s → %s", (kind, rule) => {
    expect(run({ signals: [{ kind, detail: "x" }] }).ruleIds[0]).toBe(rule);
  });
  it("flags foreign and unknown origin", () => {
    expect(run({ country: "JP" }).ruleIds[0]).toBe(
      "complicated.foreign-origin",
    );
    expect(run({ country: null }).tier).toBe("complicated");
  });
  it("outranks Verified for pre-cutoff works with a collision", () => {
    expect(
      run({ years: [1929], signals: [{ kind: "name-collision", detail: "x" }] })
        .tier,
    ).toBe("complicated");
  });
  it("treats a missing publication year as a records problem", () => {
    expect(run({ years: [] }).ruleIds).toContain(
      "complicated.conflicting-records",
    );
  });
});

describe("Not public", () => {
  it("is decided by a renewal match and outranks every other tier", () => {
    const r = run({
      years: [1940],
      bestScore: 0.9,
      signals: [{ kind: "name-collision", detail: "x" }],
    });
    expect(r.tier).toBe("not-public");
    expect(r.ruleIds[0]).toBe("not-public.renewal-found");
  });
  it("excludes first appearances after 1963", () => {
    expect(run({ years: [1964] }).ruleIds[0]).toBe("not-public.out-of-scope");
  });
  it("respects custom thresholds", () => {
    expect(
      screen(base({ bestScore: 0.8 }), {
        year: 2026,
        thresholds: { match: 0.75, noise: 0.5 },
      }).tier,
    ).toBe("not-public");
  });
});

describe("result shape", () => {
  it("keeps ruleIds and reasons parallel with the deciding rule first", () => {
    const r = run({
      coverage: "partial",
      signals: [{ kind: "active-revival", detail: "y" }],
    });
    expect(r.ruleIds).toHaveLength(r.reasons.length);
    expect(r.tier).toBe("complicated");
    expect(r.ruleIds).toEqual([
      "complicated.active-revival",
      "maybe.coverage-gap",
    ]);
    expect(r.cutoffYear).toBe(1930);
  });
});
