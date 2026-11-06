/**
 * Static checks that turn AGENTS.md rules into CI failures. Pure: takes file
 * paths and contents, returns violations. `tests/design-lint.test.ts` runs it
 * over `src/`.
 */

export interface Violation {
  file: string;
  line: number;
  rule: LintRule;
  excerpt: string;
}

export type LintRule =
  | "raw-colour"
  | "named-colour"
  | "client-only"
  | "img-attributes"
  | "remote-image"
  | "local-storage";

/** Files allowed to use localStorage (saved characters only). */
const STORAGE_ALLOWED = [/^src\/lib\//, /^src\/components\/saved\//];

/** Files exempt from colour rules: the palette model itself defines colours. */
const COLOUR_EXEMPT = [
  /^src\/lib\/palette\.ts$/,
  /^src\/lib\/design-lint\.ts$/,
];

const NAMED_COLOURS =
  "white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|brown|cyan|magenta|navy|teal|maroon|olive|lime|silver|gold|crimson|indigo|violet|beige|ivory|tan|coral|salmon";

const COLOUR_PROPERTY =
  "(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left|block|inline))?(?:-color)?|outline(?:-color)?|fill|stroke|box-shadow|text-shadow|text-decoration-color|caret-color|accent-color|column-rule-color)";

const RULES: {
  rule: LintRule;
  pattern: RegExp;
  applies: (file: string) => boolean;
}[] = [
  {
    rule: "raw-colour",
    pattern:
      /#[0-9a-fA-F]{3,8}\b(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/,
    applies: (f) =>
      /\.(css|astro|svelte)$/.test(f) && !COLOUR_EXEMPT.some((r) => r.test(f)),
  },
  {
    rule: "named-colour",
    pattern: new RegExp(
      `${COLOUR_PROPERTY}\\s*:[^;{}"\`]*(?<![\\w-])(?:${NAMED_COLOURS})(?![\\w-])`,
      "i",
    ),
    applies: (f) => /\.(css|astro|svelte)$/.test(f),
  },
  {
    rule: "client-only",
    pattern: /\bclient:only\b/,
    applies: (f) => /\.(astro|svelte|mdx?)$/.test(f),
  },
  {
    rule: "local-storage",
    pattern: /\blocalStorage\b/,
    applies: (f) =>
      /\.(astro|svelte|ts)$/.test(f) && !STORAGE_ALLOWED.some((r) => r.test(f)),
  },
];

/** Strip the `@theme { … }` block of a CSS file (where tokens are defined) and comments, keeping line count. */
function maskCss(content: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  let out = content.replace(/\/\*[\s\S]*?\*\//g, blank);
  const start = out.search(/@theme\s*\{/);
  if (start >= 0) {
    let depth = 0;
    for (let i = out.indexOf("{", start); i < out.length; i++) {
      if (out[i] === "{") depth++;
      else if (out[i] === "}" && --depth === 0) {
        out =
          out.slice(0, start) +
          blank(out.slice(start, i + 1)) +
          out.slice(i + 1);
        break;
      }
    }
  }
  return out;
}

function lineOf(content: string, index: number): number {
  return content.slice(0, index).split("\n").length;
}

function checkImages(file: string, content: string): Violation[] {
  if (!/\.(astro|svelte|mdx?)$/.test(file)) return [];
  const out: Violation[] = [];
  for (const m of content.matchAll(/<img\b[^>]*>/gis)) {
    const tag = m[0];
    const line = lineOf(content, m.index ?? 0);
    const excerpt = tag.replace(/\s+/g, " ").slice(0, 120);
    const has = (attr: string) => new RegExp(`\\s${attr}\\s*=`, "i").test(tag);
    if (!has("alt") || !has("width") || !has("height"))
      out.push({ file, line, rule: "img-attributes", excerpt });
    if (/\ssrc\s*=\s*["'{`]?\s*(?:https?:)?\/\//i.test(tag))
      out.push({ file, line, rule: "remote-image", excerpt });
  }
  return out;
}

export function lintFile(file: string, content: string): Violation[] {
  const text = file.endsWith(".css") ? maskCss(content) : content;
  const lines = text.split("\n");
  const out: Violation[] = [];
  for (const { rule, pattern, applies } of RULES) {
    if (!applies(file)) continue;
    lines.forEach((l, i) => {
      if (pattern.test(l))
        out.push({ file, line: i + 1, rule, excerpt: l.trim().slice(0, 120) });
    });
  }
  return [...out, ...checkImages(file, content)].sort(
    (a, b) => a.line - b.line,
  );
}

export function formatViolations(vs: readonly Violation[]): string {
  return vs
    .map((v) => `${v.file}:${v.line} [${v.rule}] ${v.excerpt}`)
    .join("\n");
}
