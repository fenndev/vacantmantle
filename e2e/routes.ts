import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Every route in the built sitemap, plus pages deliberately excluded from it. */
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
  return [...new Set([...fromSitemap, "/styleguide/"])].sort();
}
