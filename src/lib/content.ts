/**
 * Astro-facing data access. Thin wrappers that load collections once per build
 * and delegate to the pure functions in `graph.ts`.
 */
import { getCollection, type CollectionEntry } from "astro:content";
import { applyEditorialFields, mergeDatabaseRoster } from "./database-roster";
import type { DatabaseCharacter } from "./database";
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
  const excluded = await getDatabaseExclusions();
  const order = rosterIndex(graph)
    .map((e) => e.slug)
    .filter((slug) => !excluded.has(slug));
  return order
    .map((slug) => graph.characters.get(slug))
    .filter((c): c is CharacterEntry => !!c && isVisible(c));
}

export async function getCharacterBundle(
  slug: string,
): Promise<CharacterBundle<CharacterEntry>> {
  if ((await getDatabaseExclusions()).has(slug))
    throw new Error(`Character is not listed: ${slug}`);
  return resolveCharacter(await getContentGraph(), slug);
}

export async function getSourceMap(): Promise<ReadonlyMap<string, Source>> {
  return (await getContentGraph()).sources;
}

/** Serializable roster index for the roster island. */
export async function buildRosterIndex(): Promise<RosterEntry[]> {
  return mergeDatabaseRoster(
    await getDatabaseCharacters(),
    rosterIndex(await getContentGraph()),
    await getDatabaseExclusions(),
  );
}

let databasePromise: Promise<DatabaseCharacter[]> | undefined;
/** Screened database records; synthetic rows only exist in explicit preview builds. */
export function getDatabaseCharacters(): Promise<DatabaseCharacter[]> {
  databasePromise ??= getCollection("databaseCharacters").then((entries) =>
    entries.map((e) => e.data),
  );
  return databasePromise;
}
let databaseIndexPromise: Promise<Map<string, DatabaseCharacter>> | undefined;
export async function getDatabaseCharacter(
  slug: string,
): Promise<DatabaseCharacter | null> {
  databaseIndexPromise ??= getDatabaseCharacters().then(
    (records) => new Map(records.map((c) => [c.slug, c])),
  );
  const database = (await databaseIndexPromise).get(slug);
  if (!database) return null;
  const editorial = (await getContentGraph()).characters.get(slug);
  if (!editorial || !isVisible(editorial)) return database;
  return applyEditorialFields(database, {
    name: editorial.data.name,
    originCountry: editorial.data.originCountry,
    aliases: editorial.data.aliases.map((a) => a.name),
    pitch: editorial.data.shortPitch,
    ...(editorial.body ? { overview: editorial.body } : {}),
  });
}
export async function hasEditorialCharacter(slug: string): Promise<boolean> {
  const c = (await getContentGraph()).characters.get(slug);
  return !!c && isVisible(c);
}
export async function getVerificationStandard() {
  return (await getCollection("verificationStandard"))[0];
}

let exclusionPromise: Promise<Set<string>> | undefined;
export function getDatabaseExclusions(): Promise<Set<string>> {
  exclusionPromise ??= getCollection("databaseExclusions").then(
    (entries) => new Set(entries.map((e) => e.id)),
  );
  return exclusionPromise;
}

let fixturePreviewPromise: Promise<boolean> | undefined;
export function isFixturePreview(): Promise<boolean> {
  fixturePreviewPromise ??= getDatabaseCharacters().then((records) =>
    records.some((c) => c.fixture),
  );
  return fixturePreviewPromise;
}
