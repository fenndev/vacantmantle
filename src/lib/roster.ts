/**
 * Roster index, filtering and URL state. Pure functions with no Astro imports,
 * so they run in the Svelte island, at build time and in Vitest alike.
 */
import type { Archetype, EditorialState, RightsStatus } from "../schemas";
import type { VerificationScreen } from "./database";

export const ARCHETYPES = [
  "cosmic",
  "street-level",
  "mystery-man",
  "science-hero",
  "supernatural",
  "masked-vigilante",
  "villain",
] as const satisfies readonly Archetype[];

export const RIGHTS_STATUSES = [
  "research-pending",
  "archive-supported",
  "evidence-reviewed",
  "disputed",
] as const satisfies readonly RightsStatus[];

/** How research cases are treated in results. */
export const CASE_MODES = ["include", "exclude", "only"] as const;
export type CaseMode = (typeof CASE_MODES)[number];

export interface TerritoryStatus {
  territory: string;
  status: RightsStatus;
}

/** Small, serializable record passed to the roster island. No long-form text. */
export interface RosterEntry {
  slug: string;
  verification?: VerificationScreen;
  firstAppearanceLabel?: string;
  fixture?: boolean;
  name: string;
  /** Aliases and civilian name, for search and display. */
  aliases: string[];
  summary: string;
  originCountry: string;
  /** Year used for display and decade filtering; null if not established. */
  debutYear: number | null;
  /** Human display string for the debut (may be a range like "c. 1930–1931"). */
  debutLabel: string | null;
  decade: number | null;
  archetypes: Archetype[];
  /** One entry per assessed territory. Empty means no assessment exists. */
  assessments: TerritoryStatus[];
  researchCase: boolean;
  featured: boolean;
}

export interface RosterState {
  q: string;
  country: string | null;
  decade: number | null;
  archetype: Archetype | null;
  status: RightsStatus | null;
  cases: CaseMode;
}

export const EMPTY_STATE: Readonly<RosterState> = Object.freeze({
  q: "",
  country: null,
  decade: null,
  archetype: null,
  status: null,
  cases: "include",
});

// ---------------------------------------------------------------------------
// Building entries
// ---------------------------------------------------------------------------

export interface RosterEntryInput {
  slug: string;
  name: string;
  civilianName?: string | undefined;
  aliases: { name: string }[];
  shortPitch: string;
  originCountry: string;
  archetypes: Archetype[];
  editorialState: EditorialState;
  featured: boolean;
  debutDisplay?: string | undefined;
  /** `displayYear` of the debut publication, if there is one. */
  debutYear?: number | undefined;
  assessments: TerritoryStatus[];
}

export function decadeOf(year: number | null | undefined): number | null {
  return typeof year === "number" ? Math.floor(year / 10) * 10 : null;
}

export function buildRosterEntry(input: RosterEntryInput): RosterEntry {
  const aliases = [
    ...(input.civilianName ? [input.civilianName] : []),
    ...input.aliases.map((a) => a.name),
  ].filter((a, i, all) => a !== input.name && all.indexOf(a) === i);

  const debutYear = input.debutYear ?? null;
  return {
    slug: input.slug,
    name: input.name,
    aliases,
    summary: input.shortPitch,
    originCountry: input.originCountry,
    debutYear,
    debutLabel:
      input.debutDisplay ?? (debutYear === null ? null : String(debutYear)),
    decade: decadeOf(debutYear),
    archetypes: [...input.archetypes],
    assessments: [...input.assessments].sort((a, b) =>
      a.territory.localeCompare(b.territory),
    ),
    researchCase: input.editorialState === "research-case",
    featured: input.featured,
  };
}

/** Sort key that ignores a leading English article ("The Black Terror" → "black terror"). */
export function sortKey(name: string): string {
  return name.replace(/^(the|a|an)\s+/i, "");
}

/** Stable roster order: principal entries first, then research cases; by name. */
export function sortRoster(entries: readonly RosterEntry[]): RosterEntry[] {
  return [...entries].sort(
    (a, b) =>
      Number(a.researchCase) - Number(b.researchCase) ||
      sortKey(a.name).localeCompare(sortKey(b.name), "en", {
        sensitivity: "base",
      }),
  );
}

// ---------------------------------------------------------------------------
// Search and filtering
// ---------------------------------------------------------------------------

/** Lowercase and strip diacritics so "ogon" matches "Ōgon". */
export function normalizeText(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

function haystack(entry: RosterEntry): string {
  return normalizeText(
    [entry.name, ...entry.aliases, entry.summary].join(" \u0000 "),
  );
}

export function matchesQuery(entry: RosterEntry, q: string): boolean {
  const terms = normalizeText(q).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const text = haystack(entry);
  return terms.every((t) => text.includes(t));
}

export function filterRoster(
  entries: readonly RosterEntry[],
  state: RosterState,
): RosterEntry[] {
  return entries.filter(
    (e) =>
      (state.cases === "include" ||
        (state.cases === "only" ? e.researchCase : !e.researchCase)) &&
      (state.country === null || e.originCountry === state.country) &&
      (state.decade === null || e.decade === state.decade) &&
      (state.archetype === null || e.archetypes.includes(state.archetype)) &&
      (state.status === null ||
        e.assessments.some((a) => a.status === state.status)) &&
      matchesQuery(e, state.q),
  );
}

export function isEmptyState(state: RosterState): boolean {
  return serializeRosterQuery(state) === "";
}

// ---------------------------------------------------------------------------
// URL state
// ---------------------------------------------------------------------------

const QUERY_KEYS = [
  "q",
  "country",
  "decade",
  "archetype",
  "status",
  "cases",
] as const;

function pick<T extends string>(
  allowed: readonly T[],
  value: string | null,
): T | null {
  return value !== null && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

/**
 * Parse URL query parameters. Unknown keys and invalid values are ignored
 * (dropped to the default) rather than producing an error or an empty roster.
 */
export function parseRosterQuery(params: URLSearchParams): RosterState {
  const country = params.get("country")?.toUpperCase() ?? null;
  const decadeRaw = params.get("decade");
  const decade =
    decadeRaw !== null &&
    /^\d{4}$/.test(decadeRaw) &&
    Number(decadeRaw) % 10 === 0
      ? Number(decadeRaw)
      : null;
  return {
    q: (params.get("q") ?? "").trim().slice(0, 100),
    country: country !== null && /^[A-Z]{2}$/.test(country) ? country : null,
    decade,
    archetype: pick(ARCHETYPES, params.get("archetype")),
    status: pick(RIGHTS_STATUSES, params.get("status")),
    cases: pick(CASE_MODES, params.get("cases")) ?? "include",
  };
}

/** Serialize to a query string without a leading "?". Defaults are omitted. */
export function serializeRosterQuery(state: RosterState): string {
  const params = new URLSearchParams();
  const values: Record<(typeof QUERY_KEYS)[number], string | null> = {
    q: state.q.trim() || null,
    country: state.country,
    decade: state.decade === null ? null : String(state.decade),
    archetype: state.archetype,
    status: state.status,
    cases: state.cases === "include" ? null : state.cases,
  };
  for (const key of QUERY_KEYS) {
    const v = values[key];
    if (v !== null) params.set(key, v);
  }
  return params.toString();
}

// ---------------------------------------------------------------------------
// Facets
// ---------------------------------------------------------------------------

export interface FacetOption<T> {
  value: T;
  count: number;
}

export interface RosterFacets {
  countries: FacetOption<string>[];
  decades: FacetOption<number>[];
  archetypes: FacetOption<Archetype>[];
  statuses: FacetOption<RightsStatus>[];
  researchCases: number;
}

function tally<T>(values: T[]): Map<T, number> {
  const m = new Map<T, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return m;
}

/** Options that actually occur in the data, with counts over all entries. */
export function facetOptions(entries: readonly RosterEntry[]): RosterFacets {
  const countries = tally(entries.map((e) => e.originCountry));
  const decades = tally(
    entries.flatMap((e) => (e.decade === null ? [] : [e.decade])),
  );
  const archetypes = tally(entries.flatMap((e) => e.archetypes));
  // Count each character once per status, even if assessed in several territories.
  const statuses = tally(
    entries.flatMap((e) => [...new Set(e.assessments.map((a) => a.status))]),
  );

  return {
    countries: [...countries]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => a.value.localeCompare(b.value)),
    decades: [...decades]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => a.value - b.value),
    archetypes: ARCHETYPES.filter((a) => archetypes.has(a)).map((value) => ({
      value,
      count: archetypes.get(value) ?? 0,
    })),
    statuses: RIGHTS_STATUSES.filter((s) => statuses.has(s)).map((value) => ({
      value,
      count: statuses.get(value) ?? 0,
    })),
    researchCases: entries.filter((e) => e.researchCase).length,
  };
}
