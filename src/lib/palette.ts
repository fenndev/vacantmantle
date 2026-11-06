/**
 * Golden Age four-step process palette.
 *
 * Period comics were printed with cyan, magenta and yellow plates, each at one
 * of four screen values (0, 25, 50, 100%), over black linework on newsprint.
 * That gives 4³ = 64 printable colours, plus solid black. This module models
 * those inks overprinting on paper and is the single source of allowed site
 * colours: `tests/palette.test.ts` rejects any colour token outside it.
 *
 * Model: each ink is a multiply filter; a screen value t blends the ink's
 * filter toward white (1 − t·(1 − ink)); layers multiply over the paper.
 * Ink and paper values approximate process inks on uncoated stock. This is a
 * visual model for the web, not a colour-managed print profile.
 */

export const STEPS = [0, 25, 50, 100] as const;
export type Step = (typeof STEPS)[number];

type Rgb = readonly [number, number, number];

/** Uncoated newsprint, slightly warm. */
export const PAPER: Rgb = [244, 236, 216];
/** Approximate process ink colours at 100% on white stock. */
export const INKS = {
  c: [40, 170, 225],
  m: [225, 50, 130],
  y: [255, 230, 30],
  k: [26, 23, 22],
} as const satisfies Record<string, Rgb>;

export interface Mix {
  c: Step;
  m: Step;
  y: Step;
  /** Black is solid linework only: 0 or 100. */
  k: 0 | 100;
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

/** Overprint the inks of `mix` on paper and return a lowercase sRGB hex. */
export function mixToHex(mix: Mix): string {
  const layers: [Rgb, number][] = [
    [INKS.c, mix.c / 100],
    [INKS.m, mix.m / 100],
    [INKS.y, mix.y / 100],
    [INKS.k, mix.k / 100],
  ];
  const rgb = PAPER.map((p, i) =>
    layers.reduce(
      (acc, [ink, t]) => acc * (1 - t * (1 - (ink[i] ?? 255) / 255)),
      p,
    ),
  ) as unknown as Rgb;
  return toHex(rgb);
}

/** Mix label like "C100 M50 Y0" or "K100". */
export function mixLabel(mix: Mix): string {
  if (mix.k === 100) return "K100";
  return `C${mix.c} M${mix.m} Y${mix.y}`;
}

/** All 65 printable colours: 64 CMY mixes plus solid black, keyed by hex. */
export const PRINTABLE: ReadonlyMap<string, Mix> = (() => {
  const m = new Map<string, Mix>();
  for (const c of STEPS)
    for (const mm of STEPS)
      for (const y of STEPS)
        m.set(mixToHex({ c, m: mm, y, k: 0 }), { c, m: mm, y, k: 0 });
  m.set(mixToHex({ c: 0, m: 0, y: 0, k: 100 }), { c: 0, m: 0, y: 0, k: 100 });
  return m;
})();

export function isPrintable(hex: string): boolean {
  return PRINTABLE.has(hex.toLowerCase());
}

/** WCAG 2.x contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = Number.parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return (
      0.2126 * (ch[0] ?? 0) + 0.7152 * (ch[1] ?? 0) + 0.0722 * (ch[2] ?? 0)
    );
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Extract `--color-*` custom properties with hex values from a CSS string. */
export function cssColorTokens(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of css.matchAll(/--color-([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g))
    out.set(m[1] ?? "", (m[2] ?? "").toLowerCase());
  return out;
}
