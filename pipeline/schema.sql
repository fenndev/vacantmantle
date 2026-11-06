-- Vacant Mantle database schema (ADR 0002). SQLite via node:sqlite.
-- Conventions: integer surrogate keys; external ids kept in *_gcd_id / *_qid
-- columns; every imported fact also has a row in `provenance`.
-- Dates are ISO-8601 text (YYYY, YYYY-MM or YYYY-MM-DD) with a precision column.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sources (
  id            TEXT PRIMARY KEY,             -- e.g. 'gcd', 'wikidata', 'ia', 'penn-firstperiod'
  name          TEXT NOT NULL,
  url           TEXT NOT NULL,
  licence       TEXT NOT NULL,                -- SPDX-like id or 'public-record'
  retrieved_at  TEXT                          -- ISO timestamp of the snapshot used
);

CREATE TABLE IF NOT EXISTS publishers (
  id        INTEGER PRIMARY KEY,
  gcd_id    INTEGER UNIQUE,
  name      TEXT NOT NULL,
  country   TEXT                              -- ISO 3166-1 alpha-2
);

CREATE TABLE IF NOT EXISTS series (
  id            INTEGER PRIMARY KEY,
  gcd_id        INTEGER UNIQUE,
  publisher_id  INTEGER REFERENCES publishers(id),
  name          TEXT NOT NULL,
  year_began    INTEGER,
  year_ended    INTEGER,
  country       TEXT,
  language      TEXT
);

CREATE TABLE IF NOT EXISTS issues (
  id              INTEGER PRIMARY KEY,
  gcd_id          INTEGER UNIQUE,
  series_id       INTEGER REFERENCES series(id),
  number          TEXT,
  cover_date      TEXT,                       -- as printed
  on_sale_date    TEXT,                       -- only when a source establishes it
  key_date        TEXT,                       -- GCD sortable date
  year            INTEGER,                    -- publication year used by rules
  date_precision  TEXT CHECK (date_precision IN ('day','month','year','approximate','disputed')),
  country         TEXT,
  kind            TEXT NOT NULL DEFAULT 'periodical'
                  CHECK (kind IN ('periodical','annual','reprint','giveaway','one-shot','other'))
);

CREATE TABLE IF NOT EXISTS stories (
  id          INTEGER PRIMARY KEY,
  gcd_id      INTEGER UNIQUE,
  issue_id    INTEGER NOT NULL REFERENCES issues(id),
  title       TEXT,
  feature     TEXT,
  synopsis    TEXT,                           -- GCD synopsis (CC BY-SA 4.0)
  page_count  REAL
);

CREATE TABLE IF NOT EXISTS creators (
  id            INTEGER PRIMARY KEY,
  gcd_id        INTEGER UNIQUE,
  wikidata_qid  TEXT UNIQUE,
  name          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS story_credits (
  story_id    INTEGER NOT NULL REFERENCES stories(id),
  creator_id  INTEGER NOT NULL REFERENCES creators(id),
  role        TEXT NOT NULL,                  -- script, pencils, inks, ...
  PRIMARY KEY (story_id, creator_id, role)
);

CREATE TABLE IF NOT EXISTS characters (
  id              INTEGER PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE,       -- kebab-case, stable
  name            TEXT NOT NULL,
  gcd_id          INTEGER UNIQUE,
  wikidata_qid    TEXT UNIQUE,
  origin_country  TEXT,
  first_issue_id  INTEGER REFERENCES issues(id),
  fixture         INTEGER NOT NULL DEFAULT 0  -- 1 = synthetic test data, never published
);

CREATE TABLE IF NOT EXISTS character_aliases (
  character_id  INTEGER NOT NULL REFERENCES characters(id),
  alias         TEXT NOT NULL,
  lang          TEXT,
  source_id     TEXT NOT NULL REFERENCES sources(id),
  PRIMARY KEY (character_id, alias)
);

CREATE TABLE IF NOT EXISTS appearances (
  character_id  INTEGER NOT NULL REFERENCES characters(id),
  story_id      INTEGER REFERENCES stories(id),
  issue_id      INTEGER NOT NULL REFERENCES issues(id),
  is_first      INTEGER NOT NULL DEFAULT 0,
  source_id     TEXT NOT NULL REFERENCES sources(id),
  PRIMARY KEY (character_id, issue_id, source_id)
);

-- Every source's claim about a character's first appearance; disagreements feed the screen.
CREATE TABLE IF NOT EXISTS first_appearance_claims (
  character_id  INTEGER NOT NULL REFERENCES characters(id),
  issue_id      INTEGER REFERENCES issues(id),
  year          INTEGER,
  source_id     TEXT NOT NULL REFERENCES sources(id),
  PRIMARY KEY (character_id, source_id)
);

-- It's Complicated inputs (VERIFICATION_STANDARD.md).
CREATE TABLE IF NOT EXISTS character_signals (
  character_id  INTEGER NOT NULL REFERENCES characters(id),
  kind          TEXT NOT NULL CHECK (kind IN (
                  'name-collision','active-revival','later-defining-traits',
                  'non-comic-origin','conflicting-records')),
  detail        TEXT NOT NULL,
  source_id     TEXT NOT NULL REFERENCES sources(id),
  PRIMARY KEY (character_id, kind, detail)
);

CREATE TABLE IF NOT EXISTS renewals (
  id              INTEGER PRIMARY KEY,
  source_id       TEXT NOT NULL REFERENCES sources(id),
  entry_ref       TEXT NOT NULL,              -- volume/page/entry within the source
  renewal_year    INTEGER NOT NULL,
  category        TEXT NOT NULL CHECK (category IN ('periodical','contribution')),
  title           TEXT NOT NULL,
  claimant        TEXT,
  original_date   TEXT,
  raw_text        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS renewal_coverage (
  renewal_year  INTEGER NOT NULL,
  category      TEXT NOT NULL CHECK (category IN ('periodical','contribution')),
  status        TEXT NOT NULL CHECK (status IN ('complete','partial','missing')),
  note          TEXT,
  PRIMARY KEY (renewal_year, category)
);

CREATE TABLE IF NOT EXISTS renewal_matches (
  issue_id    INTEGER NOT NULL REFERENCES issues(id),
  renewal_id  INTEGER NOT NULL REFERENCES renewals(id),
  score       REAL NOT NULL,                  -- 0..1
  method      TEXT NOT NULL,
  PRIMARY KEY (issue_id, renewal_id)
);

-- Penn "First copyright renewals for periodicals" per-serial data (CC0).
-- One row per serial; gcd_series_id comes from Penn's own GCD link when present.
CREATE TABLE IF NOT EXISTS serial_inventory (
  slug                        TEXT PRIMARY KEY,   -- Penn cinfo id, e.g. 'excitingcomics'
  title                       TEXT NOT NULL,
  gcd_series_id               INTEGER,            -- GCD series id (not our internal id)
  first_renewed_issue         TEXT,               -- 'none', an issue date, or NULL if unknown
  first_renewed_contribution  TEXT,               -- 'none', an issue date, or NULL if unknown
  issue_completeness          TEXT,               -- Penn's renewed-issue-completeness value
  source_id                   TEXT NOT NULL REFERENCES sources(id),
  retrieved_at                TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS serial_renewed_issues (
  slug        TEXT NOT NULL REFERENCES serial_inventory(slug),
  issue_date  TEXT NOT NULL,                      -- YYYY or YYYY-MM as printed by Penn
  volume      TEXT NOT NULL DEFAULT '',
  number      TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (slug, issue_date, volume, number)
);

-- Result of matching one of our issues against a serial's renewed-issue list.
CREATE TABLE IF NOT EXISTS serial_issue_matches (
  issue_id  INTEGER NOT NULL REFERENCES issues(id),
  slug      TEXT NOT NULL REFERENCES serial_inventory(slug),
  status    TEXT NOT NULL CHECK (status IN ('renewed','not-renewed','unmatched')),
  method    TEXT NOT NULL,
  PRIMARY KEY (issue_id, slug)
);

CREATE TABLE IF NOT EXISTS ia_items (
  identifier     TEXT PRIMARY KEY,
  title          TEXT,
  date           TEXT,
  licenseurl     TEXT,                        -- uploader assertion only
  metadata_json  TEXT NOT NULL,
  retrieved_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS issue_scans (
  issue_id       INTEGER NOT NULL REFERENCES issues(id),
  ia_identifier  TEXT NOT NULL REFERENCES ia_items(identifier),
  score          REAL NOT NULL,
  accepted       INTEGER NOT NULL,
  reasons_json   TEXT NOT NULL,
  PRIMARY KEY (issue_id, ia_identifier)
);

CREATE TABLE IF NOT EXISTS assets (
  id                    TEXT PRIMARY KEY,
  character_id          INTEGER REFERENCES characters(id),
  issue_id              INTEGER REFERENCES issues(id),
  kind                  TEXT NOT NULL CHECK (kind IN ('cover','panel')),
  path                  TEXT NOT NULL,        -- site-relative output path
  width                 INTEGER NOT NULL,
  height                INTEGER NOT NULL,
  sha256                TEXT NOT NULL,
  source_identifier     TEXT NOT NULL,        -- IA identifier
  source_file           TEXT NOT NULL,
  source_sha256         TEXT NOT NULL,
  transformations_json  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS screens (
  character_id      INTEGER PRIMARY KEY REFERENCES characters(id),
  tier              TEXT NOT NULL CHECK (tier IN (
                      'verified','probably','maybe','complicated','not-public')),
  rule_ids_json     TEXT NOT NULL,
  reasons_json      TEXT NOT NULL,
  inputs_json       TEXT NOT NULL,
  standard_version  TEXT NOT NULL,
  screened_at       TEXT NOT NULL
);

-- 'facts' = assembled automatically from structured data; 'prose' = agent-written
-- in a session batch, validated against the same grounding packet.
CREATE TABLE IF NOT EXISTS descriptions (
  character_id    INTEGER PRIMARY KEY REFERENCES characters(id),
  kind            TEXT NOT NULL CHECK (kind IN ('facts','prose')),
  pitch           TEXT NOT NULL,
  overview        TEXT NOT NULL,
  grounding_hash  TEXT NOT NULL,
  author          TEXT NOT NULL,              -- 'template' | 'agent-session:<model>'
  generated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provenance (
  entity            TEXT NOT NULL,            -- table name
  entity_id         TEXT NOT NULL,
  field             TEXT NOT NULL,
  source_id         TEXT NOT NULL REFERENCES sources(id),
  source_record_id  TEXT,
  retrieved_at      TEXT NOT NULL,
  PRIMARY KEY (entity, entity_id, field, source_id)
);

CREATE INDEX IF NOT EXISTS idx_issues_series ON issues(series_id);
CREATE INDEX IF NOT EXISTS idx_issues_year ON issues(year);
CREATE INDEX IF NOT EXISTS idx_appearances_issue ON appearances(issue_id);
CREATE INDEX IF NOT EXISTS idx_renewals_year ON renewals(renewal_year, category);
CREATE INDEX IF NOT EXISTS idx_screens_tier ON screens(tier);
