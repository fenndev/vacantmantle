/**
 * Referential integrity and evidence-policy guards for src/content.
 * Schema shape is validated by Astro at build time and again here, so a bad
 * record fails fast in `npm test` with a readable message.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  AssetSchema,
  CharacterSchema,
  PublicationSchema,
  RevivalSchema,
  RightsAssessmentSchema,
  SourceSchema,
} from "../src/schemas";

const ROOT = join(import.meta.dirname, "..", "src", "content");

function load<T>(dir: string, schema: { parse: (v: unknown) => T }) {
  const out = new Map<string, T>();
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

const characters = load("characters", CharacterSchema);
const publications = load("publications", PublicationSchema);
const sources = load("sources", SourceSchema);
const rights = load("rights", RightsAssessmentSchema);
const revivals = load("revivals", RevivalSchema);
const assets = load("assets", AssetSchema);

const has = (m: Map<string, unknown>, id: string) => m.has(id);

describe("content references resolve", () => {
  it("characters", () => {
    for (const [id, c] of characters) {
      if (c.debutPublicationId)
        expect(has(publications, c.debutPublicationId), `${id} debut`).toBe(
          true,
        );
      for (const r of c.relatedIds)
        expect(has(characters, r), `${id} related ${r}`).toBe(true);
      const cited = [
        ...c.sourceIds,
        ...[...c.creators, ...c.abilities, ...c.visualTraits].flatMap(
          (x) => x.sourceIds,
        ),
      ];
      for (const s of cited)
        expect(has(sources, s), `${id} source ${s}`).toBe(true);
    }
  });

  it("publications, rights, revivals, assets", () => {
    for (const [id, p] of publications)
      for (const s of p.sourceIds)
        expect(has(sources, s), `${id} -> ${s}`).toBe(true);
    for (const [id, r] of rights) {
      const target = {
        character: characters,
        publication: publications,
        asset: assets,
      }[r.subjectType];
      expect(has(target, r.subjectId), `${id} subject`).toBe(true);
      for (const s of r.evidenceIds)
        expect(has(sources, s), `${id} -> ${s}`).toBe(true);
    }
    for (const [id, v] of revivals) {
      expect(has(characters, v.characterId), `${id} character`).toBe(true);
      for (const s of v.sourceIds)
        expect(has(sources, s), `${id} -> ${s}`).toBe(true);
    }
    for (const [id, a] of assets) {
      expect(has(characters, a.characterId), `${id} character`).toBe(true);
      if (a.sourcePublicationId)
        expect(
          has(publications, a.sourcePublicationId),
          `${id} publication`,
        ).toBe(true);
    }
  });

  it("source labels are unique", () => {
    const labels = [...sources.values()].map((s) => s.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe("evidence policy guards", () => {
  it("every non-draft character has at least one rights assessment", () => {
    for (const [id, c] of characters) {
      if (c.editorialState === "draft") continue;
      const n = [...rights.values()].filter(
        (r) => r.subjectType === "character" && r.subjectId === id,
      ).length;
      expect(n, `${id} has no rights assessment`).toBeGreaterThan(0);
    }
  });

  it("trademark status is documented only with a recorded search", () => {
    for (const [id, r] of rights) {
      if (r.trademarkSearchStatus === "documented")
        expect(r.trademarkSearches.length, id).toBeGreaterThan(0);
      else expect(r.trademarkSearches, id).toEqual([]);
    }
  });

  it("evidence-reviewed status requires inspected evidence", () => {
    for (const [id, r] of rights) {
      if (r.status !== "evidence-reviewed") continue;
      const inspected = r.evidenceIds.some(
        (s) => sources.get(s)?.evidenceRole === "inspected",
      );
      expect(inspected, `${id} upgraded without inspected evidence`).toBe(true);
    }
  });

  it("research cases never enable downloads of historical material", () => {
    for (const [id, a] of assets) {
      const c = characters.get(a.characterId);
      if (c?.editorialState === "research-case" && !a.originalEditorial)
        expect(a.downloadEnabled, `${id}`).toBe(false);
    }
  });

  it("downloadable historical assets have a rights assessment of their own", () => {
    for (const [id, a] of assets) {
      if (!a.downloadEnabled || a.originalEditorial) continue;
      const own = [...rights.values()].some(
        (r) =>
          r.subjectType === "asset" &&
          r.subjectId === id &&
          r.status !== "disputed",
      );
      expect(own, `${id} needs an asset-level rights assessment`).toBe(true);
    }
  });
});
