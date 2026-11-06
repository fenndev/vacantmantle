import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, cssColorTokens, isPrintable } from "../src/lib/palette";

const css = readFileSync(
  new URL("../src/styles/global.css", import.meta.url),
  "utf8",
);
const tokens = cssColorTokens(css);

describe("site print tokens", () => {
  it("retains the public token contract and uses only printable colours", () => {
    for (const name of [
      "paper",
      "paper-deep",
      "ink",
      "vermilion",
      "yellow",
      "blue",
    ]) {
      expect(tokens.has(name), `missing ${name}`).toBe(true);
    }
    for (const [name, hex] of tokens) {
      expect(
        isPrintable(hex),
        `${name}: ${hex} is outside the press palette`,
      ).toBe(true);
    }
  });

  it("keeps every small-text surface pair above WCAG AA", () => {
    for (const [foreground, background] of [
      ["ink", "paper"],
      ["ink", "paper-deep"],
      ["ink", "yellow"],
      ["paper", "blue"],
      ["paper", "ink"],
      ["ink", "cyan"],
    ]) {
      expect(
        contrastRatio(tokens.get(foreground!)!, tokens.get(background!)!),
        `${foreground}/${background}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("defines all colour literals inside @theme", () => {
    const outside = css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/@theme\s*\{[^}]*\}/g, "");
    expect(outside).not.toMatch(
      /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|color-mix)\(/i,
    );
  });
});
