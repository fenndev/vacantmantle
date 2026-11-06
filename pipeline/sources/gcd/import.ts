import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { publicationDates, publicationInterval } from "./dates.ts";

type Row = Record<string, SQLInputValue>;
const TABLES = [
  "stddata_country",
  "stddata_language",
  "gcd_publisher",
  "gcd_series",
  "gcd_issue",
  "gcd_story",
  "gcd_character",
  "gcd_character_name_detail",
  "gcd_story_character",
  "gcd_creator",
  "gcd_creator_name_detail",
  "gcd_story_credit",
  "gcd_credit_type",
];
export interface ImportCounts {
  publishers: number;
  series: number;
  issues: number;
  stories: number;
  creators: number;
  credits: number;
  characters: number;
  appearances: number;
  conflicts: number;
}
export function characterSlug(name: string, id: number): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || `gcd-character-${id}`
  );
}
const idOf = (row: Row) => Number(row.id);
const nonempty = (value: SQLInputValue | undefined) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** Import only structured GCD identities, never guess identities from free text. */
export function importGcd(
  source: DatabaseSync,
  db: DatabaseSync,
  opts: {
    retrievedAt: string;
    snapshot?: {
      method: string;
      sha256: string;
      bytes: number;
      releaseTag: string | null;
      dumpDate: string | null;
      url: string | null;
    };
  },
): ImportCounts {
  if (!Number.isFinite(Date.parse(opts.retrievedAt)))
    throw new Error("A retrieval timestamp is required");
  for (const table of TABLES) {
    if (
      !source
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
        .get(table)
    )
      throw new Error(`Unsupported GCD snapshot: missing ${table}`);
  }
  const columns: Record<string, string[]> = {
    stddata_country: ["id", "code"],
    stddata_language: ["id", "code"],
    gcd_publisher: ["id", "name", "country_id", "deleted"],
    gcd_series: [
      "id",
      "name",
      "publisher_id",
      "country_id",
      "language_id",
      "year_began",
      "year_ended",
      "is_comics_publication",
      "deleted",
    ],
    gcd_issue: [
      "id",
      "series_id",
      "number",
      "publication_date",
      "on_sale_date",
      "key_date",
      "deleted",
    ],
    gcd_story: [
      "id",
      "issue_id",
      "title",
      "feature",
      "synopsis",
      "page_count",
      "deleted",
    ],
    gcd_character: ["id", "name", "year_first_published", "deleted"],
    gcd_character_name_detail: ["id", "character_id", "name", "deleted"],
    gcd_story_character: ["id", "character_id", "story_id", "deleted"],
    gcd_creator: ["id", "gcd_official_name", "deleted"],
    gcd_creator_name_detail: ["id", "creator_id", "deleted"],
    gcd_story_credit: [
      "id",
      "story_id",
      "creator_id",
      "credit_type_id",
      "uncertain",
      "deleted",
    ],
    gcd_credit_type: ["id", "name"],
  };
  for (const table of TABLES) {
    const present = new Set(
      (
        source.prepare(`PRAGMA table_info(${table})`).all() as {
          name: string;
        }[]
      ).map((c) => c.name),
    );
    for (const column of columns[table]!)
      if (!present.has(column))
        throw new Error(`Unsupported GCD snapshot: missing ${table}.${column}`);
  }
  const old = db
    .prepare("SELECT retrieved_at FROM sources WHERE id='gcd'")
    .get() as { retrieved_at: string } | undefined;
  if (old && old.retrieved_at !== opts.retrievedAt)
    throw new Error(
      "Use a fresh pipeline database for a different GCD snapshot; do not keep stale facts",
    );
  const creditKeys = new Set<string>();
  const counts: ImportCounts = {
    publishers: 0,
    series: 0,
    issues: 0,
    stories: 0,
    creators: 0,
    credits: 0,
    characters: 0,
    appearances: 0,
    conflicts: 0,
  };
  const provenance = db.prepare(
    `INSERT INTO provenance(entity,entity_id,field,source_id,source_record_id,retrieved_at) VALUES(?,?,?,'gcd',?,?) ON CONFLICT(entity,entity_id,field,source_id) DO UPDATE SET source_record_id=excluded.source_record_id,retrieved_at=excluded.retrieved_at`,
  );
  const refs = new Map<string, string>();
  const previous = db.prepare(
    "SELECT source_record_id FROM provenance WHERE entity=? AND entity_id=? AND field=? AND source_id='gcd'",
  );
  function cite(
    entity: string,
    id: string | number,
    fields: string[],
    ref: string,
  ) {
    for (const field of fields) {
      const key = JSON.stringify([entity, String(id), field]);
      const oldRef =
        refs.get(key) ??
        (
          previous.get(entity, String(id), field) as
            { source_record_id: string } | undefined
        )?.source_record_id ??
        "";
      const combined = [
        ...new Set([...oldRef.split(";"), ...ref.split(";")].filter(Boolean)),
      ]
        .sort()
        .join(";");
      refs.set(key, combined);
      provenance.run(entity, String(id), field, combined, opts.retrievedAt);
    }
  }
  const statements = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  function upsert(table: string, fields: Row, ref: string): number {
    const cols = Object.keys(fields);
    const key = `${table}:${cols.join(",")}`;
    let stmt = statements.get(key);
    if (!stmt) {
      stmt = db.prepare(
        `INSERT INTO ${table}(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")}) ON CONFLICT(gcd_id) DO UPDATE SET ${cols
          .filter((c) => c !== "gcd_id")
          .map((c) => `${c}=excluded.${c}`)
          .join(",")} RETURNING id`,
      );
      statements.set(key, stmt);
    }
    const result = stmt.get(...Object.values(fields)) as { id: number };
    cite(table, result.id, cols, ref);
    return result.id;
  }
  const issueMap = new Map<number, number>();
  const storyMap = new Map<number, number>();
  const publisherMap = new Map<number, number>();
  const seriesMap = new Map<number, number>();
  const creatorMap = new Map<number, number>();
  const countries = new Map(
    (source.prepare("SELECT id,code FROM stddata_country").all() as Row[]).map(
      (r) => [idOf(r), String(r.code).toUpperCase()],
    ),
  );
  const languages = new Map(
    (source.prepare("SELECT id,code FROM stddata_language").all() as Row[]).map(
      (r) => [idOf(r), String(r.code)],
    ),
  );
  const publishers = source.prepare(
    "SELECT * FROM gcd_publisher WHERE id=? AND deleted=0",
  );
  const seriesRows = source.prepare(
    "SELECT * FROM gcd_series WHERE id=? AND deleted=0",
  );
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO sources(id,name,url,licence,retrieved_at) VALUES('gcd','Grand Comics Database','https://www.comics.org/','CC-BY-SA-4.0',?) ON CONFLICT(id) DO UPDATE SET retrieved_at=excluded.retrieved_at`,
    ).run(opts.retrievedAt);
    cite(
      "sources",
      "gcd",
      ["name", "url", "licence", "retrieved_at"],
      "GCD bulk data distribution terms",
    );
    if (opts.snapshot) {
      if (
        !/^[0-9a-f]{64}$/.test(opts.snapshot.sha256) ||
        !Number.isSafeInteger(opts.snapshot.bytes) ||
        opts.snapshot.bytes < 1
      )
        throw new Error("Invalid GCD snapshot audit");
      for (const field of Object.keys(opts.snapshot))
        cite(
          "sources",
          "gcd",
          ["snapshot_" + field],
          JSON.stringify(opts.snapshot),
        );
    }
    // TEMP tables are connection-local; the downloaded database stays read-only.
    source.exec(
      "CREATE TEMP TABLE IF NOT EXISTS vm_gcd_issues(id INTEGER PRIMARY KEY); DELETE FROM vm_gcd_issues; CREATE TEMP TABLE IF NOT EXISTS vm_gcd_stories(id INTEGER PRIMARY KEY); DELETE FROM vm_gcd_stories; CREATE TEMP TABLE IF NOT EXISTS vm_gcd_characters(id INTEGER PRIMARY KEY); DELETE FROM vm_gcd_characters;",
    );
    const scopeIssue = source.prepare(
      "INSERT INTO temp.vm_gcd_issues VALUES(?)",
    );
    const scopeStory = source.prepare(
      "INSERT INTO temp.vm_gcd_stories VALUES(?)",
    );
    const issueRows = source.prepare(
      `SELECT i.* FROM gcd_issue i JOIN gcd_series s ON s.id=i.series_id JOIN stddata_country c ON c.id=s.country_id WHERE i.deleted=0 AND s.deleted=0 AND s.is_comics_publication=1 AND lower(c.code)='us' ORDER BY i.id`,
    );
    for (const issue of issueRows.iterate() as Iterable<Row>) {
      const date = publicationDates(issue);
      if (date.year === null || date.year > 1963) continue;
      const seriesId = Number(issue.series_id);
      let localSeries = seriesMap.get(seriesId);
      if (localSeries === undefined) {
        const s = seriesRows.get(seriesId) as Row | undefined;
        if (!s) throw new Error(`Missing active series ${seriesId}`);
        const publisherId = Number(s.publisher_id);
        let localPublisher = publisherMap.get(publisherId);
        if (localPublisher === undefined) {
          const p = publishers.get(publisherId) as Row | undefined;
          if (!p) throw new Error(`Missing active publisher ${publisherId}`);
          localPublisher = upsert(
            "publishers",
            {
              gcd_id: publisherId,
              name: p.name!,
              country: countries.get(Number(p.country_id)) ?? null,
            },
            `gcd_publisher:${publisherId};stddata_country:${p.country_id}`,
          );
          publisherMap.set(publisherId, localPublisher);
          counts.publishers++;
        }
        localSeries = upsert(
          "series",
          {
            gcd_id: seriesId,
            publisher_id: localPublisher,
            name: s.name!,
            year_began: s.year_began ?? null,
            year_ended: s.year_ended ?? null,
            country: countries.get(Number(s.country_id)) ?? null,
            language: languages.get(Number(s.language_id)) ?? null,
          },
          `gcd_series:${seriesId};stddata_country:${s.country_id};stddata_language:${s.language_id}`,
        );
        seriesMap.set(seriesId, localSeries);
        counts.series++;
      }
      const local = upsert(
        "issues",
        {
          gcd_id: idOf(issue),
          series_id: localSeries,
          number: nonempty(issue.number),
          cover_date: date.coverDate,
          on_sale_date: date.onSaleDate,
          key_date: date.keyDate,
          year: date.year,
          date_precision: date.precision,
          country: "US",
          kind: "other",
        },
        `gcd_issue:${issue.id};gcd_series:${seriesId}`,
      );
      issueMap.set(idOf(issue), local);
      scopeIssue.run(issue.id!);
      counts.issues++;
    }
    for (const story of source
      .prepare(
        "SELECT st.* FROM gcd_story st JOIN temp.vm_gcd_issues scope ON scope.id=st.issue_id WHERE st.deleted=0 ORDER BY st.id",
      )
      .iterate() as Iterable<Row>) {
      const local = upsert(
        "stories",
        {
          gcd_id: idOf(story),
          issue_id: issueMap.get(Number(story.issue_id))!,
          title: nonempty(story.title),
          feature: nonempty(story.feature),
          synopsis: nonempty(story.synopsis),
          page_count: story.page_count ?? null,
        },
        `gcd_story:${story.id}`,
      );
      storyMap.set(idOf(story), local);
      scopeStory.run(story.id!);
      counts.stories++;
    }
    for (const credit of source
      .prepare(
        `SELECT cr.*, cn.creator_id AS canonical_creator, co.gcd_official_name, ct.name AS role FROM gcd_story_credit cr JOIN temp.vm_gcd_stories scope ON scope.id=cr.story_id JOIN gcd_creator_name_detail cn ON cn.id=cr.creator_id JOIN gcd_creator co ON co.id=cn.creator_id JOIN gcd_credit_type ct ON ct.id=cr.credit_type_id WHERE cr.deleted=0 AND cn.deleted=0 AND co.deleted=0 ORDER BY cr.id`,
      )
      .iterate() as Iterable<Row>) {
      const canonical = Number(credit.canonical_creator);
      let creator = creatorMap.get(canonical);
      if (creator === undefined) {
        creator = upsert(
          "creators",
          { gcd_id: canonical, name: credit.gcd_official_name! },
          `gcd_creator:${canonical}`,
        );
        creatorMap.set(canonical, creator);
        counts.creators++;
      }
      const story = storyMap.get(Number(credit.story_id))!;
      const role =
        String(credit.role) +
        (Number(credit.uncertain) === 1 ? " (uncertain)" : "");
      const rowId = JSON.stringify([story, creator, role]);
      db.prepare(
        "INSERT OR IGNORE INTO story_credits(story_id,creator_id,role) VALUES(?,?,?)",
      ).run(story, creator, role);
      if (!creditKeys.has(rowId)) {
        creditKeys.add(rowId);
        counts.credits++;
      }
      cite(
        "story_credits",
        rowId,
        ["story_id", "creator_id", "role"],
        `gcd_story_credit:${credit.id};gcd_creator_name_detail:${credit.creator_id};gcd_credit_type:${credit.credit_type_id}`,
      );
    }
    source.exec(
      `INSERT INTO temp.vm_gcd_characters SELECT DISTINCT n.character_id FROM gcd_story_character a JOIN temp.vm_gcd_stories scope ON scope.id=a.story_id JOIN gcd_character_name_detail n ON n.id=a.character_id JOIN gcd_character c ON c.id=n.character_id WHERE a.deleted=0 AND n.deleted=0 AND c.deleted=0`,
    );
    type Appearance = {
      ref: string;
      issue: number;
      story: number;
      country: string | null;
      date: ReturnType<typeof publicationDates>;
      interval: [string, string] | null;
    };
    const appearances = new Map<number, Appearance[]>();
    for (const a of source
      .prepare(
        `SELECT a.id AS appearance_id,a.story_id,n.character_id, i.*,co.code AS issue_country FROM gcd_story_character a JOIN gcd_character_name_detail n ON n.id=a.character_id JOIN temp.vm_gcd_characters scope ON scope.id=n.character_id JOIN gcd_story st ON st.id=a.story_id JOIN gcd_issue i ON i.id=st.issue_id JOIN gcd_series s ON s.id=i.series_id LEFT JOIN stddata_country co ON co.id=s.country_id WHERE a.deleted=0 AND n.deleted=0 AND st.deleted=0 AND i.deleted=0 AND s.deleted=0 ORDER BY a.id`,
      )
      .iterate() as Iterable<Row>) {
      const id = Number(a.character_id);
      const date = publicationDates(a);
      const list = appearances.get(id) ?? [];
      list.push({
        ref: `gcd_story_character:${a.appearance_id};gcd_issue:${a.id}`,
        issue: idOf(a),
        story: Number(a.story_id),
        country: nonempty(a.issue_country)?.toUpperCase() ?? null,
        date,
        interval: publicationInterval(date),
      });
      appearances.set(id, list);
    }
    // Use the whole character table for collision allocation, not import order.
    const slugOwners = new Map<string, number>();
    const slugs = new Map<number, string>();
    for (const c of source
      .prepare("SELECT id,name FROM gcd_character WHERE deleted=0 ORDER BY id")
      .iterate() as Iterable<Row>) {
      const base = characterSlug(String(c.name), idOf(c));
      slugs.set(idOf(c), slugOwners.has(base) ? `${base}-gcd-${c.id}` : base);
      slugOwners.set(base, idOf(c));
    }
    const aliasQuery = source.prepare(
      "SELECT * FROM gcd_character_name_detail WHERE character_id=? AND deleted=0 ORDER BY id",
    );
    for (const c of source
      .prepare(
        "SELECT c.* FROM gcd_character c JOIN temp.vm_gcd_characters scope ON scope.id=c.id ORDER BY c.id",
      )
      .iterate() as Iterable<Row>) {
      const all = appearances.get(idOf(c)) ?? [];
      const dated = all.filter((a) => a.interval !== null);
      if (!dated.length) continue;
      const earliestEnd = dated.reduce(
        (v, a) => (a.interval![1] < v ? a.interval![1] : v),
        dated[0]!.interval![1],
      );
      const earliest = dated.filter((a) => a.interval![0] <= earliestEnd);
      const candidates = [
        ...new Map(earliest.map((a) => [a.issue, a])).values(),
      ].sort((a, b) => a.issue - b.issue);
      // An established earlier foreign issue is outside this US-debut wave.
      if (candidates.every((a) => a.country !== "US")) continue;
      const chosen = candidates.find((a) => issueMap.has(a.issue));
      if (!chosen) continue;
      const unknown = all.filter((a) => a.interval === null);
      const declared =
        c.year_first_published === null ? null : Number(c.year_first_published);
      const conflict =
        candidates.length > 1 ||
        unknown.length > 0 ||
        (declared !== null && declared !== chosen.date.year) ||
        chosen.date.precision === "disputed";
      const local = upsert(
        "characters",
        {
          gcd_id: idOf(c),
          slug: slugs.get(idOf(c))!,
          name: c.name!,
          first_issue_id: issueMap.get(chosen.issue)!,
        },
        `gcd_character:${c.id};${candidates.map((a) => a.ref).join(";")}`,
      );
      counts.characters++;
      for (const alias of aliasQuery.all(c.id!) as Row[]) {
        const name = nonempty(alias.name);
        if (!name) continue;
        db.prepare(
          "INSERT OR IGNORE INTO character_aliases(character_id,alias,source_id) VALUES(?,?,'gcd')",
        ).run(local, name);
        cite(
          "character_aliases",
          JSON.stringify([local, name]),
          ["character_id", "alias", "source_id"],
          `gcd_character_name_detail:${alias.id}`,
        );
      }
      const issueAppearances = new Map<number, Appearance[]>();
      for (const a of all) {
        if (!issueMap.has(a.issue)) continue;
        const rows = issueAppearances.get(a.issue) ?? [];
        rows.push(a);
        issueAppearances.set(a.issue, rows);
      }
      for (const [gcdIssue, rows] of issueAppearances) {
        const issue = issueMap.get(gcdIssue)!;
        const isFirst = !conflict && chosen.issue === gcdIssue ? 1 : 0;
        const story =
          rows.length === 1 ? (storyMap.get(rows[0]!.story) ?? null) : null;
        db.prepare(
          "INSERT INTO appearances(character_id,story_id,issue_id,is_first,source_id) VALUES(?,?,?,?,'gcd') ON CONFLICT(character_id,issue_id,source_id) DO UPDATE SET story_id=excluded.story_id,is_first=excluded.is_first",
        ).run(local, story, issue, isFirst);
        counts.appearances++;
        cite(
          "appearances",
          JSON.stringify([local, issue, "gcd"]),
          ["character_id", "story_id", "issue_id", "is_first", "source_id"],
          rows.map((a) => a.ref).join(";"),
        );
      }
      db.prepare(
        "INSERT INTO first_appearance_claims(character_id,issue_id,year,source_id) VALUES(?,?,?,'gcd') ON CONFLICT(character_id,source_id) DO UPDATE SET issue_id=excluded.issue_id,year=excluded.year",
      ).run(local, issueMap.get(chosen.issue)!, chosen.date.year);
      cite(
        "first_appearance_claims",
        JSON.stringify([local, "gcd"]),
        ["character_id", "issue_id", "year", "source_id"],
        candidates.map((a) => a.ref).join(";"),
      );
      if (conflict) {
        const detail = JSON.stringify({
          reason:
            "GCD first appearance is not uniquely established; selected issue is a representative, not a resolved claim",
          characterGcdId: idOf(c),
          declaredYear: declared,
          candidates: candidates.map((a) => ({
            issueGcdId: a.issue,
            year: a.date.year,
            keyDate: a.date.keyDate,
            country: a.country,
            sourceRecord: a.ref,
          })),
          undatedCandidates: unknown.map((a) => ({
            issueGcdId: a.issue,
            sourceRecord: a.ref,
          })),
        });
        db.prepare(
          "INSERT OR IGNORE INTO character_signals(character_id,kind,detail,source_id) VALUES(?,'conflicting-records',?,'gcd')",
        ).run(local, detail);
        cite(
          "character_signals",
          JSON.stringify([local, "conflicting-records", detail]),
          ["character_id", "kind", "detail", "source_id"],
          `gcd_character:${c.id};${all.map((a) => a.ref).join(";")}`,
        );
        counts.conflicts++;
      }
    }
    db.exec("COMMIT");
    return counts;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
