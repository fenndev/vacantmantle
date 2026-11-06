/**
 * Resolve a character and everything it references into one bundle.
 * Pure: takes plain maps, so it is testable without Astro. `content.ts`
 * builds the graph from Astro collections.
 *
 * Any dangling reference throws `MissingReferenceError`, which fails the
 * build loudly instead of rendering `undefined`.
 */
import type {
  Asset,
  Character,
  Publication,
  Revival,
  RightsAssessment,
  Source,
} from "../schemas";
import { buildRosterEntry, sortRoster, type RosterEntry } from "./roster";

export class MissingReferenceError extends Error {
  constructor(
    readonly from: string,
    readonly collection: string,
    readonly id: string,
  ) {
    super(`${from} references missing ${collection} "${id}"`);
    this.name = "MissingReferenceError";
  }
}

/** Minimal shape of a character entry; Astro entries satisfy it. */
export interface CharacterNode {
  id: string;
  data: Character;
}

export interface ContentGraph<C extends CharacterNode = CharacterNode> {
  characters: ReadonlyMap<string, C>;
  publications: ReadonlyMap<string, Publication>;
  sources: ReadonlyMap<string, Source>;
  rights: readonly RightsAssessment[];
  revivals: readonly Revival[];
  assets: readonly Asset[];
}

export interface CharacterBundle<C extends CharacterNode = CharacterNode> {
  character: C;
  debut: Publication | null;
  /** Character-level assessments, sorted by territory. */
  rights: RightsAssessment[];
  revivals: Revival[];
  assets: Asset[];
  related: C[];
  /** Every source cited anywhere in the bundle, keyed by id. */
  sources: Map<string, Source>;
  /** Cited sources in a stable display order (by label number, then label). */
  sourceList: Source[];
}

export function isVisible(c: CharacterNode): boolean {
  return c.data.editorialState !== "draft";
}

function need<T>(
  map: ReadonlyMap<string, T>,
  collection: string,
  id: string,
  from: string,
): T {
  const v = map.get(id);
  if (v === undefined) throw new MissingReferenceError(from, collection, id);
  return v;
}

/** Natural sort for labels like S2 < S10. */
export function compareLabels(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

export function resolveCharacter<C extends CharacterNode>(
  graph: ContentGraph<C>,
  slug: string,
): CharacterBundle<C> {
  const character = need(graph.characters, "character", slug, "lookup");
  if (!isVisible(character))
    throw new MissingReferenceError("lookup", "visible character", slug);
  const from = `characters/${slug}`;
  const d = character.data;

  const debut = d.debutPublicationId
    ? need(graph.publications, "publication", d.debutPublicationId, from)
    : null;

  const rights = graph.rights
    .filter((r) => r.subjectType === "character" && r.subjectId === slug)
    .sort((a, b) => a.territory.localeCompare(b.territory));
  const revivals = graph.revivals.filter((r) => r.characterId === slug);
  const assets = graph.assets.filter((a) => a.characterId === slug);

  const related = d.relatedIds
    .map((id) => need(graph.characters, "character", id, from))
    .filter(isVisible);

  const citedIds = [
    ...d.sourceIds,
    ...[...d.creators, ...d.abilities, ...d.visualTraits].flatMap(
      (c) => c.sourceIds,
    ),
    ...(debut?.sourceIds ?? []),
    ...rights.flatMap((r) => [
      ...r.evidenceIds,
      ...(r.enforcementContext?.evidenceIds ?? []),
    ]),
    ...revivals.flatMap((r) => r.sourceIds),
  ];
  const sources = new Map<string, Source>();
  for (const id of citedIds)
    sources.set(id, need(graph.sources, "source", id, from));

  return {
    character,
    debut,
    rights,
    revivals,
    assets,
    related,
    sources,
    sourceList: [...sources.values()].sort((a, b) =>
      compareLabels(a.label, b.label),
    ),
  };
}

/** Serializable index for the roster island. Throws on dangling debut references. */
export function rosterIndex(graph: ContentGraph): RosterEntry[] {
  const entries = [...graph.characters.values()].filter(isVisible).map((c) => {
    const d = c.data;
    const debut = d.debutPublicationId
      ? need(
          graph.publications,
          "publication",
          d.debutPublicationId,
          `characters/${c.id}`,
        )
      : null;
    return buildRosterEntry({
      slug: c.id,
      name: d.name,
      civilianName: d.civilianName,
      aliases: d.aliases,
      shortPitch: d.shortPitch,
      originCountry: d.originCountry,
      archetypes: d.archetypes,
      editorialState: d.editorialState,
      featured: d.featured,
      debutDisplay: d.debutDisplay,
      debutYear: debut?.displayYear,
      assessments: graph.rights
        .filter((r) => r.subjectType === "character" && r.subjectId === c.id)
        .map((r) => ({ territory: r.territory, status: r.status })),
    });
  });
  return sortRoster(entries);
}
