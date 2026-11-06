/**
 * Astro-facing data access. Thin wrappers that load collections once per build
 * and delegate to the pure functions in `graph.ts`.
 */
import { getCollection, type CollectionEntry } from "astro:content";
import type { Source } from "../schemas";
import {
  isVisible,
  resolveCharacter,
  rosterIndex,
  type CharacterBundle,
  type ContentGraph,
} from "./graph";
import type { RosterEntry } from "./roster";

export type CharacterEntry = CollectionEntry<"characters">;
export type { CharacterBundle } from "./graph";

const byId = <T extends { id: string; data: unknown }>(entries: T[]) =>
  new Map(entries.map((e) => [e.id, e.data as T["data"]]));

let graphPromise: Promise<ContentGraph<CharacterEntry>> | undefined;

export function getContentGraph(): Promise<ContentGraph<CharacterEntry>> {
  graphPromise ??= (async () => {
    const [characters, publications, sources, rights, revivals, assets] =
      await Promise.all([
        getCollection("characters"),
        getCollection("publications"),
        getCollection("sources"),
        getCollection("rights"),
        getCollection("revivals"),
        getCollection("assets"),
      ]);
    return {
      characters: new Map(characters.map((c) => [c.id, c])),
      publications: byId(publications),
      sources: byId(sources),
      rights: rights.map((r) => r.data),
      revivals: revivals.map((r) => r.data),
      assets: assets.map((a) => a.data),
    };
  })();
  return graphPromise;
}

/** Non-draft characters, principal roster first, then research cases. */
export async function getVisibleCharacters(): Promise<CharacterEntry[]> {
  const graph = await getContentGraph();
  const order = rosterIndex(graph).map((e) => e.slug);
  return order
    .map((slug) => graph.characters.get(slug))
    .filter((c): c is CharacterEntry => !!c && isVisible(c));
}

export async function getCharacterBundle(
  slug: string,
): Promise<CharacterBundle<CharacterEntry>> {
  return resolveCharacter(await getContentGraph(), slug);
}

export async function getSourceMap(): Promise<ReadonlyMap<string, Source>> {
  return (await getContentGraph()).sources;
}

/** Serializable roster index for the roster island. */
export async function buildRosterIndex(): Promise<RosterEntry[]> {
  return rosterIndex(await getContentGraph());
}
