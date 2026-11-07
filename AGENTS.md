# AGENTS.md — Vacant Mantle

Instructions for any coding agent (Claude, Codex, Grok, others) working in this repository. Read this file fully before your first change, then read `docs/ROADMAP.md`: it is the plan, and it says which work packages are ready, blocked or parked. Pick up only issues labelled for you and `status:ready`. Humans: see `README.md`.

## What this is

A static website backed by an automated database of public domain superheroes, villains and other costumed characters (Phase 2: every US comics character first appearing in or before 1963), with rule-based rights badges and archival images. Architecture: `docs/decisions/0002-automated-database-pipeline.md`. Badges: `docs/VERIFICATION_STANDARD.md`. The full product brief is `docs/brief/BUILD_BRIEF.md` — it is the requirements document. When this file and the brief disagree on process, this file wins; on product requirements, the brief wins.

## Team and roles

- **Human owner (fenndev):** sets priorities, prompts Codex, approves rights-status upgrades.
- **Claude (lead):** plans work packages, owns the content contract (`src/schemas/`, `src/lib/`), reviews PRs, does cross-cutting QA.
- **Codex (implementer):** picks up `agent:codex` work packages and opens one PR per package.
- **Grok (implementer):** picks up `agent:grok` work packages and opens one PR per package, under the same rules as Codex. Claude reviews and merges Grok PRs.

All work flows through GitHub issues → one branch → one PR into `main` → CI → review → squash-merge into `main`. See `docs/WORKFLOW.md`.

## Commands

```sh
npm ci                 # install (Node version in .nvmrc)
npm run dev            # dev server at http://localhost:4321
npm run verify         # REQUIRED before every PR: format:check + check + test + build
npm run format         # fix formatting
npm run check          # astro check + svelte-check
npm test               # vitest (tests/**/*.test.ts)
npm run build          # static output in dist/
npm run preview        # serve dist/ locally
```

CI (`.github/workflows/ci.yml`) runs the same steps. A red PR is not reviewable.

## Stack (fixed — do not change without an ADR in `docs/decisions/`)

Astro 7 (static output) · Svelte 5 islands via `@astrojs/svelte` · TypeScript (strictest) · Tailwind CSS 4 via `@tailwindcss/vite` · Vitest. Data pipeline: Node/TypeScript in `pipeline/` producing a build-time SQLite database via `node:sqlite` (ADR 0002). Go is reserved for future runtime APIs (none exist yet).

Never add: React, SvelteKit, Next.js, an SSR adapter, a Node production server, component libraries, animation libraries, CSS-in-JS, an ORM, a runtime database server, analytics, or placeholder API/auth code. New runtime dependencies need a one-line justification in the PR.

## Layout

```
src/
  schemas/index.ts      Content contract (zod). Lead-owned; changes need review by Claude.
  content.config.ts     Astro collections wired to the schemas.
  content/
    characters/*.md     Frontmatter = structured record; body = historical overview.
    publications/*.json sources/*.json rights/*.json revivals/*.json assets/*.json
  lib/                  Pure TS helpers (data access, filtering, URL state). Unit-tested.
  components/           .astro (static) and .svelte (interactive islands).
  layouts/  pages/  styles/global.css (design tokens via @theme)
pipeline/               Data pipeline (fetch → normalize → link → screen → describe → export), schema.sql, db.ts. See pipeline/README.md.
data/descriptions/      Committed prose cache for character descriptions (keyed by grounding hash).
public/                 Static files; downloads under public/downloads/.
tests/                  Vitest tests.
docs/                   Brief, roadmap, workflow, evidence policy, ADRs.
```

One file per entity; file name == `id`. Cross-references are plain ids and are verified by `tests/content-integrity.test.ts`.

## Coding conventions

- Astro components by default. Use Svelte only for real interactivity, hydrated with `client:load` (needed immediately) or `client:visible` (below the fold). Never `client:only` for essential content.
- The roster's controls, count and results live in **one** Svelte island. Pass it a small serializable index (built in `src/lib/`), never full dossiers.
- Pages must be readable and links usable without JavaScript.
- Svelte 5 runes (`$state`, `$derived`, `$props`). No stores unless shared across islands (they shouldn't be).
- Colours, fonts and shadows come from tokens in `src/styles/global.css`. Comic effects (halftone, balloons, panel shapes) are hand-written CSS or original inline SVG.
- Accessibility is a requirement: semantic HTML, visible focus, 44px touch targets, honour `prefers-reduced-motion`, no text in all-caps body copy, no horizontal scroll at 375px.
- Keep logic in `src/lib/*.ts` as pure functions and test it there. Tests should be meaningful (filter combinations, URL round-trips, missing records, download gating), not boilerplate.
- Format with Prettier (config in repo). Zero `astro check` / `svelte-check` errors or warnings.

## Evidence rules (non-negotiable)

Read `docs/VERIFICATION_STANDARD.md` and `docs/EVIDENCE_POLICY.md`. Summary:

1. Never fill a missing fact with a plausible guess. Pipeline stages store only what a source says, with a `provenance` row (source, record id, retrieval date). Unknown stays unknown.
2. Rights badges come only from the rules engine in `pipeline/screen/`. Never hand-set a tier or edit screen output; change a rule (with its tests and the standard) or its input data instead.
3. `trademarkSearchStatus` stays `not-researched` unless a documented search exists. Badges never say "cleared", "safe" or "legal".
4. Do not invent images, scans, statistics, testimonials, contact addresses, submission forms or download links. Images come only from matched, verified archive items; missing art gets "Artwork pending". Never upscale.
5. Generated descriptions use only facts in their grounding packet and must pass the validator. Supplementary text comes only from CC BY-SA or CC0 sources, with credit. Never copy publisher blurbs or copyrighted references.
6. Adaptation ideas are new Vacant Mantle proposals and stay visually separate from historical facts.
7. Respect sites' access controls: throttle, identify the client in its User-Agent, cache, and never bypass bot protection (no stealth browsers, challenge solvers or cookie replay).
8. Credit GCD and Wikidata wherever their data is shown; the database is CC BY-SA 4.0.

If a task seems to require breaking one of these, stop and say so in the PR instead.

## Pull request rules

- One work package per PR. Title `WP-NN: summary`. Body follows `.github/pull_request_template.md` and says `Closes #<issue>`.
- Stay inside the issue's "Files in scope". Small necessary edits elsewhere are fine if explained.
- Do not edit `src/schemas/`, `src/content.config.ts`, `AGENTS.md` or `docs/EVIDENCE_POLICY.md` unless the issue says so. If you need a schema change, describe it in the PR and stop at the boundary.
- Do not commit `dist/`, `.astro/`, or `node_modules/`. Commit `package-lock.json` when dependencies change.
- Run `npm run verify` and paste the summary into the PR. Do not claim checks you did not run.
- List anything not done under "Not done / follow-ups". Unfinished is fine; hidden is not.

## Merging into `main`

`main` is the default branch and always deployable. Every PR targets `main`. When the work is complete, **merge it into `main` yourself** — do not leave finished PRs waiting. A PR is complete and may be merged when all of these hold:

1. CI is green on the latest commit.
2. Every acceptance criterion in the issue is met, or explicitly deferred under "Not done / follow-ups" with a follow-up issue opened.
3. The PR is up to date with `main` (rebase or merge `main` in and re-run CI if it moved).
4. Codex and Grok PRs: Claude has approved the PR (review approved, or a `review:approved` label). Claude PRs: self-review against the checklist in `CLAUDE.md` is done and recorded in the PR.
5. No unresolved review comments.

Merge with **squash merge**, keep the PR title (`WP-NN: …`) as the commit title, and delete the branch afterwards. The `Closes #N` line closes the issue.

Never merge, and instead ask the human owner, when a PR: upgrades a rights `status` or sets `trademarkSearchStatus`; changes the stack or adds an ADR; changes `AGENTS.md`, `CLAUDE.md` or `docs/EVIDENCE_POLICY.md`; or has failing or skipped checks. Never push directly to `main` and never force-push it.
