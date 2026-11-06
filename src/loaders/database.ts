import type { Loader } from "astro/loaders";
import { loadDatabaseSnapshot, loadDatabaseExclusions } from "../lib/database";

/** Release DB (VACANTMANTLE_DB) or an explicitly enabled local fixture preview. */
export function databaseLoader(): Loader {
  return {
    name: "vacant-mantle-sqlite",
    async load({ store, parseData, generateDigest, logger }) {
      const characters = loadDatabaseSnapshot();
      store.clear();
      for (const character of characters) {
        const data = await parseData({ id: character.slug, data: character });
        store.set({
          id: character.slug,
          data,
          digest: generateDigest(character),
        });
      }
      logger.info(
        `Loaded ${characters.length} screened database characters${characters.some((c) => c.fixture) ? " (synthetic fixture preview)" : ""}`,
      );
    },
  };
}

export function databaseExclusionLoader(): Loader {
  return {
    name: "vacant-mantle-unlisted-identities",
    async load({ store, parseData, generateDigest }) {
      store.clear();
      for (const slug of loadDatabaseExclusions()) {
        const data = await parseData({ id: slug, data: { slug } });
        store.set({ id: slug, data, digest: generateDigest(slug) });
      }
    },
  };
}
