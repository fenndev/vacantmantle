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
