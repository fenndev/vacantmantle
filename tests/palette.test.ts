import { describe, expect, it } from "vitest";
import {
  PRINTABLE,
  STEPS,
  contrastRatio,
  cssColorTokens,
  isPrintable,
  mixLabel,
  mixToHex,
} from "../src/lib/palette";

describe("four-step process palette", () => {
  it("has 64 distinct CMY mixes plus solid black", () => {
    expect(PRINTABLE.size).toBe(65);
    const labels = [...PRINTABLE.values()].map(mixLabel);
    expect(new Set(labels).size).toBe(65);
    expect(labels).toContain("K100");
  });

  it("renders paper, black and key overprints", () => {
    expect(mixToHex({ c: 0, m: 0, y: 0, k: 0 })).toBe("#f4ecd8");
    expect(mixToHex({ c: 0, m: 0, y: 0, k: 100 })).toBe("#191513");
    expect(mixToHex({ c: 0, m: 100, y: 100, k: 0 })).toBe("#d72a0d");
    expect(mixToHex({ c: 0, m: 0, y: 100, k: 0 })).toBe("#f4d519");
    expect(mixToHex({ c: 100, m: 50, y: 0, k: 0 })).toBe("#245e90");
  });

  it("darkens monotonically as any plate's screen value rises", () => {
    const sum = (hex: string) =>
      [1, 3, 5].reduce(
        (s, i) => s + Number.parseInt(hex.slice(i, i + 2), 16),
        0,
      );
    for (const plate of ["c", "m", "y"] as const) {
      const values = STEPS.map((step) =>
        sum(mixToHex({ c: 0, m: 0, y: 0, k: 0, [plate]: step })),
      );
      expect(values).toEqual([...values].sort((a, b) => b - a));
    }
  });

  it("accepts only printable colours, case-insensitively", () => {
    expect(isPrintable("#F4ECD8")).toBe(true);
    expect(isPrintable("#f5ebd5")).toBe(false); // the brief's original paper
    expect(isPrintable("#ffffff")).toBe(false);
  });
});

describe("contrastRatio", () => {
  it("matches WCAG reference values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#123456", "#123456")).toBe(1);
  });
});

describe("cssColorTokens", () => {
  it("extracts hex colour tokens and ignores other properties", () => {
    const css = `@theme {
      --color-paper: #F4ECD8;
      --color-ink:#191513;
      --font-display: "Bangers";
      --shadow-panel: 6px 6px 0 0 var(--color-ink);
      --color-alias: var(--color-ink);
    }`;
    expect([...cssColorTokens(css)]).toEqual([
      ["paper", "#f4ecd8"],
      ["ink", "#191513"],
    ]);
  });
});
