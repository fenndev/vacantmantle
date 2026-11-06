import { describe, expect, it } from "vitest";
import {
  MissingReferenceError,
  resolveCharacter,
  rosterIndex,
  type ContentGraph,
} from "../src/lib/graph";
import { citations, countryName, formatPartialDate } from "../src/lib/format";
import { loadGraph } from "./helpers/load-content";

const graph = loadGraph();

function withCharacter(
  patch: Record<string, unknown>,
  id = "stardust",
): ContentGraph {
  const base = graph.characters.get(id);
  if (!base) throw new Error("fixture missing");
  const characters = new Map(graph.characters);
  characters.set(id, { id, data: { ...base.data, ...patch } });
  return { ...graph, characters };
}

describe("resolveCharacter", () => {
  it("bundles debut, territory assessments, revivals, related and cited sources", () => {
    const b = resolveCharacter(graph, "black-terror");
    expect(b.debut?.id).toBe("exciting-comics-9");
    expect(b.rights.map((r) => r.territory)).toEqual(["US"]);
    expect(b.revivals.map((r) => r.id)).toEqual(["black-terror-dark-years"]);
    expect(b.related.map((r) => r.id)).toEqual(["woman-in-red"]);
    expect(b.assets.map((a) => a.id)).toEqual(
      graph.assets
        .filter((a) => a.characterId === "black-terror")
        .map((a) => a.id),
    );
    expect(b.assets.every((a) => a.characterId === "black-terror")).toBe(true);
    // Sources from claims, debut, rights evidence and revivals are all resolved.
    for (const id of [
      "cbp-exciting-comics-9",
      "gcd-black-terror-exciting",
      "usco-circular-22",
      "dynamite-black-terror-dark-years",
    ])
      expect(b.sources.has(id), id).toBe(true);
    expect(b.sourceList.map((s) => s.label)).toEqual(
      [...b.sourceList.map((s) => s.label)].sort((a, c) =>
        a.localeCompare(c, "en", { numeric: true }),
      ),
    );
  });

  it("sorts multiple territories", () => {
    expect(
      resolveCharacter(graph, "ogon-bat").rights.map((r) => r.territory),
    ).toEqual(["JP", "US"]);
  });

  it("throws for unknown or draft characters", () => {
    expect(() => resolveCharacter(graph, "nobody")).toThrow(
      MissingReferenceError,
    );
    expect(() =>
      resolveCharacter(withCharacter({ editorialState: "draft" }), "stardust"),
    ).toThrow(/visible character/);
  });

  it("throws on dangling references instead of rendering undefined", () => {
    expect(() =>
      resolveCharacter(
        withCharacter({ debutPublicationId: "missing-issue" }),
        "stardust",
      ),
    ).toThrow(
      'characters/stardust references missing publication "missing-issue"',
    );
    expect(() =>
      resolveCharacter(withCharacter({ relatedIds: ["ghost"] }), "stardust"),
    ).toThrow(/character "ghost"/);
    expect(() =>
      resolveCharacter(
        withCharacter({ abilities: [{ text: "x", sourceIds: ["nope"] }] }),
        "stardust",
      ),
    ).toThrow(/source "nope"/);
  });

  it("omits draft characters from related and from the roster", () => {
    const g = withCharacter({ editorialState: "draft" }, "woman-in-red");
    expect(resolveCharacter(g, "black-terror").related).toEqual([]);
    expect(rosterIndex(g).map((e) => e.slug)).not.toContain("woman-in-red");
  });
});

describe("format helpers", () => {
  it("formats partial dates honestly", () => {
    expect(formatPartialDate("1939-12")).toBe("December 1939");
    expect(formatPartialDate("1941")).toBe("1941");
    expect(formatPartialDate("1940-03-05")).toBe("5 March 1940");
    expect(formatPartialDate(undefined)).toBe("Not established");
  });

  it("names countries", () => {
    expect(countryName("US")).toBe("United States");
    expect(countryName("JP")).toBe("Japan");
  });

  it("resolves citations in order and rejects unknown ids", () => {
    const c = citations(
      [
        "cbp-thrilling-comics-2",
        "wikipedia-woman-in-red",
        "cbp-thrilling-comics-2",
      ],
      graph.sources,
    );
    expect(c.map((x) => x.label)).toEqual(["S3", "S4"]);
    expect(c[0]?.anchor).toBe("#source-cbp-thrilling-comics-2");
    expect(() => citations(["nope"], graph.sources)).toThrow(/Unknown source/);
  });
});
