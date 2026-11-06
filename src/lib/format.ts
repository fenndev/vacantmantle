/** Display helpers shared by pages. Pure and locale-stable (en). */
import type { RightsStatus, Source } from "../schemas";

export const NOT_ESTABLISHED = "Not established";

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

/** "US" → "United States". Falls back to the code. */
export function countryName(code: string): string {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "1939-12" → "December 1939"; "1940-03-05" → "5 March 1940"; missing → "Not established". */
export function formatPartialDate(value: string | null | undefined): string {
  if (!value) return NOT_ESTABLISHED;
  const [y, m, d] = value.split("-");
  const month = m ? MONTHS[Number(m) - 1] : undefined;
  if (!y || (m && !month)) return value;
  if (!month) return y;
  return d ? `${Number(d)} ${month} ${y}` : `${month} ${y}`;
}

export const STATUS_LABELS: Record<RightsStatus, string> = {
  "research-pending": "Research pending",
  "archive-supported": "Archive-supported",
  "evidence-reviewed": "Evidence reviewed",
  disputed: "Disputed",
};

export const EVIDENCE_ROLE_LABELS: Record<Source["evidenceRole"], string> = {
  inspected: "Inspected",
  "metadata-only": "Listing or record only",
  "discovery-lead": "Discovery lead",
};

export interface Citation {
  id: string;
  label: string;
  title: string;
  url: string;
  /** In-page anchor for the sources section, e.g. "#source-cbp-fantastic-comics-1". */
  anchor: string;
}

export function sourceAnchor(id: string): string {
  return `source-${id}`;
}

/** Resolve source ids to citation labels in the order given. Throws on unknown ids. */
export function citations(
  ids: readonly string[],
  sources: ReadonlyMap<string, Source>,
): Citation[] {
  return [...new Set(ids)].map((id) => {
    const s = sources.get(id);
    if (!s) throw new Error(`Unknown source "${id}"`);
    return {
      id,
      label: s.label,
      title: s.title,
      url: s.url,
      anchor: `#${sourceAnchor(id)}`,
    };
  });
}
