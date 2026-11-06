# ADR 0002: Automated character database pipeline

- Status: accepted by the owner, 2026-11-06
- Supersedes: the hand-curated content model of the pilot (ADR 0001 still holds for the site itself)

## Context

The pilot proved the design, the evidence vocabulary and the agent workflow on four hand-written records. The goal is now a comprehensive database of public domain superheroes, villains and other costumed characters, one that scales to thousands of entries with little manual work while keeping archival images.

## Decision

### Scope of the first automated wave

All characters whose first appearance is in a **US comic published in or before 1963**, as recorded by the Grand Comics Database (GCD). Non-US material and later years come later.

### Pipeline

A scheduled Node/TypeScript pipeline in `pipeline/` (one language with the site; no Go yet) builds one SQLite database, `vacantmantle.sqlite`, from:

| Source                                                                                                                                                                            | Used for                                                                                     | Licence and handling                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| GCD bulk data dump                                                                                                                                                                | Publishers, series, issues, dates, stories, credits, characters, first appearances, synopses | CC BY-SA 4.0. Downloaded in CI using a free GCD account (`GCD_USERNAME`, `GCD_PASSWORD` secrets) |
| Wikidata (SPARQL)                                                                                                                                                                 | Aliases, creators, identifiers, later-media and ownership signals                            | CC0                                                                                              |
| Internet Archive (advancedsearch + metadata APIs)                                                                                                                                 | Matching scans to issues; cover images                                                       | Per-item; uploader marks recorded as assertions                                                  |
| Copyright renewal records (Penn periodical first-renewals list, transcribed Catalog of Copyright Entries renewal volumes, Copyright Office public records where machine-readable) | Renewal screening for 1931–1963 works                                                        | Public records                                                                                   |
| Fandom/Wikipedia text (optional)                                                                                                                                                  | Supplementary description material                                                           | CC BY-SA, attributed                                                                             |

Stages: `fetch` (raw snapshots, cached) → `normalize` (staging tables) → `link` (characters ↔ issues ↔ scans ↔ renewals) → `screen` (rights tier per character, see `docs/VERIFICATION_STANDARD.md`) → `describe` (grounded text) → `export` (the SQLite database plus a compact search index).

Every stored fact keeps provenance: source, source record id, retrieval date. Runs are reproducible from cached snapshots.

### Rights tiers

Computed by a pure, unit-tested rules engine (`pipeline/screen/`) and shown as four circular badges inspired by Steam Deck Verified: **Verified Public**, **Probably Public**, **Maybe Public**, **It's Complicated**. Characters whose renewal is found are kept in the database as not public and are not listed. The standard is in `docs/VERIFICATION_STANDARD.md`. Hand-set tiers are not allowed; changing a tier means changing a rule or its input data.

### Descriptions

_Amended 2026-11-06 (owner decision): no model API calls in CI and no API key._

Each character gets a grounding packet: structured facts, GCD synopses, the Wikidata description, and optional supplementary text from licence-compatible sources only (CC BY-SA or CC0, credited). The packet is hashed.

1. **Facts text (automatic):** deterministic templates turn the packet into a pitch and an overview in every pipeline run. Unknown facts are omitted, never guessed, so no listed character is ever blank.
2. **Prose (agent sessions):** Claude or Codex write prose for batches of packets during ordinary sessions. Prose is saved to a committed cache (`data/descriptions/`) keyed by grounding hash. The pipeline uses a cached entry only while its hash still matches; otherwise it falls back to facts text and queues the character for the next batch.

A validator checks both kinds and rejects text that names people, dates, issues, publishers or powers absent from the packet, or that copies long passages from supplementary sources. The owner chose not to label descriptions as AI-generated; an `author` field is kept for internal audit only.

### Images

The first-appearance issue is matched to an Internet Archive item by series, issue number and year, with a scoring threshold; uncertain matches are discarded, not shown. Cover derivatives are made in CI (resized only, never upscaled, recorded in a transformations list) and deployed with the site build. They are not committed to git. Characters without a confident match show "Artwork pending".

### Publishing

- A weekly GitHub Actions workflow runs the pipeline and publishes `vacantmantle.sqlite` as a dated release asset (`data-YYYY-MM-DD`).
- The site build downloads the latest data release. Astro still generates static pages, now from SQLite through a custom content loader. The roster uses a sharded static search index instead of passing the whole roster to the island.
- The four pilot records become an **editorial override layer**: hand-written fields win over generated ones.

### Licensing

- The database is published under **CC BY-SA 4.0** with credit to GCD, Wikidata and other sources; credit also appears on each page that shows GCD-derived data.
- Site code: MIT (pending the owner's confirmation).
- Original editorial prose and worksheets: CC BY 4.0.
- Archival images: their own recorded rights basis.

## Consequences

- SQLite becomes a build-time artifact. This is the documented exception to ADR 0001's "no database for build-time content" rule, justified by scale and multi-source joins. There is still no runtime server.
- The hand-written schemas in `src/schemas/` remain for the override layer and the page contract; the database schema lives in `pipeline/schema.sql` with generated TypeScript types.
- `docs/EVIDENCE_POLICY.md` is superseded for public tiers by `docs/VERIFICATION_STANDARD.md`. Its provenance principles (no guessed facts, sources beside claims) still apply to pipeline output.
- New secrets: `GCD_USERNAME`, `GCD_PASSWORD`. No model API key is used.
