---
name: audit
description: Deep codebase audit. Run only when asked.
context: fork
disable-model-invocation: true
allowed-tools: Bash(git diff --stat)
---

Changed since last commit: !`git diff --stat`

Audit this codebase for bugs, security, data integrity, performance, dead code and token hotspots. Skip findings already listed in `docs/ai/audit-report.md`. Edit nothing. Never read `.env*`, `ACCOUNTS.md` or `server/services/accounts.ts`, and run nothing that touches a database, the live model or production.

Return a prioritized list, most severe first, each item with its severity and `file:line`, at most 40 lines.
