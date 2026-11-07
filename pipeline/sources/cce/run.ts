import { checkModel } from "./model.ts";
import { reviewBuckets } from "./metrics.ts";
import { pageLines } from "./page-lines.ts";
import {
  emptyGrammar,
  parseGrammar,
  checkRuns,
  type GrammarEntry,
} from "./grammar.ts";
import { loadVision, agree } from "./agreement.ts";
/** Column-aware CCE ingest. All uncertain candidates and unsegmented text survive in review.json. */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { openDb } from "../../db.ts";
import { importRenewals } from "../renewals/store.ts";
import { archiveFetcher, sha } from "./fetch.ts";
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
export async function run(args: string[]): Promise<unknown> {
  const flags = new Map<string, string>();
  let offline = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--offline") {
      offline = true;
      continue;
    }
    if (
      ![
        "--year",
        "--years",
        "--db",
        "--cache-dir",
        "--penn-index",
        "--transcriptions",
      ].includes(args[i]!) ||
      !args[i + 1]
    )
      throw new Error(
        "Use --year YYYY or --years YYYY,YYYY; --db FILE --cache-dir DIR --penn-index FILE --transcriptions DIR [--offline]",
      );
    flags.set(args[i]!, args[++i]!);
  }
  if (flags.has("--years")) {
    if (flags.has("--year")) throw new Error("Use --year or --years, not both");
    const years = flags
      .get("--years")!
      .split(",")
      .map((s) => s.trim());
    if (
      years.some(
        (s) => !/^\d{4}$/.test(s) || Number(s) < 1958 || Number(s) > 1977,
      )
    )
      throw new Error("Invalid comma-separated years");
    const rest = args.filter(
      (arg, i) => arg !== "--years" && args[i - 1] !== "--years",
    );
    const results = [];
    for (const y of new Set(years))
      results.push(await run([...rest, "--year", y]));
    return results;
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
  await checkModel(join(cache, "models/standard"));
  const fetch = archiveFetcher(join(cache, "raw"), { offline });
  const accepted: GrammarEntry[] = [],
    candidates: GrammarEntry[] = [],
    review: unknown[] = [],
    pages: {
      ref: string;
      sha256: string;
      retrievedAt: string;
      layoutConfidence: boolean;
      blank: boolean;
    }[] = [];
  let expected = 0,
    context = emptyGrammar();
  let accessStopped = false;
  for (const v of volumes) {
    context = emptyGrammar();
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
          code: "grammar",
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
        const ocr = await pageLines(image.path, join(cache, "lines"), ref);
        await writeFile(
          join(cache, `${year}-${v.identifier}-n${leaf}-lines.json`),
          JSON.stringify(ocr, null, 2) + "\n",
        );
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
            code: "grammar",
            reason: "No reliable column gutters",
            sourceSha256: image.sha256,
          });
        const parsed = parseGrammar(ocr.lines, context, year, image.sha256);
        context = parsed.context;
        for (const entry of parsed.entries) {
          if (layoutBad) entry.reasons.push("Unreliable column layout");
          candidates.push(entry);
        }
        review.push(...parsed.review);
        console.log(
          ref,
          JSON.stringify({
            lines: ocr.lines.length,
            candidates: candidates.length,
            review: review.length,
          }),
        );
      } catch (error) {
        if (/refused \((?:401|403|429)\)|challenge/i.test(String(error)))
          accessStopped = true;
        review.push({
          entryRef: ref,
          code: "grammar",
          reason: "Page acquisition/OCR failed",
          error: error instanceof Error ? error.message : String(error),
        });
        if (context.pending)
          review.push({
            code: "grammar",
            entryRef: context.pending.line.ref,
            reason: "Interrupted entry before failed page",
            pending: context.pending,
          });
        context = emptyGrammar();
        console.log(ref, "queued failed page");
      }
    }
  }
  if (context.pending)
    review.push({
      code: "grammar",
      entryRef: context.pending.line.ref,
      reason: "Unterminated issue at end of year",
      pending: context.pending,
    });
  const runBreaks = new Set(checkRuns(candidates, year).map((r) => r.entryRef));
  for (const entry of candidates) {
    if (!entry.reasons.length) accepted.push(entry);
    else
      review.push({
        code: runBreaks.has(entry.entryRef)
          ? "run-break"
          : entry.reasons.some((r) => /confidence/i.test(r))
            ? "low-confidence"
            : "grammar",
        entryRef: entry.entryRef,
        reason: entry.reasons.join("; "),
        ocr: entry,
      });
  }
  const ocrReview = [...review];
  const vision = await loadVision(
    resolve(flags.get("--transcriptions") ?? "data/cce-transcriptions"),
  );
  const processedHashes = new Set(pages.map((p) => p.sha256));
  const agreement = agree(
    candidates,
    vision.pages.filter((p) => processedHashes.has(p.imageSha256)),
  );
  const agreed = agreement.accepted.map((a) => a.entry);
  review.push(
    ...vision.review,
    ...agreement.review.map((r) => ({ ...r, stage: "agreement" })),
  );
  const grouped = Object.groupBy(
    review,
    (r) => (r as { code?: string }).code ?? "grammar",
  );
  await writeFile(
    join(cache, `${year}-review-by-reason.json`),
    JSON.stringify(grouped, null, 2) + "\n",
  );
  await writeFile(
    join(cache, `${year}-entries.json`),
    JSON.stringify(candidates, null, 2) + "\n",
  );
  await writeFile(
    join(cache, `${year}-review.json`),
    JSON.stringify(review, null, 2) + "\n",
  );
  for (const page of pages) {
    const items = review.filter((item) => {
      const r = item as {
        entryRef?: string;
        imageSha256?: string;
        ocr?: GrammarEntry;
      };
      return (
        r.entryRef?.startsWith(page.ref + ":") ||
        r.imageSha256 === page.sha256 ||
        r.ocr?.lineRefs.some((ref) => ref.startsWith(page.ref + ":"))
      );
    });
    await writeFile(
      join(cache, `${year}-${page.ref.replace(":", "-")}-review.json`),
      JSON.stringify(
        Object.groupBy(
          items,
          (r) => (r as { code?: string }).code ?? "grammar",
        ),
        null,
        2,
      ) + "\n",
    );
  }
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
        records: agreed.map((e) => ({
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
    for (const matched of agreement.accepted) {
      const e = matched.entry;
      const row = db
        .prepare("SELECT id FROM renewals WHERE source_id=? AND entry_ref=?")
        .get(sourceId, e.entryRef) as { id: number };
      for (const field of [
        "id",
        "source_id",
        "entry_ref",
        "renewal_year",
        "category",
        "title",
        "claimant",
        "original_date",
        "raw_text",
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
            method: "ocr+vision-agree",
            ocrRef: e.entryRef,
            visionRef: matched.visionRef,
            titleMatch: matched.titleMatch,
            ocr: matched.ocr,
            vision: matched.vision,
            imageSha256: e.imageSha256,
            lineRefs: e.lineRefs,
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
      ocrAccepted: accepted.length,
      agreementAccepted: agreed.length,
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
    queuedForReview: ocrReview.length,
    reasonBuckets: reviewBuckets(ocrReview),
    agreementAccepted: agreed.length,
    agreementQueued: agreement.review.length,
    agreementReasonBuckets: reviewBuckets(agreement.review),
    reviewCandidates: candidates.length - accepted.length,
    reviewBlocks: ocrReview.length - (candidates.length - accepted.length),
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
