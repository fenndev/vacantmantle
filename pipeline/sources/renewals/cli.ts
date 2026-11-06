/** Import one identified snapshot; never write a screen or infer negative coverage. */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../../db.ts";
import { publicFetcher } from "./fetch.ts";
import {
  parseCceText,
  parseCopyrightExport,
  parsePennFirstPeriod,
} from "./parsers.ts";
import type { CopyrightExportFields } from "./parsers.ts";
import { importRenewals, matchRenewals, writeCoverage } from "./store.ts";
import type { ParseResult, SourceSnapshot } from "./types.ts";

export async function run(args: readonly string[]): Promise<void> {
  const get = (flag: string) => {
    const i = args.indexOf(flag);
    return i < 0 ? undefined : args[i + 1];
  };
  if (args.includes("--help")) {
    console.log(
      "Usage: node pipeline/sources/renewals/cli.ts --db PATH --penn | --cce URL --volume TITLE --year YEAR --section periodicals|books-contributions | --export JSON --fields JSON --source-url URL --source-id ID\nSee docs/research/RENEWAL_SOURCES.md. Uses cached public requests and stops on robots/access denial.",
    );
    return;
  }
  const dbPath = get("--db");
  if (!dbPath) throw new Error("--db PATH is required");
  const cacheDir = join(dirname(fileURLToPath(import.meta.url)), "cache");
  await mkdir(cacheDir, { recursive: true });
  const fetch = publicFetcher({ cacheDir });
  let snapshot: SourceSnapshot;
  let parsed: ParseResult;
  if (args.includes("--penn")) {
    const data = await fetch(
      "https://onlinebooks.library.upenn.edu/cce/firstperiod.html",
    );
    snapshot = {
      id: "penn-firstperiod",
      name: "Penn Libraries first copyright renewals for periodicals (John Mark Ockerbloom et al.)",
      url: data.url,
      retrievedAt: data.retrievedAt,
      sha256: data.sha256,
      licence: "public-record",
    };
    parsed = parsePennFirstPeriod(data.text);
  } else if (get("--cce")) {
    const url = get("--cce")!;
    const title = get("--volume");
    const year = Number(get("--year"));
    const section = get("--section");
    if (
      !title ||
      !["periodicals", "books-contributions"].includes(section ?? "")
    )
      throw new Error(
        "CCE needs --volume, --year and --section periodicals|books-contributions",
      );
    const data = await fetch(url);
    const id =
      "cce-" + createHash("sha256").update(url).digest("hex").slice(0, 16);
    snapshot = {
      id,
      name:
        title +
        " (US Copyright Office; Gutenberg/Distributed Proofreaders transcription)",
      url: data.url,
      retrievedAt: data.retrievedAt,
      sha256: data.sha256,
      licence: "public-record",
    };
    parsed = parseCceText(data.text, {
      title,
      renewalYear: year,
      section: section as "periodicals" | "books-contributions",
    });
  } else if (get("--export")) {
    const file = get("--export")!;
    const fields = get("--fields");
    const url = get("--source-url");
    const id = get("--source-id");
    if (
      !fields ||
      !url ||
      !id ||
      !/^https:\/\/(?:(?:www|publicrecords)\.)?copyright\.gov\//.test(url)
    )
      throw new Error(
        "A lawfully obtained export needs --fields JSON, official --source-url, and --source-id",
      );
    const text = await readFile(file, "utf8");
    snapshot = {
      id,
      name: "US Copyright Office permitted records export",
      url,
      retrievedAt: new Date().toISOString(),
      sha256: createHash("sha256").update(text).digest("hex"),
      licence: "public-record",
    };
    parsed = parseCopyrightExport(
      JSON.parse(text) as Record<string, unknown>[],
      JSON.parse(await readFile(fields, "utf8")) as CopyrightExportFields,
    );
  } else throw new Error("Choose --penn, --cce URL, or --export JSON");
  const db = openDb(resolve(dbPath));
  try {
    const imported = importRenewals(db, snapshot, parsed);
    writeCoverage(db, new Date().toISOString());
    const matches = matchRenewals(db);
    // Rejected raw observations remain auditable without pretending they are renewals.
    await writeFile(
      join(cacheDir, snapshot.sha256 + "-rejected.json"),
      JSON.stringify(parsed.rejected, null, 2) + "\n",
    );
    console.log(
      JSON.stringify(
        {
          source: snapshot.id,
          sha256: snapshot.sha256,
          ...imported,
          ...matches,
          coverage:
            "68 year/category rows; complete only with separate section audits",
        },
        null,
        2,
      ),
    );
  } finally {
    db.close();
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await run(process.argv.slice(2));
