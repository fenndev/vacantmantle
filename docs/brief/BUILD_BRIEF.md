# Vacant Mantle — Build Prompt and Pilot Research

Prepared November 6, 2026. Give this entire document to Claude or Codex. Part 1 is the implementation prompt; Part 2 supplies seed content and research boundaries. This is a build brief, not an assertion that every candidate has been cleared for commercial reuse.

> **Amendment 2, owner direction, 2026-11-06. This supersedes the pilot's scope, the rights-status vocabulary, the "write fresh prose by hand" model and the "no database for build-time content" rule.**
>
> - **Scope:** a comprehensive, mostly automated database. The first wave covers every character whose first appearance is in a US comic published in or before 1963. Archival images stay.
> - **Pipeline:** Grand Comics Database + Wikidata + Internet Archive + copyright renewal records → one SQLite database → thousands of static pages. See `docs/decisions/0002-automated-database-pipeline.md`.
> - **Rights badges:** four circular badges inspired by Steam Deck Verified (Verified Public, Probably Public, Maybe Public, It's Complicated), computed by rules defined in `docs/VERIFICATION_STANDARD.md`. No "automated screen" or "human-reviewed" labels. Badges cover US copyright in the character as first published.
> - **Descriptions:** grounded AI-generated text with no AI disclosure, supplemented by licence-compatible text from elsewhere (CC BY-SA or CC0, credited).
> - **Licensing:** the database is CC BY-SA 4.0 (GCD's licence requires it), with credit to GCD and Wikidata.

> **Amendment 1, owner direction, 2026-11-06. This supersedes the colour and font guidance under "Visual direction".**
>
> - **Colour:** restricted to what a Golden Age four-step CMYK press could print: cyan, magenta and yellow plates at 0, 25, 50 or 100%, plus solid black, on newsprint (64 + 1 colours). The listed hex values are replaced by their nearest printable mixes. `src/lib/palette.ts` defines the allowed set and is the source of truth.
> - **Halftone:** real halftone dot screens (single-plate dots at traditional screen angles) are part of the look for decorative fills and margins. Long and small text stays on flat colour.
> - **Fonts:** accurate comic lettering using open-licensed, self-hosted fonts: Bangers for display, Comic Neue for balloons, captions and labels. Body copy stays a highly readable sans.
> - **The whole site reads like a comic book**, not just the homepage. Every page is composed as comic pages: panel grids with gutters, narration caption boxes, speech balloons for asides, original sound-effect bursts for emphasis, and folio-style page furniture. Research pages keep this vocabulary but give long text clean, flat panels. Accessibility, reading order, no-JS readability and the evidence rules still take priority over effect.

## Part 1 — Implementation prompt

Build **Vacant Mantle**, a polished, functioning website for discovering and adapting public domain superhero characters. Intended domain: vacantmantle.com. Domain ownership and trademark availability have not been checked.

The audience is independent comic creators, writers, artists, game developers, and comic history enthusiasts. The product combines a visually compelling character archive with practical source material, adaptation ideas, and transparent rights research. Scope: superheroes, costumed mystery characters, supervillains, and direct superhero precursors in comics and closely related media worldwide. Avoid expanding into a general mythology or literary-character encyclopedia.

Suggested headline: **Forgotten heroes. New stories.** Primary action: **Explore the roster**. Secondary action: **Start creating**. Explain the project in a short, inviting paragraph. Use ordinary language throughout; make the characters and their creative possibilities the attraction.

### Stack and architecture

Use a lean, content-first stack: **Astro + Svelte + TypeScript + Tailwind CSS**, with **Go and SQLite only when dynamic features require them**. Astro owns page generation and routing; Svelte owns interactive components. Do not use SvelteKit, React, Next.js, or a second application framework.

- **Astro:** statically generate the homepage, roster, character profiles, guides, and toolkit pages. Use Astro layouts and content collections with validated schemas. Check current official documentation and use compatible stable versions at implementation time.
- **Svelte:** use the official `@astrojs/svelte` integration for interactive islands: roster search and filtering, saved characters, and an image viewer if actual images warrant one. Render components to HTML at build time; opt into hydration only for components that need it. Use `client:load` for immediately needed roster controls and `client:visible` for appropriate below-the-fold widgets. Avoid `client:only` for essential content.
- Keep roster controls, result count, and results in **one Svelte island** so they share state directly. Pass a small serializable search index rather than full research dossiers. Preserve filters in URL query parameters and handle browser back/forward. On static hosting, apply query parameters in the browser after hydration; do not pretend the build can prerender every query. The initial HTML must still contain a useful, unfiltered roster with normal character links.
- **Tailwind CSS:** use its current official Astro-compatible build integration. Customize the theme around this project's paper, ink, colors, typography, spacing, borders, and shadows. Use custom CSS for halftones, speech balloons, panel shapes, and other comic effects. Avoid component suites, animation libraries, and runtime styling engines unless a concrete requirement justifies them.
- **Content:** store editorial text in Markdown and structured records in local JSON or TypeScript, validated through Astro content schemas or a small equivalent validation layer. Separate characters, publications, rights assessments, assets, sources, and new adaptation ideas. Keep one authoritative record per entity. Do not add a database to serve content that is already available at build time.
- **Go, when needed:** reserve dynamic APIs such as submissions, editorial administration, and database-backed search for a small Go service using standard `net/http`. Keep API endpoints under `/api/` on the same origin. Do not introduce an additional Node production server. Do not implement speculative API endpoints, authentication, or placeholder backend infrastructure in the static first release.
- **SQLite, when needed:** use it for persistent dynamic records when those features are actually implemented. It is not required for the initial archive. Avoid an ORM, Redis, PostgreSQL, GraphQL, microservices, and hosted backend products without a demonstrated need.
- **Deployment:** output a static `dist/` directory that can be served by Caddy, a static host, or an eventual Go server. Node is a development/build dependency, not a production server requirement for this static configuration. Keep deployment portable; do not require Docker or a platform-specific service. Store large scans and downloads as separate files rather than embedding them in a Go executable.
- **Search:** use simple in-browser filtering for the pilot roster. Only introduce a static search index or server-side search after catalog size or search requirements justify it. Avoid shipping the entire archive's long-form text to power a handful of filters.
- Provide a README covering setup, build, static hosting, adding a character, recording evidence, adding downloads, and the boundary between static content and any future Go API. Include dependency and font licenses where needed.
- Keep core content readable and character links usable without client JavaScript. Saved characters may use localStorage; no account or synchronization is implied. Avoid global client-side navigation and shared state machinery unless the implemented experience needs them.

### Visual direction: an actual comic book aesthetic

Create a distinctive visual identity informed by Golden Age comics, printed comic pages, and modern editorial design. It should feel like opening an exciting, carefully produced comic magazine.

- Warm off-white paper `#F5EBD5`, near-black ink `#171717`, vermilion `#D8342F`, bright yellow `#F4CD38`, and saturated blue `#2455AE`. Check contrast before finalizing combinations.
- Heavy black panel borders, crisp offset shadows, caption boxes, occasional speech balloons, and large expressive display lettering. Use angular or asymmetrical panel compositions for featured content, while keeping reading order clear.
- Put subtle halftone dots and paper effects in backgrounds and decorative margins. Keep long text on clean surfaces. Create effects with lightweight CSS or original SVG patterns.
- Use a licensed comic display font such as Bangers for short headings and a highly readable body font. Self-host fonts and include their licenses when practical. Avoid all-caps body text.
- Build an original **VACANT MANTLE** wordmark with a strong typographic silhouette. Do not imitate a particular publisher's logo or trade dress.
- Character art should dominate featured panels where appropriate. Small editorial labels can look like comic issue captions: origin country, debut year, genre, and research status.
- Buttons should look tactile, with clear focus and restrained press/hover feedback. Keep text upright even if a surrounding decoration tilts.
- Do not use random superhero silhouettes as if they depict actual characters. Missing archival artwork should receive an intentional typographic panel marked “Artwork pending,” not invented historical imagery.
- A spacious reading layout for research pages should share the same paper, ink, caption, and border vocabulary as the energetic homepage.
- On phones, collapse panels into a readable single column with appropriately sized headings and touch targets. Avoid horizontal overflow, tiny captions, flashing effects, and scroll hijacking. Honor reduced motion.

### Routes and core behavior

1. **Home `/`**: masthead, strong illustrated or typographic feature panel, concise introduction, featured characters, working roster search, a “How to pick up a mantle” strip, and links into the practical guides. Feature three pilot heroes; introduce the international research case separately. Display the actual record count, with no invented community or download statistics.
2. **Roster `/characters`**: search by name, alias, and summary; filters for country of origin, debut decade, archetype, and research status. Show result count, clear filters, and a useful empty state. Preserve search/filter state in URL query parameters and across browser back/forward. Distinguish origin country from the territory in which rights were assessed.
3. **Character `/characters/[slug]`**: distinctive introduction, historical overview, original abilities and visual traits, publication references, adaptation opportunities, source links, later-revival notes, rights assessment, and related characters. Anchor navigation should work on mobile. Display country, publication date, assessment territory, evidence status, and review date clearly.
4. **Creator toolkits `/toolkits`**: browse actual available kits. Each kit lists its contents, provenance, file types, and asset-specific reuse terms. Include a real downloadable Markdown adaptation worksheet for each of the three pilot heroes, explicitly labeled as new Vacant Mantle editorial material. Choose and document a permissive license for those original worksheets, such as CC BY 4.0; do not apply it to historical sources. Archive scans and cutouts are separate asset types and must not be invented. A source link must say “View source comic,” not “Download toolkit.”
5. **Trademark Minefield `/guides/trademarks`**: approachable explanation of copyright versus trademark, expressive use versus branding context, why changing a color is not a universal fix, how to inspect relevant records, and why a federal search alone is incomplete. Include official sources. Do not produce an automated legal clearance verdict.
6. **Public domain guide `/guides/public-domain`**: explain work/version/territory distinctions, later additions, underlying works, and international restoration issues. Use concise examples and sources.
7. **About and methodology `/about`**: purpose, scope, evidence policy, correction process, and review dates. Do not invent a contact address or working submission system. If no contact channel is configured, omit the submission control and document configuration in the README.

Optional if time permits: local-only saved characters using localStorage, with a clear saved state and removal. Do not imply accounts or synchronization.

### Evidence and content model

Use these conceptual entities; implement equivalent typed structures as appropriate:

- `Character`: id, slug, name, aliases, originCountry, debutPublicationId, shortPitch, overview, archetypes, abilities, visualTraits, adaptationIdeas, relatedIds, sourceIds, editorialState.
- `Publication`: id, title, issue, publisher, coverDate, onSaleDate if established, datePrecision, originalLanguage, sourceUrl, and bibliographicNotes. Distinguish cover date from actual publication/on-sale date.
- `RightsAssessment`: id, subjectType, subjectId, territory, status, assessedAt, reviewedAt, rationale, evidenceIds, unresolvedQuestions, and scope. Use statuses such as `research-pending`, `archive-supported`, `evidence-reviewed`, and `disputed`. Define them in methodology. None means a guarantee.
- `Source`: id, title, organization/author, url, sourceType, accessDate, supportsClaims, and limitations. Mark discovery leads separately from evidence actually inspected.
- `Revival`: work, publisher, year if established, sourceIds, and description of differences only where documented. Do not infer trademark ownership from publishing activity.
- `Asset`: id, characterId, assetType, localPath or externalUrl, creator, sourcePublicationId, pageLocator, pixelDimensions where known, transformations, rightsBasis, territory, license if applicable, and downloadEnabled.

Never replace missing facts with plausible guesses. Use “Not established” or omit the field. Do not convert an archive's public-domain label into “legally verified.” Do not invent copyright registrations, renewal searches, trademark registrations, lawyer review, or asset resolutions. In particular, `trademarkSearchStatus` is **not researched** for all pilot records unless you actually complete and document a search.

Store source references near the claims they support. A character-level status must not silently clear every appearance, modern redesign, translation, or asset. Modern adaptations do not remove the availability of underlying public domain material, but their new expression requires separate consideration. International coverage needs separate territorial assessments; origin is not clearance.

### Seed material and artwork

Use Part 2 below. Three archive-supported U.S. candidates are the principal pilot roster; Ōgon Bat is a clearly marked international research case. If research cases appear in roster results, label them explicitly and provide a filter. No reusable-art pack for that research case until its source material has been established.

Write fresh summaries from the supplied facts. Do not copy wiki prose, publisher blurbs, or modern guide text. Treat adaptation ideas as newly proposed creative directions, not historical canon. Keep those sections visually separate.

Try to obtain historical art only from documented sources with a recorded rights basis. Respect source access restrictions and attribution requests. Preserve originals separately from edits and record cropping, cleanup, recoloring, and upscaling. Upscaling does not create a genuinely high-resolution source. If access or evidence is insufficient, ship the intentional artwork fallback and record the missing asset in the handoff. Do not silently substitute a modern comic cover. Do not use generated imagery as archival evidence.

### Completion criteria

- Implement the functioning site, not just an outline or screenshots. All routes, search/filter controls, source links, and actual worksheet downloads work. No fake download buttons, newsletter forms, testimonials, counters, or blank feature tabs.
- Run Astro's checks, check the Svelte components, and run a production build with the installed toolchain. Use meaningful tests for combined filtering, query-state restoration, missing records, and asset/download gating; avoid broad boilerplate tests.
- Inspect desktop and mobile layouts, keyboard navigation, visible focus, text contrast, reduced motion, and empty states. Check direct navigation to generated character routes and the not-found page on the chosen static server. Verify the unfiltered roster remains readable with JavaScript disabled and query filters restore correctly after hydration.
- Add page titles, descriptions, sensible social metadata, sitemap, image dimensions, and lazy loading below the fold. Avoid implying affiliation with publishers.
- Deliver implementation files, setup instructions, verification results, and a concise list of unresolved research/assets. If you can edit the repository, do so; if you only have a chat interface, produce a coherent file-by-file implementation and state that execution remains unverified. Do not claim checks you could not run.

Make routine implementation choices autonomously. Start by inspecting the existing repository if one exists, then implement a complete first version. Preserve unrelated work. Prioritize a memorable comic identity, useful character pages, and honest source handling.

## Part 2 — Pilot research packet

### Research boundary

This pass establishes bibliographic starting points, creative contrasts, archive listings, and a documented example of modern reuse. It does **not** include an independent Copyright Office renewal search, a trademark clearance search, comprehensive page-by-page examination of the comics, or clearance of downloadable art. The three U.S. records should begin as **archive-supported**, with evidence review still pending. No one should mark them “cleared worldwide.”

### 1. Stardust the Super Wizard

- **Origin:** United States. **Starting publication:** *Fantastic Comics* #1, December 1939 cover date, Fox. **Creator:** Fletcher Hanks.
- **Historical hook:** An extraordinarily powerful cosmic hero associated with surreal, often brutal punishment. The publisher of Hanks's collected work describes Stardust's severe poetic justice and the work's violent surrealism [S2]. Avoid pretending he has a consistent modern-style ruleset of powers without checking individual stories.
- **Pilot value:** Tests the cosmic/super-science category, unusual tone, historical content notes, and striking archival art.
- **New adaptation idea:** A cosmic protector whose punishments are so disproportionate that humanity must negotiate limits on its own supposed guardian. This is a Vacant Mantle proposal, not an original-story synopsis.
- **Publication source:** Comic Book Plus lists *Fantastic Comics* #1 and its six-page Stardust feature, “The Arrival of Stardust” [S1]. The issue listing is a bibliographic/archive lead; direct retrieval was blocked during this pass.
- **Later-publication note:** Fantagraphics publishes collected Fletcher Hanks material [S2]. Collection packaging, introductions, and editorial content are separate from underlying historical stories; do not copy a modern collection wholesale.
- **Rights record:** U.S., archive-supported; no independent renewal record checked. Trademark research not performed. Page-specific art and ability references remain to be established.

### 2. The Woman in Red — Peggy Allen

- **Origin:** United States. **Starting publication:** *Thrilling Comics* #2, March 1940 cover date, Better/Nedor/Standard publisher family.
- **Historical hook:** A policewoman with a red-costumed crime-fighting identity. Secondary references describe the original incarnation as operating without superpowers [S4]. Inspect the original story before adding detailed claims about her motives, equipment, or relationship with the department.
- **Pilot value:** Tests the street-level mystery-hero category, female-led discovery, and separation of original characterization from later versions. Do not call her unconditionally “the first female superhero”; that superlative depends on definitions and competing examples.
- **New adaptation idea:** A period crime series in which undercover work creates conflicts between personal justice, public duty, and the identity behind the red disguise.
- **Publication source:** Comic Book Plus's *Thrilling Comics* #2 listing gives March 1940 and an eight-page Woman in Red story [S3]. The listing was accessible; the story panels were not independently analyzed during this pass.
- **Version distinction lead:** The DC Database describes a later Earth-ABC version with a ruby granting flight and energy blasts [S5]. This is a secondary research lead, not a verified inventory of first appearances of those elements. Do not merge those powers into the Golden Age profile.
- **Rights record:** U.S., archive-supported; independent renewal evidence pending. Trademark research not performed. Modern-version comparison pending source review.

### 3. The Black Terror — Bob Benton

- **Origin:** United States. **Starting publication:** *Exciting Comics* #9, 1941, Better/Nedor/Standard publisher family. Sources disagree on month: some say January, while the Grand Comics Database lists May. Store **1941** as the uncomplicated display date and retain the disagreement in bibliographic notes [S6, S7]. Do not confuse an on-sale date with a cover date.
- **Historical hook:** Bob Benton is associated with a pharmacist identity and chemical-origin superpowers; story-specific details should be checked against the original issue. His name and skull-themed visual identity make him a useful test of the site's branding and revival notes.
- **Pilot value:** Tests a recognizable Golden Age identity with substantial subsequent publishing activity and the distinction between archival appearance and modern interpretation.
- **New adaptation idea:** A pharmacist confronting the consequences of a strength-enhancing discovery, where helping a neighborhood and weaponizing medicine become increasingly difficult to separate.
- **Publication source:** Comic Book Plus indexes the fifteen-page Black Terror feature in *Exciting Comics* #9 [S6]. A Wikimedia Commons record for its cover says no renewal record was found in the Catalog of Copyright Entries [S8]. That is someone else's recorded search assertion, not an independent search conducted for Vacant Mantle. The listed image is only 400 × 553 pixels; do not label it high resolution.
- **Modern revival:** Dynamite publishes *Black Terror: Dark Years*; its own product page identifies Bob Benton as a pharmacist [S9]. This establishes a modern publication, not the status or scope of any trademark. Do not use its covers as public domain toolkit assets.
- **Rights record:** U.S., archive-supported; published cover-level nonrenewal assertion noted, underlying records not independently checked. Trademark research not performed.

### 4. Ōgon Bat / Golden Bat — international research case

- **Origin:** Japan; early kamishibai, or illustrated paper theater. Common references place the debut around 1930–1931 and associate it with Ichirō Suzuki and Takeo Nagamatsu [S10, S11]. The exact first material and chronology need better primary documentation.
- **Pilot value:** Tests non-Latin names, transliteration/aliases, non-comic source media, uncertain dating, and territory-specific assessments.
- **New adaptation idea:** A theatrical, supernatural protector explored through the framing devices and episodic suspense of street performance. This is a new creative proposal.
- **Research concern:** Available secondary pages describe an early public domain version, but that claim does not identify and clear every early card, later manga, film, or animation asset. This pass does not establish a reusable source work. Do not present 1930 versus 1931 as a harmless difference: an exact publication year can change a U.S. term assessment.
- **Primary legal context:** Japan's National Diet Library explains its copyright-duration framework [S12]. The U.S. Copyright Office explains restoration of certain foreign copyrights under the URAA [S13]. Neither source specifically clears Ōgon Bat.
- **Rights record:** Japan: research-pending. United States: research-pending. No asset downloads enabled; no trademark findings. Place in an “International research desk” module with visible questions, not the archive-supported showcase.

### Sources and follow-up queue

Dates reflect this research pass, November 6, 2026. An indexed archive result supports bibliographic claims but does not mean its comic panels were inspected.

- **S1 — Comic Book Plus, Fantastic Comics #1:** https://comicbookplus.com/?dlid=30182 — indexed archive metadata; direct fetch blocked. Debut publication and story listing.
- **S2 — Fantagraphics, Turn Loose Our Death Rays and Kill Them All!:** https://www.fantagraphics.com/products/turn-loose-our-death-rays-and-kill-them-all-the-complete-works-of-fletcher-hanks-softcover — publisher description; Hanks attribution, tone, modern collection.
- **S3 — Comic Book Plus, Thrilling Comics #2:** https://comicbookplus.com/?dlid=85325 — archive listing accessed; issue date and feature length.
- **S4 — Woman in Red, secondary overview:** https://en.wikipedia.org/wiki/Woman_in_Red_(comics) — biography/debut lead; original panels still require review. Do not copy prose.
- **S5 — DC Database, Peggy Allen (Earth-ABC):** https://dc.fandom.com/wiki/Peggy_Allen_(Earth-ABC) — secondary modern-version lead only.
- **S6 — Comic Book Plus, Exciting Comics #9:** https://comicbookplus.com/?dlid=15058 — indexed archive metadata; direct fetch blocked.
- **S7 — Grand Comics Database, Black Terror in Exciting Comics:** https://www.comics.org/character/20420/series/167/issues/ — bibliographic reference listing May 1941 for issue #9; reconcile against indicia and publication records.
- **S8 — Wikimedia Commons, Exciting Comics #9 cover:** https://commons.wikimedia.org/wiki/File:Exciting_Comics_9.jpg — file record accessed; cover-level nonrenewal assertion and image dimensions, not conclusive character clearance.
- **S9 — Dynamite, Black Terror: Dark Years:** https://dynamite.com/black-terror-dark-years/ — publisher product listing; modern revival evidence.
- **S10 — Wikimedia Commons, Ōgon Bat category:** https://commons.wikimedia.org/wiki/Category:%C5%8Cgon_Bat — date/origin/creator discovery lead, not specific asset clearance.
- **S11 — Eidolon Station, Ōgon Bat:** https://eidolonstation.com/eidolon_posts/ogon-bat/ — secondary chronology and version lead; lists a 1931 debut, illustrating the date conflict.
- **S12 — National Diet Library, copyright information:** https://www.ndl.go.jp/en/copy/copyright — primary institutional guidance about Japan's terms; not a character determination.
- **S13 — U.S. Copyright Office, Circular 38B:** https://www.copyright.gov/circs/circ38b.pdf — foreign copyright restoration; primary legal guidance.
- **S14 — U.S. Copyright Office, Circular 22:** https://www.copyright.gov/circs/circ22.pdf — primary research methodology; inspect works, notices, catalogs, and records rather than relying on age alone.
- **S15 — U.S. Copyright Office, Circular 14:** https://www.copyright.gov/circs/circ14.pdf — protection for new derivative authorship does not extend to underlying public domain material.
- **S16 — USPTO, comprehensive clearance searching:** https://www.uspto.gov/trademarks/search/comprehensive-clearance-search-similar-trademarks — federal and other records, including common-law use; primary guidance.
- **S17 — Astro islands architecture:** https://docs.astro.build/en/concepts/islands/ — official reference for static rendering and selectively hydrated interactive components.
- **S18 — Astro Svelte integration:** https://docs.astro.build/en/guides/integrations-guide/svelte/ — official integration for Svelte components.
- **S19 — Tailwind CSS:** https://tailwindcss.com/docs/installation/framework-guides/astro — official Astro installation reference; check current compatible instructions when building.
- **S20 — Astro content collections:** https://docs.astro.build/en/guides/content-collections/ — official reference for structured editorial content and validation.
- **S21 — Go HTTP package:** https://pkg.go.dev/net/http — official standard-library reference for any later API or static-file server.

Before upgrading an assessment, obtain the actual source comic or original artifact, identify its relevant notices and contributions, record the search scope and results for copyright/renewal evidence, and attach page-level citations for reusable traits. Record trademark searches independently with territory, goods/services, queries, dates, and record identifiers. Keep uncertainties visible instead of replacing them with a blanket “safe to use” badge.
