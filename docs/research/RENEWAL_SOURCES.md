# Renewal sources and coverage

Research date: 2026-11-06. This stage imports source facts and match scores, **not badges**. Only `pipeline/screen/` decides a badge. A missing record is never a negative finding when coverage is incomplete.

## Sources actually checked

| Source                                                                                                                                                                      | Access and scope                                                                                                                                                                                                                                                                                                                   | Limits                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Penn first-periodical renewals inventory](https://onlinebooks.library.upenn.edu/cce/firstperiod.html), John Mark Ockerbloom, Alison Miner, Carly Sewell and Penn Libraries | An initial public HTTP 200 snapshot was read. Its 2,007 parseable positive earliest-renewal observations contain an explicit renewal year and original date. Source title/category, quoted observation and the linked serial locator are retained.                                                                                 | This is **not** every renewal registration. “Renewed from” does not establish renewal of every subsequent issue. “No renewals found” is retained only as a rejected observation, never imported as a negative rights finding. CPRS-only references without a renewal year are not guessed. A later polite CLI request returned HTTP 503 and stopped; it was not retried or bypassed. |
| [Penn's 1958 CCE guide](https://onlinebooks.library.upenn.edu/cce/1958r.html) and [overall index](https://onlinebooks.library.upenn.edu/cce/index.html)                     | Identifies category/half-year volumes, scan pages and Gutenberg transcriptions. The 1958 guide lists periodical renewal pages 177–183 and 387–394.                                                                                                                                                                                 | A scan's availability is not an audited machine-readable section. Books/contributions are a different section from periodicals.                                                                                                                                                                                                                                                      |
| [Project Gutenberg #11817](https://www.gutenberg.org/cache/epub/11817/pg11817.txt), CCE 1958 January–June Part 1                                                            | Accessible public DP/Gutenberg transcription. Live CLI import: **514 contribution entries**, with **1,821 book/other/ambiguous entries excluded or quarantined**. SHA-256 `f1a5deb05530230385fa83509e3c0d69c0488e13fa2b1fff6e0ae81c662409b0`. Preserve `<pb>` file/printed-page locators, R registration reference and entry text. | The imported contribution subset is not an exhaustive full-year section. It excludes books without an explicit `(In …)` periodical container. Registration ranges remain grouped under their printed reference; they do not establish how many individual registrations the source contains. No completeness claim.                                                                  |
| [Copyright Public Records System](https://publicrecords.copyright.gov/)                                                                                                     | The robots URL returned an HTML application shell, so this client cannot establish a machine-fetch policy. No application endpoints were reverse-engineered or queried.                                                                                                                                                            | **No post-1978 exhaustive machine-readable snapshot was obtained.** A public search interface is not a bulk dataset.                                                                                                                                                                                                                                                                 |
| [Copyright Office bulk-records page](https://www.copyright.gov/rrc/bulk-purchase.html)                                                                                      | Public information page read: the former option to purchase bulk records is no longer offered.                                                                                                                                                                                                                                     | Do not invent a bulk URL or assume a public API. A separately lawfully obtained tabular/JSON export may be imported with an explicit column map; this is an offline adapter, not a claim that CPRS currently provides that exact JSON schema.                                                                                                                                        |

The underlying CCE registrations are public records. Credit the US Copyright Office and, for #11817, Michael Dyck, Charles Franks and the Online Distributed Proofreading team (using Universal Library Project page images). Penn's editorial compilation is credited separately; `public-record` in the source row identifies the underlying registrations, not a licence grant for the whole Penn website or the Gutenberg wrapper. Only short record excerpts are committed in tests; downloaded snapshots and rejected observations remain in the ignored cache.

## Coverage map and gaps

`writeCoverage` writes **68 rows**, one for each renewal year 1958–1991 × category `periodical`/`contribution`. The observed live import above gives this map:

| Renewal year | Periodical | Contribution to periodical |
| ------------ | ---------- | -------------------------- |
| 1958         | missing    | partial                    |
| 1959         | missing    | missing                    |
| 1960         | missing    | missing                    |
| 1961         | missing    | missing                    |
| 1962         | missing    | missing                    |
| 1963         | missing    | missing                    |
| 1964         | missing    | missing                    |
| 1965         | missing    | missing                    |
| 1966         | missing    | missing                    |
| 1967         | missing    | missing                    |
| 1968         | missing    | missing                    |
| 1969         | missing    | missing                    |
| 1970         | missing    | missing                    |
| 1971         | missing    | missing                    |
| 1972         | missing    | missing                    |
| 1973         | missing    | missing                    |
| 1974         | missing    | missing                    |
| 1975         | missing    | missing                    |
| 1976         | missing    | missing                    |
| 1977         | missing    | missing                    |
| 1978         | missing    | missing                    |
| 1979         | missing    | missing                    |
| 1980         | missing    | missing                    |
| 1981         | missing    | missing                    |
| 1982         | missing    | missing                    |
| 1983         | missing    | missing                    |
| 1984         | missing    | missing                    |
| 1985         | missing    | missing                    |
| 1986         | missing    | missing                    |
| 1987         | missing    | missing                    |
| 1988         | missing    | missing                    |
| 1989         | missing    | missing                    |
| 1990         | missing    | missing                    |
| 1991         | missing    | missing                    |

- **1958–1977 periodicals:** no complete transcription was imported; Penn's earliest-renewal inventory can add positive leads, but cannot establish completeness or absence for individual issues. The parser accepts an identified periodical renewal section when an accessible transcription is supplied.
- **1958 contributions:** only the identifiable contribution subset from the first half-year was imported; books and uncertain entries were excluded. The second half-year and any omissions remain unaudited.
- **1959–1977 contributions:** no full-year transcriptions imported in this run. The CCE parser supports the same DP format; each actual volume still needs acquisition and a section audit.
- **1978–1991 both categories:** no accessible exhaustive public machine-readable snapshot. A permitted export can add positives; a search or sample never makes a year complete.

`coverageMap(records, parts)` can recognize complete coverage only from audited annual coverage or **both** audited half-years, with an explicit section/page locator, expected section count equal to parsed entries, and zero rejected entries. Penn inventory parts are explicitly ineligible for completeness. Empty/missing cells fail closed. The CLI has no “mark complete” option and recomputes conservative coverage on each run. A future orchestrator must pass the reviewed section audits when reproducing a complete map.

## Reproducing imports

Node uses `node:sqlite`; no ORM or npm dependency. Public fetching uses system `curl`, which keeps inherited proxy and CA settings. It identifies itself as `VacantMantleResearch/1.0 (+https://github.com/fenndev/vacantmantle)`, fetches robots first, observes the greater of five seconds or `Crawl-delay`, caches text with SHA-256 and retrieval time, and stops on HTTP errors, challenge pages, disallowed paths or an uninterpretable robots response. It does not follow redirects to unexamined hosts, retry denials, replay cookies or solve challenges.

```sh
node pipeline/sources/renewals/cli.ts --db pipeline/sources/renewals/cache/renewals.sqlite --penn

node pipeline/sources/renewals/cli.ts \
  --db pipeline/sources/renewals/cache/renewals.sqlite \
  --cce https://www.gutenberg.org/cache/epub/11817/pg11817.txt \
  --volume 'CCE 1958 January-June Part 1, PG11817' \
  --year 1958 --section books-contributions
```

Both commands replace their own source snapshot atomically, so repeat runs do not accumulate duplicates. Stale renewal matches and their provenance are removed on snapshot replacement. The cache, rejected observations and SQLite database are ignored. Every renewal field and every stored score/method has a provenance row with source ID, entry reference, source hash where applicable and retrieval time. Derived coverage rows have a reproducible audit-source hash. No raw text or dates are guessed to fill rejected rows.

For an independently permitted Copyright Office export, provide JSON rows plus a JSON field-name mapping, for example:

```json
{
  "entryRef": "registration_id",
  "title": "title",
  "registrationType": "registration_type",
  "renewalDate": "registration_date",
  "originalDate": "original_date",
  "claimant": "claimant",
  "category": "category"
}
```

```sh
node pipeline/sources/renewals/cli.ts --db pipeline/sources/renewals/cache/renewals.sqlite \
  --export /path/to/permitted-rows.json --fields /path/to/column-map.json \
  --source-url https://publicrecords.copyright.gov/ --source-id cprs-permitted-snapshot
```

The mapping is user-supplied for the actual export, not an asserted official API contract. Accepted rows must explicitly say `Renewal`, carry an entry reference, ISO renewal date and category `periodical`/`contribution`. Other rows stay quarantined. The caller is responsible for the permitted export's actual retrieval date; local file ingestion records its ingest time.

## Matching and limits

`matchRenewal` uses the screen's `DEFAULT_THRESHOLDS` (`match ≥ 0.85`, `candidate ≥ 0.5`, otherwise noise). `matchRenewals` writes scores/methods to `renewal_matches`, then the screen consumes those scores; this stage never writes `screens`.

Normalization handles article/punctuation/ampersand variants and zero-padded issue numbers. Fuzzy comparison needs agreement in distinctive words; “Comics” alone cannot make Action Comics match Exciting Comics. Known issue, publisher or year conflicts reject a match. Copyright claimants are **not** presumed to be publishers. A shared story title cannot override a different explicit periodical container. Renewal years must fall in the issue's +27/+28 window. Unknown original dates and contributions without a known container remain candidates. Penn summaries are capped below the match threshold, so they provide cautious review leads without falsely excluding every later issue from the site.

The index can match a series-year registration or a contribution in a first-appearance issue. It cannot identify legal scope beyond what the record states, substitute renewal research for trademark research, or infer that a character-level conclusion clears images or later versions. Contribution identifiers and grouped registration ranges require review of the preserved raw text. Expanding acquisition and auditing complete annual sections remains follow-up work; the gaps are represented in database inputs rather than hidden by a favourable badge.
