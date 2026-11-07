import { checkModel } from "./model.ts";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { ocrPage } from "./ocr.ts";
import {
  readPgm,
  cropPgm,
  horizontalLines,
  classifyLines,
  median,
  cheapKind,
  type Gray,
  type PrintedLine,
  type FieldRead,
} from "./lines.ts";
import { readBatch, type OcrJob } from "./engine.ts";
import { planFields, finishField, selectLineReadings } from "./fields.ts";
export interface PageLines {
  imageSha256: string;
  ref: string;
  blank: boolean;
  layoutConfidence: boolean;
  lines: PrintedLine[];
  preprocessing: string;
  sourceColumns: { column: number; box: import("./lines.ts").Box }[];
}
export async function pageLines(
  image: string,
  cacheDir: string,
  ref: string,
): Promise<PageLines> {
  await mkdir(cacheDir, { recursive: true });
  const base = await ocrPage(image, join(cacheDir, "../ocr"));
  const folder = join(cacheDir, base.sourceSha256 + "-grammar-v10"),
    path = folder + ".json";
  try {
    const saved = JSON.parse(await readFile(path, "utf8")) as PageLines;
    if (saved.imageSha256 !== base.sourceSha256)
      throw new Error("Line cache image checksum mismatch");
    return {
      ...saved,
      sourceColumns: base.columns.map((c) => ({
        column: c.column,
        box: c.box,
      })),
      ref,
      lines: saved.lines.map((l) =>
        selectLineReadings({
          ...l,
          ref: l.ref.replace(saved.ref, ref),
        }),
      ),
    };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  await mkdir(folder, { recursive: true });
  let tool = "magick";
  try {
    execFileSync(tool, ["-version"], { stdio: "ignore" });
  } catch {
    tool = "convert";
  }
  const lines: PrintedLine[] = [],
    images = new Map<string, Gray>(),
    jobs: OcrJob[] = [];
  for (const column of base.columns) {
    const native = join(
      cacheDir,
      `../ocr/${base.sourceSha256}-col${column.column}.png`,
    );
    const glyph = median(
      column.lines
        .flatMap((l) => l.words)
        .filter((w) => w.text.length > 3)
        .map((w) => w.width / w.text.length),
    );
    const titleOrigins = column.lines
      .filter((l) => cheapKind(l.text) === "title")
      .map((l) => l.words.find((w) => /[a-z]{2}/i.test(w.text))?.left)
      .filter((x): x is number => x !== undefined);
    const typedOrigin = titleOrigins.length
      ? median(titleOrigins)
      : Math.max(
          0,
          median(
            column.lines
              .filter((l) => cheapKind(l.text) === "issue")
              .map((l) => l.words.find((w) => /\d/.test(w.text))?.left ?? 0),
          ) -
            4 * glyph,
        );
    const leftMask = Math.max(0, Math.floor(typedOrigin) - 3);
    const angle = Number(
      execFileSync(
        tool,
        [
          native,
          "-colorspace",
          "Gray",
          "-background",
          "white",
          "-deskew",
          "40%",
          "-format",
          "%[deskew:angle]",
          "info:",
        ],
        { encoding: "utf8" },
      ),
    );
    const rotated = Math.abs(angle) >= 1;
    const pgm = readPgm(
      execFileSync(
        tool,
        [
          native,
          "-fill",
          "white",
          "-draw",
          `rectangle 0,0 ${leftMask},${column.box.height}`,
          "-colorspace",
          "Gray",
          "-background",
          "white",
          "-virtual-pixel",
          "white",
          ...(rotated ? ["-deskew", "40%"] : []),
          "-resize",
          "200%",
          "-depth",
          "8",
          "pgm:-",
        ],
        { maxBuffer: 30 * 1024 * 1024 },
      ),
    );
    const gutter = Math.floor(pgm.width * 0.012);
    for (let y = 0; y < pgm.height; y++)
      for (let x = 0; x < gutter; x++) {
        pgm.pixels[y * pgm.width + x] = 255;
        pgm.pixels[y * pgm.width + pgm.width - x - 1] = 255;
      }
    const tops = column.lines.map((l) =>
      Math.min(...l.words.map((w) => w.top)),
    );
    const gaps = tops
      .slice(1)
      .map((y, i) => (y - tops[i]!) * 2)
      .filter((n) => n > 20 && n < 140);
    for (const [index, box] of horizontalLines(pgm, median(gaps)).entries()) {
      const lineRef = ref + `:col${column.column}:line${index + 1}`,
        crop = readPgm(cropPgm(pgm, box));
      images.set(lineRef, crop);
      const filename = join(folder, `c${column.column}-l${index + 1}.pgm`);
      await writeFile(filename, cropPgm(pgm, box));
      if (rotated) jobs.push({ id: lineRef, path: filename });
      lines.push({
        ref: lineRef,
        column: column.column,
        box,
        offset: box.x,
        indent: null,
        kind: "unknown",
        text: "",
        words: [],
        fields: [],
        reasonCodes: [],
      });
    }
  }
  const reads = await readBatch(jobs, join(folder, "first-pass"));
  for (const column of base.columns) {
    const group = lines.filter((l) => l.column === column.column);
    const mapped = new Map<string, (typeof column.lines)[0]["words"]>();
    for (const word of column.lines.flatMap((l) => l.words)) {
      const cx = (word.left + word.width / 2) * 2,
        cy = (word.top + word.height / 2) * 2;
      const nearest = group
        .filter(
          (l) =>
            cy >= l.box.y &&
            cy <= l.box.y + l.box.height &&
            cx >= l.box.x - 8 &&
            cx <= l.box.x + l.box.width + 8,
        )
        .sort(
          (a, b) =>
            Math.abs(cy - a.box.y - a.box.height / 2) -
            Math.abs(cy - b.box.y - b.box.height / 2),
        )[0];
      if (nearest)
        mapped.set(nearest.ref, [
          ...(mapped.get(nearest.ref) ?? []),
          {
            ...word,
            left: word.left * 2 - nearest.box.x + 12,
            top: word.top * 2 - nearest.box.y + 12,
            width: word.width * 2,
            height: word.height * 2,
          },
        ]);
    }
    for (const line of group) {
      const read = reads.get(line.ref);
      line.words = read?.words ?? mapped.get(line.ref) ?? [];
      line.text = read?.text ?? line.words.map((w) => w.text).join(" ");
    }
  }
  const classified = base.columns.flatMap((c) =>
    classifyLines(lines.filter((l) => l.column === c.column)),
  );
  const plans = classified.flatMap((line) =>
      planFields(line, images.get(line.ref)),
    ),
    fieldJobs: OcrJob[] = [];
  for (const [i, plan] of plans.entries()) {
    const filename = join(folder, `field-${i}.pgm`);
    const source = images.get(plan.line)!;
    const pixels =
      plan.kind === "digits"
        ? { ...source, pixels: source.pixels.map((v) => (v < 160 ? 0 : 255)) }
        : source;
    await writeFile(filename, cropPgm(pixels, plan.box));
    const whitelist =
      plan.kind === "digits"
        ? "0123456789"
        : plan.kind === "prefix"
          ? "BRF"
          : plan.kind === "month"
            ? "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
            : undefined;
    fieldJobs.push({
      id: plan.id,
      path: filename,
      ...(whitelist ? { whitelist } : {}),
      ...(plan.kind === "prefix"
        ? { psm: 10 }
        : plan.kind === "digits"
          ? {
              psm: 7,
              model: join(cacheDir, "../models/standard"),
              oem: 0,
            }
          : {}),
    });
  }
  await checkModel(join(cacheDir, "../models/standard"));
  const fieldReads = await readBatch(fieldJobs, join(folder, "fields"));
  const fields = new Map<string, FieldRead[]>();
  for (const plan of plans)
    fields.set(plan.line, [
      ...(fields.get(plan.line) ?? []),
      finishField(plan, fieldReads.get(plan.id)!),
    ]);
  const result: PageLines = {
    imageSha256: base.sourceSha256,
    sourceColumns: base.columns.map((c) => ({ column: c.column, box: c.box })),
    ref,
    blank: base.blank,
    layoutConfidence: base.layoutConfidence,
    preprocessing:
      "measured printed-margin mask; binary ink projection; grayscale recognition; deskew only when |angle| >= 1 degree; 2x OCR only; native first-pass word boxes when unrotated; line crops padded 12px; field boxes are relative to those crops; pinned legacy numeric model",
    lines: classified.map((l) => ({ ...l, fields: fields.get(l.ref) ?? [] })),
  };
  await writeFile(path, JSON.stringify(result) + "\n");
  if (process.env.KEEP_CCE_CROPS !== "1")
    for (const file of await readdir(folder))
      if (file.endsWith(".pgm")) await rm(join(folder, file));
  return { ...result, lines: result.lines.map(selectLineReadings) };
}
