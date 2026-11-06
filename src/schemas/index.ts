/**
 * Vacant Mantle content contract.
 *
 * These schemas are the single source of truth for structured content. They are
 * wired into Astro in `src/content.config.ts` and exercised directly by the
 * integrity tests in `tests/`. Cross-entity references are plain string ids;
 * `tests/content-integrity.test.ts` verifies every reference resolves.
 *
 * Evidence policy (see docs/EVIDENCE_POLICY.md): never fill a field with a
 * plausible guess. Optional fields are optional precisely so that unknown facts
 * can be omitted. Do not add defaults that silently assert a fact.
 */
import { z } from "astro/zod";

/** Lowercase kebab-case identifier; must equal the file name (without extension). */
export const Id = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "ids are lowercase kebab-case");

/** ISO 8601 calendar date (YYYY-MM-DD). */
export const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");

/** A partial historical date: YYYY, YYYY-MM or YYYY-MM-DD. */
export const PartialDate = z
  .string()
  .regex(/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/, "use YYYY, YYYY-MM or YYYY-MM-DD");

/** ISO 3166-1 alpha-2 country / territory code, uppercase (e.g. US, JP). */
export const Territory = z
  .string()
  .regex(/^[A-Z]{2}$/, "use an ISO 3166-1 alpha-2 code");

/** Assessment status. None of these values is a legal guarantee. */
export const RightsStatus = z.enum([
  "research-pending",
  "archive-supported",
  "evidence-reviewed",
  "disputed",
]);
export type RightsStatus = z.infer<typeof RightsStatus>;

export const EditorialState = z.enum([
  // Hidden from production listings.
  "draft",
  // Principal roster entry.
  "published",
  // Shown, but always labelled as an open research case.
  "research-case",
]);
export type EditorialState = z.infer<typeof EditorialState>;

export const Archetype = z.enum([
  "cosmic",
  "street-level",
  "mystery-man",
  "science-hero",
  "supernatural",
  "masked-vigilante",
  "villain",
]);
export type Archetype = z.infer<typeof Archetype>;

/** A claim that cites its support right where it is made. */
export const SourcedClaim = z.object({
  text: z.string().min(1),
  sourceIds: z.array(Id).min(1),
  /** Page/panel locator in the cited source, if actually inspected. */
  pageLocator: z.string().optional(),
});
export type SourcedClaim = z.infer<typeof SourcedClaim>;

export const Alias = z.object({
  name: z.string().min(1),
  /** BCP 47 language tag of this form of the name, e.g. "ja", "ja-Latn". */
  lang: z.string().optional(),
  note: z.string().optional(),
});

/** New Vacant Mantle editorial proposal. Never historical canon. */
export const AdaptationIdea = z.object({
  title: z.string().min(1),
  pitch: z.string().min(1),
});

// ---------------------------------------------------------------------------
// Characters (Markdown: frontmatter below, body = historical overview)
// ---------------------------------------------------------------------------
export const CharacterSchema = z.object({
  name: z.string().min(1),
  /** Civilian / secret identity, if established. */
  civilianName: z.string().optional(),
  aliases: z.array(Alias).default([]),
  originCountry: Territory,
  debutPublicationId: Id.optional(),
  /** Display date for the debut when the publication record has a dispute. */
  debutDisplay: z.string().optional(),
  creators: z.array(SourcedClaim).default([]),
  shortPitch: z.string().min(1).max(240),
  archetypes: z.array(Archetype).min(1),
  abilities: z.array(SourcedClaim).default([]),
  visualTraits: z.array(SourcedClaim).default([]),
  adaptationIdeas: z.array(AdaptationIdea).default([]),
  contentNotes: z.array(z.string()).default([]),
  /** Open questions shown on the page; keep uncertainty visible. */
  openQuestions: z.array(z.string()).default([]),
  relatedIds: z.array(Id).default([]),
  sourceIds: z.array(Id).default([]),
  editorialState: EditorialState,
  featured: z.boolean().default(false),
  /** Date this record was last editorially reviewed. */
  reviewedAt: IsoDate,
});
export type Character = z.infer<typeof CharacterSchema>;

// ---------------------------------------------------------------------------
// Publications
// ---------------------------------------------------------------------------
export const DatePrecision = z.enum([
  "day",
  "month",
  "year",
  "approximate",
  "disputed",
]);

export const PublicationSchema = z.object({
  id: Id,
  title: z.string().min(1),
  issue: z.string().optional(),
  publisher: z.string().min(1),
  /** Medium matters for non-comic precursors (e.g. kamishibai). */
  medium: z.enum(["comic-book", "comic-strip", "kamishibai", "pulp", "other"]),
  /** Cover date as printed. Distinct from the on-sale date. */
  coverDate: PartialDate.optional(),
  /** Only when actually established by a cited source. */
  onSaleDate: PartialDate.optional(),
  datePrecision: DatePrecision,
  /** Year used for decade filters and display when nothing finer is settled. */
  displayYear: z.number().int().min(1800).max(2100),
  originalLanguage: z.string().min(2),
  sourceIds: z.array(Id).min(1),
  bibliographicNotes: z.string().optional(),
});
export type Publication = z.infer<typeof PublicationSchema>;

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------
export const SourceSchema = z.object({
  id: Id,
  /** Short label used in citations, e.g. "S1". */
  label: z.string().min(1),
  title: z.string().min(1),
  organization: z.string().min(1),
  url: z.url(),
  sourceType: z.enum([
    "archive-listing",
    "publisher-page",
    "secondary-reference",
    "fan-wiki",
    "primary-legal-guidance",
    "primary-record",
    "technical-docs",
  ]),
  /**
   * `inspected`: the cited material itself was examined.
   * `metadata-only`: only a listing/record was examined (e.g. an archive index).
   * `discovery-lead`: a pointer for further research, not evidence.
   */
  evidenceRole: z.enum(["inspected", "metadata-only", "discovery-lead"]),
  accessDate: IsoDate,
  supportsClaims: z.array(z.string()).min(1),
  limitations: z.string().min(1),
});
export type Source = z.infer<typeof SourceSchema>;

// ---------------------------------------------------------------------------
// Rights assessments
// ---------------------------------------------------------------------------
export const RightsAssessmentSchema = z.object({
  id: Id,
  subjectType: z.enum(["character", "publication", "asset"]),
  subjectId: Id,
  /** Territory the assessment applies to. Never inferred from origin. */
  territory: Territory,
  status: RightsStatus,
  assessedAt: IsoDate,
  reviewedAt: IsoDate,
  /** What this assessment covers, and what it explicitly does not. */
  scope: z.string().min(1),
  rationale: z.string().min(1),
  evidenceIds: z.array(Id).default([]),
  unresolvedQuestions: z.array(z.string()).default([]),
  /**
   * Practical context about enforcement (e.g. renewed rights whose holder is
   * untraced and that have circulated freely without known enforcement).
   * Shown beside the rationale as context only: it never changes `status` and
   * is not a rights finding. Every statement needs a cited source.
   */
  enforcementContext: z
    .object({
      summary: z.string().min(1),
      evidenceIds: z.array(Id).min(1),
    })
    .optional(),
  /**
   * Must stay `not-researched` unless a documented search exists in
   * `trademarkSearches`. Publishing activity is not trademark evidence.
   */
  trademarkSearchStatus: z.enum(["not-researched", "documented"]),
  trademarkSearches: z
    .array(
      z.object({
        territory: Territory,
        goodsAndServices: z.string(),
        queries: z.array(z.string()).min(1),
        searchedAt: IsoDate,
        recordIds: z.array(z.string()),
        notes: z.string(),
      }),
    )
    .default([]),
});
export type RightsAssessment = z.infer<typeof RightsAssessmentSchema>;

// ---------------------------------------------------------------------------
// Revivals (later publications)
// ---------------------------------------------------------------------------
export const RevivalSchema = z.object({
  id: Id,
  characterId: Id,
  work: z.string().min(1),
  publisher: z.string().min(1),
  year: z.number().int().optional(),
  sourceIds: z.array(Id).min(1),
  /** Only differences actually documented by the cited sources. */
  documentedDifferences: z.string().optional(),
});
export type Revival = z.infer<typeof RevivalSchema>;

// ---------------------------------------------------------------------------
// Assets (scans, cutouts, worksheets)
// ---------------------------------------------------------------------------
export const AssetSchema = z
  .object({
    id: Id,
    characterId: Id,
    assetType: z.enum(["archival-scan", "cutout", "worksheet"]),
    title: z.string().min(1),
    /** Path under /public, starting with "/". */
    localPath: z.string().startsWith("/").optional(),
    externalUrl: z.url().optional(),
    fileType: z.string().min(1),
    creator: z.string().min(1),
    /** True only for new material authored for Vacant Mantle. */
    originalEditorial: z.boolean(),
    sourcePublicationId: Id.optional(),
    pageLocator: z.string().optional(),
    pixelDimensions: z
      .object({ width: z.number().int(), height: z.number().int() })
      .optional(),
    transformations: z.array(z.string()).default([]),
    rightsBasis: z.string().min(1),
    territory: Territory.optional(),
    /** SPDX identifier, only for Vacant Mantle original material. */
    license: z.string().optional(),
    downloadEnabled: z.boolean(),
  })
  .refine((a) => !a.downloadEnabled || a.localPath, {
    message: "downloadable assets need a localPath",
    path: ["localPath"],
  })
  .refine((a) => !a.license || a.originalEditorial, {
    message: "only original Vacant Mantle material may carry our license",
    path: ["license"],
  });
export type Asset = z.infer<typeof AssetSchema>;
