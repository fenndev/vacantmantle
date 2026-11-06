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
