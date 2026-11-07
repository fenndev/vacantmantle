# Roadmap

Each work package (WP) is one PR and one GitHub issue. Keep this file and the issues in sync when a WP merges.

## Phase 1: pilot site (done)

The pilot built and proved the design, evidence vocabulary and agent workflow on four hand-written characters. Every WP below is merged unless noted.

| WP             | Title                                                       | Issue             |
| -------------- | ----------------------------------------------------------- | ----------------- |
| 00–02          | Foundation, schemas, data layer                             | #2                |
| 01, 11, 12     | Design system, CMYK print restyle, comic page kit           | #1, #14, #16      |
| 03, 04, 05     | Roster, character profiles, homepage                        | #3, #4, #5        |
| 06, 07, 08     | Toolkits and worksheets, guides, about                      | #6, #7, #8        |
| 09, 13, 14, 15 | Saved characters, cover cards, 404, comic composition pass  | #9, #17, #18, #19 |
| 16, 17         | Design lint, browser smoke tests                            | #20, #21          |
| 18             | Internet Archive scan ingest                                | #31               |
| 10             | QA and handoff (**open**; retargeted to the end of Phase 2) | #10               |

In review as Phase 1 completions, feeding the Phase 2 editorial override layer: #33 → PR #42 (page-cited evidence for Stardust and Black Terror) and #32 → PR #44 (archival art for the same two). Superseded by Phase 2 and closed: #34 (renewal-search fields → WP-23/25) and #43 (manual scan acquisition; may return for gap-filling).

## Current plan (owner decision, 2026-11-06)

Two tracks. **Track A** launches the pilot site, done well. **Track B** builds the scaling pipeline alongside it and does not block launch.

### Track A: pilot launch

| WP  | Title                                                     | Owner  | Depends on   | Issue | Status  |
| --- | --------------------------------------------------------- | ------ | ------------ | ----- | ------- |
| 34  | Woman in Red: inspect the 1967 renewal entry, page-cite   | claude | —            | #65   | merged  |
| 35  | Choose 2–3 additional pilots with clean renewal records   | claude | 48           | #66   | blocked |
| 36  | Research and write the new pilot characters               | codex  | 35           | #67   | blocked |
| 37  | Real verification badges for the pilot characters         | codex  | 34           | #68   | ready   |
| 44  | Base-path-safe build, manual GitHub Pages deploy          | grok   | —            | #81   | ready   |
| 45  | README, CONTRIBUTING, data-licence notices                | grok   | —            | #82   | ready   |
| 46  | Accessibility and mobile audit, with fixes                | grok   | 44           | #83   | blocked |
| 48  | Research candidates for new pilots (input to 35)          | grok   | —            | #85   | ready   |
| 10  | Pilot launch: QA, README, licence, deploy to GitHub Pages | claude | 34–37, 44–46 | #10   | blocked |

### Track B: scaling pipeline

Design: `docs/decisions/0002-automated-database-pipeline.md`. Rights badges: `docs/VERIFICATION_STANDARD.md`.

| WP  | Title                                                        | Owner  | Depends on | Issue | Status      |
| --- | ------------------------------------------------------------ | ------ | ---------- | ----- | ----------- |
| 23  | Database schema and rights-screening rules engine            | claude | ADR 0002   | #45   | merged      |
| 24  | GCD ingest                                                   | codex  | 23         | #46   | merged      |
| 25  | Renewal records ingest, matcher, coverage map                | codex  | 23         | #47   | merged      |
| 30  | Site from the database, verification badges                  | codex  | 23         | #52   | merged      |
| 33  | GCD data: dump from a release asset, budgeted API top-ups    | codex  | 24         | #62   | merged      |
| 38  | Penn periodical renewal inventory ingest                     | codex  | 23         | #63   | merged      |
| 39  | CCE periodical renewals from IA scans (column-aware OCR)     | codex  | 25         | #64   | merged      |
| 40  | Wire Penn and CCE renewals into matcher, coverage and screen | codex  | 38, 39     | #69   | ready       |
| 41  | GCD API cursor and staging tables (schema)                   | claude | 33         | #74   | in progress |
| 42  | CCE line grammar, constrained OCR, OCR+vision agreement      | codex  | 39         | #75   | merged      |
| 43  | Vision transcription pass, CCE renewal pages                 | claude | 42         | #78   | in progress |
| 47  | Penn inventory: full comics run (manual workflow)            | grok   | 38         | #84   | ready       |

### Parked until after launch (`status:parked`)

#48 Wikidata signals (WP-26) · #49 IA scan matching at scale (WP-27) · #50 descriptions (WP-28) · #51 first full run (WP-29) · #53 roster at scale (WP-31) · #54 scheduled releases (WP-32) · #59 renewal coverage follow-up · community contributions (not yet an issue) · first appearances from 1950 on and renewals filed from 1978 on.

### Owner prerequisites

- Repository secrets `GCD_USERNAME`, `GCD_PASSWORD`. ✅ Added.
- One manual GCD dump download for #62.
- Confirm the site-code licence (proposed: MIT) and the host (proposed: GitHub Pages) before WP-10.
- Pick the new pilots from the WP-35 shortlist.
