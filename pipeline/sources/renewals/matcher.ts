import { DEFAULT_THRESHOLDS } from "../../screen/index.ts";
import type { Thresholds } from "../../screen/index.ts";
import { parsePrintedDate } from "./parsers.ts";
import type { RenewalRecord } from "./types.ts";

export function normalizeTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/^(?:the|an|a)\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}
export function normalizeIssue(value: string | null): string | null {
  if (!value) return null;
  const normalized = value
    .toLowerCase()
    .replace(/^(?:number|no\.?|#)\s*/, "")
    .trim();
  return /^\d+$/.test(normalized) ? String(Number(normalized)) : normalized;
}
function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++)
      current[j] = Math.min(
        current[j - 1]! + 1,
        previous[j]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous.splice(0, previous.length, ...current);
  }
  return 1 - previous[b.length]! / Math.max(a.length, b.length, 1);
}
const generic = new Set([
  "comics",
  "comic",
  "stories",
  "story",
  "magazine",
  "annual",
  "quarterly",
  "monthly",
  "and",
]);
function titleScore(a: string, b: string): number {
  const left = normalizeTitle(a),
    right = normalizeTitle(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const significantLeft = left.split(" ").filter((w) => !generic.has(w));
  const significantRight = right.split(" ").filter((w) => !generic.has(w));
  // A shared generic word (e.g. Comics) is not title evidence.
  if (
    !significantLeft.some((l) =>
      significantRight.some((r) => similarity(l, r) >= 0.8),
    )
  )
    return 0;
  return similarity(left, right);
}
export interface MatchIssue {
  series: string;
  publisher: string | null;
  number: string | null;
  year: number | null;
  coverDate: string | null;
  storyTitles: readonly string[];
}
export interface MatchResult {
  score: number;
  disposition: "match" | "candidate" | "noise";
  reasons: string[];
  thresholds: Thresholds;
}
/** Match, candidate and noise share the rules engine's thresholds; no tier is written here. */
export function matchRenewal(
  issue: MatchIssue,
  renewal: RenewalRecord & {
    publisher?: string | null;
    issueNumber?: string | null;
  },
  sourceId: string,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): MatchResult {
  const reasons: string[] = [];
  const finish = (score: number): MatchResult => ({
    score: Math.max(0, Math.min(1, score)),
    disposition:
      score >= thresholds.match
        ? "match"
        : score >= thresholds.noise
          ? "candidate"
          : "noise",
    reasons,
    thresholds,
  });
  if (issue.year === null) {
    reasons.push(
      "Issue publication year unknown; cannot establish renewal window.",
    );
    return finish(0);
  }
  if (![issue.year + 27, issue.year + 28].includes(renewal.renewalYear)) {
    reasons.push("Renewal year outside the issue's two-year window.");
    return finish(0);
  }
  const container =
    /\(In\s+(.+?)(?:,\s|\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z.]*\s)/i.exec(
      renewal.rawText,
    )?.[1];
  const directStory =
    renewal.category === "contribution"
      ? Math.max(
          0,
          ...issue.storyTitles.map((t) => titleScore(t, renewal.title)),
        )
      : 0;
  const serial = titleScore(issue.series, container ?? renewal.title);
  if (renewal.category === "contribution" && container && serial < 0.65) {
    reasons.push(
      "Contribution container conflicts, even if the story title is shared.",
    );
    return finish(0);
  }
  const title = Math.max(serial, directStory);
  if (title < 0.65) {
    reasons.push("Distinctive title words do not agree.");
    return finish(0);
  }
  reasons.push(
    directStory > serial
      ? "Story title agrees with a first-appearance issue story."
      : "Series/container title agrees.",
  );
  const originalYear = renewal.originalDate
    ? Number(renewal.originalDate.slice(0, 4))
    : null;
  const inDate = container
    ? parsePrintedDate(/\(In\s+(.+?)\)/i.exec(renewal.rawText)?.[1] ?? "")
    : null;
  const printedYear = inDate ? Number(inDate.slice(0, 4)) : originalYear;
  if (printedYear !== null && printedYear !== issue.year) {
    reasons.push("Printed original/container year conflicts with issue year.");
    return finish(0);
  }
  const recordNumber =
    renewal.issueNumber ??
    /\bno\.?\s*(\d+)\b/i.exec(renewal.rawText)?.[1] ??
    null;
  if (
    recordNumber &&
    issue.number &&
    normalizeIssue(recordNumber) !== normalizeIssue(issue.number)
  ) {
    reasons.push("Explicit issue numbers conflict.");
    return finish(0);
  }
  if (
    renewal.publisher &&
    issue.publisher &&
    normalizeTitle(renewal.publisher) !== normalizeTitle(issue.publisher)
  ) {
    reasons.push(
      "Explicit publisher fields conflict; claimant names are not treated as publisher identities.",
    );
    return finish(0);
  }
  const dateForMonth =
    sourceId === "penn-firstperiod" ? renewal.originalDate : inDate;
  if (
    dateForMonth &&
    dateForMonth.length >= 7 &&
    issue.coverDate &&
    /^\d{4}-\d{2}/.test(issue.coverDate) &&
    dateForMonth.slice(0, 7) !== issue.coverDate.slice(0, 7)
  ) {
    reasons.push("Printed issue/container month conflicts with cover date.");
    return finish(0);
  }
  let score =
    title * 0.75 +
    (printedYear === issue.year ? 0.15 : 0) +
    (recordNumber && issue.number ? 0.05 : 0) +
    (renewal.publisher && issue.publisher ? 0.05 : 0);
  if (printedYear === null) {
    score = Math.min(score, 0.79);
    reasons.push(
      "Original publication date unknown; retain as candidate only.",
    );
  } else reasons.push("Printed original/container year agrees with the issue.");
  if (
    renewal.category === "contribution" &&
    !container &&
    sourceId !== "penn-firstperiod"
  ) {
    score = Math.min(score, thresholds.match - 0.01);
    reasons.push("Contribution container unknown; registration needs review.");
  }
  if (sourceId === "penn-firstperiod") {
    score = Math.min(score, thresholds.match - 0.01);
    reasons.push(
      "Penn lists only the earliest renewal; retain a lead, not a registration-level match.",
    );
  }
  return finish(score);
}
