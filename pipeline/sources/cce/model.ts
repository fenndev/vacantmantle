/** OCR system data, pinned upstream; not site/runtime application data. */
import { readFile, mkdir, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { sha, UA } from "./fetch.ts";
export const MODEL_REVISION = "ced78752cc61322fb554c280d13360b35b8684e4";
export const MODEL_SHA256 =
  "daa0c97d651c19fba3b25e81317cd697e9908c8208090c94c3905381c23fc047";
export const MODEL_URL = `https://raw.githubusercontent.com/tesseract-ocr/tessdata/${MODEL_REVISION}/eng.traineddata`;
export async function checkModel(dir: string): Promise<void> {
  let bytes;
  try {
    bytes = await readFile(join(dir, "eng.traineddata"));
  } catch {
    throw new Error(
      "Pinned OCR model missing; run node pipeline/sources/cce/model.ts CACHE_DIR/models/standard first",
    );
  }
  if (sha(bytes) !== MODEL_SHA256)
    throw new Error("OCR model checksum mismatch; stopped");
}
export async function installModel(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  try {
    await readFile(join(dir, "eng.traineddata"));
    await checkModel(dir);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const part = join(dir, "eng.traineddata.part");
  try {
    execFileSync(
      "curl",
      [
        "--fail",
        "--silent",
        "--show-error",
        "--max-time",
        "120",
        "--user-agent",
        UA,
        "--output",
        part,
        MODEL_URL,
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    if (sha(await readFile(part)) !== MODEL_SHA256)
      throw new Error("Downloaded OCR model checksum mismatch");
    await rename(part, join(dir, "eng.traineddata"));
  } finally {
    await rm(part, { force: true });
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  installModel(resolve(process.argv[2] ?? ".scans/cce/models/standard")).catch(
    (error) => {
      console.error(
        error instanceof Error ? error.message : "Model setup failed",
      );
      process.exitCode = 1;
    },
  );
