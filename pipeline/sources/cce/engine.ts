import { sha } from "./fetch.ts";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tsvLines, type Word } from "./ocr.ts";
export interface OcrJob {
  id: string;
  path: string;
  whitelist?: string;
  psm?: number;
  model?: string;
  oem?: number;
}
export interface Read {
  text: string;
  confidence: number;
  words: Word[];
}
/** Tesseract loads its model once per batch; page_num maps each crop back to its job. */
export async function readBatch(
  jobs: OcrJob[],
  dir: string,
): Promise<Map<string, Read>> {
  const out = new Map<string, Read>();
  if (!jobs.length) return out;
  await mkdir(dir, { recursive: true });
  const groups = new Map<string, OcrJob[]>();
  for (const job of jobs) {
    const key = JSON.stringify([
      job.psm ?? 7,
      job.whitelist ?? "",
      job.model ?? "",
      job.oem ?? 3,
    ]);
    groups.set(key, [...(groups.get(key) ?? []), job]);
  }
  for (const [key, all] of groups) {
    const [psm, whitelist, model, oem] = JSON.parse(key) as [
      number,
      string,
      string,
      number,
    ];
    for (let start = 0; start < all.length; start += 128) {
      const batch = all.slice(start, start + 128);
      const hashes = await Promise.all(
        batch.map(async (job) => sha(await readFile(job.path))),
      );
      const base = join(dir, "batch-" + sha(JSON.stringify({ key, hashes }))),
        list = base + ".txt";
      await writeFile(list, batch.map((j) => j.path).join("\n") + "\n");
      const args = [
        list,
        base,
        "--psm",
        String(psm),
        "--oem",
        String(oem),
        ...(model ? ["--tessdata-dir", model] : []),
        "-l",
        "eng",
        ...(whitelist ? ["-c", "tessedit_char_whitelist=" + whitelist] : []),
        "-c",
        "tessedit_create_tsv=1",
      ];
      let exists = false;
      try {
        const saved = await readFile(base + ".tsv");
        exists = (await readFile(base + ".complete", "utf8")) === sha(saved);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      if (!exists) {
        execFileSync("tesseract", args, {
          env: { ...process.env, OMP_THREAD_LIMIT: "1" },
          stdio: ["ignore", "ignore", "pipe"],
          maxBuffer: 1024 * 1024,
        });
        await writeFile(base + ".complete", sha(await readFile(base + ".tsv")));
      }
      const raw = await readFile(base + ".tsv", "utf8"),
        rows = raw.split(/\r?\n/),
        header = rows[0]!;
      for (let i = 0; i < batch.length; i++) {
        const lines = tsvLines(
          [
            header,
            ...rows
              .slice(1)
              .filter((row) => row.split("\t")[1] === String(i + 1)),
          ].join("\n"),
        );
        const words = lines.flatMap((l) => l.words),
          text = lines.map((l) => l.text).join(" ");
        out.set(batch[i]!.id, {
          text,
          words,
          confidence: words.length
            ? Math.min(...words.map((w) => w.confidence))
            : 0,
        });
      }
    }
  }
  return out;
}
