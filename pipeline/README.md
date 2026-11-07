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

## Penn serial inventory (WP-38)

```sh
npm run pipeline:penn -- --slugs excitingcomics,thrillingcomics,fantasticc1939 --comics --db vacantmantle.sqlite
```

`pipeline/sources/penn/` reuses the renewal stage's identified, robots-aware public fetcher (at least five seconds between network requests). Raw JSON and the full index are cached under git-ignored `.scans/penn/`; repeat runs read checksum-verified snapshots. `--cache-dir` selects a different cache. Do not commit caches/databases. Unreadable or ambiguous fields are retained in `review.json` there. A JSON/title failure stops before database writes.

The full index is loaded as title-only inventory stubs before the selected serial JSON. Unfetched index records keep their detailed fields unknown, rather than being accidentally absent from a limited run. `--comics` retains only fetched serials with an explicit GCD series link; `--slugs` bounds network work. An unrestricted run fetches every index slug politely and can take hours; use the bounded command for development. Only explicit GCD IDs are used for issue matching, never title similarity.

Penn's `active/end` value is described on its Exciting Comics HTML page as “all active issue renewals.” Negative issue findings are restricted to 1931–1949 months (the screen’s `SERIAL_INVENTORY_TO` cap) within the serial's printed first/last month bounds, with a successfully parsed issue list. Other completeness values, unreadable rows, unknown dates, missing bounds and out-of-scope dates do not justify negative findings. Incomplete lists can still establish explicit positive renewals. Duplicate/ambiguous same-month issues require usable vol/no data; missing identifiers keep them unmatched.

The current `issues` contract has no volume field. Its GCD `number` is often a global issue number (Exciting #9), while Penn's is volume-relative (v.3 no.3). Those numbering systems are not equated. An explicit `v.N, no.N` designation can be compared as a pair; otherwise only an unambiguous exact cover month is matched (`method: date`). The May1941 Exciting debut therefore matches the source entry by month without inventing volume data. No schema or screen rules change. Serial match facts get provenance; only the existing screen computes badges.

The saved fixtures under `pipeline/sources/penn/fixtures/` are the real cinfo JSON for Exciting Comics, Thrilling Comics and Fantastic Comics (1939–1941, `fantasticc1939`, both first renewal fields `none`). JSON whitespace is formatted, values unchanged; `fixtures/provenance.json` records original response hashes and retrieval dates. Unsupported Penn slugs can redirect rather than return JSON; redirects/refusals stop without retry or bypass.

### CCE Part 2 scan OCR and independent agreement (WP-39 / WP-42)

`data/cce-volumes.json` records IA identifiers, source metadata hashes and
**inclusive original JP2 filename indices** for 1958–1977, by half-year. A shared
annual section is deduplicated. Pending boundaries/half-year attribution are
explicit review work, not evidence that an IA volume is absent. Only checked
ranges run. Printed page 391 in the 1968 item is `_0409.jp2` (the viewer offset
in the issue description differs). The small test crop is attributed in
`tests/pipeline/fixtures/cce/provenance.json`; full scans are never committed.

Install Tesseract (`eng`) and ImageMagick as system tools, then:

```sh
node pipeline/sources/cce/model.ts .scans/cce/models/standard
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

Whitespace projections locate two/three-column gutters, then printed line bands.
The measured left margin is masked before deskew; recognition uses grayscale
2× crops, with binary ink projections for geometry and binary numeric crops.
Scaling is OCR-only. Native first-pass word coordinates are reused when the
column needs no substantial rotation. Each column's indentation is measured.
The state machine carries title, claimant, volume and pending issue across
columns/pages. Unknown lines, handwriting and broken pairs enter review. A
cross-page issue/renewal pair stays in review until both images can be checked.

Field crops use digits-only B/R suffixes, days, years, volume and issue numbers;
months use letters and a unique edit-distance ≤1 snap, recorded explicitly.
Printed issue dates retain their day when present. Unparsed issue designations
and clipped volume prefixes enter review; an omitted OCR field is not evidence
that the source left it blank.
No digit substitutions or repairs from other records are made. The numeric
Tesseract model is upstream `tesseract-ocr/tessdata` (Apache-2.0), pinned by
revision and SHA-256 in `pipeline/sources/cce/model.ts`; it is downloaded into
the ignored cache, never committed. Other fields use the system English model.
Both the constrained and first-pass numeric/month readings survive in line
artifacts; the higher-confidence format-valid reading is selected. A selection
is not independent evidence. The confidence score is the minimum of the
header, volume and provided field scores (threshold 80); fixed B/R prefixes
are grammar labels. Run checks flag, never fix: year windows, same-date R-number
outliers and B-numbers falling as original dates rise. Review codes are
`grammar`, `low-confidence`, `run-break`, `margin-noise`, `single-source`, and
`ocr-vision-disagree`.

`YEAR-IDENTIFIER-nLEAF-lines.json` records classified lines, indentation,
word confidences, line boxes (relative to the 2× processed column) and field
boxes (relative to the line crop with its 12px pad). The original JP2 filename
index is not necessarily the IA viewer leaf: the reference printed p.404 is
original `_0422.jp2`, viewer n421. Image SHA-256, rather than the leaf label,
is the agreement key. `tests/pipeline/fixtures/cce/thrilling-provenance.json`
records the source and native crop used by the grammar tests.

`YEAR-entries.json` preserves all parsed candidates; `YEAR-review.json` also
retains unresolved blocks, failed pages and their reasons. `YEAR-review-by-reason.json` groups them by code. These are written
before database import. `YEAR-report.json` records page image SHA/retrieval
information and counts. Recall reports both candidate-title recall (including
review entries) and accepted-title recall against Penn's first-renewal-year
list; title comparison strips punctuation and an initial article only.

The manual workflow accepts either `year` or comma-separated `years` and runs
agreement against checked-out `data/cce-transcriptions/`. A missing transcription
folder is empty, not an error and not permission to import OCR alone. Vision
pages follow WP-43: image SHA, column, title/claimant, volume/issue/date, original
and renewal dates/numbers, and an `uncertain` array. Matching must be one-to-one;
registration numbers, original/renewal dates, and volume/issue/date designation
must agree exactly after the existing normalisation. Titles ignore case,
punctuation/quotes, a leading article and whitespace; an OCR title may also be
a prefix/suffix of the vision title, or within edit distance 2 when both titles
have at least 8 normalised characters. Claimants need not agree. Any uncertain
vision field still blocks acceptance. Single sources and disagreements retain
both available readings in review. OCR review reasons remain in the audit, not
as a blanket veto after independent agreement. Summary
`accepted`, `queuedForReview`, `reasonBuckets` and `recall` are **OCR-only**;
`agreementAccepted`, `agreementQueued` and `agreementReasonBuckets` are separate.
The OCR-only confidence threshold remains 80. The lead withdrew the 60%
OCR-only recall target on 2026-11-07; WP-43 measures success after agreement.

Only entries passing agreement enter the database, using the existing
`renewals` fields and per-field provenance (`method: "ocr+vision-agree"`, both
source references, both complete readings, title-match method, image SHA and
line references). Stored title, claimant and raw text come from the vision
entry (raw text is its JSON serialization); the original OCR text and review
reasons remain unchanged in provenance.
Registration numbers, renewal date, issue designation, confidence and numeric
normalization audit are retained in the candidate JSON/raw text and structured
provenance record references (no schema change). The year coverage stays
partial unless both scopes are checked, every page processed and review is
empty; contribution coverage and rights badges are untouched. This is an
assisted transcription pipeline, not an assertion that OCR is authoritative.

Annual metrics and rejected experiments: [CCE experiments](sources/cce/EXPERIMENTS.md).
