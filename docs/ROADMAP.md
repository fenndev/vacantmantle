# Roadmap — first release

Each work package (WP) is one PR. Issues mirror this file; keep both in sync when a WP merges. WP-01 to WP-10 are issues #1 to #10; later WPs list their issue number in the table.

```
WP-00 foundation ─┬─► WP-01 design system ─┬─► WP-03 roster ──┬─► WP-05 home ───┐
                  │                        ├─► WP-04 profiles ┤                 │
                  └─► WP-02 data layer ────┘                  └─► WP-09 saved   ├─► WP-10 QA + handoff
                                           ├─► WP-06 toolkits ──────────────────┤
                                           ├─► WP-07 guides ────────────────────┤
                                           └─► WP-08 about ─────────────────────┘
```

WP-01 and WP-02 run in parallel. After both merge, WP-03/04/06/07/08 can all run in parallel (disjoint files). WP-11 (print restyle) runs alongside them: it changes token values, fonts and component CSS but keeps token and component names, so page PRs that use only tokens and components are unaffected.

| WP  | Title                                                       | Owner  | Depends on             | Status  |
| --- | ----------------------------------------------------------- | ------ | ---------------------- | ------- |
| 00  | Foundation: tooling, schemas, seed data, docs               | claude | —                      | merged  |
| 01  | Design system and site shell                                | codex  | 00                     | merged  |
| 02  | Data access layer and roster filter logic                   | claude | 00                     | merged  |
| 03  | Roster page and search island                               | codex  | 01, 02                 | ready   |
| 04  | Character profile pages                                     | codex  | 01, 02                 | ready   |
| 05  | Homepage                                                    | codex  | 03, 04                 | blocked |
| 06  | Creator toolkits and worksheets                             | codex  | 01, 02                 | ready   |
| 07  | Trademark and public domain guides                          | codex  | 01                     | ready   |
| 08  | About and methodology                                       | codex  | 01                     | ready   |
| 09  | Saved characters (optional)                                 | codex  | 03, 04                 | blocked |
| 10  | QA, end-to-end tests, README, handoff                       | claude | 03–08, 11–15, 17       | blocked |
| 11  | Print restyle: CMYK palette, halftone, lettering (#14)      | codex  | 01                     | ready   |
| 12  | Comic page kit: panel grids, captions, bursts, folios (#16) | codex  | 11                     | blocked |
| 13  | Character cards as original comic covers (#17)              | codex  | 03, 04, 11             | blocked |
| 14  | Comic-book 404 splash page (#18)                            | codex  | 11, 12                 | blocked |
| 15  | Comic composition pass across all pages (#19)               | codex  | 12, 03, 04, 06, 07, 08 | blocked |
| 16  | Design and evidence lint guardrails in CI (#20)             | claude | —                      | ready   |
| 17  | Browser smoke tests for every route in CI (#21)             | claude | —                      | ready   |

---

## WP-01 — Design system and site shell (codex)

**Goal:** the comic-magazine visual vocabulary as reusable Astro components, plus the global header/footer.

**Files in scope:** `src/styles/global.css` (tokens + comic CSS), `src/components/ui/**`, `src/components/site/**`, `src/layouts/BaseLayout.astro`, `src/layouts/ReadingLayout.astro`, `public/fonts/**` if self-hosting differently, `src/pages/styleguide.astro` (noindex, excluded from sitemap).

**Acceptance criteria**

- Original **VACANT MANTLE** wordmark (SVG or styled type), not imitating any publisher's logo.
- Components: `Panel` (heavy border + offset shadow, optional angled variant), `Caption` (issue-caption label), `SpeechBalloon`, `Button`/`ButtonLink` (tactile, visible focus, restrained press/hover), `StatusBadge` (one per rights status, text label not colour-only), `ArtworkPending` (typographic panel reading "Artwork pending"), `Halftone` background utility (CSS or original SVG).
- `SiteHeader` with nav to `/characters`, `/toolkits`, `/guides/trademarks`, `/guides/public-domain`, `/about`; works on mobile without JS (e.g. `<details>` menu). Skip-to-content link. `SiteFooter` with a no-affiliation note.
- `ReadingLayout`: spacious long-form layout sharing the same paper/ink/border vocabulary; clean text surface (no halftone behind body text).
- Contrast: document the checked colour pairs (WCAG AA) in a comment in `global.css`.
- Reduced motion honoured; no flashing; no all-caps body text; text stays upright when decorations tilt.
- `styleguide.astro` shows every component for review.

**Out of scope:** page content, data access.

## WP-02 — Data access layer and roster filter logic (claude)

**Goal:** typed helpers every page uses, and pure, tested filter/URL-state logic for the roster island.

**Files in scope:** `src/lib/**`, `tests/**`.

**Acceptance criteria**

- `src/lib/content.ts`: `getVisibleCharacters()`, `getCharacterBundle(slug)` (character + publication + rights + revivals + assets + resolved sources + related), `getSourceMap()`, citation label helper. Missing references produce a clear build error, not `undefined` rendering.
- `src/lib/roster.ts`: `RosterEntry` serializable type; `buildRosterIndex()`; `filterRoster(entries, state)` (name/alias/summary search, country, decade, archetype, research status, research-case toggle); `parseRosterQuery(URLSearchParams)` / `serializeRosterQuery(state)` round-trip; `facetOptions(entries)`.
- Tests for combined filters, empty results, unknown query values, round-trip stability, and decade derivation from disputed dates.

## WP-03 — Roster page and search island (codex)

**Files in scope:** `src/pages/characters/index.astro`, `src/components/roster/**`, `tests/roster-*.test.ts` (component-level only if needed).

**Acceptance criteria**

- Static HTML lists every visible character with normal links (works with JS off).
- One Svelte island (`client:load`) holds search, filters (country of origin, debut decade, archetype, research status), result count, clear-filters button, results and empty state.
- Island receives `buildRosterIndex()` output only.
- State syncs to the URL with `history.replaceState`/`pushState` and restores on `popstate` and on load after hydration.
- Research cases are labelled and filterable. Card shows origin country, debut year, archetype and status caption; assessment territory is distinguished from origin.
- Character cards use `ArtworkPending` (no assets exist yet).

## WP-04 — Character profile pages (codex)

**Files in scope:** `src/pages/characters/[slug].astro`, `src/components/profile/**`.

**Acceptance criteria**

- `getStaticPaths` from visible characters. Sections with anchor nav (usable on mobile): introduction, historical overview (Markdown body), original abilities and visual traits (each with citations), publication references (cover date vs. on-sale date, precision, bibliographic notes), adaptation opportunities (visually distinct, labelled as new Vacant Mantle proposals), later revivals, rights assessment (per territory: status, scope, rationale, unresolved questions, assessed/reviewed dates, trademark: "Not researched"), sources (label, title, organization, role, access date, limitations, "View source" link), related characters, content notes and open questions.
- Header captions: origin country, debut date (respect `debutDisplay`), assessment territories, status, review date.
- Research-case pages show a prominent "International research desk" notice.
- Unknown values render "Not established"; empty sections are omitted, not blank.

## WP-05 — Homepage (codex)

**Files in scope:** `src/pages/index.astro`, `src/components/home/**`.

**Acceptance criteria**

- Masthead, feature panel with headline **Forgotten heroes. New stories.**, primary CTA "Explore the roster" → `/characters`, secondary "Start creating" → `/toolkits`, short inviting intro.
- Three featured heroes (`featured: true`), Ōgon Bat in a separate "International research desk" module with its open questions.
- Working roster search (reuse WP-03 island or a compact form that submits `GET /characters?q=`).
- "How to pick up a mantle" strip; links to guides. Real record count only.

## WP-06 — Creator toolkits and worksheets (codex, Claude reviews prose)

**Files in scope:** `src/pages/toolkits/**`, `src/components/toolkit/**`, `public/downloads/**`, `src/content/assets/**`, `LICENSES/CC-BY-4.0.txt`.

**Acceptance criteria**

- One Markdown adaptation worksheet per pilot hero (Stardust, Woman in Red, Black Terror) in `public/downloads/`, headed as new Vacant Mantle editorial material under CC BY 4.0, with attribution text. Each prompts the creator through the documented traits (with "verify against the original" notes) and the adaptation idea. No worksheet for Ōgon Bat.
- One `assets/*.json` record per worksheet (`originalEditorial: true`, `license: "CC-BY-4.0"`, `downloadEnabled: true`).
- `/toolkits` lists kits built from asset records: contents, provenance, file type, reuse terms. Downloads use `download` attribute. Source links say "View source comic", never "Download toolkit". No scans or cutouts.

## WP-07 — Guides (codex, Claude reviews)

**Files in scope:** `src/pages/guides/**`, `src/content/guides/**` (add a `guides` collection only via a schema note in the PR, or write the guides as `.astro`/`.md` pages directly).

**Acceptance criteria**

- `/guides/trademarks` ("Trademark Minefield"): copyright vs. trademark; expressive use vs. branding; why changing a colour is not a universal fix; how to inspect records; why a federal search alone is incomplete (cite USPTO S16). No automated verdicts.
- `/guides/public-domain`: work vs. version vs. territory; later additions; underlying works (cite Circular 14); international restoration (Circular 38B); research method (Circular 22). Short examples drawn from the pilot records.
- Both use `ReadingLayout`, cite official sources, and say they are not legal advice.

## WP-08 — About and methodology (codex)

**Files in scope:** `src/pages/about.astro`.

**Acceptance criteria:** purpose, scope (superheroes and direct precursors worldwide; not a general mythology encyclopedia), evidence policy and status definitions (from `docs/EVIDENCE_POLICY.md`), correction process (GitHub issues), review dates. No contact address or submission form.

## WP-09 — Saved characters (optional, codex)

localStorage-only save/unsave button on cards and profiles, a saved filter on the roster, clear "saved on this device only" wording, graceful failure when storage is unavailable.

## WP-11 — Print restyle: CMYK palette, halftone, lettering (codex, #14)

Owner direction, 2026-11-06 (see the amendment at the top of `docs/brief/BUILD_BRIEF.md`).

**Files in scope:** `src/styles/global.css`, `src/components/ui/**`, `src/components/site/**`, `src/pages/styleguide.astro`, `package.json`/`package-lock.json` (fonts only), `tests/palette-tokens.test.ts`, `README.md` (font licenses section only).

**Acceptance criteria**

- Every `--color-*` hex token in `global.css` is a printable mix from `src/lib/palette.ts` (64 CMY four-step mixes + K100). Add `tests/palette-tokens.test.ts` that reads `global.css` and fails on any token where `isPrintable` is false. Keep existing token names (`paper`, `paper-deep`, `ink`, `vermilion`, `yellow`, `blue`) as the semantic API, changing only their values; you may add `cyan` and `magenta`. Recommended values: paper C0M0Y0 `#f4ecd8`, ink K100 `#191513`, vermilion C0M100Y100 `#d72a0d`, yellow C0M0Y100 `#f4d519`, blue C100M50Y0 `#245e90`, paper-deep C0M0Y25 `#f4e6a8`.
- No raw colours anywhere else in CSS or components: no hex, `rgb()`, `hsl()`, named colours or `color-mix()` outside the `@theme` tokens. `transparent` and `currentColor` are fine.
- Halftone screens: CSS-only (radial-gradient or original SVG) dot patterns in a single plate colour at the traditional screen angles (C 15°, M 75°, Y 0°, K 45°), at 25% and 50% coverage. Provide utilities (e.g. `.screen-m-25`, `.screen-c-50`) and use them for large decorative fills, panel backgrounds behind display type, and margins. Flat tints, never dots, behind body text and small text. Patterns stay fixed (no animation) and must not cause horizontal overflow.
- Lettering: self-hosted open-licensed fonts via `@fontsource`. Bangers (OFL) for display titles; Comic Neue (OFL) for speech balloons, captions and short labels. Body copy stays the readable system sans; no all-caps body text. Add both licences to the README.
- Contrast: recompute with `contrastRatio` from `src/lib/palette.ts` and update the comment in `global.css`. Small text only on pairs ≥ 4.5:1; vermilion stays decorative or large-text only.
- Styleguide shows the palette (each token with its CMYK mix label), every halftone utility and both lettering styles.
- 375px/1280px checks, keyboard focus still visible on every tone, reduced motion respected. `npm run verify` passes.

**Out of scope:** page content; `src/lib/palette.ts` (lead-owned, so request changes in the PR instead).

## WP-12 to WP-17

Full specs live in their issues (#16 to #21). Summary: WP-12 builds the comic page kit (`src/components/comic/**`); WP-13 turns character cards into original cover designs; WP-14 is the 404 splash; WP-15 applies the kit across every page once they exist. WP-16 (lint) and WP-17 (browser smoke tests) are CI guardrails owned by Claude, so every Codex PR is checked automatically.

## WP-10 — QA, end-to-end tests, README, handoff (claude)

Playwright (pre-installed Chromium) e2e: JS-disabled roster, query restore after hydration, back/forward, direct navigation to every character route, 404 on a static server. Contrast and keyboard audit. Social metadata, image dimensions, lazy loading. Complete README sections. Final list of unresolved research and missing assets.
