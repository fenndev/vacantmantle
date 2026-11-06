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
