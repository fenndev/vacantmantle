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

## Penn serial inventory (WP-38)

```sh
npm run pipeline:penn -- --slugs excitingcomics,thrillingcomics,fantasticc1939 --comics --db vacantmantle.sqlite
```

`pipeline/sources/penn/` reuses the renewal stage's identified, robots-aware public fetcher (at least five seconds between network requests). Raw JSON and the full index are cached under git-ignored `.scans/penn/`; repeat runs read checksum-verified snapshots. `--cache-dir` selects a different cache. Do not commit caches/databases. Unreadable or ambiguous fields are retained in `review.json` there. A JSON/title failure stops before database writes.

The full index is loaded as title-only inventory stubs before the selected serial JSON. Unfetched index records keep their detailed fields unknown, rather than being accidentally absent from a limited run. `--comics` retains only fetched serials with an explicit GCD series link; `--slugs` bounds network work. An unrestricted run fetches every index slug politely and can take hours; use the bounded command for development. Only explicit GCD IDs are used for issue matching, never title similarity.

Penn's `active/end` value is described on its Exciting Comics HTML page as “all active issue renewals.” Negative issue findings are restricted to 1931–1949 months (the screen’s `SERIAL_INVENTORY_TO` cap) within the serial's printed first/last month bounds, with a successfully parsed issue list. Other completeness values, unreadable rows, unknown dates, missing bounds and out-of-scope dates do not justify negative findings. Incomplete lists can still establish explicit positive renewals. Duplicate/ambiguous same-month issues require usable vol/no data; missing identifiers keep them unmatched.

The current `issues` contract has no volume field. Its GCD `number` is often a global issue number (Exciting #9), while Penn's is volume-relative (v.3 no.3). Those numbering systems are not equated. An explicit `v.N, no.N` designation can be compared as a pair; otherwise only an unambiguous exact cover month is matched (`method: date`). The May1941 Exciting debut therefore matches the source entry by month without inventing volume data. No schema or screen rules change. Serial match facts get provenance; only the existing screen computes badges.

The saved fixtures under `pipeline/sources/penn/fixtures/` are the real cinfo JSON for Exciting Comics, Thrilling Comics and Fantastic Comics (1939–1941, `fantasticc1939`, both first renewal fields `none`). JSON whitespace is formatted, values unchanged; `fixtures/provenance.json` records original response hashes and retrieval dates. Unsupported Penn slugs can redirect rather than return JSON; redirects/refusals stop without retry or bypass.
