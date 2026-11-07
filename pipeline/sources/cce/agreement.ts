import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { editDistance } from "./fields.ts";
import { parsePrintedDate } from "../renewals/parsers.ts";
import type { GrammarEntry, ReviewItem } from "./grammar.ts";
export interface VisionEntry {
  column: number;
  title: string;
  claimant: string;
  volume: string | null;
  issue: string | null;
  issueDate: string | null;
  originalDate: string | null;
  originalNumber: string | null;
  renewalDate: string | null;
  renewalNumber: string | null;
  uncertain: string[];
}
export interface VisionPage {
  identifier: string;
  leaf: number;
  imageSha256: string;
  imageUrl: string;
  author: string;
  transcribedAt: string;
  entries: VisionEntry[];
  sourceRef: string;
}
export interface Agreement {
  entry: GrammarEntry;
  ocr: GrammarEntry;
  vision: VisionEntry;
  titleMatch: "normalised" | "prefix" | "suffix" | "edit-distance";
  method: "ocr+vision-agree";
  ocrRef: string;
  visionRef: string;
  imageSha256: string;
}
export async function loadVision(
  root: string,
): Promise<{ pages: VisionPage[]; review: ReviewItem[] }> {
  let files: string[];
  try {
    files = await readdir(root, { recursive: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { pages: [], review: [] };
    throw error;
  }
  const pages: VisionPage[] = [],
    review: ReviewItem[] = [];
  for (const file of files.filter((f) => f.endsWith(".json")).sort()) {
    const ref = join(root, file);
    try {
      const p = JSON.parse(await readFile(ref, "utf8")) as VisionPage;
      if (
        !p ||
        !/^[a-f0-9]{64}$/.test(p.imageSha256) ||
        !p.identifier ||
        !Number.isInteger(p.leaf) ||
        typeof p.author !== "string" ||
        !p.author ||
        !Number.isFinite(Date.parse(p.transcribedAt)) ||
        !Array.isArray(p.entries)
      )
        throw new Error("Invalid page metadata");
      for (const e of p.entries) {
        if (
          !e ||
          ![1, 2, 3].includes(e.column) ||
          typeof e.title !== "string" ||
          typeof e.claimant !== "string" ||
          !Array.isArray(e.uncertain) ||
          e.uncertain.some((f) => typeof f !== "string")
        )
          throw new Error("Invalid vision entry");
        for (const field of [
          "volume",
          "issue",
          "issueDate",
          "originalDate",
          "originalNumber",
          "renewalDate",
          "renewalNumber",
        ] as const)
          if (e[field] !== null && typeof e[field] !== "string")
            throw new Error("Invalid vision field " + field);
      }
      pages.push({ ...p, sourceRef: ref });
    } catch (error) {
      review.push({
        code: "grammar",
        entryRef: ref,
        reason: "Unreadable/invalid vision transcription",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { pages, review };
}
const text = (s: string | null | undefined) =>
  s?.replace(/\s+/g, " ").trim().replace(/[.]$/, "").toUpperCase() ?? null;
/** Punctuation/quotes and spacing do not identify a distinct title. */
function title(s: string | null): string {
  return (s ?? "")
    .normalize("NFKC")
    .toUpperCase()
    .replace(/\p{P}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:THE|AN|A)(?:\s+|$)/, "")
    .replace(/\s/g, "");
}
function matchTitle(
  ocr: string | null,
  vision: string,
): Agreement["titleMatch"] | null {
  const a = title(ocr),
    b = title(vision);
  if (!a || !b) return null;
  if (a === b) return "normalised";
  if (b.startsWith(a)) return "prefix";
  if (b.endsWith(a)) return "suffix";
  if (a.length >= 8 && b.length >= 8 && editDistance(a, b) <= 2)
    return "edit-distance";
  return null;
}
const iso = (s: string | null) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : s ? parsePrintedDate(s) : null;
function record(e: GrammarEntry | VisionEntry) {
  const o = e as GrammarEntry,
    v = e as VisionEntry;
  return {
    volume: e.volume || null,
    issue: e.issue || null,
    issueDate: text(e.issueDate),
    originalDate: iso(e.originalDate),
    originalNumber: o.originalRegistration ?? v.originalNumber ?? null,
    renewalDate: iso(e.renewalDate),
    renewalNumber: o.renewalRegistration ?? v.renewalNumber ?? null,
  };
}
export function agree(
  ocr: readonly GrammarEntry[],
  pages: readonly VisionPage[],
): { accepted: Agreement[]; review: ReviewItem[] } {
  const accepted: Agreement[] = [],
    review: ReviewItem[] = [],
    used = new Set<string>();
  const matches = (entry: GrammarEntry) => {
    const a = record(entry);
    return pages
      .filter((p) => p.imageSha256 === entry.imageSha256)
      .flatMap((p) => p.entries.map((e, index) => ({ e, p, index })))
      .filter(({ e }) => {
        if (e.column !== entry.column) return false;
        const b = record(e);
        return (
          (!!a.renewalNumber && a.renewalNumber === b.renewalNumber) ||
          (!!a.originalNumber && a.originalNumber === b.originalNumber) ||
          (matchTitle(entry.title, e.title) !== null &&
            !!a.issue &&
            a.issue === b.issue &&
            a.volume === b.volume &&
            a.issueDate === b.issueDate)
        );
      });
  };
  const mapped = ocr.map((entry) => ({ entry, candidates: matches(entry) }));
  const owners = new Map<string, number>();
  for (const { candidates } of mapped)
    for (const c of candidates) {
      const ref = c.p.sourceRef + "#/entries/" + c.index;
      owners.set(ref, (owners.get(ref) ?? 0) + 1);
    }
  for (const { entry, candidates } of mapped) {
    const a = record(entry);
    if (
      candidates.length !== 1 ||
      (candidates[0] &&
        owners.get(
          candidates[0].p.sourceRef + "#/entries/" + candidates[0].index,
        )! > 1)
    ) {
      review.push({
        code: candidates.length ? "ocr-vision-disagree" : "single-source",
        entryRef: entry.entryRef,
        imageSha256: entry.imageSha256,
        reason: candidates.length
          ? "Ambiguous vision match"
          : "No independent vision entry with the same page image SHA-256",
        ocr: entry,
        vision: candidates.map((c) => ({
          entry: c.e,
          sourceRef: c.p.sourceRef,
        })),
      });
      continue;
    }
    const { e, p, index } = candidates[0]!,
      ref = p.sourceRef + "#/entries/" + index;
    used.add(ref);
    const b = record(e),
      titleMatch = matchTitle(entry.title, e.title),
      differences = Object.keys(a).filter(
        (k) => a[k as keyof typeof a] !== b[k as keyof typeof b],
      );
    if (!titleMatch) differences.push("title");
    if (
      e.uncertain.length ||
      !titleMatch ||
      !a.originalDate ||
      !a.originalNumber ||
      !a.renewalDate ||
      !a.renewalNumber ||
      differences.length
    ) {
      review.push({
        code: e.uncertain.length ? "single-source" : "ocr-vision-disagree",
        entryRef: entry.entryRef,
        imageSha256: entry.imageSha256,
        reason: e.uncertain.length
          ? "Vision has uncertain fields"
          : "OCR and vision do not agree on identifying fields/title",
        differences,
        ocr: entry,
        vision: { entry: e, sourceRef: ref },
      });
      continue;
    }
    accepted.push({
      // Vision supplies the stored text. OCR remains an unchanged audit reading.
      entry: {
        ...entry,
        title: e.title,
        claimant: e.claimant,
        role:
          /\(([A-Za-z]{2,4})\)/.exec(e.claimant)?.[1]?.toUpperCase() ?? null,
        volume: e.volume,
        issue: e.issue,
        issueDate: e.issueDate,
        issueDesignation:
          [
            e.volume ? `v.${e.volume}` : null,
            e.issue ? `no. ${e.issue}` : null,
            e.issueDate,
          ]
            .filter(Boolean)
            .join(", ") || null,
        originalDate: b.originalDate,
        originalRegistration: b.originalNumber,
        renewalDate: b.renewalDate,
        renewalRegistration: b.renewalNumber,
        rawText: JSON.stringify(e),
        reasons: [],
      },
      ocr: entry,
      vision: e,
      titleMatch,
      method: "ocr+vision-agree",
      ocrRef: entry.entryRef,
      visionRef: ref,
      imageSha256: entry.imageSha256,
    });
  }
  for (const p of pages)
    for (const [index, e] of p.entries.entries()) {
      const ref = p.sourceRef + "#/entries/" + index;
      if (!used.has(ref))
        review.push({
          code: "single-source",
          entryRef: ref,
          imageSha256: p.imageSha256,
          reason: "Vision entry without an OCR counterpart",
          vision: e,
        });
    }
  return { accepted, review };
}
