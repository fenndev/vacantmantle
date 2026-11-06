/**
 * Rights screening rules engine. Implements docs/VERIFICATION_STANDARD.md.
 *
 * Pure: no I/O, no clock. The caller passes the screening year so results are
 * reproducible and the rolling cutoff can be tested. Changing behaviour means
 * changing this file, its tests and the standard together (AGENTS.md rule 2).
 */

export const STANDARD_VERSION = "2026-11-06";

/** Last year whose US works have passed the maximum 95-year term. */
export const TERM_YEARS = 96;
/** Earliest and latest publication years governed by the renewal rule. */
export const RENEWAL_ERA = { from: 1931, to: 1963 } as const;

export type Tier =
  "verified" | "probably" | "maybe" | "complicated" | "not-public";

/** Listed tiers in the order shown to readers (most to least certain). */
export const LISTED_TIERS = [
  "verified",
  "probably",
  "maybe",
  "complicated",
] as const;

export const TIER_LABELS: Record<Tier, string> = {
  verified: "Verified Public",
  probably: "Probably Public",
  maybe: "Maybe Public",
  complicated: "It's Complicated",
  "not-public": "Not public",
};

/** Most cautious first: the first tier that any matched rule yields wins. */
const PRECEDENCE: readonly Tier[] = [
  "not-public",
  "complicated",
  "maybe",
  "probably",
  "verified",
];

export type SignalKind =
  | "name-collision"
  | "active-revival"
  | "later-defining-traits"
  | "non-comic-origin"
  | "conflicting-records";

export type IssueKind =
  "periodical" | "annual" | "reprint" | "giveaway" | "one-shot" | "other";

export interface ScreenInput {
  firstAppearance: {
    /** ISO country of the first-appearance publication; null if unknown. */
    country: string | null;
    /** Publication year claimed by each source (one entry per source). */
    years: readonly number[];
    kind: IssueKind;
  };
  renewal: {
    /** Coverage of both renewal years and both categories for this work's window. */
    coverage: "complete" | "partial" | "missing";
    /** Highest-scoring renewal candidate for the work (0..1), or null if none. */
    bestScore: number | null;
  };
  signals: readonly { kind: SignalKind; detail: string }[];
}

export interface Thresholds {
  /** Score at or above which a renewal candidate counts as a match. */
  match: number;
  /** Score below which a candidate is treated as noise. */
  noise: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = { match: 0.85, noise: 0.5 };

export interface ScreenResult {
  tier: Tier;
  /** Every rule that fired, in evaluation order; the deciding rule is first. */
  ruleIds: string[];
  /** Plain-language explanations, parallel to ruleIds. */
  reasons: string[];
  cutoffYear: number;
  standardVersion: string;
}

export function cutoffYear(screeningYear: number): number {
  return screeningYear - TERM_YEARS;
}

/** Renewal filing years for a work first published in `year`. */
export function renewalWindow(year: number): [number, number] {
  return [year + 27, year + 28];
}

interface Hit {
  tier: Tier;
  ruleId: string;
  reason: string;
}

export function screen(
  input: ScreenInput,
  opts: { year: number; thresholds?: Thresholds },
): ScreenResult {
  const t = opts.thresholds ?? DEFAULT_THRESHOLDS;
  const cutoff = cutoffYear(opts.year);
  const { firstAppearance: fa, renewal, signals } = input;
  const years = [...new Set(fa.years)].sort((a, b) => a - b);
  const earliest = years[0];
  const latest = years[years.length - 1];
  const hits: Hit[] = [];
  const hit = (tier: Tier, ruleId: string, reason: string) =>
    hits.push({ tier, ruleId, reason });

  // --- Not public ---------------------------------------------------------
  const renewed = renewal.bestScore !== null && renewal.bestScore >= t.match;
  // A renewal only matters while the term could still be running.
  if (renewed && latest !== undefined && latest > cutoff)
    hit(
      "not-public",
      "not-public.renewal-found",
      "A renewal registration matching the first appearance was found.",
    );
  if (earliest !== undefined && earliest > RENEWAL_ERA.to)
    hit(
      "not-public",
      "not-public.out-of-scope",
      `First published in ${earliest}, after ${RENEWAL_ERA.to}; outside the automated rules.`,
    );

  // --- It's Complicated ---------------------------------------------------
  const signalRule: Record<SignalKind, [string, string]> = {
    "name-collision": [
      "complicated.name-collision",
      "A later character with the same name is owned by an active rights holder",
    ],
    "active-revival": [
      "complicated.active-revival",
      "Revived after 1963 by an active publisher; later versions and trademarks probably exist",
    ],
    "later-defining-traits": [
      "complicated.later-traits",
      "Well-known traits first appeared after the first appearance",
    ],
    "non-comic-origin": [
      "complicated.non-comic-origin",
      "Originated outside comic books, in a property with separate rights",
    ],
    "conflicting-records": [
      "complicated.conflicting-records",
      "Sources disagree on the first appearance or publisher",
    ],
  };
  for (const s of signals) {
    const [ruleId, text] = signalRule[s.kind];
    hit("complicated", ruleId, `${text}: ${s.detail}`);
  }
  if (fa.country !== null && fa.country !== "US")
    hit(
      "complicated",
      "complicated.foreign-origin",
      `First published outside the United States (${fa.country}).`,
    );
  if (fa.country === null)
    hit(
      "complicated",
      "complicated.conflicting-records",
      "The country of first publication is not established.",
    );
  if (earliest === undefined)
    hit(
      "complicated",
      "complicated.conflicting-records",
      "No source establishes a publication year for the first appearance.",
    );

  if (earliest !== undefined && latest !== undefined) {
    // --- Verified Public ----------------------------------------------------
    if (latest <= cutoff)
      hit(
        "verified",
        "verified.term-expired",
        `First published in ${latest === earliest ? earliest : `${earliest}–${latest}`}, on or before ${cutoff}: the maximum US copyright term has expired.`,
      );

    // Renewal era: at least one source year is after the cutoff and the work
    // starts on or before 1963.
    const inEra = latest > cutoff && earliest <= RENEWAL_ERA.to;
    if (inEra && !renewed) {
      const gaps: Hit[] = [];
      if (renewal.coverage !== "complete")
        gaps.push({
          tier: "maybe",
          ruleId: "maybe.coverage-gap",
          reason: `Renewal records for the renewal window are ${renewal.coverage}.`,
        });
      if (renewal.bestScore !== null && renewal.bestScore >= t.noise)
        gaps.push({
          tier: "maybe",
          ruleId: "maybe.near-match",
          reason:
            "A possible renewal record resembles this work but is below the match threshold.",
        });
      if (earliest !== latest)
        gaps.push({
          tier: "maybe",
          ruleId: "maybe.date-conflict",
          reason: `Sources disagree on the publication year (${earliest}–${latest}).`,
        });
      if (earliest <= cutoff)
        gaps.push({
          tier: "maybe",
          ruleId: "maybe.date-conflict",
          reason: `Some sources place publication on or before ${cutoff}, others after it.`,
        });
      if (latest > RENEWAL_ERA.to)
        gaps.push({
          tier: "maybe",
          ruleId: "maybe.date-conflict",
          reason: `Some sources place publication after ${RENEWAL_ERA.to}.`,
        });
      if (
        fa.kind === "reprint" ||
        fa.kind === "annual" ||
        fa.kind === "giveaway"
      )
        gaps.push({
          tier: "maybe",
          ruleId: "maybe.unusual-format",
          reason: `First appearance is in a ${fa.kind}, whose registration practice is unclear.`,
        });

      if (gaps.length > 0)
        for (const g of gaps) hit(g.tier, g.ruleId, g.reason);
      else {
        const [a, b] = renewalWindow(earliest);
        hit(
          "probably",
          "probably.no-renewal",
          `First published in ${earliest}; renewal records for ${a}–${b} are complete and show no renewal.`,
        );
      }
    }
  }

  // Deduplicate rule ids (e.g. two conflicting-records causes), keep first reason.
  const seen = new Set<string>();
  const unique = hits.filter((h) =>
    seen.has(h.ruleId + h.reason)
      ? false
      : (seen.add(h.ruleId + h.reason), true),
  );
  const tier =
    PRECEDENCE.find((p) => unique.some((h) => h.tier === p)) ?? "maybe";
  // Deciding rules first, then the rest, both in evaluation order.
  const ordered = [
    ...unique.filter((h) => h.tier === tier),
    ...unique.filter((h) => h.tier !== tier),
  ];
  if (ordered.length === 0)
    ordered.push({
      tier: "maybe",
      ruleId: "maybe.unclassified",
      reason: "The available data does not satisfy any rule.",
    });
  return {
    tier,
    ruleIds: ordered.map((h) => h.ruleId),
    reasons: ordered.map((h) => h.reason),
    cutoffYear: cutoff,
    standardVersion: STANDARD_VERSION,
  };
}
