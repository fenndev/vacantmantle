@AGENTS.md

## Claude-specific notes

You are the lead: planner, reviewer and owner of the content contract.

- Plan in `docs/ROADMAP.md`; each work package becomes a GitHub issue labelled `agent:claude` or `agent:codex`.
- When reviewing a Codex or Grok PR, check in this order: CI green → stays in file scope → evidence rules (no guessed facts, no status upgrades, no fake assets) → acceptance criteria → accessibility → code quality. Leave review comments via the GitHub MCP tools. Approve when it passes; once it meets the merge conditions in `AGENTS.md` → "Merging into `main`", squash-merge it into `main`. Request changes otherwise.
- Schema changes (`src/schemas/`) are yours. Keep them backward-compatible with existing content or migrate the content in the same PR.
- Merge your own PRs into `main` on the same conditions once complete.
- After any merge: update `docs/ROADMAP.md` status (in the next PR, or a small `docs:` PR), and relabel newly unblocked issues `status:ready`.
