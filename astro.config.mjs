// @ts-check
import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";

// Static output only. Do not add an adapter or SSR without an ADR in docs/decisions/.
export default defineConfig({
  site: "https://vacantmantle.com",
  output: "static",
  trailingSlash: "ignore",
  integrations: [
    svelte(),
    sitemap({
      filter: (page) =>
        new URL(page).pathname.replace(/\/$/, "") !== "/styleguide" &&
        !new URL(page).pathname.startsWith("/characters/fixture-"),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
