import { validRenewalYear } from "./types.ts";
import type { Category, ParseResult } from "./types.ts";

const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const compact = (s: string) => s.replace(/\s+/g, " ").trim();
function validIsoDate(date: string): boolean {
  const parsed = new Date(date + "T00:00:00Z");
  return (
    Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(date)
  );
}
export function plainText(html: string): string {
  return compact(
    html
      .replace(/<[^>]*>/g, " ")
      .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_, n: string) =>
        String.fromCodePoint(parseInt(n, 16)),
      )
      .replace(
        /&(?:amp|nbsp|quot|apos|lt|gt);/g,
        (e) =>
          ({
            "&amp;": "&",
            "&nbsp;": " ",
            "&quot;": '"',
            "&apos;": "'",
            "&lt;": "<",
            "&gt;": ">",
          })[e] ?? e,
      ),
  );
}
/** Returns only a printed date; never derive a renewal date from publication +28. */
export function parsePrintedDate(text: string): string | null {
  const cce =
    /\b(\d{1,2})(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s*(\d{2}|\d{4})\b/i.exec(
      text,
    );
  if (cce) {
    const year = Number(cce[3]) + (cce[3]!.length === 2 ? 1900 : 0);
    const month = months.indexOf(cce[2]!.toLowerCase()) + 1;
    const day = Number(cce[1]);
    const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return validIsoDate(date) ? date : null;
  }
  const named =
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan\.?|Feb\.?|Mar\.?|Apr\.?|Jun\.?|Jul\.?|Aug\.?|Sep\.?|Oct\.?|Nov\.?|Dec\.?)\s+(?:(\d{1,2}),?\s+)?((?:19)\d{2})\b/i.exec(
      text,
    );
  if (named) {
    const month = months.indexOf(named[1]!.slice(0, 3).toLowerCase()) + 1;
    const date = `${named[3]}-${String(month).padStart(2, "0")}${named[2] ? `-${String(Number(named[2])).padStart(2, "0")}` : ""}`;
    return !named[2] || validIsoDate(date) ? date : null;
  }
  return /\b(19\d{2})\b/.exec(text)?.[1] ?? null;
}

/** Penn is an inventory of earliest renewals, not all registrations or negative coverage. */
export function parsePennFirstPeriod(html: string): ParseResult {
  const result: ParseResult = { records: [], rejected: [] };
  for (const item of html.split(/<li\b[^>]*>/i).slice(1)) {
    const raw = item.split(/<\/ul>/i)[0]!;
    const title = /<cite\b[^>]*>([\s\S]*?)<\/cite>/i.exec(raw)?.[1];
    if (!title) continue;
    const rawText = plainText(raw);
    const citeEnd = /<\/cite>/i.exec(raw);
    const notes = plainText(
      raw.slice((citeEnd?.index ?? 0) + (citeEnd?.[0].length ?? 0)),
    );
    const parts = notes.split(
      /(?=\b(?:issues|contributions)\s+(?:actively\s+)?renewed\s+from)/i,
    );
    let found = false;
    for (const part of parts) {
      const m =
        /^(issues|contributions)\s+(?:actively\s+)?renewed\s+from\s+([^;]+);\s*see\s+(19\d{2})\b/i.exec(
          part.trim(),
        );
      if (!m || !validRenewalYear(Number(m[3]))) continue;
      const originalDate = parsePrintedDate(m[2]!);
      if (!originalDate) continue;
      const category: Category =
        m[1]!.toLowerCase() === "issues" ? "periodical" : "contribution";
      const link = /href=["']([^"']+)["']/i.exec(raw)?.[1];
      result.records.push({
        entryRef: `${link ?? plainText(title)}#first-${category}-${m[3]}`,
        renewalYear: Number(m[3]),
        category,
        title: plainText(title),
        claimant: null,
        originalDate,
        rawText,
      });
      found = true;
    }
    if (!found)
      result.rejected.push({
        locator: plainText(title),
        reason:
          "No explicit in-range renewal year and original date; no-issue/no-contribution statements are observations only.",
        rawText,
      });
  }
  return result;
}

/** DP/Gutenberg CCE text: preserve page markers and actual R entry references. */
export function parseCceText(
  text: string,
  volume: {
    title: string;
    renewalYear: number;
    section: "periodicals" | "books-contributions";
  },
): ParseResult {
  if (!validRenewalYear(volume.renewalYear))
    throw new Error("Renewal year outside 1958–1991");
  const result: ParseResult = { records: [], rejected: [] };
  let page = "page not supplied";
  // Page breaks can occur inside an entry; retain the entry's starting locator.
  let block = "";
  let startPage = page;
  const flush = () => {
    const rawText = block.trim();
    block = "";
    if (!rawText) return;
    const flat = compact(rawText);
    const registrations = [...flat.matchAll(/\bR\d{4,}(?:[-–]\d+)?\b/g)];
    if (!registrations.length) return;
    const category: Category =
      volume.section === "periodicals" ? "periodical" : "contribution";
    const entryRef = `${volume.title}; ${startPage}; ${registrations.map((m) => m[0]).join(", ")}`;
    if (category === "contribution" && !/\(In\s+/i.test(flat)) {
      result.rejected.push({
        locator: entryRef,
        reason:
          "Book/other entry without an explicit periodical container; not a contribution fact.",
        rawText,
      });
      return;
    }
    const preceding = flat.slice(0, registrations[0]!.index);
    const lastPrinted = [
      ...preceding.matchAll(
        /\b\d{1,2}(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s*(?:\d{4}|\d{2})\b/gi,
      ),
    ].at(-1)?.[0];
    const renewalDate = lastPrinted ? parsePrintedDate(lastPrinted) : null;
    if (
      !renewalDate ||
      Number(renewalDate.slice(0, 4)) !== volume.renewalYear
    ) {
      result.rejected.push({
        locator: entryRef,
        reason:
          "Renewal date absent, ambiguous, or conflicts with volume year.",
        rawText,
      });
      return;
    }
    const title = compact(flat.split(/\(In\s|©|\(c\)/i)[0] ?? "").replace(
      /[.\s]+$/,
      "",
    );
    if (!title) {
      result.rejected.push({
        locator: entryRef,
        reason: "Title not established.",
        rawText,
      });
      return;
    }
    const originalPart = /(?:©|\(c\))\s*([^;]+);/i.exec(flat)?.[1];
    const claimant =
      /\b[ABCD]\d+[.]?\s+(.+?)\s*;\s*\d{1,2}[A-Z][a-z]{2}/.exec(flat)?.[1] ??
      null;
    result.records.push({
      entryRef,
      renewalYear: volume.renewalYear,
      category,
      title,
      claimant,
      originalDate: originalPart ? parsePrintedDate(originalPart) : null,
      rawText,
    });
  };
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const pb = /<pb\b[^>]*(?:n|id)=["']([^"']+)["'][^>]*\/>/i.exec(line);
    if (pb) {
      const printed = /\bn=["']([^"']+)["']/.exec(line)?.[1];
      page = printed ?? pb[1]!;
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (!block) startPage = page;
    block += line + "\n";
  }
  flush();
  return result;
}

/** Offline adapter for lawfully obtained CPRS tabular/JSON exports: explicit field mapping. */
export interface CopyrightExportFields {
  entryRef: string;
  title: string;
  registrationType: string;
  renewalDate: string;
  originalDate: string;
  claimant: string;
  category: string;
}
export function parseCopyrightExport(
  rows: readonly Record<string, unknown>[],
  fields: CopyrightExportFields,
): ParseResult {
  const result: ParseResult = { records: [], rejected: [] };
  for (const row of rows) {
    const value = (field: string) =>
      typeof row[field] === "string" ? (row[field] as string) : "";
    const entryRef = value(fields.entryRef);
    const rawText = JSON.stringify(row);
    const date = value(fields.renewalDate);
    const year = Number(date.slice(0, 4));
    const category = value(fields.category);
    const type = value(fields.registrationType);
    if (
      !entryRef ||
      !/^renewal$/i.test(type) ||
      !validRenewalYear(year) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !validIsoDate(date) ||
      !value(fields.title) ||
      !["periodical", "contribution"].includes(category)
    ) {
      result.rejected.push({
        locator: entryRef || "unidentified row",
        reason:
          "Needs an explicit renewal record, ISO date, category, title and entry reference.",
        rawText,
      });
      continue;
    }
    result.records.push({
      entryRef,
      renewalYear: year,
      category: category as Category,
      title: value(fields.title),
      claimant: value(fields.claimant) || null,
      originalDate: value(fields.originalDate) || null,
      rawText,
    });
  }
  return result;
}
