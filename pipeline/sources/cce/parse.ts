import { parsePrintedDate } from "../renewals/parsers.ts";
import type { Line } from "./ocr.ts";
export interface CceEntry {
  title: string | null;
  claimant: string | null;
  issueDesignation: string | null;
  originalDate: string | null;
  originalRegistration: string | null;
  renewalDate: string | null;
  renewalRegistration: string | null;
  rawText: string;
  entryRef: string;
  headingRef: string | null;
  confidence: number;
  normalizations: string[];
  reasons: string[];
  category: "periodical" | "contribution";
}
export interface Context {
  title: string | null;
  claimant: string | null;
  volume: string | null;
  header: string;
  headingRef: string | null;
  headerConfidence: number;
  claiming: boolean;
}
export const emptyContext = (): Context => ({
  title: null,
  claimant: null,
  volume: null,
  header: "",
  headingRef: null,
  headerConfidence: 0,
  claiming: false,
});
export function normalizeNumber(
  raw: string,
  prefix: "R" | "B",
): { value: string | null; changes: string[] } {
  const match =
    prefix === "R"
      ? /^R\s*([0-9OIlSU]+)[.,;]?$/i.exec(raw.trim())
      : /^(BF|B)\s*-?([0-9OIlSU]+)[.,;]?$/i.exec(raw.trim());
  if (!match) return { value: null, changes: [] };
  const p = prefix === "R" ? "R" : match[1]!.toUpperCase(),
    digits = prefix === "R" ? match[1]! : match[2]!;
  const normalized = digits.replace(
    /[OIlSU]/g,
    (c) => ({ O: "0", I: "1", l: "1", S: "5", U: "4" })[c] ?? c,
  );
  const valid =
    p === "R"
      ? /^\d{6}$/.test(normalized)
      : p === "BF"
        ? /^\d{1,6}$/.test(normalized)
        : /^\d{5,6}$/.test(normalized);
  return {
    value: valid ? p + normalized : null,
    changes: digits === normalized ? [] : [`${raw} -> ${p + normalized}`],
  };
}
const mean = (numbers: number[]) =>
  numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : 0;
/** Context carries across columns/pages; unknown text is returned for review. */
export function parseColumn(
  lines: readonly Line[],
  ref: string,
  context: Context,
  threshold = 80,
  renewalYear?: number,
): {
  entries: CceEntry[];
  unparsed: { entryRef: string; rawText: string; reason: string }[];
  context: Context;
} {
  const entries: CceEntry[] = [],
    unparsed: { entryRef: string; rawText: string; reason: string }[] = [];
  let pending: Line[] = [];
  const c = { ...context };
  const flushUnknown = () => {
    if (pending.length) {
      unparsed.push({
        entryRef: ref,
        rawText: pending.map((l) => l.text).join("\n"),
        reason: "Unterminated or unreadable renewal entry",
      });
      pending = [];
    }
  };
  for (const line of lines) {
    const t = line.text.trim();
    if (!t) continue;
    if (
      /^(?:RENEWAL REGISTRATIONS|PERIODICALS|Jan\.?\s*[-—]|196\d$|[A-Z]$|These entries alone|Contact the U\.S\.)/i.test(
        t,
      )
    )
      continue;
    const copyright = t.search(/[©@]|\(C\)/);
    const prefix = (copyright >= 0 ? t.slice(0, copyright) : t)
      .replace(/\s*-?Con\.?\s*$/i, "")
      .trim();
    const alpha = prefix.replace(/[^a-z]/gi, "");
    const heading =
      alpha.length >= 3 &&
      alpha === alpha.toUpperCase() &&
      /[a-z]/i.test(prefix) &&
      !/^(?:R|B|BF)\s*[\dOIlSU]+\W*$/.test(prefix) &&
      !/^v\./i.test(prefix);
    // A wrapped claimant or a misread role code must never swallow the
    // following registration rows. Role codes are not interpreted as names.
    const entryLine =
      /^(?:v[.,]?\s*\d|no\.?\s*$|[0-9OIlSU]+[,.;])|\b[RB]\s*[0-9OIlSU]{4}/i.test(
        t,
      );
    const role = /\(([A-Z]{2,4})\)/i.exec(t);
    if (c.claiming && copyright < 0 && !entryLine && (role || !heading)) {
      c.header += "\n" + t;
      c.headerConfidence = Math.min(
        c.headerConfidence,
        mean(line.words.map((w) => w.confidence)),
      );
      c.claimant = (
        (c.claimant ?? "") +
        " " +
        t.replace(/\s*\([A-Z]{2,4}\).*$/i, "")
      ).trim();
      c.claiming = !role;
      continue;
    }
    if (c.claiming && entryLine) c.claiming = false;
    if (heading) {
      flushUnknown();
      if (c.claiming)
        unparsed.push({
          entryRef: c.headingRef ?? ref,
          rawText: c.header,
          reason: "Unterminated claimant heading",
        });
      const continuing = /Con\.?\s*$/i.test(
        copyright >= 0 ? t.slice(0, copyright) : t,
      );
      if (
        continuing &&
        prefix.replace(/\W/g, "") === c.title?.replace(/\W/g, "")
      )
        continue;
      const append =
        c.claiming === false &&
        c.title !== null &&
        c.claimant === null &&
        c.header.length > 0;
      c.title = (append ? c.title + " " : "") + prefix.replace(/[.;]$/, "");
      c.volume = null;
      c.claimant = null;
      c.header = append ? c.header + "\n" + t : t;
      c.headingRef = ref;
      c.headerConfidence = Math.min(
        append ? c.headerConfidence : 100,
        mean(line.words.map((w) => w.confidence)),
      );
      const tail =
        copyright >= 0
          ? t.slice(copyright).replace(/^(?:[©@]|\(C\))\s*/, "")
          : "";
      c.claimant = tail
        ? tail.replace(/\s*\((?:PCW|PWH|PPW|EWH)\).*$/, "").trim() || null
        : null;
      c.claiming = copyright >= 0 && !/\((?:PCW|PWH|PPW|EWH)\)/.test(t);
      continue;
    }
    if (!c.claimant && /^[©@]/.test(t)) {
      c.claimant = t
        .replace(/^[©@]\s*/, "")
        .replace(/\s*\(\w+\).*$/, "")
        .trim();
      c.header += "\n" + t;
      c.headerConfidence = Math.min(
        c.headerConfidence,
        mean(line.words.map((w) => w.confidence)),
      );
      c.claiming = !/\(\w+\)/.test(t);
      continue;
    }
    const volume = /^v\.?\s*(\d+)\s*[,.;]?\s*no\.?\s*$/i.exec(t);
    if (volume) {
      c.volume = volume[1]!;
      c.headerConfidence = Math.min(
        c.headerConfidence,
        mean(line.words.map((w) => w.confidence)),
      );
      continue;
    }
    if (/^(?:no\.?|\(\w{2,4}\))\s*$/i.test(t)) continue;
    pending.push(line);
    if (!/\bR\s*[\dOIlSUQ?]{3,}/i.test(t)) continue;
    const raw = pending.map((l) => l.text).join("\n"),
      compact = raw.replace(/\s+/g, " "),
      reasons: string[] = [];
    const normalizations: string[] = [];
    const rToken = /\bR\s*[\dOIlSUQ?]+/.exec(compact)?.[0];
    const bToken = /\bBF?\s*-?\s*[\dOIlSUQ?]+/.exec(compact)?.[0];
    const r = normalizeNumber(rToken ?? "", "R"),
      b = normalizeNumber(bToken ?? "", "B");
    normalizations.push(...r.changes, ...b.changes);
    const dated = compact.split(/[©@]/);
    const originalPart = dated[1]?.split(";")[0] ?? "";
    const originalDate = parsePrintedDate(originalPart);
    const beforeR = compact.slice(
      0,
      rToken ? compact.lastIndexOf(rToken) : compact.length,
    );
    const printedDates = [
      ...beforeR.matchAll(
        /\b\d{1,2}(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s*\d{2,4}\b/gi,
      ),
    ];
    const renewalCandidates = printedDates
      .map((m) => parsePrintedDate(m[0]))
      .filter(
        (d): d is string =>
          !!d &&
          (renewalYear === undefined ||
            d.startsWith(String(renewalYear) + "-")),
      );
    const renewalDate =
      renewalCandidates.length &&
      (renewalYear !== undefined || printedDates.length > 1)
        ? renewalCandidates.at(-1)!
        : null;
    const designation = /^\s*(\d+),\s*([^©@;]+?)(?=\s*[©@]|$)/.exec(compact);
    if (designation) {
      const before = designation[2]!;
      designation[2] = before.replace(
        /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)([0-9OIlSU]{2,4})/g,
        (_, m: string, n: string) =>
          m +
          n.replace(
            /[OIlSU]/g,
            (c: string) => ({ O: "0", I: "1", l: "1", S: "5", U: "4" })[c] ?? c,
          ),
      );
      if (before !== designation[2])
        normalizations.push(before + " -> " + designation[2]);
    }
    const issueDesignation = designation
      ? `${c.volume ? "v." + c.volume + ", " : ""}no. ${designation[1]}, ${designation[2]!.replace(/[. ]+$/, "")}`
      : null;
    const critical = pending
      .flatMap((l) => l.words)
      .filter((w) => /[RB][\dOIlSUQ?]{3}/.test(w.text))
      .map((w) => w.confidence);
    const confidence = Math.min(
      c.headerConfidence,
      mean(pending.flatMap((l) => l.words).map((w) => w.confidence)),
      critical.length ? Math.min(...critical) : 0,
    );
    if (!c.title) reasons.push("Missing title heading");
    if (!c.claimant) reasons.push("Missing claimant");
    if (!issueDesignation) reasons.push("Unreadable issue designation");
    if (!r.value) reasons.push("Unreadable renewal number");
    if (!b.value) reasons.push("Unreadable original registration number");
    if (!originalDate) reasons.push("Unreadable original date");
    if (!renewalDate) reasons.push("Unreadable renewal date");
    if (confidence < threshold) reasons.push("Low OCR confidence");
    entries.push({
      title: c.title,
      claimant: c.claimant,
      issueDesignation,
      originalDate,
      originalRegistration: b.value,
      renewalDate,
      renewalRegistration: r.value,
      rawText: c.header + "\n" + raw,
      entryRef: ref + ":entry" + (entries.length + 1),
      headingRef: c.headingRef,
      confidence,
      normalizations,
      reasons,
      category: "periodical",
    });
    pending = [];
  }
  flushUnknown();
  return { entries, unparsed, context: c };
}
