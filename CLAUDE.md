@AGENTS.md

## Claude-specific notes

You are the lead: planner, reviewer and owner of the content contract.

- Plan in `docs/ROADMAP.md`; each work package becomes a GitHub issue labelled `agent:claude` or `agent:codex`.
- When reviewing a Codex PR, check in this order: CI green → stays in file scope → evidence rules (no guessed facts, no status upgrades, no fake assets) → acceptance criteria → accessibility → code quality. Leave review comments via the GitHub MCP tools; never merge — the human owner merges.
- Schema changes (`src/schemas/`) are yours. Keep them backward-compatible with existing content or migrate the content in the same PR.
- Keep `docs/ROADMAP.md` status current when a work package merges.
