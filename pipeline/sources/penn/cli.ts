import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { openDb } from "../../db.ts";
import { publicFetcher } from "../renewals/fetch.ts";
import { parseIndex, parseSerial, type Review } from "./parse.ts";
import { importIndex, importSerial } from "./store.ts";
const INDEX = "https://onlinebooks.library.upenn.edu/cce/firstperiod.html";
export async function run(
  args: string[],
  options: { fetch?: ReturnType<typeof publicFetcher> } = {},
) {
  const flags = new Map<string, string>();
  let comics = false;
  for (let i = 0; i < args.length; i++) {
    const key = args[i]!;
    if (key === "--comics") {
      comics = true;
      continue;
    }
    if (
      !["--slugs", "--db", "--cache-dir"].includes(key) ||
      !args[i + 1] ||
      flags.has(key)
    )
      throw new Error("Use --slugs a,b [--comics] --db FILE --cache-dir DIR");
    flags.set(key, args[++i]!);
  }
  const cacheDir = resolve(flags.get("--cache-dir") ?? ".scans/penn");
  const fetch = options.fetch ?? publicFetcher({ cacheDir });
  const index = await fetch(INDEX),
    rows = parseIndex(index.text);
  const slugs = flags.get("--slugs")?.split(",") ?? rows.map((r) => r.slug);
  if (slugs.some((s) => !s || !/^[a-z0-9_-]+$/.test(s)))
    throw new Error("Invalid cinfo slug");
  await mkdir(cacheDir, { recursive: true });
  const review: Review[] = [];
  const snapshots = [];
  // Fetch/parse before committing an index: a failed network stage does not
  // make the screen believe a partially loaded inventory is an exhaustive one.
  for (const slug of new Set(slugs)) {
    const snapshot = await fetch(
      `https://onlinebooks.library.upenn.edu/webbin/cinfo/${slug}?format=json`,
    );
    try {
      const parsed = parseSerial(slug, JSON.parse(snapshot.text));
      review.push(...parsed.review);
      if (parsed.serial && (!comics || parsed.serial.gcdSeriesId !== null))
        snapshots.push({ serial: parsed.serial, snapshot });
    } catch (error) {
      review.push({
        slug,
        field: "JSON",
        reason: error instanceof Error ? error.message : "Invalid JSON",
        raw: snapshot.text,
      });
    }
  }
  await writeFile(
    resolve(cacheDir, "review.json"),
    JSON.stringify(review, null, 2) + "\n",
  );
  if (review.some((r) => r.field === "JSON" || r.field === "title"))
    throw new Error(
      "Invalid serials queued for review; database left unchanged",
    );
  const db = openDb(resolve(flags.get("--db") ?? "vacantmantle.sqlite"));
  const counts = {
    indexSerials: rows.length,
    loadedSerials: 0,
    renewedIssues: 0,
    renewed: 0,
    "not-renewed": 0,
    unmatched: 0,
    queued: review.length,
  };
  try {
    importIndex(db, rows, index);
    for (const { serial, snapshot } of snapshots) {
      const tally = importSerial(db, serial, snapshot);
      counts.loadedSerials++;
      counts.renewedIssues += serial.renewed.length;
      for (const key of ["renewed", "not-renewed", "unmatched"] as const)
        counts[key] += tally[key];
    }
  } finally {
    db.close();
  }
  console.log(JSON.stringify(counts, null, 2));
  return counts;
}
if (
  process.argv[1] &&
  import.meta.url === new URL("file://" + resolve(process.argv[1])).href
)
  run(process.argv.slice(2)).catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Penn ingest failed",
    );
    process.exitCode = 1;
  });
