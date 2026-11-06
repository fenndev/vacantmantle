import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { formatViolations, lintFile } from "../src/lib/design-lint";

const ROOT = join(import.meta.dirname, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const rules = (file: string, content: string) =>
  lintFile(file, content).map((v) => v.rule);

describe("design lint rules", () => {
  it("allows colour tokens only inside @theme", () => {
    const css = `@theme {\n  --color-ink: #191513;\n}\n.a { color: var(--color-ink); }\n.b { background: #fff; }\n/* #123456 in a comment */`;
    const v = lintFile("src/styles/x.css", css);
    expect(v.map((x) => [x.rule, x.line])).toEqual([["raw-colour", 5]]);
  });

  it("flags colour functions and named colours in components", () => {
    expect(
      rules("src/components/a.astro", `<div style="color: rgb(0 0 0)">`),
    ).toEqual(["raw-colour"]);
    expect(
      rules("src/components/a.svelte", `.x { border-color: red; }`),
    ).toEqual(["named-colour"]);
    expect(rules("src/components/a.astro", `<p>The Woman in Red</p>`)).toEqual(
      [],
    );
    expect(rules("src/components/a.astro", `<a href="#main-content">`)).toEqual(
      [],
    );
    expect(
      rules("src/components/a.astro", `<span class="text-red-500">`),
    ).toEqual([]);
  });

  it("exempts the palette model", () => {
    expect(rules("src/lib/palette.ts", `const PAPER = "#f4ecd8";`)).toEqual([]);
  });

  it("flags client:only", () => {
    expect(
      rules("src/pages/x.astro", `<Roster client:only="svelte" />`),
    ).toEqual(["client-only"]);
    expect(rules("src/pages/x.astro", `<Roster client:load />`)).toEqual([]);
  });

  it("requires image dimensions and alt, and forbids remote images", () => {
    expect(
      rules(
        "src/pages/x.astro",
        `<img src="/a.png" alt="" width="10" height="10">`,
      ),
    ).toEqual([]);
    expect(rules("src/pages/x.astro", `<img src="/a.png" alt="x">`)).toEqual([
      "img-attributes",
    ]);
    expect(
      rules(
        "src/pages/x.astro",
        `<img\n  src="https://example.com/a.png"\n  alt="x" width="1" height="1" />`,
      ),
    ).toEqual(["remote-image"]);
  });

  it("keeps localStorage inside lib and saved components", () => {
    expect(
      rules("src/components/roster/R.svelte", `localStorage.getItem("x")`),
    ).toEqual(["local-storage"]);
    expect(
      rules("src/components/saved/S.svelte", `localStorage.getItem("x")`),
    ).toEqual([]);
    expect(rules("src/lib/saved.ts", `localStorage.getItem("x")`)).toEqual([]);
  });
});

describe("repository passes the design lint", () => {
  it("has no violations in src/", () => {
    const violations = walk(join(ROOT, "src"))
      // README files document the rules and are not shipped.
      .filter(
        (f) =>
          /\.(astro|svelte|css|ts|md|mdx)$/.test(f) && !f.endsWith("README.md"),
      )
      .flatMap((f) =>
        lintFile(
          relative(ROOT, f).split("\\").join("/"),
          readFileSync(f, "utf8"),
        ),
      );
    expect(formatViolations(violations)).toBe("");
  });
});
