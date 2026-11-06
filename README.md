# Vacant Mantle

**Forgotten heroes. New stories.** A research-first archive of public domain superheroes for comic creators, writers, artists and game developers. Intended domain: vacantmantle.com (not yet checked).

> Status: foundation only. See [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Quick start

```sh
nvm use            # Node 22.23.4+ (see .nvmrc)
npm ci
npm run dev        # http://localhost:4321
npm run verify     # format, type checks, tests, production build
npm run test:e2e   # browser smoke tests against the build (run after verify)
```

## Static hosting

`npm run build` writes a self-contained static site to `dist/`. Serve it with any static host. Caddy example:

```caddy
vacantmantle.com {
  root * /srv/vacantmantle/dist
  try_files {path} {path}.html {path}/index.html
  file_server
  handle_errors {
    rewrite * /404.html
    file_server
  }
}
```

Node is only a build dependency; no Node server runs in production.

## Content

Structured records live in `src/content/` (one file per entity, file name = id) and are validated by the schemas in `src/schemas/index.ts`. `npm test` checks that every cross-reference resolves and enforces the evidence rules in [`docs/EVIDENCE_POLICY.md`](docs/EVIDENCE_POLICY.md).

- **Add a character:** create `src/content/characters/<slug>.md`, its debut `publications/*.json`, any `sources/*.json`, and at least one `rights/*.json` assessment per territory.
- **Record evidence:** add a `sources/*.json` record with an honest `evidenceRole`, then cite its id next to the claim it supports.
- **Add a download:** place the file in `public/downloads/` and add an `assets/*.json` record. Historical material needs its own asset-level rights assessment before `downloadEnabled` can be true.

_(Expanded in WP-10.)_

## Adding downloads

Editorial worksheets go under `public/downloads/` with an original-editorial asset record. Historical downloads stay disabled until an asset-level assessment supports them; a character assessment or uploader's Public Domain Mark does not clear a scan.

For Internet Archive originals, use the supported Node version from `.nvmrc`:

```sh
node scripts/fetch-ia-item.mjs 58_20230311 .scans/58_20230311
node scripts/fetch-ia-item.mjs fantastic-01-63 .scans/fantastic-01-63
```

The script accepts only original image, CBZ and PDF entries, checks each metadata MD5 and byte count, retries an integrity mismatch once, and fails without publishing a manifest if verification fails. Requests, including redirects, start at least 500ms apart. Transient 429/500/502/503/504 responses get at most two retries with backoff; other HTTP errors fail immediately. It uses Node's environment-proxy support when HTTP(S)_PROXY is configured, preserving configured CA trust. Verified cached files can be reused on a later run; their hashes are checked again.

`MANIFEST.json` records item metadata, retrieval time and each file's original name, byte count, MD5, SHA-256 and dimensions. JPEG dimensions are measured from the frame header. For other formats dimensions come from metadata when present; otherwise they are explicitly null (PDF/CBZ have no single image size). Originals are not cropped, resized or re-encoded.

The output must be inside a Git-ignored repository folder; `.scans/` is reserved for this work. Never commit scans or move them into `public/`. Preserve the local manifest beside the originals. Commit only the script, source/asset JSON and relevant manifest metadata in those provenance records, not the images or archives. Copy exact verified cover dimensions and file locators into the asset record; describe the uploader's mark as a third-party assertion and keep `downloadEnabled: false`. Image derivatives and page-level research are separate work packages.

## Static content vs. future API

Everything is generated at build time. A future Go `net/http` service with SQLite may serve dynamic features (submissions, editorial admin) under `/api/` on the same origin; see [`docs/decisions/0001-static-astro-svelte.md`](docs/decisions/0001-static-astro-svelte.md). No contact channel or submission system is configured.

## Contributing (humans and agents)

Read [`AGENTS.md`](AGENTS.md) and [`docs/WORKFLOW.md`](docs/WORKFLOW.md). All changes go through pull requests.

## Licenses

- Bangers font: SIL Open Font License 1.1, self-hosted via `@fontsource/bangers` ([licence](https://github.com/google/fonts/blob/main/ofl/bangers/OFL.txt)).
- Comic Neue font: SIL Open Font License 1.1, self-hosted via `@fontsource/comic-neue` ([licence](https://github.com/google/fonts/blob/main/ofl/comicneue/OFL.txt)). Both packages include their full OFL text in `LICENSE`; font CSS bundles local WOFF/WOFF2 files, without third-party font requests.
- Original Vacant Mantle worksheets: CC BY 4.0 (added in WP-06). Historical source material is not covered by that license.
- Site code license: not yet chosen.

Vacant Mantle is not affiliated with any publisher. Nothing here is legal advice.
