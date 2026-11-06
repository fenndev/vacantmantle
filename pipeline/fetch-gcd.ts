/** CLI: node pipeline/fetch-gcd.ts [--dump snapshot.sqlite --retrieved-at ISO] [--db vacantmantle.sqlite] [--cache-dir .cache/gcd] */
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, open, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { openDb } from "./db.ts";
import { fetchGcd, fileHash } from "./sources/gcd/fetch.ts";
import { importGcd } from "./sources/gcd/import.ts";

export async function extractSqlite(
  zipPath: string,
  cacheDir: string,
): Promise<string> {
  // List first and stream a single known member; never expand arbitrary ZIP paths.
  const names = execFileSync("unzip", ["-Z1", zipPath], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
  })
    .trim()
    .split(/\r?\n/);
  const candidates = names.filter((n) => /\.(?:sqlite3?|db)$/i.test(n));
  if (candidates.length !== 1)
    throw new Error(
      "Expected exactly one SQLite database in the GCD ZIP (requires unzip)",
    );
  const member = candidates[0]!;
  if (
    isAbsolute(member) ||
    member.startsWith("-") ||
    /[?*\[\]]/.test(member) ||
    member.split(/[\\/]/).includes("..") ||
    /[\x00-\x1f]/.test(member)
  )
    throw new Error("Unsafe ZIP member");
  await mkdir(cacheDir, { recursive: true });
  const output = join(cacheDir, "snapshot.sqlite");
  const partial = `${output}.part`;
  const unzip = spawn("unzip", ["-p", zipPath, member], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const completed = new Promise<void>((resolve, reject) => {
    unzip.on("error", reject);
    unzip.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`unzip failed (${code})`)),
    );
  });
  try {
    await Promise.all([
      pipeline(unzip.stdout, createWriteStream(partial, { flags: "wx" })),
      completed,
    ]);
    const handle = await open(partial, "r");
    const header = Buffer.alloc(16);
    try {
      await handle.read(header, 0, 16, 0);
    } finally {
      await handle.close();
    }
    if (header.toString() !== "SQLite format 3\u0000")
      throw new Error("ZIP member is not a SQLite database");
    const { rename } = await import("node:fs/promises");
    await rename(partial, output);
    return output;
  } catch (error) {
    unzip.kill();
    await rm(partial, { force: true });
    throw error;
  }
}

async function main(args: string[]): Promise<void> {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (
      !flag ||
      !value ||
      !["--dump", "--retrieved-at", "--db", "--cache-dir"].includes(flag) ||
      flags.has(flag)
    )
      throw new Error(
        "Expected --dump PATH --retrieved-at ISO, --db PATH and/or --cache-dir PATH",
      );
    flags.set(flag, value);
  }
  const cacheDir = resolve(
    flags.get("--cache-dir") ??
      `.cache/gcd/${new Date().toISOString().slice(0, 10)}`,
  );
  let sourcePath = flags.get("--dump");
  let retrievedAt = flags.get("--retrieved-at");
  let snapshotHash: string;
  if (sourcePath) {
    if (!retrievedAt)
      throw new Error(
        "Local dumps require their original --retrieved-at timestamp",
      );
    sourcePath = resolve(sourcePath);
    snapshotHash = await fileHash(sourcePath);
  } else {
    const snapshot = await fetchGcd({
      cacheDir,
      username: process.env.GCD_USERNAME,
      password: process.env.GCD_PASSWORD,
    });
    retrievedAt = snapshot.retrievedAt;
    snapshotHash = snapshot.sha256;
    sourcePath = await extractSqlite(snapshot.path, cacheDir);
  }
  const output = resolve(flags.get("--db") ?? "vacantmantle.sqlite");
  if (output === sourcePath)
    throw new Error("Source and output databases must differ");
  await mkdir(dirname(output), { recursive: true });
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  const db = openDb(output);
  try {
    const counts = importGcd(source, db, { retrievedAt: retrievedAt! });
    console.log(
      JSON.stringify(
        { source: "gcd", snapshotSha256: snapshotHash, retrievedAt, counts },
        null,
        2,
      ),
    );
  } finally {
    source.close();
    db.close();
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : "GCD ingest failed");
    process.exitCode = 1;
  });
