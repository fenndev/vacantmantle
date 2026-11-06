import type { DatabaseSync } from "node:sqlite";
import { GcdApi, type ApiSnapshot } from "./api.ts";
import { openDb } from "../../db.ts";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
export interface ApiIssue {
  publication_date?: string | null;
  key_date?: string | null;
  on_sale_date?: string | null;
  [key: string]: unknown;
}
/** Compare asserted dates only. Unknowns are not contradictions; dump facts never change. */
export function crossCheck(
  db: DatabaseSync,
  gcdId: number,
  snapshot: ApiSnapshot<ApiIssue>,
): {
  conflicts: number;
  refreshCandidates: { field: string; dump: string; api: string }[];
} {
  if (
    !Number.isSafeInteger(gcdId) ||
    gcdId <= 0 ||
    snapshot.url !== `https://www.comics.org/api/issue/${gcdId}/` ||
    !Number.isFinite(Date.parse(snapshot.retrievedAt)) ||
    !/^[a-f0-9]{64}$/.test(snapshot.sha256)
  )
    throw new Error("Invalid GCD API issue provenance");
  const issue = db
    .prepare(
      "SELECT id,key_date,cover_date,on_sale_date FROM issues WHERE gcd_id=?",
    )
    .get(gcdId) as
    | {
        id: number;
        key_date: string | null;
        cover_date: string | null;
        on_sale_date: string | null;
      }
    | undefined;
  if (!issue) throw new Error("API cross-check needs an existing dump issue");
  const characters = db
    .prepare("SELECT id FROM characters WHERE first_issue_id=?")
    .all(issue.id) as { id: number }[];
  const differences = [];
  for (const [local, api] of [
    ["key_date", "key_date"],
    ["cover_date", "publication_date"],
    ["on_sale_date", "on_sale_date"],
  ] as const) {
    const value = snapshot.data[api];
    if (value !== null && value !== undefined && typeof value !== "string")
      throw new Error(
        "Unknown API date representation; inspect cached raw record",
      );
    if (
      issue[local]?.trim() &&
      value?.trim() &&
      issue[local]!.trim() !== value.trim()
    )
      differences.push({ field: local, dump: issue[local], api: value });
  }
  const year = (text: string | null | undefined) => {
    const years = [...new Set(text?.match(/\b(?:18|19|20)\d{2}\b/g) ?? [])];
    return years.length === 1 ? Number(years[0]) : null;
  };
  // Use printed publication year when established, otherwise the sortable key.
  // On-sale dates do not select the publication year or its renewal window.
  const dumpYear = issue.cover_date?.match(/\b(?:18|19|20)\d{2}\b/)
    ? year(issue.cover_date)
    : year(issue.key_date);
  const apiYear = snapshot.data.publication_date?.match(/\b(?:18|19|20)\d{2}\b/)
    ? year(snapshot.data.publication_date)
    : year(snapshot.data.key_date);
  const yearChanged =
    dumpYear !== null && apiYear !== null && dumpYear !== apiYear;
  const refreshCandidates = differences.filter(
    (d) =>
      !yearChanged ||
      d.field === "on_sale_date" ||
      year(d.dump) !== dumpYear ||
      year(d.api) !== apiYear,
  );
  let inserted = 0;
  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO sources(id,name,url,licence,retrieved_at) VALUES('gcd-api','Grand Comics Database API','https://www.comics.org/api/','CC-BY-SA-4.0',?) ON CONFLICT(id) DO UPDATE SET retrieved_at=MAX(retrieved_at,excluded.retrieved_at)",
    ).run(snapshot.retrievedAt);
    const cite = db.prepare(
      "INSERT INTO provenance(entity,entity_id,field,source_id,source_record_id,retrieved_at) VALUES(?,?,?,'gcd-api',?,?) ON CONFLICT(entity,entity_id,field,source_id) DO UPDATE SET source_record_id=excluded.source_record_id,retrieved_at=excluded.retrieved_at",
    );
    const reference = JSON.stringify({
      url: snapshot.url,
      sha256: snapshot.sha256,
    });
    for (const field of ["name", "url", "licence", "retrieved_at"])
      cite.run("sources", "gcd-api", field, reference, snapshot.retrievedAt);
    if (yearChanged)
      for (const c of characters) {
        const detail = JSON.stringify({
          gcdIssueId: gcdId,
          dumpPublicationYear: dumpYear,
          apiPublicationYear: apiYear,
          differences,
        });
        inserted += Number(
          db
            .prepare(
              "INSERT OR IGNORE INTO character_signals(character_id,kind,detail,source_id) VALUES(?,'conflicting-records',?,'gcd-api')",
            )
            .run(c.id, detail).changes,
        );
        for (const field of ["character_id", "kind", "detail", "source_id"])
          cite.run(
            "character_signals",
            JSON.stringify([c.id, "conflicting-records", detail]),
            field,
            reference,
            snapshot.retrievedAt,
          );
      }
    db.exec("COMMIT");
    return { conflicts: inserted, refreshCandidates };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export async function crossCheckFirstIssues(
  db: DatabaseSync,
  client: GcdApi,
): Promise<{ checked: number; conflicts: number }> {
  const issues = db
    .prepare(
      "SELECT DISTINCT i.gcd_id FROM characters c JOIN issues i ON i.id=c.first_issue_id WHERE i.gcd_id IS NOT NULL ORDER BY i.gcd_id",
    )
    .all() as { gcd_id: number }[];
  let checked = 0,
    conflicts = 0;
  for (const issue of issues) {
    const record = await client.get<ApiIssue>(`/api/issue/${issue.gcd_id}/`);
    try {
      const result = crossCheck(db, issue.gcd_id, record);
      conflicts += result.conflicts;
      if (result.refreshCandidates.length)
        await client.queueReview(
          record,
          "refresh candidate: " + JSON.stringify(result.refreshCandidates),
        );
    } catch (error) {
      await client.queueReview(
        record,
        error instanceof Error ? error.message : "Unrecognized API issue",
      );
      throw new Error(
        "GCD API issue could not be cross-checked; queued for review",
      );
    }
    checked++;
  }
  return { checked, conflicts };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const dbPath = process.argv[2];
  if (!dbPath)
    throw new Error(
      "Use node pipeline/sources/gcd/cross-check.ts DATABASE [CACHE_DIR]",
    );
  const db = openDb(resolve(dbPath));
  crossCheckFirstIssues(
    db,
    new GcdApi({ cacheDir: resolve(process.argv[3] ?? ".cache/gcd/api") }),
  )
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => {
      console.error(
        e instanceof Error ? e.message : "GCD API cross-check failed",
      );
      process.exitCode = 1;
    })
    .finally(() => db.close());
}
