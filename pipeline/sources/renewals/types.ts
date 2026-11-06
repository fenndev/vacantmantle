/** Input facts, not rights conclusions. Unknown fields remain null. */
export type Category = "periodical" | "contribution";
export interface RenewalRecord {
  entryRef: string;
  renewalYear: number;
  category: Category;
  title: string;
  claimant: string | null;
  originalDate: string | null;
  rawText: string;
}
export interface ParseResult {
  records: RenewalRecord[];
  /** Includes unparseable/negative observations; never silently treated as a negative search. */
  rejected: { locator: string; reason: string; rawText: string }[];
}
export interface SourceSnapshot {
  id: string;
  name: string;
  url: string;
  retrievedAt: string;
  sha256: string;
  licence: string;
}
export function validRenewalYear(year: number): boolean {
  return Number.isInteger(year) && year >= 1958 && year <= 1991;
}
