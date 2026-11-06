/** Keep GCD's printed publication date, sale date and sortable key distinct. */
export interface IssueDate {
  coverDate: string | null;
  onSaleDate: string | null;
  keyDate: string | null;
  year: number | null;
  precision: "day" | "month" | "year" | "approximate" | "disputed" | null;
}
const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;
export function publicationDates(row: Record<string, unknown>): IssueDate {
  const coverDate = text(row.publication_date);
  const onSaleDate = text(row.on_sale_date);
  const keyDate = text(row.key_date);
  const years = [
    ...new Set(coverDate?.match(/\b(?:18|19|20)\d{2}\b/g) ?? []),
  ].map(Number);
  const keyYear = /^(?:18|19|20)\d{2}/.test(keyDate ?? "")
    ? Number(keyDate!.slice(0, 4))
    : null;
  const year = years.length === 1 ? years[0]! : keyYear;
  let precision: IssueDate["precision"] = coverDate ? "approximate" : null;
  if (/^\d{4}$/.test(coverDate ?? "")) precision = "year";
  if (
    /^(?:\d{4}-\d{2}|(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4})$/i.test(
      coverDate ?? "",
    )
  )
    precision = "month";
  if (/^\d{4}-\d{2}-\d{2}$/.test(coverDate ?? "")) precision = "day";
  // A key date can select a year, but is not a precise printed cover date.
  if (!coverDate && keyYear !== null) precision = "approximate";
  if (
    years.length > 1 ||
    (years.length === 1 && keyYear !== null && year !== keyYear)
  )
    precision = "disputed";
  return { coverDate, onSaleDate, keyDate, year, precision };
}
/** Interval rather than pretending 00 month/day is an exact publication day. */
export function publicationInterval(date: IssueDate): [string, string] | null {
  if (date.year === null) return null;
  const match = /^(\d{4})[-.](\d{2})[-.](\d{2})$/.exec(date.keyDate ?? "");
  if (!match || Number(match[1]) !== date.year || date.precision === "disputed")
    return [`${date.year}-01-01`, `${date.year}-12-31`];
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12)
    return [`${date.year}-01-01`, `${date.year}-12-31`];
  const prefix = `${date.year}-${String(month).padStart(2, "0")}`;
  if (day < 1 || day > 31) return [`${prefix}-01`, `${prefix}-31`];
  return [
    `${prefix}-${String(day).padStart(2, "0")}`,
    `${prefix}-${String(day).padStart(2, "0")}`,
  ];
}
