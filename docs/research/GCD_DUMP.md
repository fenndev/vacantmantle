# Monthly GCD SQLite snapshot

The structured Grand Comics Database dump is the source for character
identities, aliases, appearances and first-appearance candidates. The API's
character and credit strings cannot replace those structured relationships.

## Owner's monthly browser step

1. Sign in at [comics.org](https://www.comics.org/) in your ordinary browser and
   visit [Downloads](https://www.comics.org/downloads/). Accept the GCD data
   licence and download the **SQLite** dump. Stop if access is refused; do not
   solve challenges with automation or replay a browser session to an agent.
2. Keep the original ZIP (or SQLite file). Use the actual snapshot date stated
   by the source, not an invented date from a file modification time. If the
   snapshot date cannot be established, resolve that before naming a release.
3. In this repository, create a **pre-release** tagged `gcd-dump-YYYY-MM-DD`.
   Attach `gcd-dump-YYYY-MM-DD.zip` or `gcd-dump-YYYY-MM-DD.sqlite`. The tag and
   asset dates must agree. Note the original source URL, snapshot date and
   retrieval timestamp in the release description. Include GCD credit below.
   Upload the database only; never attach GCD cover images.
4. Run the import in Actions with `GITHUB_TOKEN` supplied to the process. The
   importer logs the chosen source, checks file size/SHA-256 (and GitHub's
   digest where supplied), and records method, dump date and release tag in
   source provenance. A matching release without a usable token fails instead
   of silently trying the challenged GCD downloads page.

Acquisition order is explicit `--dump FILE`, newest dated release asset
(including pre-releases), then the existing direct download. Release listings
are cached by UTC date, so use a fresh `--cache-dir` after publishing a new
asset on the same day if that day's listing was already cached. The default
cache is ignored by Git. Never commit upstream bulk data or tokens.

```sh
node pipeline/fetch-gcd.ts --db vacantmantle.sqlite
# Local file: original retrieval time is required; unknown dump date stays null.
node pipeline/fetch-gcd.ts --dump /outside/git/snapshot.sqlite --retrieved-at 2026-11-06T00:00:00Z --db vacantmantle.sqlite
# Supply a verified source snapshot date when a local filename has none:
node pipeline/fetch-gcd.ts --dump /outside/git/snapshot.zip --dump-date 2026-11-01 --retrieved-at 2026-11-06T00:00:00Z --db vacantmantle.sqlite
```

## Credit

Credit: Grand Comics Database, https://www.comics.org/. Structured GCD data is
used under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Retain attribution and share-alike terms with the imported database. GCD-hosted
cover scans are hosted under different terms/fair use; `cover_url` is never a
site-art source and no cover is imported by this package.

## Draft note to the GCD team (not sent)

Hello GCD team,

We are building Vacant Mantle, a research catalogue that credits the Grand
Comics Database and shares its derived database under CC BY-SA 4.0. We would
like to obtain one SQLite data snapshot per month using an identified client,
with caching and no parallel downloads. Would that automated access be
acceptable, and is there a preferred endpoint or procedure? Until you advise
otherwise, the owner will obtain monthly snapshots through the normal browser
download flow. We will respect access controls and will not automate challenges
or reuse browser protection cookies. Thank you for maintaining GCD.

## API client and schema boundary (deferred to #74)

`pipeline/sources/gcd/api.ts` uses Basic credentials when both environment
variables are present (Actions). In the managed cloud session, the proxy supplies
Basic auth for `www.comics.org`; the client permits absent local variables and
inherits the proxy/CA configuration through curl. It does not fabricate a local
credential or use a browser. Secrets travel to curl over stdin, never argv or
saved config. Auth is sent only to the GCD origin. Redirected pagination cannot
send it elsewhere.

The default run budget is 1,500 network requests. Starts are separated by at
least 3.05 seconds (below 20/min). A UTC-day cache ledger caps this cache at
1,900 requests; every attempted HTTP request is counted before sending, even
if it fails. All processes using this account must share the cache/ledger to
share that cap. Separate machines/caches and unrelated account use are not
accounted for. Stale locks and corrupt ledgers fail closed. HTTP 429 aborts the
run and reports Retry-After; the client never retries it. Responses are cached
by URL + UTC date, with SHA-256 and retrieval timestamp. Raw API text, including
character/credit strings, remains in that cache; it creates no identities.

```sh
node pipeline/sources/gcd/cross-check.ts vacantmantle.sqlite .cache/gcd/api
```

The cross-check compares each dump character's first-issue dates. Only established publication-year changes become `conflicting-records` inputs,
with both years and provenance. Other date edits enter review as refresh candidates. A
missing value is unknown, not a contradiction. It never overwrites dump dates
or writes badges. This command deliberately stops after cross-checking.

**Stopped at the schema boundary (deferred to #74) (no schema changes made):**

- There is no database table for a resumable task cursor. Discovery cannot
  safely claim to resume weekly `1930–1963` walks across runs without one.
- There is no database staging table for newly discovered issue records or raw
  API story/credit text. The sampled issue response embeds `story_set` entries
  without story IDs and supplies credits/characters as text. Guessing identity
  by title, array position or credit-name splitting is not permitted.
- Claude needs to define cursor/staging storage and the supported structured
  story matching contract before refresh/discovery and weekly automation can
  be connected. Provenance is not used as a substitute state table. No extra
  table is created at runtime, and the existing schema is untouched.

On 2026-11-06 the prescribed proxy-auth path returned JSON from
`https://www.comics.org/api/issue/1/`; one network request, followed by a zero
request cached replay. This is an access/shape check, not an in-scope issue
import. It does not establish that automated dump downloads are permitted.
