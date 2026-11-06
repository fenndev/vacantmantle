# Evidence policy

> **Phase 2 note (2026-11-06):** public rights badges for database characters are defined by `docs/VERIFICATION_STANDARD.md` and computed by `pipeline/screen/`. The statuses below still apply to the hand-written pilot records (the editorial override layer). The provenance principles (no guessed facts, sources beside claims, assets assessed separately) apply to everything, including pipeline output.

This is the editorial contract for every record on Vacant Mantle. The `/about` page presents a reader-facing version of it. Nothing on the site is legal advice or a clearance.

## Rights assessment statuses

Each assessment applies to **one subject** (character, publication or asset) in **one territory**, with an explicit `scope`. None of these statuses is a guarantee.

| Status              | Meaning                                                                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `research-pending`  | We have not established a source work or a basis for any conclusion. Treat as unknown.                                                                                                          |
| `archive-supported` | Archive or bibliographic records point to an early publication that may be in the public domain in this territory. The material and the copyright records have not been independently examined. |
| `evidence-reviewed` | We obtained the source material, recorded its notices and contributors, and documented a copyright/renewal search with its scope and results. Requires at least one `inspected` source.         |
| `disputed`          | Credible evidence points in different directions. The record says what conflicts.                                                                                                               |

Upgrading a status requires a PR that (1) attaches inspected sources, (2) documents the search scope, queries, dates and results, and (3) updates `reviewedAt`. Only the human owner approves upgrades.

## Source roles

- `inspected` — the material itself was examined (e.g. the comic pages, the legal circular).
- `metadata-only` — only a listing, index or file record was examined.
- `discovery-lead` — a pointer for further research; not evidence for any claim beyond "this reference says so".

A claim backed only by `discovery-lead` sources must be phrased as "described as…" or "references say…".

## Trademarks

`trademarkSearchStatus` is `not-researched` for every record. A trademark search, if ever performed, is recorded separately with territory, goods/services, queries, date and record identifiers. Publishing activity (a modern revival) is not evidence of trademark ownership or scope.

## Scope rules

- Origin country is not an assessment territory. International characters need a separate assessment per territory.
- A character-level status does not cover every appearance, later redesign, translation, collection or asset.
- Modern revivals do not remove underlying public domain material, but their new expression is separate.
- Dates: store the cover date as printed; an on-sale date only when a source establishes it. Keep disagreements in `bibliographicNotes` and use `datePrecision: disputed`.

## Assets

- Historical assets are downloadable only with their own asset-level rights assessment (enforced by tests).
- Preserve originals; record every transformation (crop, cleanup, recolour, upscale). Upscaling is not high resolution.
- Never use generated imagery as archival evidence, and never substitute a modern cover.
- Original Vacant Mantle editorial material (worksheets) is licensed CC BY 4.0. That license never applies to historical material.

## Corrections

Corrections arrive as GitHub issues using the "Research correction" template, and are fixed by PR. Each fix updates the record's `reviewedAt`.
