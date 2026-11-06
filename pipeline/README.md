# `pipeline/`: Vacant Mantle data pipeline

Design: [`docs/decisions/0002-automated-database-pipeline.md`](../docs/decisions/0002-automated-database-pipeline.md). Badge rules: [`docs/VERIFICATION_STANDARD.md`](../docs/VERIFICATION_STANDARD.md).

Runs on Node's built-in TypeScript support and `node:sqlite`; no build step, no ORM.

| Path                  | Purpose                                                                                                                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.sql`          | Database schema (sources, publishers, series, issues, stories, creators, characters, appearances, first-appearance claims, signals, renewals, coverage, IA items and scans, assets, screens, descriptions, provenance) |
| `db.ts`               | `openDb`, `migrate`, row types, and page-ready queries (`listedCharacters`, `characterBySlug`)                                                                                                                         |
| `screen/index.ts`     | Pure rules engine: `screen(input, { year })` → tier, deciding rule, reasons                                                                                                                                            |
| `screen/run.ts`       | Builds inputs from the database, runs the engine, writes `screens`                                                                                                                                                     |
| `fixtures/fixture.ts` | Synthetic database with one character per rule path (all flagged `fixture = 1`)                                                                                                                                        |

```sh
npm run pipeline:fixture   # writes pipeline/fixtures/fixture.sqlite (git-ignored)
npx vitest run tests/pipeline
```

Stages still to come: `sources/gcd` (WP-24), `sources/renewals` (WP-25), `sources/wikidata` (WP-26), `sources/ia` (WP-27), `describe` (WP-28), and the `npm run pipeline` orchestrator (WP-29).

Rules for contributors are in `AGENTS.md` → Evidence rules: every imported fact gets a `provenance` row, and tiers come only from `screen/`.

### GCD release acquisition and API cross-checks (WP-33)

The dump importer now selects explicit `--dump`, newest dated GitHub release
asset, then the existing direct source. See
[`docs/research/GCD_DUMP.md`](../docs/research/GCD_DUMP.md) for the monthly owner
step and exact source/credential/cache rules. Snapshot method, hash, bytes,
release tag and verified dump date are recorded with source provenance.

`node pipeline/sources/gcd/cross-check.ts DATABASE .cache/gcd/api` compares dump
first-issue dates against the budgeted API without overwriting them. It creates
only provenance-backed conflict signals, never identities from API text and
never badges. Refresh/discovery and weekly orchestration stop at the missing
lead-owned cursor/staging schema; this package does not create tables at runtime
or pretend that a file cache is a database cursor.

### CCE Part 2 scan OCR (WP-39)

`data/cce-volumes.json` records IA identifiers, source metadata hashes and
**inclusive original JP2 filename indices** for 1958–1977, by half-year. A shared
annual section is deduplicated. Pending boundaries/half-year attribution are
explicit review work, not evidence that an IA volume is absent. Only checked
ranges run. Printed page 391 in the 1968 item is `_0409.jp2` (the viewer offset
in the issue description differs). The small test crop is attributed in
`tests/pipeline/fixtures/cce/provenance.json`; full scans are never committed.

Install Tesseract (`eng`) and ImageMagick as system tools, then:

```sh
node pipeline/sources/cce/run.ts --year 1968 --db cce.sqlite --cache-dir .scans/cce --penn-index /path/to/cached-firstperiod.html
node pipeline/sources/cce/run.ts --year 1968 --db cce.sqlite --cache-dir .scans/cce --penn-index /path/to/cached-firstperiod.html --offline
```

The separate manual `cce-renewals.yml` workflow installs those system tools;
there are no new application dependencies. Penn benchmarking is optional and
uses a previously fetched index (the existing renewal public fetcher supplies
an identified, cached, throttled acquisition). No Penn facts repair OCR.

The IA client identifies itself, spaces requests at least one second apart,
checks SHA-256 on cached responses, follows ordinary HTTPS download redirects,
and never retries refusal/challenge responses. HTTP 401/403/429 or a challenge
stops subsequent page requests. Offline mode refuses cache misses before any
request. IA's published robots policy was checked for the metadata/download/
BookReader paths. No login, stealth, challenge solving or cookie replay.

Whitespace projections locate two/three-column gutters before Tesseract PSM 6
OCR. Native-sized column crops and TSV word confidences stay in the ignored
cache. Unknown layouts and unsegmented fragments enter review. The parser
carries title/claimant/volume context; it does not infer a missing heading from
an external title list. Numeric-only O→0, I/l→1, S→5, U→4 substitutions are
recorded; unsupported/invalid registration tokens remain null. The confidence
score is the minimum of heading-word mean, entry-word mean and registration
word confidence, with an 80 threshold. Ambiguous dates, missing fields and low
scores are queued. Registration ranges are not expanded into guessed records.

`YEAR-entries.json` preserves all parsed candidates; `YEAR-review.json` also
retains unresolved blocks, failed pages and their reasons. Both are written
before database import. `YEAR-report.json` records page image SHA/retrieval
information and counts. Recall reports both candidate-title recall (including
review entries) and accepted-title recall against Penn's first-renewal-year
list; title comparison strips punctuation and an initial article only.

Accepted entries use the existing `renewals` fields and per-field provenance.
Registration numbers, renewal date, issue designation, confidence and numeric
normalization audit are retained in the candidate JSON/raw text and structured
provenance record references (no schema change). The year coverage stays
partial unless both scopes are checked, every page processed and review is
empty; contribution coverage and rights badges are untouched. This is an
assisted transcription pipeline, not an assertion that OCR is authoritative.
