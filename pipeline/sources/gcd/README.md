# GCD snapshot ingest (WP-24 / WP-33)

Uses Node's built-in `node:sqlite`. Source order: explicit `--dump`, newest dated
GitHub release asset (including pre-releases), then the existing direct download.
Local files and release assets may be ZIP or SQLite. `unzip` streams exactly one
SQLite member; arbitrary archive paths are never expanded. The original file is
hashed before extraction. Build a fresh target for a different snapshot.

See [GCD_DUMP.md](../../../docs/research/GCD_DUMP.md) for the monthly owner browser
step, release naming, attribution, budgeted API usage and the **schema boundary**
that currently blocks refresh/discovery and a database cursor.

```sh
node pipeline/fetch-gcd.ts --db vacantmantle.sqlite
node pipeline/fetch-gcd.ts --dump /outside/git/gcd.sqlite --retrieved-at 2026-11-06T00:00:00Z --db vacantmantle.sqlite
node pipeline/sources/gcd/cross-check.ts vacantmantle.sqlite .cache/gcd/api
npx vitest run tests/pipeline/gcd-*.test.ts
```

`GITHUB_TOKEN` downloads release assets. GCD Basic auth variables are optional
for the API in managed sessions (proxy injection), and used in Actions when
present. The existing direct Django dump fallback still requires its ordinary
form credentials. It stops on challenges; no automated challenge solving,
stealth browser or protection-cookie replay. Raw dumps, response caches and
request ledgers stay in ignored `.cache/gcd/`. Every request uses an identifying
User-Agent. Tokens are never logged. The owner should publish a new monthly
asset rather than try to circumvent the downloads-page challenge.

The source DB opens read-only. Connection-local TEMP scope tables do not modify it. The target writes in one transaction. Re-running the same retrieval snapshot is idempotent. **Build a fresh target DB for a different snapshot**: the importer refuses to mix snapshots and leave stale facts behind. Later stages may then enrich that database.

## Mapping and bounds

Source contract checked against the public [GCD Django models](https://github.com/GrandComicsDatabase/gcd-django/tree/master/apps/gcd/models) and [download view](https://github.com/GrandComicsDatabase/gcd-django/blob/master/apps/stats/views.py), inspected 2026-11-06. Required tables/columns are validated before target changes. Actual complete-dump validation still requires an authorized download; a source-schema change fails rather than yielding a silently empty import.

- `stddata_country` and `stddata_language` supply codes. Import active comic series (`is_comics_publication = 1`) with country US and active issues with an established printed or key-date year ≤1963, plus their linked publishers (retaining a linked publisher's actual country). Undated issues are not assigned a guessed year. Deleted entities and non-comic series are excluded.
- Keep `publication_date` verbatim in `cover_date`, `on_sale_date` separately, and `key_date` verbatim. `date_precision` describes the **cover** date; key dates are sorting aids, never exact cover/on-sale dates. Ranges or disagreeing printed/key years remain disputed. The current target schema has one precision column, so it cannot separately represent the source's on-sale uncertainty flag. It is not converted into an invented precise date; raw source values and source references are retained in the cached snapshot. Separate precision columns would need a lead-owned schema change.
- The dump has no normalized per-issue kind equivalent. Store `kind = other` rather than guess periodical/annual/reprint/giveaway from a title. Do not treat GCD's `is_origin` story flag as `is_first`. Source origins are not inferred from publication country: `characters.origin_country` stays null unless a later stage supplies an explicit source fact.
- Stories and structured story-credit records map to canonical GCD creators via `gcd_creator_name_detail`. Uncertain credit roles are marked `(uncertain)`. Do not split legacy free-text credits or `gcd_story.characters` into guessed identities. Aliases come only from `gcd_character_name_detail`; a normal appearance can therefore use an alias without creating a second character.
- Stable slugs normalize character names to ASCII kebab case, allocate the bare base to the lowest GCD character id, and append `-gcd-<id>` for subsequent same-base names. The allocation uses all active GCD characters, not import order. Names without ASCII letters/digits use `gcd-character-<id>`. No fuzzy cross-source character linking occurs.

## First appearances and provenance

Use all indexed appearances of each potentially eligible character, including foreign/later issues outside the imported scope, to derive the earliest candidate. A month/day of zero is an interval, not a real day. If only foreign issues are earliest, exclude that character from the US-debut wave. A conflicting GCD `year_first_published`, overlapping earliest issue candidates, undated appearances, or disputed issue date produces a `conflicting-records` signal. A representative issue is selected deterministically for the existing page contract; the signal records **all earliest candidate issue IDs, source appearance IDs, years/dates/countries and the declared year**, not a resolved identity claim. It gives the screen the complication input. Ambiguous appearances are never flagged `is_first`.

The schema has one `first_appearance_claims` row per character/source, so candidate detail is retained in `character_signals.detail` instead of discarding alternatives or pretending they are different sources. The appearance table has one row per character/issue/source: if multiple stories in that issue mention the character, retain all appearance/story references in provenance and leave its single `story_id` null.

Every imported target column has a `provenance` row: source `gcd`, upstream table and record ids, and the cached retrieval time. Multiple upstream rows that collapse to one fact retain all supporting IDs. Neither this importer nor its CLI writes `screens` or hand-sets a badge. Only `pipeline/screen/` decides tiers.

## Live run status

The earlier direct downloads/form preparation requests returned HTTP 403 with a
Cloudflare challenge and stopped. The API's documented managed-proxy Basic-auth
flow was exercised successfully on 2026-11-06: `/api/issue/1/` returned JSON;
cache-only replay used zero requests. No API character identities were created.
A complete real dump import still requires the owner's monthly release asset.
See the WP-33 PR for measured validation and explicit schema deferrals.
