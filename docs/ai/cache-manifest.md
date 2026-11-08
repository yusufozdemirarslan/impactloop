# _cache manifest

Redundant files are moved out of git tracking into the ignored `_cache/` folder at the repo root, keeping their relative path (`src/a/b.ts` → `_cache/src/a/b.ts`). Each original stays in git history. The `repo-cleanup` skill adds to this file; keep earlier entries.

- Pre-move commit: `a2a78bdb2f6a5be5fded4e7462b5acecffb812f1` (branch `chore/token-optimization`, 2026-11-07)
- Restore one file from `_cache/` (Git Bash, repo root): `p="path/to/file"; mkdir -p "$(dirname "$p")" && mv "_cache/$p" "$p" && git add -- "$p"`
- Restore one file from git history instead: `git checkout a2a78bdb2f6a5be5fded4e7462b5acecffb812f1 -- path/to/file`

`_cache/` already held material from before this manifest (case documents, PRD drafts, earlier outputs). None of it was tracked when this file was started, so it has no entries here.

## Moves

| Original path | Category | Evidence |
| --- | --- | --- |
| (none) | | |

## 2026-11-07: nothing moved

Every one of the 733 tracked files was committed in the last 14 days (the first commit is from 2026-10-26), and the safe-move rules never move such files. There were also no backups (`*.bak`, `*.old`, `*.orig`, `*.tmp`, `*~`), tracked logs, temp files or editor/OS junk. The exact duplicates are parity fixtures (by design) and root icon fallbacks in `public/` (never moved). The candidates below are listed for review instead.

## Needs my review

| Path | Why it is a candidate | Why it stayed |
| --- | --- | --- |
| `scripts/db-check.ts` | knip: unused; only `EXECUTION_PLAN.md` (lines 207, 217) names it, as a proof from the SQLite days; no npm script or test runs it | Under 14 days old; `scripts/` is never moved |
| `design-review/gallup-reference.ts` | knip: unused; a manual command named only in `DESIGN.md:7`, a comment in `src/styles/theme.css:7` and decision D54 | Under 14 days old; still documented as a command |
| `docs/api/GW_Azure_AI_Foundry_Student_Sandbox_Access_Guide.docx` (22.5 KB) | Nothing names it | Under 14 days old; may be reference material for the owner |
| `.impeccable/critique/2026-11-05T02-49-07Z__landing-html.md`, `.impeccable/critique/2026-11-06T02-57-34Z__src-components-ask-askwidget-tsx.md` | One-off design critiques whose fixes have been applied; nothing names them | Under 14 days old; written by a design tool |
| `docs/open-issues/open-issues-2026-11-01.md`, `solutions-2026-11-01.md`, `status-2026-11-03.md` (4,500+ lines) | Their own header says all 80 items are done; superseded | Under 14 days old; named from `EXECUTION_PLAN.md` and `design-review/RESULTS.md` |
| `design-review/LANDING-NOTES.md` | Notes from before the landing build; superseded by `LANDING-RESULTS.md`, the only file that names it | Under 14 days old; linked |
| `design-review/ROLLBACK.md`, `ROLLBACK-landing.md`, `ROLLBACK-brand.md` | Their rollback steps point at earlier branches (`deploy/vercel`, October 31 to November 1) | Under 14 days old; named from `EXECUTION_PLAN.md` and `DESIGN.md` |
| 51 of the 63 files in `public/brand/` (about 3.4 MB, with the 2048 and 4096 px PNG masters) | Named nowhere, yet shipped in the static output | `public/` is never moved; `DESIGN.md:176` keeps them on purpose |
| `db/*.db` (6 SQLite files from before PostgreSQL) and `db/pgdata.log` | Leftovers on disk | Not tracked (gitignored), so not part of this procedure; delete by hand if unwanted |

## Moves on 2026-11-08 (audit fixes, branch `audit-fixes`)

- Pre-move commit: `b320d48` (branch `ui-polish-2026-11-07`)
- Restore: `p="scripts/db-check.ts"; mkdir -p "$(dirname "$p")" && mv "_cache/$p" "$p" && git add -- "$p"`, or `git checkout b320d48 -- scripts/db-check.ts`

| Original path | Category | Evidence |
|---|---|---|
| `scripts/db-check.ts` | Unused code | No npm script, test or doc runs it (the 2026-11-07 audit and the 2026-11-08 audit, finding 18); only old proofs in `EXECUTION_PLAN.md` name it. Moved at the owner's request ("fix all") |
| `.impeccable/critique/2026-11-05T02-49-07Z__landing-html.md`, `.impeccable/critique/2026-11-06T02-57-34Z__src-components-ask-askwidget-tsx.md` | Stale doc | One-off design critiques whose fixes were applied; nothing links them (listed under "Needs my review" on 2026-11-07). Moved at the owner's request to tidy the repo |

