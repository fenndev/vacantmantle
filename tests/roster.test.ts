import { describe, expect, it } from "vitest";
import { rosterIndex } from "../src/lib/graph";
import {
  EMPTY_STATE,
  buildRosterEntry,
  decadeOf,
  facetOptions,
  filterRoster,
  isEmptyState,
  parseRosterQuery,
  serializeRosterQuery,
  type RosterEntry,
  type RosterState,
} from "../src/lib/roster";
import { loadGraph } from "./helpers/load-content";

const roster = rosterIndex(loadGraph());
const slugs = (entries: RosterEntry[]) => entries.map((e) => e.slug);
const state = (patch: Partial<RosterState>): RosterState => ({
  ...EMPTY_STATE,
  ...patch,
});
const run = (patch: Partial<RosterState>) =>
  slugs(filterRoster(roster, state(patch)));

describe("rosterIndex (real content)", () => {
  it("lists principal entries before research cases", () => {
    expect(slugs(roster)).toEqual([
      "black-terror",
      "stardust",
      "woman-in-red",
      "ogon-bat",
    ]);
  });

  it("is serializable and carries no long-form text", () => {
    const json = JSON.stringify(roster);
    expect(JSON.parse(json)).toEqual(roster);
    expect(json).not.toContain("adaptationIdeas");
    expect(json.length).toBeLessThan(4000);
  });

  it("derives decades from disputed dates via displayYear", () => {
    const byslug = Object.fromEntries(roster.map((e) => [e.slug, e]));
    // Exciting Comics #9: month disputed, year 1941.
    expect(byslug["black-terror"]).toMatchObject({
      debutYear: 1941,
      debutLabel: "1941",
      decade: 1940,
    });
    // Ōgon Bat: c. 1930–1931; displayYear 1930 used only for the decade.
    expect(byslug["ogon-bat"]).toMatchObject({
      decade: 1930,
      debutLabel: "c. 1930–1931",
    });
    expect(byslug["stardust"]?.decade).toBe(1930);
  });

  it("keeps one assessment per territory, distinct from origin", () => {
    const ogon = roster.find((e) => e.slug === "ogon-bat");
    expect(ogon?.originCountry).toBe("JP");
    expect(ogon?.assessments).toEqual([
      { territory: "JP", status: "research-pending" },
      { territory: "US", status: "research-pending" },
    ]);
  });
});

describe("filterRoster", () => {
  it("returns everything for the empty state", () => {
    expect(run({})).toHaveLength(4);
  });

  it("searches name, alias, civilian name and summary, ignoring case and diacritics", () => {
    expect(run({ q: "peggy" })).toEqual(["woman-in-red"]);
    expect(run({ q: "golden bat" })).toEqual(["ogon-bat"]);
    expect(run({ q: "OGON" })).toEqual(["ogon-bat"]);
    expect(run({ q: "黄金" })).toEqual(["ogon-bat"]);
    expect(run({ q: "pharmacist" })).toEqual(["black-terror"]);
  });

  it("requires every search term to match", () => {
    expect(run({ q: "pharmacist cosmic" })).toEqual([]);
  });

  it("combines facets with AND", () => {
    expect(run({ country: "US", decade: 1930 })).toEqual(["stardust"]);
    expect(run({ decade: 1930, archetype: "supernatural" })).toEqual([
      "ogon-bat",
    ]);
    expect(run({ archetype: "masked-vigilante", decade: 1940 })).toEqual([
      "black-terror",
      "woman-in-red",
    ]);
    expect(run({ status: "disputed", q: "red" })).toEqual(["woman-in-red"]);
    expect(run({ country: "JP", status: "archive-supported" })).toEqual([]);
  });

  it("includes, excludes or isolates research cases", () => {
    expect(run({ cases: "exclude" })).not.toContain("ogon-bat");
    expect(run({ cases: "only" })).toEqual(["ogon-bat"]);
    expect(run({ cases: "only", country: "US" })).toEqual([]);
  });

  it("excludes entries without a debut year when filtering by decade", () => {
    const undated = buildRosterEntry({
      slug: "undated",
      name: "Undated",
      aliases: [],
      shortPitch: "x",
      originCountry: "US",
      archetypes: ["cosmic"],
      editorialState: "published",
      featured: false,
      assessments: [],
    });
    expect(undated).toMatchObject({
      debutYear: null,
      debutLabel: null,
      decade: null,
    });
    expect(filterRoster([undated], state({ decade: 1930 }))).toEqual([]);
    expect(filterRoster([undated], state({}))).toHaveLength(1);
  });
});

describe("URL state", () => {
  it("round-trips every field", () => {
    const s: RosterState = {
      q: "red & blue",
      country: "US",
      decade: 1940,
      archetype: "street-level",
      status: "archive-supported",
      cases: "exclude",
    };
    const qs = serializeRosterQuery(s);
    expect(parseRosterQuery(new URLSearchParams(qs))).toEqual(s);
    expect(
      serializeRosterQuery(parseRosterQuery(new URLSearchParams(qs))),
    ).toBe(qs);
  });

  it("omits defaults and uses a stable key order", () => {
    expect(serializeRosterQuery(EMPTY_STATE)).toBe("");
    expect(isEmptyState(state({ q: "  " }))).toBe(true);
    expect(
      serializeRosterQuery(state({ cases: "only", q: "bat", decade: 1930 })),
    ).toBe("q=bat&decade=1930&cases=only");
  });

  it("drops unknown keys and invalid values instead of failing", () => {
    const parsed = parseRosterQuery(
      new URLSearchParams(
        "q=+terror+&country=usa&decade=1945&archetype=wizard&status=cleared&cases=all&utm=x",
      ),
    );
    expect(parsed).toEqual(state({ q: "terror" }));
  });

  it("normalizes country case and caps query length", () => {
    expect(parseRosterQuery(new URLSearchParams("country=jp")).country).toBe(
      "JP",
    );
    expect(
      parseRosterQuery(new URLSearchParams(`q=${"a".repeat(500)}`)).q,
    ).toHaveLength(100);
  });
});

describe("facetOptions", () => {
  it("offers only values present in the data, with counts", () => {
    const f = facetOptions(roster);
    expect(f.countries).toEqual([
      { value: "JP", count: 1 },
      { value: "US", count: 3 },
    ]);
    expect(f.decades).toEqual([
      { value: 1930, count: 2 },
      { value: 1940, count: 2 },
    ]);
    expect(f.archetypes.map((a) => a.value)).not.toContain("villain");
    // Ōgon Bat has two research-pending assessments but counts once.
    expect(f.statuses).toEqual([
      { value: "research-pending", count: 1 },
      { value: "archive-supported", count: 1 },
      { value: "disputed", count: 2 },
    ]);
    expect(f.researchCases).toBe(1);
  });

  it("handles an empty roster", () => {
    expect(facetOptions([])).toEqual({
      countries: [],
      decades: [],
      archetypes: [],
      statuses: [],
      researchCases: 0,
    });
  });
});

describe("decadeOf", () => {
  it("floors to the decade", () => {
    expect(decadeOf(1939)).toBe(1930);
    expect(decadeOf(1940)).toBe(1940);
    expect(decadeOf(null)).toBeNull();
  });
});
