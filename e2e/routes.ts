import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

/** Bounded, deterministic character sample; every non-character route stays covered. */
export function sampleRoutes(routes: readonly string[]): string[] {
  const character = routes
    .filter((route) => /^\/characters\/[^/]+\/?$/.test(route))
    .sort();
  const chosen = new Set(routes.filter((route) => !character.includes(route)));
  for (const route of character)
    if (
      ["black-terror", "stardust", "woman-in-red", "ogon-bat"].some(
        (slug) => route === `/characters/${slug}/`,
      )
    )
      chosen.add(route);
  for (let i = 0; i < Math.min(8, character.length); i++)
    chosen.add(
      character[Math.floor((i * Math.max(0, character.length - 1)) / 7)]!,
    );
  return [...chosen].sort();
}
/** Sitemap routes plus internal preview routes, sampled before browser expansion. */
export function builtRoutes(): string[] {
  const dist = join(import.meta.dirname, "..", "dist");
  const sitemaps = readdirSync(dist).filter((f) =>
    /^sitemap-\d+\.xml$/.test(f),
  );
  const fromSitemap = sitemaps.flatMap((f) =>
    [
      ...readFileSync(join(dist, f), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g),
    ].map((m) => new URL(m[1] ?? "/").pathname),
  );
  const fixtureRoutes = [
    "fixture-dawn-ranger",
    "fixture-copper-comet",
    "fixture-gaslight-ghost",
    "fixture-daring-dart",
  ]
    .filter((slug) => existsSync(join(dist, "characters", slug, "index.html")))
    .map((slug) => `/characters/${slug}/`);
  return sampleRoutes([
    ...new Set([...fromSitemap, "/styleguide/", ...fixtureRoutes]),
  ]);
}
