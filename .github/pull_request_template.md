<!-- Title format: "WP-NN: short summary" (or "fix: …" / "content: …" / "docs: …"). -->

Closes #

## What changed

<!-- 2–5 bullets. Name the files/components a reviewer should start with. -->

## Acceptance criteria

<!-- Copy the checklist from the work-package issue and tick what is done.
     Anything unticked must be explained under "Not done". -->

- [ ]

## Verification

- [ ] Targets `main` and is up to date with it

- [ ] `npm run verify` and `npm run test:e2e` pass locally (format, check, test, build, browser smoke tests)
- [ ] New logic has focused tests (filters, gating, query state, missing records…)
- [ ] Checked at 375px and 1280px wide; no horizontal scroll
- [ ] Keyboard-only pass: visible focus, logical order
- [ ] Core content readable with JavaScript disabled (if a page changed)

<!-- Paste relevant command output or screenshots. Do not claim checks you did not run. -->

## Evidence and content

- [ ] No new factual claims, OR every new claim cites a source id and no guess fills a gap
- [ ] No rights status upgraded; `trademarkSearchStatus` untouched
- [ ] No invented images, statistics, contacts, testimonials or download buttons

## Not done / follow-ups

<!-- Explicit list, or "None". Open a new issue for anything out of scope. -->
