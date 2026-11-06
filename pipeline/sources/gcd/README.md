# GCD snapshot ingest (WP-24)

Uses Node's built-in `node:sqlite`. Downloaded snapshots are the **GCD SQLite dump**, selected through the site's normal Django login and licence-acceptance form, not HTML scraped issue pages or a MySQL server. `unzip` must be installed for the ZIP container (standard on GitHub's Ubuntu runners).

```sh
# Once secrets are available to the process (never put them on the command line):
node pipeline/fetch-gcd.ts --db vacantmantle.sqlite

# Offline/reproducible import of an already obtained SQLite snapshot:
node pipeline/fetch-gcd.ts --dump /outside/git/gcd.sqlite --retrieved-at 2026-11-06T00:00:00Z --db vacantmantle.sqlite

# Test the parser without credentials or network:
npx vitest run tests/pipeline/gcd-*.test.ts
```

`GCD_USERNAME` and `GCD_PASSWORD` are read only for an uncached fetch. The default `.cache/gcd/<UTC-date>/` is ignored by Git: `current.zip`, checksum/retrieval metadata, and extracted `snapshot.sqlite`. The original ZIP is preserved; extraction streams one SQLite member into a separate file. Do not commit dumps, metadata or generated databases. Override cache directories must also stay outside Git. Cache hits verify size and SHA-256 before reuse. Runs on the same UTC date reuse the snapshot; a later date gets a fresh snapshot. Set `--cache-dir` explicitly to replay an older snapshot. There is one dump request at most, a one-second pause between HTTP requests, and no automatic retry. The client identifies itself and stops on 401/403/429, challenges, unexpected redirects, or changed forms. It never solves challenges, imports browser cookies or replays bot-protection cookies; only a fresh normal login's csrf/session cookies are held temporarily in memory.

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

On 2026-11-06 the implementer's normal identified request to `https://www.comics.org/downloads/` returned HTTP 403 with a Cloudflare challenge. No further request to that site was made. The execution environment did not contain either GCD credential (presence checked without printing values); GitHub repository secrets do not automatically become local environment variables. Offline tests exercise the real table shape with synthetic records, plus a mocked ordinary login/download/cache sequence. The real account flow and complete dump counts are **not yet established** and must be validated in an authorized environment that permits automation. Do not bypass the challenge.
