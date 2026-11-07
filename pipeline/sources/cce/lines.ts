import type { Word } from "./ocr.ts";
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Gray {
  width: number;
  height: number;
  pixels: Uint8Array;
}
export type Kind =
  | "title"
  | "continuation"
  | "volume"
  | "issue"
  | "renewal"
  | "unknown"
  | "margin-noise";
export interface FieldRead {
  field: string;
  raw: string;
  value: string | null;
  confidence: number;
  box: Box;
  normalization?: string;
  words?: Word[];
  selection?: "first-pass" | "constrained";
  readings?: Record<
    "firstPass" | "constrained",
    { raw: string; value: string | null; confidence: number }
  >;
}
export interface PrintedLine {
  ref: string;
  column: number;
  box: Box;
  offset: number;
  indent: number | null;
  kind: Kind;
  text: string;
  words: Word[];
  fields: FieldRead[];
  reasonCodes: string[];
}
export const median = (n: number[]) => {
  const a = [...n].sort((a, b) => a - b);
  return a.length ? a[Math.floor(a.length / 2)]! : 0;
};
export function readPgm(bytes: Buffer): Gray {
  const m = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(
    bytes.subarray(0, 100).toString(),
  );
  if (!m) throw new Error("Expected 8-bit PGM");
  const width = Number(m[1]),
    height = Number(m[2]),
    pixels = bytes.subarray(m[0].length);
  if (pixels.length !== width * height) throw new Error("Truncated PGM");
  return { width, height, pixels };
}
export function cropPgm(image: Gray, box: Box, pad = 12): Buffer {
  const width = Math.ceil(box.width) + 2 * pad,
    height = Math.ceil(box.height) + 2 * pad,
    pixels = Buffer.alloc(width * height, 255);
  for (let y = 0; y < box.height; y++)
    for (let x = 0; x < box.width; x++) {
      const sx = Math.floor(box.x + x),
        sy = Math.floor(box.y + y);
      if (sx >= 0 && sy >= 0 && sx < image.width && sy < image.height)
        pixels[(y + pad) * width + x + pad] =
          image.pixels[sy * image.width + sx]!;
    }
  return Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), pixels]);
}
/** Horizontal ink bands; retain noise bands as review records instead of erasing text. */
export function horizontalLines(image: Gray, pitch?: number): Box[] {
  const projection: number[] = [];
  const bands: { top: number; bottom: number }[] = [];
  let top = -1,
    last = -1;
  for (let y = 0; y < image.height; y++) {
    let ink = 0;
    for (let x = 0; x < image.width; x++)
      if (image.pixels[y * image.width + x]! < 128) ink++;
    projection[y] = ink;
    if (ink >= Math.max(10, image.width * 0.015)) {
      if (top < 0) top = y;
      last = y;
    } else if (top >= 0 && y - last > 3) {
      bands.push({ top, bottom: last + 1 });
      top = -1;
    }
  }
  if (top >= 0) bands.push({ top, bottom: last + 1 });
  const split: { top: number; bottom: number }[] = [];
  for (const band of bands) {
    let start = band.top;
    while (pitch && band.bottom - start > pitch * 1.45) {
      const lo = Math.floor(start + pitch * 0.65),
        hi = Math.min(band.bottom - 1, Math.ceil(start + pitch * 1.25));
      let cut = lo;
      for (let y = lo; y <= hi; y++)
        if (projection[y]! < projection[cut]!) cut = y;
      const peak = Math.max(...projection.slice(start, hi + 1));
      if (projection[cut]! > peak * 0.22) break;
      split.push({ top: start, bottom: cut });
      start = cut + 1;
    }
    split.push({ top: start, bottom: band.bottom });
  }
  const merged: { top: number; bottom: number }[] = [];
  for (let i = 0; i < split.length; i++) {
    const band = split[i]!,
      next = split[i + 1];
    if (
      pitch &&
      next &&
      band.bottom - band.top < pitch * 0.25 &&
      next.top - band.bottom < pitch * 0.35
    ) {
      merged.push({ top: band.top, bottom: next.bottom });
      i++;
    } else merged.push(band);
  }
  return merged
    .map((b) => {
      b = {
        top: Math.max(0, b.top - 8),
        bottom: Math.min(image.height, b.bottom + 8),
      };
      let left = image.width,
        right = 0;
      for (let y = b.top; y < b.bottom; y++)
        for (let x = 0; x < image.width; x++)
          if (image.pixels[y * image.width + x]! < 128) {
            left = Math.min(left, x);
            right = Math.max(right, x + 1);
          }
      return {
        x: left,
        y: b.top,
        width: Math.max(0, right - left),
        height: b.bottom - b.top,
      };
    })
    .filter((b) => b.width > 0);
}
export function cheapKind(text: string): Kind {
  const t = text.trim();
  if (/^(?:v.*\b)?no[.,]?\s*$/i.test(t)) return "volume";
  if (
    /\bR\s*[0-9OIlSUQ?]{4,}/i.test(t) &&
    !/[©@€]|\bB\s*[0-9OIlSU]{4,}/i.test(t)
  )
    return "renewal";
  if (
    /[©@€].*\b[B8][A-Za-z0-9]{4,}/i.test(t) ||
    (/^[0-9OIlSU]+\s*[,.;]/.test(t) &&
      /[©@€]|\bB[F8]?\s*[0-9OIlSUQ?]{4,}/i.test(t))
  )
    return "issue";
  const before = (t.split(/[©@€]/)[0] ?? "").split(/\.\s+(?=[A-Z][a-z])/)[0]!,
    letters = before.replace(/[^a-z]/gi, "");
  if (
    letters.length >= 3 &&
    letters === letters.toUpperCase() &&
    !/^\(?[A-Z]{2,4}\)?$/.test(t) &&
    !/^\d/.test(t)
  )
    return "title";
  if (/[a-z]/i.test(t) && !/^\d/.test(t)) return "continuation";
  return "unknown";
}
const level: Partial<Record<Kind, number>> = {
  title: 0,
  continuation: 1,
  volume: 1,
  issue: 2,
  renewal: 3,
};
/** Fit the monospace indentation from recognized printed rows, per column. */
export function classifyLines(lines: PrintedLine[]): PrintedLine[] {
  const heights = lines
      .filter((l) => l.text.length > 8)
      .map((l) => l.box.height),
    normalHeight = median(heights);
  const byKind = new Map<Kind, number>();
  for (const k of ["title", "volume", "issue", "renewal"] as Kind[]) {
    const xs = lines
      .filter(
        (l) => cheapKind(l.text) === k && l.box.height <= normalHeight * 1.6,
      )
      .map((l) => l.offset);
    if (xs.length) byKind.set(k, median(xs));
  }
  const slopes: number[] = [];
  for (const [a, x] of byKind)
    for (const [b, y] of byKind)
      if (level[b]! > level[a]!) slopes.push((y - x) / (level[b]! - level[a]!));
  const glyph = median(
    lines
      .flatMap((l) => l.words)
      .filter((w) => w.text.length >= 4)
      .map((w) => w.width / w.text.length),
  );
  const pitch =
    median(slopes.filter((s) => s > glyph * 0.5 && s < glyph * 4)) ||
    glyph * 1.8 ||
    20;
  const origins = [...byKind].map(([k, x]) => x - level[k]! * pitch),
    origin = median(origins);
  return lines.map((l) => {
    const rawKind = cheapKind(l.text),
      indent = Math.round((l.offset - origin) / pitch),
      expected = level[rawKind];
    const margin =
      l.box.height > normalHeight * 1.65 ||
      l.offset < origin - pitch * 0.8 ||
      indent > 5;
    const kind: Kind = margin ? "margin-noise" : rawKind;
    const mismatch =
      expected !== undefined &&
      Math.abs((l.offset - origin) / pitch - expected) > 1.15;
    return {
      ...l,
      indent,
      kind: kind === "margin-noise" ? kind : mismatch ? "unknown" : kind,
      reasonCodes:
        kind === "margin-noise"
          ? ["margin-noise"]
          : mismatch
            ? ["grammar"]
            : [],
    };
  });
}
