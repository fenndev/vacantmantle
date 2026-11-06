import { SERIAL_INVENTORY_TO } from "../../screen/index.ts";
import { plainText } from "../renewals/parsers.ts";
export interface IssueDesignation {
  date: string;
  volume: string | null;
  number: string | null;
}
export interface Serial {
  slug: string;
  title: string;
  gcdSeriesId: number | null;
  firstRenewedIssue: string | null;
  firstRenewedContribution: string | null;
  completeness: string | null;
  first: string | null;
  last: string | null;
  renewed: IssueDesignation[];
}
export interface Review {
  slug: string;
  field: string;
  reason: string;
  raw: unknown;
}
const date = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(v) ? v : null;
const object = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;
export function parseSerial(
  slug: string,
  raw: unknown,
): { serial: Serial | null; review: Review[] } {
  const review: Review[] = [];
  const queue = (field: string, reason: string, value: unknown) =>
    review.push({ slug, field, reason, raw: value ?? null });
  const src = object(raw);
  if (!src || !text(src.title)) {
    queue("title", "Missing/unreadable serial title", raw);
    return { serial: null, review };
  }
  function designation(v: unknown, field: string): IssueDesignation | null {
    const row = object(v),
      d = date(row?.["issue-date"]);
    if (!row || !d) {
      queue(field, "Unreadable issue date", v);
      return null;
    }
    for (const key of ["volume", "number"])
      if (row[key] !== undefined && !text(row[key]))
        queue(
          field + "." + key,
          "Unrecognized designation; do not infer",
          row[key],
        );
    return { date: d, volume: text(row.volume), number: text(row.number) };
  }
  function first(v: unknown, field: string): string | null {
    if (v === "none") return "none";
    if (v === undefined) return null;
    if (typeof v === "string" && date(v)) return v;
    return designation(v, field)?.date ?? null;
  }
  const ids = new Set<number>();
  if (Array.isArray(src.contents))
    for (const item of src.contents) {
      const url = object(item)?.url;
      if (typeof url === "string") {
        const m = /^https:\/\/www\.comics\.org\/series\/(\d+)\/$/.exec(url);
        if (m) ids.add(Number(m[1]));
      }
    }
  if (ids.size > 1)
    queue(
      "contents",
      "Multiple GCD series IDs; no identity selected",
      src.contents,
    );
  const renewed: IssueDesignation[] = [];
  if (
    src["renewed-issues"] !== undefined &&
    !Array.isArray(src["renewed-issues"])
  )
    queue("renewed-issues", "Expected array", src["renewed-issues"]);
  if (Array.isArray(src["renewed-issues"]))
    src["renewed-issues"].forEach((v, i) => {
      const d = designation(v, `renewed-issues[${i}]`);
      if (d) renewed.push(d);
    });
  let firstIssue = first(src["first-renewed-issue"], "first-renewed-issue");
  if (
    firstIssue === "none" &&
    Array.isArray(src["renewed-issues"]) &&
    src["renewed-issues"].length
  ) {
    queue(
      "first-renewed-issue",
      "Conflicts with renewed issue list",
      src["first-renewed-issue"],
    );
    firstIssue = null;
  }
  const completeness = text(src["renewed-issue-completeness"]);
  if (completeness && completeness !== "active/end")
    queue(
      "renewed-issue-completeness",
      "Unrecognized completeness scope; positive matches only",
      completeness,
    );
  return {
    serial: {
      slug,
      title: text(src.title)!,
      gcdSeriesId: ids.size === 1 ? [...ids][0]! : null,
      firstRenewedIssue: firstIssue,
      firstRenewedContribution: first(
        src["first-renewed-contribution"],
        "first-renewed-contribution",
      ),
      completeness:
        !Array.isArray(src["renewed-issues"]) ||
        review.some((r) => r.field.startsWith("renewed-issues"))
          ? null
          : completeness,
      first: src["first-issue"]
        ? (designation(src["first-issue"], "first-issue")?.date ?? null)
        : null,
      last: src["last-issue"]
        ? (designation(src["last-issue"], "last-issue")?.date ?? null)
        : null,
      renewed,
    },
    review,
  };
}
/** Full index titles establish presence even when only selected cinfo JSON is fetched. */
export function parseIndex(html: string): { slug: string; title: string }[] {
  const rows = new Map<string, { slug: string; title: string }>();
  for (const m of html.matchAll(
    /<a\b[^>]*href=["']https:\/\/onlinebooks\.library\.upenn\.edu\/webbin\/cinfo\/([a-z0-9_-]+)["'][^>]*>\s*<cite[^>]*>([\s\S]*?)<\/cite>/gi,
  )) {
    const title = plainText(m[2]!);
    if (title) rows.set(m[1]!, { slug: m[1]!, title });
  }
  if (rows.size === 0)
    throw new Error("No Penn index records recognized; stopped");
  return [...rows.values()];
}
export interface MatchInput {
  gcdSeriesId: number | null;
  date: string | null;
  volume?: string | null;
  number?: string | null;
}
export function matchIssue(
  issue: MatchInput,
  serial: Serial,
): { status: "renewed" | "not-renewed" | "unmatched"; method: string } {
  const unmatched = (method: string) => ({
    status: "unmatched" as const,
    method,
  });
  if (issue.gcdSeriesId === null || serial.gcdSeriesId !== issue.gcdSeriesId)
    return unmatched("unlinked-series");
  if (!issue.date || !/^\d{4}-\d{2}$/.test(issue.date) || !date(issue.date))
    return unmatched("missing-or-imprecise-cover-date");
  const sameDate = serial.renewed.filter((r) => r.date === issue.date);
  const comparable = !!issue.volume && !!issue.number;
  const candidates = sameDate.filter(
    (r) =>
      !comparable ||
      !r.volume ||
      !r.number ||
      (r.volume === issue.volume && r.number === issue.number),
  );
  if (candidates.length === 1) {
    if (comparable && (!candidates[0]!.volume || !candidates[0]!.number))
      return unmatched("missing-volume-number");
    return { status: "renewed", method: comparable ? "date+vol/no" : "date" };
  }
  if (candidates.length > 1)
    return unmatched("ambiguous-date-missing-volume-number");
  if (sameDate.length) return unmatched("designation-conflict");
  if (issue.date > `${SERIAL_INVENTORY_TO}-12`)
    return unmatched("outside-inventory-coverage");
  // active/end means all active issue renewals (checked against Penn HTML).
  // Restrict negative findings to the renewal-era months within printed bounds.
  if (
    serial.completeness === "active/end" &&
    serial.first &&
    serial.last &&
    /^\d{4}-\d{2}$/.test(serial.first) &&
    /^\d{4}-\d{2}$/.test(serial.last) &&
    issue.date >= serial.first &&
    issue.date <= serial.last &&
    issue.date >= "1931-01" &&
    issue.date <= `${SERIAL_INVENTORY_TO}-12`
  )
    return {
      status: "not-renewed",
      method: "date; active/end within first/last issue and renewal era",
    };
  return unmatched("incomplete-or-outside-inventory-scope");
}
