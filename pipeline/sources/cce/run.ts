/** Column-aware CCE ingest. All uncertain candidates and unsegmented text survive in review.json. */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { openDb } from "../../db.ts";
import { importRenewals } from "../renewals/store.ts";
import { archiveFetcher, sha } from "./fetch.ts";
import { ocrPage } from "./ocr.ts";
import { parseColumn, emptyContext, type CceEntry } from "./parse.ts";
export interface Volume {
  year: number;
  half: 1 | 2;
  identifier: string | null;
  title: string | null;
  firstLeaf: number | null;
  lastLeaf: number | null;
  verification: string;
  note: string;
}
export async function run(args: string[]) {
  const flags = new Map<string, string>();
  let offline = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--offline") {
      offline = true;
      continue;
    }
    if (
      !["--year", "--db", "--cache-dir", "--penn-index"].includes(args[i]!) ||
      !args[i + 1]
    )
      throw new Error(
        "Use --year YYYY --db FILE --cache-dir DIR --penn-index FILE [--offline]",
      );
    flags.set(args[i]!, args[++i]!);
  }
  const year = Number(flags.get("--year"));
  if (!Number.isInteger(year) || year < 1958 || year > 1977)
    throw new Error("Renewal year must be 1958–1977");
  const cache = resolve(flags.get("--cache-dir") ?? ".scans/cce");
  await mkdir(cache, { recursive: true });
  const manifest = JSON.parse(
    await readFile(
      new URL("../../../data/cce-volumes.json", import.meta.url),
      "utf8",
    ),
  ) as { volumes: Volume[] };
  const scopes = manifest.volumes.filter((v) => v.year === year);
  const volumes = [
    ...new Map(
      scopes
        .filter(
          (v) =>
            v.verification === "checked" &&
            v.identifier !== null &&
            v.firstLeaf !== null &&
            v.lastLeaf !== null,
        )
        .map((v) => [`${v.identifier}:${v.firstLeaf}:${v.lastLeaf}`, v]),
    ).values(),
  ];
  if (!volumes.length)
    throw new Error(
      "No verified renewal page ranges for this year; inspect the manifest review notes",
    );
  const fetch = archiveFetcher(join(cache, "raw"), { offline });
  const accepted: CceEntry[] = [],
    candidates: CceEntry[] = [],
    review: unknown[] = [],
    pages: {
      ref: string;
      sha256: string;
      retrievedAt: string;
      layoutConfidence: boolean;
      blank: boolean;
    }[] = [];
  let expected = 0,
    context = emptyContext();
  let accessStopped = false;
  for (const v of volumes) {
    context = emptyContext();
    expected += v.lastLeaf! - v.firstLeaf! + 1;
    const metadata = await fetch(
      `https://archive.org/metadata/${v.identifier}`,
    );
    const m = JSON.parse(await readFile(metadata.path, "utf8"));
    if (
      !/^ia[\w.-]*\.archive\.org$/.test(m.d1) ||
      !/^\/\d+\/items\/[a-z0-9-]+$/.test(m.dir)
    )
      throw new Error("Unrecognized IA image location");
    const zip = m.files.find(
      (f: { name: string }) => f.name === v.identifier + "_jp2.zip",
    );
    if (!zip) throw new Error("Missing original page archive");
    for (let leaf = v.firstLeaf!; leaf <= v.lastLeaf!; leaf++) {
      const ref = `${v.identifier}:n${leaf}`;
      if (accessStopped) {
        review.push({
          entryRef: ref,
          reason: "Not fetched after access refusal; manual review required",
        });
        continue;
      }
      try {
        const query = new URLSearchParams({
          zip: `${m.dir}/${zip.name}`,
          file: `${v.identifier}_jp2/${v.identifier}_${String(leaf).padStart(4, "0")}.jp2`,
          id: v.identifier!,
          scale: "1",
          rotate: "0",
        });
        const image = await fetch(
          `https://${m.d1}/BookReader/BookReaderImages.php?${query}`,
        );
        const ocr = await ocrPage(image.path, join(cache, "ocr"));
        const layoutBad = !ocr.layoutConfidence && !ocr.blank;
        pages.push({
          ref,
          sha256: image.sha256,
          retrievedAt: image.retrievedAt,
          layoutConfidence: ocr.layoutConfidence,
          blank: ocr.blank,
        });
        if (layoutBad)
          review.push({
            entryRef: ref,
            reason: "No reliable column gutters",
            sourceSha256: image.sha256,
          });
        for (const col of ocr.columns) {
          const parsed = parseColumn(
            col.lines,
            ref + `:col${col.column}`,
            context,
            80,
            year,
          );
          context = parsed.context;
          for (const entry of parsed.entries) {
            if (layoutBad) entry.reasons.push("Unreliable column layout");
            if (entry.renewalDate?.slice(0, 4) !== String(year))
              entry.reasons.push("Renewal year not established by this volume");
            candidates.push(entry);
            if (entry.reasons.length) review.push(entry);
            else accepted.push(entry);
          }
          review.push(...parsed.unparsed);
        }
        console.log(
          ref,
          JSON.stringify({
            columns: ocr.columns.length,
            candidates: candidates.length,
            accepted: accepted.length,
            review: review.length,
          }),
        );
      } catch (error) {
        if (/refused \((?:401|403|429)\)|challenge/i.test(String(error)))
          accessStopped = true;
        review.push({
          entryRef: ref,
          reason: "Page acquisition/OCR failed",
          error: error instanceof Error ? error.message : String(error),
        });
        console.log(ref, "queued failed page");
      }
    }
  }
  await writeFile(
    join(cache, `${year}-entries.json`),
    JSON.stringify(candidates, null, 2) + "\n",
  );
  await writeFile(
    join(cache, `${year}-review.json`),
    JSON.stringify(review, null, 2) + "\n",
  );
  const sourceId = `cce-ia-${year}`;
  const corpusHash = sha(JSON.stringify(pages));
  const db = openDb(resolve(flags.get("--db") ?? "vacantmantle.sqlite"));
  try {
    importRenewals(
      db,
      {
        id: sourceId,
        name: `Catalog of Copyright Entries, Part 2: Periodicals (${year}), IA scans`,
        url: `https://archive.org/details/${volumes[0]?.identifier ?? ""}`,
        licence: "public-record",
        retrievedAt:
          pages
            .map((p) => p.retrievedAt)
            .sort()
            .at(-1) ?? new Date().toISOString(),
        sha256: corpusHash,
      },
      {
        records: accepted.map((e) => ({
          entryRef: e.entryRef,
          renewalYear: year,
          category: e.category,
          title: e.title!,
          claimant: e.claimant,
          originalDate: e.originalDate,
          rawText: e.rawText,
        })),
        rejected: [],
      },
    );
    const prov = db.prepare(
      `INSERT OR REPLACE INTO provenance(entity,entity_id,field,source_id,source_record_id,retrieved_at) VALUES(?,?,?,?,?,?)`,
    );
    for (const e of accepted) {
      const row = db
        .prepare("SELECT id FROM renewals WHERE source_id=? AND entry_ref=?")
        .get(sourceId, e.entryRef) as { id: number };
      for (const field of [
        "original_registration",
        "renewal_registration",
        "renewal_date",
        "issue_designation",
        "normalizations",
        "confidence",
      ])
        prov.run(
          "renewals",
          String(row.id),
          field,
          sourceId,
          JSON.stringify({
            entryRef: e.entryRef,
            headingRef: e.headingRef,
            originalRegistration: e.originalRegistration,
            renewalRegistration: e.renewalRegistration,
            renewalDate: e.renewalDate,
            page: pages.find((p) => e.entryRef.startsWith(p.ref + ":")),
            issueDesignation: e.issueDesignation,
            normalizations: e.normalizations,
            confidence: e.confidence,
            corpusHash,
          }),
          pages.at(-1)?.retrievedAt ?? new Date().toISOString(),
        );
    }
    const status =
      pages.length === 0
        ? "missing"
        : scopes.length === 2 &&
            scopes.every((v) => v.verification === "checked") &&
            pages.length === expected &&
            review.length === 0
          ? "complete"
          : "partial";
    const note = JSON.stringify({
      pages: pages.length,
      expected,
      candidates: candidates.length,
      accepted: accepted.length,
      review: review.length,
      corpusHash,
      scope: "Part 2 periodicals only; contribution coverage not asserted",
    });
    db.prepare(
      `INSERT INTO renewal_coverage(renewal_year,category,status,note) VALUES(?,'periodical',?,?) ON CONFLICT(renewal_year,category) DO UPDATE SET status=excluded.status,note=excluded.note`,
    ).run(year, status, note);
    for (const field of ["renewal_year", "category", "status", "note"])
      prov.run(
        "renewal_coverage",
        `${year}:periodical`,
        field,
        sourceId,
        `IA page/column audit; SHA-256 ${corpusHash}`,
        pages.at(-1)?.retrievedAt ?? new Date().toISOString(),
      );
  } finally {
    db.close();
  }
  let recall: {
    expected: number;
    found: number;
    share: number | null;
    missing: string[];
    candidateFound: number;
    candidateShare: number | null;
  } | null = null;
  if (flags.has("--penn-index")) {
    const html = await readFile(resolve(flags.get("--penn-index")!), "utf8");
    const { parsePennFirstPeriod } = await import("../renewals/parsers.ts");
    const expectedTitles = [
      ...new Set(
        parsePennFirstPeriod(html)
          .records.filter(
            (r) => r.renewalYear === year && r.category === "periodical",
          )
          .map((r) => r.title),
      ),
    ];
    const normalize = (s: string) =>
      s
        .toUpperCase()
        .replace(/^(THE|A|AN)\s+/, "")
        .replace(/[^A-Z0-9]/g, "");
    const foundTitles = new Set(accepted.map((e) => normalize(e.title!)));
    const missing = expectedTitles.filter(
      (t) => !foundTitles.has(normalize(t)),
    );
    const candidateTitles = new Set(
      candidates.filter((e) => e.title).map((e) => normalize(e.title!)),
    );
    const candidateFound = expectedTitles.filter((t) =>
      candidateTitles.has(normalize(t)),
    ).length;
    recall = {
      candidateFound,
      candidateShare: expectedTitles.length
        ? candidateFound / expectedTitles.length
        : null,
      expected: expectedTitles.length,
      found: expectedTitles.length - missing.length,
      share: expectedTitles.length
        ? (expectedTitles.length - missing.length) / expectedTitles.length
        : null,
      missing,
    };
  }
  const summary = {
    year,
    expectedPages: expected,
    processedPages: pages.length,
    entriesParsed: candidates.length,
    accepted: accepted.length,
    queuedForReview: review.length,
    reviewCandidates: candidates.length - accepted.length,
    reviewBlocks: review.length - (candidates.length - accepted.length),
    unresolvedScopes: scopes.filter((v) => v.verification !== "checked"),
    recall,
    corpusHash,
  };
  await writeFile(
    join(cache, `${year}-report.json`),
    JSON.stringify({ summary, pages }, null, 2) + "\n",
  );
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}
if (
  process.argv[1] &&
  import.meta.url === new URL("file://" + resolve(process.argv[1])).href
)
  run(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : "CCE ingest failed");
    process.exitCode = 1;
  });
