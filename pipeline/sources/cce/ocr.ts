import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { sha } from "./fetch.ts";
export interface Word {
  text: string;
  confidence: number;
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Line {
  text: string;
  words: Word[];
}
export interface Column {
  column: number;
  box: { x: number; y: number; width: number; height: number };
  lines: Line[];
}
export interface OcrPage {
  sourceSha256: string;
  tool: string;
  columns: Column[];
  layoutConfidence: boolean;
  blank: boolean;
}
const imageTool = () => {
  try {
    execFileSync("magick", ["-version"], { stdio: "ignore" });
    return "magick";
  } catch {
    return "convert";
  }
};
/** Find broad low-ink gutters near the expected two/three-column positions. */
export function splitColumns(
  projection: readonly number[],
  rows: number,
): number[] | null {
  const width = projection.length;
  if (!width || rows <= 0 || projection.every((n) => n === 0)) return null;
  function gutter(fraction: number) {
    const lo = Math.floor(width * (fraction - 0.055)),
      hi = Math.ceil(width * (fraction + 0.055));
    let best: { start: number; end: number } | null = null,
      start = -1;
    for (let x = lo; x <= hi; x++) {
      if (x < hi && (projection[x] ?? rows) / rows < 0.018) {
        if (start < 0) start = x;
      } else if (start >= 0) {
        if (!best || x - start > best.end - best.start)
          best = { start, end: x };
        start = -1;
      }
    }
    return best && best.end - best.start >= Math.max(4, width * 0.008)
      ? Math.floor((best.start + best.end) / 2)
      : null;
  }
  const a = gutter(1 / 3),
    b = gutter(2 / 3);
  if (a !== null && b !== null) return [0, a, b, width];
  const middle = gutter(0.5);
  return middle === null ? null : [0, middle, width];
}
export function tsvLines(tsv: string): Line[] {
  const lines = new Map<string, Line>();
  for (const raw of tsv.split(/\r?\n/).slice(1)) {
    const c = raw.split("\t");
    if (c[0] !== "5" || !c[11]?.trim()) continue;
    const word = {
      text: c.slice(11).join("\t"),
      confidence: Number(c[10]),
      left: Number(c[6]),
      top: Number(c[7]),
      width: Number(c[8]),
      height: Number(c[9]),
    };
    const key = c.slice(1, 5).join(":");
    const row = lines.get(key) ?? { text: "", words: [] };
    row.words.push(word);
    lines.set(key, row);
  }
  return [...lines.values()].map((row) => ({
    words: row.words,
    text: row.words.map((w) => w.text).join(" "),
  }));
}
export async function ocrPage(
  input: string,
  cacheDir: string,
): Promise<OcrPage> {
  await mkdir(cacheDir, { recursive: true });
  const sourceSha256 = sha(await readFile(input));
  const tool = execFileSync("tesseract", ["--version"], {
    encoding: "utf8",
  }).split("\n")[0]!;
  const cache = join(cacheDir, `${sourceSha256}-columns-v1.json`);
  try {
    const r = JSON.parse(await readFile(cache, "utf8")) as OcrPage;
    if (r.sourceSha256 !== sourceSha256) throw new Error("OCR cache mismatch");
    return r;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const magick = imageTool();
  const gray = execFileSync(
    magick,
    [input, "-colorspace", "Gray", "-resize", "1200x", "-depth", "8", "pgm:-"],
    { maxBuffer: 10 * 1024 * 1024 },
  );
  const header = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(
    gray.subarray(0, 100).toString(),
  );
  if (!header) throw new Error("Unsupported grayscale layout");
  const w = Number(header[1]),
    h = Number(header[2]),
    pixels = gray.subarray(header[0].length),
    top = Math.floor(h * 0.06),
    bottom = Math.floor(h * 0.925);
  const projection = Array.from({ length: w }, () => 0);
  for (let y = top; y < bottom; y++)
    for (let x = 0; x < w; x++)
      if (pixels[y * w + x]! < 125) projection[x] = (projection[x] ?? 0) + 1;
  const density = projection.reduce((a, b) => a + b, 0) / (w * (bottom - top));
  const blank = density < 0.0005;
  const gutters = splitColumns(projection, bottom - top);
  const dimensions = execFileSync(
    magick === "magick" ? "magick" : "identify",
    magick === "magick"
      ? ["identify", "-format", "%w %h", input]
      : ["-format", "%w %h", input],
    { encoding: "utf8" },
  )
    .trim()
    .split(" ")
    .map(Number);
  const [width, height] = dimensions as [number, number];
  const ratio = width / w;
  const columns: Column[] = [];
  if (!blank)
    for (const [i, left] of (gutters ?? [0, w]).slice(0, -1).entries()) {
      const right = (gutters ?? [0, w])[i + 1]!;
      const box = {
        x: Math.round(left * ratio),
        y: Math.floor(height * 0.06),
        width: Math.round((right - left) * ratio),
        height: Math.floor(height * 0.925) - Math.floor(height * 0.06),
      };
      if (box.x + box.width > width) box.width = width - box.x;
      const crop = join(cacheDir, `${sourceSha256}-col${i + 1}.png`);
      execFileSync(magick, [
        input,
        "-crop",
        `${box.width}x${box.height}+${box.x}+${box.y}`,
        "+repage",
        crop,
      ]);
      const tsv = execFileSync(
        "tesseract",
        [crop, "stdout", "--psm", "6", "-l", "eng", "tsv"],
        {
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024,
          env: { ...process.env, OMP_THREAD_LIMIT: "1" },
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      await writeFile(join(cacheDir, `${sourceSha256}-col${i + 1}.tsv`), tsv);
      columns.push({ column: i + 1, box, lines: tsvLines(tsv) });
    }
  const result = {
    sourceSha256,
    tool,
    columns,
    layoutConfidence: gutters !== null,
    blank,
  };
  await writeFile(cache, JSON.stringify(result) + "\n");
  return result;
}
