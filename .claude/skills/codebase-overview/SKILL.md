---
name: codebase-overview
description: "Map of this codebase: architecture, key folders, entry points, data flow and conventions. Use before exploring code you haven't read this session."
allowed-tools: Bash(git status --short) Bash(git log --oneline -8)
---

# ImpactLoop codebase overview

## Folders (moved from CLAUDE.md)

- `server/analysis/`: PRD Section 7 rules (engine, panel, reports, false-start test). The only place numbers and verdicts come from.
- `server/agent/`: Ask agent (scoped read-only tools, answer check, prompts, LLM client).
- `server/routes/`, `server/services/`, `server/auth.ts`, `server/scope.ts`: API, access control and data scope.
- `server/data/` and `data/`: seeded synthetic data generator, CSVs, prepared quarters, `ground_truth.json`, reference content.
- `shared/`: domain constants and API types used by server and client (`shared/pricing.ts`: the price, D160). `src/`: the React app.
- `landing.html`, `src/landing/` and `server/landing.ts`: the public landing page at `/`, static HTML the server fills in (no script, no API calls, D159); Home is at `/app`.
- `tests/unit`, `tests/integration`, `tests/live`, `tests/e2e`, `tests/parity` (parity records: ARIA snapshots, control inventories and axe results, re-recorded only for the screens an approved change touches, D63); `scripts/` for setup, data, model and verification commands; `design-review/` for the redesign's screenshot and Gallup reference scripts and its before and after results (`BASELINE.md`, `RESULTS.md`).
- `.claude/skills/`: `verify`, `run-impactloop`, `synthetic-data`, `webapp-testing`, `gallup-design-system`, `web-design-guidelines`, `pm-ux-audit`; and, run only when asked, `audit`, `handoff`, `repo-cleanup`. `.claude/rules/`: path-scoped rules. `.claude/hooks/`: Claude Code hooks.

## Live state

!`git status --short`

!`git log --oneline -8`
