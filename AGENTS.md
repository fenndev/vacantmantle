# AGENTS.md — Vacant Mantle

Instructions for any coding agent (Codex, Claude, others) working in this repository. Read this file fully before your first change. Humans: see `README.md`.

## What this is

A static, content-first website for discovering and adapting public domain superhero characters, with transparent rights research. The full product brief is `docs/brief/BUILD_BRIEF.md` — it is the requirements document. When this file and the brief disagree on process, this file wins; on product requirements, the brief wins.

## Team and roles

- **Human owner (fenndev):** sets priorities, prompts Codex, approves rights-status upgrades.
- **Claude (lead):** plans work packages, owns the content contract (`src/schemas/`, `src/lib/`), reviews PRs, does cross-cutting QA.
- **Codex (implementer):** picks up `agent:codex` work packages and opens one PR per package.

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

Astro 7 (static output) · Svelte 5 islands via `@astrojs/svelte` · TypeScript (strictest) · Tailwind CSS 4 via `@tailwindcss/vite` · Vitest. Go + SQLite only for future dynamic features (none exist yet).

Never add: React, SvelteKit, Next.js, an SSR adapter, a Node production server, component libraries, animation libraries, CSS-in-JS, an ORM, a database for build-time content, analytics, or placeholder API/auth code. New runtime dependencies need a one-line justification in the PR.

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

Read `docs/EVIDENCE_POLICY.md`. Summary:

1. Never fill a missing fact with a plausible guess. Omit the field or show "Not established".
2. Every factual claim in structured data cites `sourceIds`. Do not add claims you cannot cite to an existing source record.
3. Do not upgrade any `status` in `src/content/rights/`. Do not set `trademarkSearchStatus` to anything but `not-researched`.
4. Do not invent images, archival scans, statistics, testimonials, contact addresses, submission forms, or download links. Missing art gets the "Artwork pending" panel.
5. Adaptation ideas are new Vacant Mantle proposals and must be visually separate from historical facts.
6. Write fresh prose; never copy wiki text, publisher blurbs or modern guides.
7. Origin country ≠ assessment territory. Character-level status does not clear later versions or assets.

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
4. Codex PRs: Claude has approved the PR (review approved, or a `review:approved` label). Claude PRs: self-review against the checklist in `CLAUDE.md` is done and recorded in the PR.
5. No unresolved review comments.

Merge with **squash merge**, keep the PR title (`WP-NN: …`) as the commit title, and delete the branch afterwards. The `Closes #N` line closes the issue.

Never merge, and instead ask the human owner, when a PR: upgrades a rights `status` or sets `trademarkSearchStatus`; changes the stack or adds an ADR; changes `AGENTS.md`, `CLAUDE.md` or `docs/EVIDENCE_POLICY.md`; or has failing or skipped checks. Never push directly to `main` and never force-push it.
