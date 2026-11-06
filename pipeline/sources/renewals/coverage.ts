import type { Category, RenewalRecord } from "./types.ts";
export interface CoveragePart {
  sourceId: string;
  renewalYear: number;
  category: Category;
  part: "jan-jun" | "jul-dec" | "annual";
  locator: string;
  /** Source's printed section count, not the number of rows returned by a search. */
  expectedEntries: number;
  parsedEntries: number;
  rejectedEntries: number;
  audited: boolean;
}
export interface CoverageRow {
  renewalYear: number;
  category: Category;
  status: "complete" | "partial" | "missing";
  note: string;
}
/** Every year × category is present. No coverage inferred from zero search hits. */
export function coverageMap(
  records: readonly RenewalRecord[],
  parts: readonly CoveragePart[] = [],
): CoverageRow[] {
  const rows: CoverageRow[] = [];
  for (let year = 1958; year <= 1991; year++)
    for (const category of ["periodical", "contribution"] as const) {
      const matching = parts.filter(
        (p) => p.renewalYear === year && p.category === category,
      );
      const audited = matching.filter(
        (p) =>
          p.audited &&
          p.sourceId !== "penn-firstperiod" &&
          Number.isInteger(p.expectedEntries) &&
          p.expectedEntries >= 0 &&
          p.expectedEntries === p.parsedEntries &&
          p.rejectedEntries === 0 &&
          p.locator.trim(),
      );
      const complete =
        audited.some((p) => p.part === "annual") ||
        ["jan-jun", "jul-dec"].every((part) =>
          audited.some((p) => p.part === part),
        );
      const positive = records.some(
        (r) => r.renewalYear === year && r.category === category,
      );
      const status = complete
        ? "complete"
        : positive || matching.length
          ? "partial"
          : "missing";
      const note = complete
        ? `Audited full-year section coverage: ${audited.map((p) => `${p.sourceId}: ${p.locator} (${p.parsedEntries}/${p.expectedEntries})`).join("; ")}`
        : status === "partial"
          ? "Some renewal entries/sections are available, but exhaustive full-year coverage is not established. Penn's earliest-renewal inventory is never complete coverage."
          : year >= 1978
            ? "No accessible exhaustive machine-readable Copyright Office renewal snapshot imported. CPRS search and absence of results do not establish negative coverage."
            : "No audited full-year transcription of this category imported. Scan availability does not establish machine-readable coverage.";
      rows.push({ renewalYear: year, category, status, note });
    }
  return rows;
}
