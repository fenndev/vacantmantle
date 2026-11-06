# ADR 0001: Static Astro + Svelte islands; no backend yet

- Status: accepted
- Date: 2026-11-06

## Decision

Astro 7 generates every page statically (`output: "static"`). Svelte 5 components, through `@astrojs/svelte`, provide the few interactive islands (roster filtering, saved characters). Tailwind CSS 4 via `@tailwindcss/vite` supplies design tokens and utilities. Content is Markdown/JSON validated by zod schemas in `src/schemas/`.

No Go service, SQLite database, adapter or production Node server ships in the first release: no feature needs one. Future dynamic features (submissions, editorial admin) will use a small Go `net/http` service under `/api/` on the same origin, with SQLite, introduced by a new ADR.

## Consequences

- `dist/` can be served by Caddy or any static host.
- URL query filters are applied in the browser after hydration; the initial HTML always contains the unfiltered roster.
- TypeScript is pinned to 6.x because `@astrojs/check` and `svelte-check` do not yet support TypeScript 7.
