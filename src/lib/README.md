# `src/lib` — data access contract

Lead-owned (see `AGENTS.md`). Pages and components import from here; never call `getCollection` directly in pages.

| Module           | Use from                    | Exports                                                                                                                                                                                                                         |
| ---------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content.ts`     | `.astro` files (build time) | `getVisibleCharacters()`, `getCharacterBundle(slug)`, `getSourceMap()`, `buildRosterIndex()`, `getContentGraph()`                                                                                                               |
| `roster.ts`      | Svelte island + `.astro`    | `RosterEntry`, `RosterState`, `EMPTY_STATE`, `filterRoster`, `parseRosterQuery`, `serializeRosterQuery`, `isEmptyState`, `facetOptions`, `normalizeText`, `ARCHETYPES`, `RIGHTS_STATUSES`, `CASE_MODES`                         |
| `graph.ts`       | pure, tested                | `resolveCharacter`, `rosterIndex`, `MissingReferenceError`, `CharacterBundle`                                                                                                                                                   |
| `palette.ts`     | tests, styleguide           | `PRINTABLE`, `isPrintable`, `mixToHex`, `mixLabel`, `contrastRatio`, `cssColorTokens`, `STEPS`, `INKS`, `PAPER` (four-step CMYK print palette)                                                                                  |
| `design-lint.ts` | tests (CI)                  | `lintFile`, `formatViolations`: fails CI on raw/named colours outside `@theme`, `client:only`, `<img>` without `alt`/`width`/`height` or with a remote `src`, and `localStorage` outside `src/lib/` and `src/components/saved/` |
| `format.ts`      | anywhere                    | `countryName`, `formatPartialDate`, `STATUS_LABELS`, `EVIDENCE_ROLE_LABELS`, `citations`, `sourceAnchor`, `NOT_ESTABLISHED`                                                                                                     |

## Typical usage

```astro
---
// src/pages/characters/[slug].astro
import { render } from "astro:content";
import { getCharacterBundle, getVisibleCharacters } from "../../lib/content";
import { citations } from "../../lib/format";

export async function getStaticPaths() {
  return (await getVisibleCharacters()).map((c) => ({
    params: { slug: c.id },
  }));
}
const bundle = await getCharacterBundle(Astro.params.slug!);
const { Content } = await render(bundle.character); // historical overview body
const abilityCites = bundle.character.data.abilities.map((a) =>
  citations(a.sourceIds, bundle.sources),
);
---
```

```svelte
<!-- Roster island: receives `entries` from buildRosterIndex() as a prop -->
<script lang="ts">
  import {
    filterRoster,
    parseRosterQuery,
    serializeRosterQuery,
    type RosterEntry,
  } from "../../lib/roster";
  let { entries }: { entries: RosterEntry[] } = $props();
  let state = $state(parseRosterQuery(new URLSearchParams(location.search))); // after hydration only
  const results = $derived(filterRoster(entries, state));
</script>
```

Note: `location` is not available during server rendering. Initialise the island with `EMPTY_STATE` and read the URL in `$effect`/`onMount` so the prerendered HTML is the unfiltered roster.

## Guarantees

- Dangling references throw `MissingReferenceError` at build time.
- Drafts are excluded everywhere (roster, bundles, related).
- Roster order: principal entries, then research cases; alphabetical ignoring a leading "The".
- Decades come from the debut publication's `displayYear`; entries without one never match a decade filter.
- `parseRosterQuery` drops unknown or invalid values instead of throwing.

## Database edition (WP-30)

`src/loaders/database.ts` reads SQLite into `databaseCharacters` once per content sync with `node:sqlite`. `src/lib/database.ts` validates the page contract; it never writes badges. Only stored, screened listed tiers are accepted. No screen, not-public, and fixture rows are excluded from release builds.

- `getDatabaseCharacters()` / `getDatabaseCharacter(slug)` expose the imported dossier and stored rule inputs, dates and provenance.
- `buildRosterIndex()` combines imported records and the pilot. Exact slug matches receive editorial fields individually; screened-out identities cannot be relisted by an override; editorial text wins and computed verification stays unchanged. No fuzzy identity matching is performed. Pilots retain their Markdown and detailed research sections.
- `getCharacterBundle()` / `getVisibleCharacters()` continue to serve the hand-written editorial collection. The character route uses the combined roster for static paths and chooses the editorial or database profile.
- `getVerificationStandard()` supplies the Markdown standard to `/verification`.

Production: provide the latest data-release SQLite file at `data/vacantmantle.sqlite` or set `VACANTMANTLE_DB=/absolute/path/vacantmantle.sqlite`. A missing explicit path fails the build; this loader makes no remote requests. Release downloading/orchestration belongs to WP-29.

Local/CI preview: `VACANTMANTLE_FIXTURE=1 npm run verify` then `npm run test:e2e`. The existing `npm run pipeline:fixture` can create the fixture file first; if absent, preview creates it. Synthetic records are visibly labelled, carry noindex, and are excluded from the sitemap. Without the preview flag, they are excluded from the collection entirely. CI explicitly enables preview; deployment must use the release DB without that flag.

The loader reads records in one snapshot; no per-page DB connections. Browser tests sample character routes deterministically and retain every non-character route and the four editorial pilots. The full build still generates every listed character page. Sharded roster search is WP-31; this change retains the compact existing index contract.

The existing roster status control filters pilot rights assessments only; four-tier database filtering and sharded search are WP-31. Database cards show their computed badge and deciding reason.
