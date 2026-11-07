import { parsePrintedDate } from "../renewals/parsers.ts";
import { median, type PrintedLine, type FieldRead } from "./lines.ts";
import type { CceEntry } from "./parse.ts";
export type ReasonCode =
  | "grammar"
  | "low-confidence"
  | "run-break"
  | "ocr-vision-disagree"
  | "single-source"
  | "margin-noise";
export interface ReviewItem {
  code: ReasonCode;
  entryRef: string;
  reason: string;
  [key: string]: unknown;
}
export interface GrammarEntry extends CceEntry {
  volume: string | null;
  issue: string | null;
  issueDate: string | null;
  lineRefs: string[];
  imageSha256: string;
  column: number;
  role: string | null;
  confidenceDetail?: {
    header: number;
    volume: number;
    issue: number;
    renewal: number;
  };
}
interface Pending {
  imageSha256: string;
  line: PrintedLine;
  issue: string | null;
  issueDate: string | null;
  originalDate: string | null;
  originalRegistration: string | null;
  problems: string[];
  normalizations: string[];
  confidence: number;
  fieldConfidence: number;
}
export interface GrammarContext {
  title: string | null;
  claimant: string;
  role: string | null;
  claiming: boolean;
  titleOpen: boolean;
  volume: string | null;
  volumeConfidence: number;
  headerConfidence: number;
  headerRefs: string[];
  headerTexts: string[];
  headerNormalizations: string[];
  volumeRef: string | null;
  pending: Pending | null;
}
export const emptyGrammar = (): GrammarContext => ({
  title: null,
  claimant: "",
  role: null,
  claiming: false,
  titleOpen: false,
  volume: null,
  volumeConfidence: 100,
  headerConfidence: 100,
  headerRefs: [],
  headerTexts: [],
  headerNormalizations: [],
  volumeRef: null,
  pending: null,
});
const field = (line: PrintedLine, name: string) =>
  line.fields.find((f) => f.field === name);
const value = (line: PrintedLine, name: string) =>
  field(line, name)?.value ?? null;
const confidence = (reads: (FieldRead | undefined)[]) => {
  const present = reads.filter(
    (f): f is FieldRead => f !== undefined && f.field !== "prefix",
  );
  return present.length ? Math.min(...present.map((f) => f.confidence)) : 0;
};
function date(line: PrintedLine): string | null {
  const d = value(line, "day"),
    m = value(line, "month"),
    y = value(line, "year");
  return d && m && y && /^\d{1,2}$/.test(d) && /^\d{2}$/.test(y)
    ? parsePrintedDate(d + m + y)
    : null;
}
function registration(line: PrintedLine, expected: "B" | "R"): string | null {
  const p = value(line, "prefix"),
    n = value(line, "registration");
  return p &&
    n &&
    (expected === "R"
      ? p === "R" && /^\d{6}$/.test(n)
      : ["B", "BF"].includes(p) && /^\d{1,6}$/.test(n))
    ? p + n
    : null;
}
const standaloneNo = (line: PrintedLine) =>
  /^no[.,]?$/i.test(line.text.trim()) &&
  !!line.words[0] &&
  line.words[0].left <=
    12 + median(line.words.map((w) => w.width / w.text.length));
const textValue = (line: PrintedLine, name: string) =>
  value(line, name)?.replace(/\s+/g, " ").trim() ?? "";
function addClaimant(context: GrammarContext, text: string) {
  const role = /\s*\(([A-Za-z]{2,4})\)/.exec(text);
  const name = (role ? text.slice(0, role.index) : text).trim();
  if (context.claimant.endsWith("-") && /^[a-z]/.test(name))
    context.headerNormalizations.push(
      `Join claimant line wrap: ${context.claimant} + ${name}`,
    );
  context.claimant =
    context.claimant.endsWith("-") && /^[a-z]/.test(name)
      ? context.claimant.slice(0, -1) + name
      : (context.claimant + " " + name).trim();
  if (role) {
    context.role = role[1]!.toUpperCase();
    context.claiming = false;
  }
}
export function parseGrammar(
  lines: readonly PrintedLine[],
  context: GrammarContext,
  year: number,
  imageSha256: string,
): { entries: GrammarEntry[]; review: ReviewItem[]; context: GrammarContext } {
  const c = {
      ...context,
      headerRefs: [...context.headerRefs],
      headerNormalizations: [...context.headerNormalizations],
      pending: context.pending
        ? {
            ...context.pending,
            problems: [...context.pending.problems],
            normalizations: [...context.pending.normalizations],
          }
        : null,
      headerTexts: [...context.headerTexts],
    },
    entries: GrammarEntry[] = [],
    review: ReviewItem[] = [];
  const abandon = (reason: string) => {
    if (c.pending) {
      review.push({
        code: "grammar",
        entryRef: c.pending.line.ref,
        reason,
        pending: c.pending,
      });
      c.pending = null;
    }
  };
  for (const line of lines) {
    if (line.kind === "margin-noise") {
      review.push({
        code: "margin-noise",
        entryRef: line.ref,
        reason: "Outside printed geometry or oversized ink band",
        line,
      });
      continue;
    }
    if (line.kind === "title") {
      if (c.titleOpen && line.indent !== null && line.indent >= 1) {
        const title = textValue(line, "title");
        c.title = ((c.title ?? "") + " " + title).trim();
        const claimant = textValue(line, "claimant");
        if (claimant) {
          addClaimant(c, claimant);
          c.claiming = !c.role;
          c.titleOpen = false;
        }
        c.headerRefs.push(line.ref);
        c.headerTexts.push(line.text);
        c.headerConfidence = Math.min(
          c.headerConfidence,
          confidence(line.fields),
        );
        continue;
      }
      abandon("New title before a renewal line");
      Object.assign(c, emptyGrammar());
      c.title = textValue(line, "title") || null;
      c.headerRefs = [line.ref];
      c.headerTexts = [line.text];
      c.headerConfidence = confidence(line.fields);
      const claimant = textValue(line, "claimant");
      c.titleOpen = !claimant;
      if (claimant) {
        addClaimant(c, claimant);
        c.claiming = !c.role;
      }
      continue;
    }
    if (line.kind === "continuation") {
      const text = textValue(line, "continuation");
      if (c.claiming) {
        addClaimant(c, text);
        c.headerRefs.push(line.ref);
        c.headerTexts.push(line.text);
        if (text.replace(/\([A-Za-z]{2,4}\)/g, "").trim())
          c.headerConfidence = Math.min(
            c.headerConfidence,
            confidence(line.fields),
          );
        continue;
      }
      if (c.titleOpen) {
        const marker = text.search(/[©@€]/);
        const title = marker < 0 ? text : text.slice(0, marker);
        if (title)
          c.title = ((c.title ?? "") + " " + title).trim().replace(/[.]$/, "");
        if (marker >= 0) {
          addClaimant(c, text.slice(marker + 1));
          c.claiming = !c.role;
          c.titleOpen = false;
        }
        c.headerRefs.push(line.ref);
        c.headerTexts.push(line.text);
        c.headerConfidence = Math.min(
          c.headerConfidence,
          confidence(line.fields),
        );
        continue;
      }
      if (line.indent === 0) {
        c.title = null;
        c.claimant = "";
        c.headerConfidence = 0;
      }
      if (line.indent === 1) {
        c.volume = null;
        c.volumeConfidence = 0;
        c.volumeRef = line.ref;
      }
      review.push({
        code: "grammar",
        entryRef: line.ref,
        reason: "Unexpected continuation",
        line,
      });
      continue;
    }
    if (line.kind === "volume") {
      abandon("Volume changed before a renewal line");
      c.volume = value(line, "volume");
      c.volumeConfidence = standaloneNo(line) ? 100 : confidence(line.fields);
      c.volumeRef = line.ref;
      c.claiming = false;
      c.titleOpen = false;
      if (!c.volume && !standaloneNo(line))
        review.push({
          code: "grammar",
          entryRef: line.ref,
          reason: "Unreadable volume",
          line,
        });
      continue;
    }
    if (line.kind === "issue") {
      abandon("Next issue arrived without its preceding renewal");
      c.claiming = false;
      c.titleOpen = false;
      const issue = value(line, "issue"),
        month = value(line, "issueMonth"),
        issueDay = value(line, "issueDay"),
        y = value(line, "issueYear"),
        originalDate = date(line),
        originalRegistration = registration(line, "B"),
        problems: string[] = [];
      if (!c.title || !c.claimant)
        problems.push("Missing printed title/claimant context");
      if (!originalDate || !originalRegistration)
        problems.push("Unreadable original date or B-number");
      if (month && !/^\d{2}$/.test(y ?? ""))
        problems.push("Unreadable issue year");
      const issuePrefix = line.text.split(/[©@€]/)[0] ?? "";
      if (/[A-Za-z]{2}/.test(issuePrefix) && (!month || !y))
        problems.push("Unreadable printed issue designation");
      if (/^\s*(?:v|no)\b/i.test(issuePrefix))
        problems.push("Inline volume/issue designation requires review");
      if (
        issueDay &&
        (!/^\d{1,2}$/.test(issueDay) || +issueDay < 1 || +issueDay > 31)
      )
        problems.push("Unreadable issue day");
      c.pending = {
        imageSha256,
        line,
        issue,
        issueDate: month && y ? (issueDay ?? "") + month + y : null,
        originalDate,
        originalRegistration,
        problems,
        fieldConfidence: confidence(line.fields),
        confidence: Math.min(
          c.headerConfidence,
          c.volumeConfidence,
          confidence(line.fields),
        ),
        normalizations: line.fields.flatMap((f) =>
          f.normalization ? [f.normalization] : [],
        ),
      };
      continue;
    }
    if (line.kind === "renewal") {
      if (!c.pending) {
        review.push({
          code: "grammar",
          entryRef: line.ref,
          reason: "Renewal without its issue line",
          line,
        });
        continue;
      }
      const p = c.pending,
        renewalDate = date(line),
        renewalRegistration = registration(line, "R"),
        reasons = [...p.problems];
      if (!renewalDate || !renewalRegistration)
        reasons.push("Unreadable renewal date or R-number");
      if (p.imageSha256 !== imageSha256)
        reasons.push(
          "Cross-page issue/renewal pair requires review of both images",
        );
      const score = Math.min(p.confidence, confidence(line.fields));
      if (score < 80) reasons.push("Low field OCR confidence");
      if (renewalDate?.slice(0, 4) !== String(year))
        reasons.push("Renewal year differs from volume year");
      const sourceRefs = [
        ...c.headerRefs,
        ...(c.volumeRef ? [c.volumeRef] : []),
        p.line.ref,
        line.ref,
      ];
      const entry: GrammarEntry = {
        title: c.title?.replace(/[.]$/, "") ?? null,
        claimant: c.claimant || null,
        role: c.role,
        volume: c.volume,
        issue: p.issue,
        issueDate: p.issueDate,
        issueDesignation:
          [
            c.volume ? `v.${c.volume}` : null,
            p.issue ? `no. ${p.issue}` : null,
            p.issueDate,
          ]
            .filter(Boolean)
            .join(", ") || null,
        originalDate: p.originalDate,
        originalRegistration: p.originalRegistration,
        renewalDate,
        renewalRegistration,
        rawText: [...c.headerTexts, p.line.text, line.text].join("\n"),
        entryRef: p.line.ref + ".." + line.ref,
        headingRef: c.headerRefs[0] ?? null,
        confidence: score,
        confidenceDetail: {
          header: c.headerConfidence,
          volume: c.volumeConfidence,
          issue: p.fieldConfidence,
          renewal: confidence(line.fields),
        },
        normalizations: [
          ...c.headerNormalizations,
          ...p.normalizations,
          ...line.fields.flatMap((f) =>
            f.normalization ? [f.normalization] : [],
          ),
        ],
        reasons,
        category: "periodical",
        lineRefs: sourceRefs,
        imageSha256,
        column: p.line.column,
      };
      entries.push(entry);
      c.pending = null;
      continue;
    }
    review.push({
      code: "grammar",
      entryRef: line.ref,
      reason: "No expected line grammar matched",
      line,
    });
    if (c.pending)
      c.pending.problems.push("Unexpected line within issue/renewal pair");
    else if (line.indent === 0) {
      c.title = null;
      c.claimant = "";
      c.headerConfidence = 0;
    } else if (line.indent === 1) {
      c.volume = null;
      c.volumeConfidence = 0;
    }
  }
  return { entries, review, context: c };
}
/** Checks only flag anomalies; never edit a registration or infer a missing date. */
export function checkRuns(entries: GrammarEntry[], year: number): ReviewItem[] {
  const review: ReviewItem[] = [];
  const flag = (e: GrammarEntry, reason: string) => {
    if (!e.reasons.includes(reason)) e.reasons.push(reason);
    review.push({ code: "run-break", entryRef: e.entryRef, reason });
  };
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (
      e.originalDate &&
      ![year - 27, year - 28].includes(Number(e.originalDate.slice(0, 4)))
    )
      flag(e, "Original year outside the 27–28 year interval");
    const previous = entries[i - 1];
    if (
      !previous ||
      previous.title !== e.title ||
      previous.claimant !== e.claimant
    )
      continue;
    if (
      previous.renewalDate === e.renewalDate &&
      previous.renewalRegistration &&
      e.renewalRegistration &&
      Math.abs(
        Number(e.renewalRegistration.slice(1)) -
          Number(previous.renewalRegistration.slice(1)),
      ) > 1000
    )
      flag(e, "R-number breaks the same-date claimant run");
    if (
      previous.originalDate &&
      e.originalDate &&
      previous.originalDate < e.originalDate &&
      /^B\d+$/.test(previous.originalRegistration ?? "") &&
      /^B\d+$/.test(e.originalRegistration ?? "") &&
      Number(previous.originalRegistration!.slice(1)) >
        Number(e.originalRegistration!.slice(1))
    )
      flag(e, "B-number falls while original registration date rises");
  }
  return review;
}
