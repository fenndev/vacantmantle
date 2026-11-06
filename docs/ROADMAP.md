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

## Phase 2: automated database (current)

Design: `docs/decisions/0002-automated-database-pipeline.md`. Rights badges: `docs/VERIFICATION_STANDARD.md`. Scope of the first wave: every character first appearing in a US comic published in or before 1963.

```
WP-23 schema + screen ─┬─► WP-24 GCD ─┬─► WP-26 Wikidata ─┐
                       │              ├─► WP-27 IA scans ─┼─► WP-29 assembly + QA ─► WP-32 scheduled releases
                       │              └─► WP-28 descriptions┘
                       ├─► WP-25 renewals ─────────────────┘
                       └─► WP-30 site from DB ─► WP-31 roster/search at scale
```

| WP  | Title                                                | Owner  | Depends on | Issue | Status  |
| --- | ---------------------------------------------------- | ------ | ---------- | ----- | ------- |
| 23  | Database schema and rights-screening rules engine    | claude | ADR 0002   | #45   | merged  |
| 24  | GCD ingest (US ≤ 1963)                               | codex  | 23         | #46   | ready   |
| 25  | Renewal records ingest, matcher, coverage map        | codex  | 23         | #47   | ready   |
| 26  | Wikidata enrichment and It's Complicated signals     | codex  | 23, 24     | #48   | blocked |
| 27  | Internet Archive scan matching and cover derivatives | codex  | 23, 24     | #49   | blocked |
| 28  | Descriptions: facts text + agent-session prose cache | codex  | 23, 24     | #50   | blocked |
| 29  | Pipeline assembly, first full run, QA report         | claude | 24–28      | #51   | blocked |
| 30  | Site from the database, verification badges          | codex  | 23         | #52   | ready   |
| 31  | Roster and search at scale                           | codex  | 30         | #53   | blocked |
| 32  | Scheduled pipeline workflow and data releases        | codex  | 29         | #54   | blocked |
| 10  | QA, README, handoff                                  | claude | 29–32      | #10   | blocked |

WP-24/25 and WP-30 can run in parallel once WP-23 merges.

### Owner prerequisites

- Repository secrets: `GCD_USERNAME`, `GCD_PASSWORD` (free GCD account). ✅ Added. No model API key is needed (descriptions: facts text plus agent-session prose).
- Confirm the site-code licence (proposed: MIT). The data is CC BY-SA 4.0 and the editorial prose CC BY 4.0.
- Optional: the `scans-v1` release (#35).
