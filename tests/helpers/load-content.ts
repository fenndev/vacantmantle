/** Load and validate src/content from disk, mirroring Astro's glob loaders. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  AssetSchema,
  CharacterSchema,
  PublicationSchema,
  RevivalSchema,
  RightsAssessmentSchema,
  SourceSchema,
} from "../../src/schemas";
import type { CharacterNode, ContentGraph } from "../../src/lib/graph";

const ROOT = join(import.meta.dirname, "..", "..", "src", "content");

export function load<T>(
  dir: string,
  schema: { parse: (v: unknown) => T },
): Map<string, T> {
  const out = new Map<string, T>();
  // Git does not track empty directories; a missing one is an empty collection.
  if (!existsSync(join(ROOT, dir))) return out;
  for (const file of readdirSync(join(ROOT, dir))) {
    const ext = extname(file);
    if (ext !== ".json" && ext !== ".md") continue;
    const raw = readFileSync(join(ROOT, dir, file), "utf8");
    let data: unknown;
    if (ext === ".md") {
      const m = raw.match(/^---\n([\s\S]*?)\n---/);
      if (!m) throw new Error(`${dir}/${file}: missing frontmatter`);
      data = parseYaml(m[1] ?? "");
    } else {
      data = JSON.parse(raw);
    }
    const id = basename(file, ext);
    try {
      out.set(id, schema.parse(data));
    } catch (e) {
      throw new Error(`${dir}/${file}: ${String(e)}`);
    }
    const declared = (data as { id?: unknown }).id;
    if (declared !== undefined && declared !== id) {
      throw new Error(`${dir}/${file}: id "${String(declared)}" != file name`);
    }
  }
  return out;
}

export function loadContent() {
  return {
    characters: load("characters", CharacterSchema),
    publications: load("publications", PublicationSchema),
    sources: load("sources", SourceSchema),
    rights: load("rights", RightsAssessmentSchema),
    revivals: load("revivals", RevivalSchema),
    assets: load("assets", AssetSchema),
  };
}

/** The real content as a ContentGraph, as `src/lib/content.ts` would build it. */
export function loadGraph(): ContentGraph<CharacterNode> {
  const c = loadContent();
  return {
    characters: new Map(
      [...c.characters].map(([id, data]) => [id, { id, data }]),
    ),
    publications: c.publications,
    sources: c.sources,
    rights: [...c.rights.values()],
    revivals: [...c.revivals.values()],
    assets: [...c.assets.values()],
  };
}
