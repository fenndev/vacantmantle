# PR-centric agent workflow

```
ROADMAP.md ──► GitHub issue (WP-NN, agent:*) ──► branch ──► PR ──► CI ──► review ──► squash-merge to main
                    ▲                                                     │
                    └────────────── follow-up issues ◄────────────────────┘
```

## Lifecycle of a work package

1. **Plan (Claude).** Work packages live in `docs/ROADMAP.md` and are mirrored as issues with labels `work-package`, `agent:codex`, `agent:grok` or `agent:claude`, and `status:ready` or `status:blocked`. Each issue states its dependencies, files in scope and acceptance criteria.
2. **Pick up.** The human owner prompts Codex or Grok with the issue, e.g.:
   > Implement issue #N in fenndev/vacantmantle. Read AGENTS.md and docs/ROADMAP.md first. Open one PR against `main` titled "WP-NN: …" using the PR template.
3. **Branch.** One branch per work package, from the latest `main`: `wp-NN-short-name` (Codex and Grok may use their own `codex/…` or `grok/…` prefix).
4. **PR.** Fill every section of the template. Draft PRs are fine for early feedback.
5. **CI.** Must be green before review. Fix CI in the same PR.
6. **Review (Claude).** Reviews against `CLAUDE.md`'s checklist, leaves comments, and labels the PR `review:approved` or `review:changes-requested`. The implementer addresses comments with new commits on the same branch (no force-push after review starts).
7. **Merge.** When the merge conditions in `AGENTS.md` → "Merging into `main`" are met, the PR's author (or Claude, after approving a Codex or Grok PR) squash-merges it into `main` and deletes the branch. PRs touching rights statuses, the stack or agent rules wait for the human owner. Then Claude updates `docs/ROADMAP.md` and flips newly unblocked issues to `status:ready`.

## Avoiding conflicts between parallel PRs

- Work packages are cut so they touch disjoint files. The "Files in scope" list is a promise.
- One file per content entity, so two content PRs rarely collide.
- Shared contracts (`src/schemas/`, `src/lib/`, `src/styles/global.css` tokens) change only in their owning work package. If you need something from them, ask in the PR rather than editing.
- Rebase on `main` before requesting review if `main` has moved.

## Handing off between agents

Agents do not share memory. Everything the next agent needs must be in the repo or on GitHub: the issue, the PR description, review comments and `docs/`. Write PR descriptions for a reader with no context.
