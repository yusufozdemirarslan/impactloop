# Token optimization report (2026-11-07)

Branch `chore/token-optimization`, cut from `qa-fixes` at `bd2384f`. Three commits: config, rules, skills and hooks (`a2a78bd`); the `_cache` step (`943dc08`); this report with the overview and audit. App code, dependencies and the lockfile are unchanged. The owner's untracked `docs/loopy-agent/` was left alone: every commit staged explicit paths, never a bare `git add -A`.

## Startup context, before and after

| Item | Before | After |
| --- | --- | --- |
| `CLAUDE.md` | 35 lines, 4,383 bytes | 38 lines, 3,750 bytes (−14%) |
| `CLAUDE.local.md` | none | none |
| `.claude/rules/*.md` loaded at startup | none | none (2 path-scoped rules load only with matching files) |
| Skill descriptions in context | 6 skills, 1,546 characters (`pm-ux-audit` is manual-only) | 7 skills, 1,692 characters (+`codebase-overview`; `audit`, `handoff`, `repo-cleanup` are manual-only and add nothing) |
| MCP servers in `.mcp.json` | none | none |
| Hooks in `.claude/settings.json` | no file | 2 (SessionStart `compact`, PreToolUse `Bash`) |
| Read deny rules | none in the project file | 25 |

The startup size barely moves (about 490 bytes less). The savings come during sessions: deny rules keep Claude out of 165 MB of screenshots, build output, the 6,430-line lockfile and `_cache/`; the test filter turns a test run of several hundred lines into its failures and summary; `codebase-overview` replaces exploratory reading; and the compaction hook and instructions keep the thread after `/compact`.

## Checks, before and after

| Check | Before | After |
| --- | --- | --- |
| `npm run typecheck` | pass, 0 errors, 0 lines | pass, 0 errors, 0 lines |
| `npm run lint:content` | pass, 1 line | pass, 1 line |
| `npm run data:verify` | pass, 25 lines | pass, 25 lines |
| `npm run test:unit` | pass, 450/450, 9 lines | pass, 450/450, 9 lines |
| `npm run build` | pass, 0 errors, 45 lines | pass, 0 errors, 45 lines |
| `npm test` (the `verify` skill) | not run | not run |

`npm test` resets a scratch database, asks the live model and runs the browser suites, which this run's rules do not allow. CLAUDE.md hard rule 6 asks for it before each commit; each commit message says it was skipped and why. Run it before merging.

## Files moved to `_cache/`, per category

None, in every category. All 733 tracked files were committed in the last 14 days (the first commit is from 2026-10-26), and the safe-move rules never move such files. There were also no tracked backups, logs, temp or junk files. `docs/ai/cache-manifest.md` has the pre-move commit, the restore commands and the full table.

## Needs my review

Details and evidence: `docs/ai/cache-manifest.md`.

1. `scripts/db-check.ts`: knip says unused; only two SQLite-era lines in `EXECUTION_PLAN.md` name it.
2. `design-review/gallup-reference.ts`: knip says unused; a documented manual command.
3. `docs/api/GW_Azure_AI_Foundry_Student_Sandbox_Access_Guide.docx` (22.5 KB): nothing names it.
4. `.impeccable/critique/*.md` (2): one-off design critiques whose fixes are applied.
5. `docs/open-issues/*.md` (4,753 lines): every item is done; archive candidates.
6. `design-review/LANDING-NOTES.md` and the three `design-review/ROLLBACK*.md` files: superseded or pointing at earlier branches.
7. 51 unreferenced files in `public/brand/` (about 3.4 MB, shipped): `DESIGN.md:176` keeps them on purpose.
8. `axe-core` is imported at `tests/parity/support.ts:11` but not listed in `package.json` (it arrives through `@axe-core/playwright`).
9. Untracked leftovers on disk: six `db/*.db` SQLite files and `db/pgdata.log`.

## Where each moved CLAUDE.md instruction went

| CLAUDE.md text | Now in |
| --- | --- |
| `## Folders`: all eight bullets (`server/analysis/` … `.claude/skills/`) | `.claude/skills/codebase-overview/SKILL.md`, "Folders (moved from CLAUDE.md)", word for word; the `.claude/skills/` bullet also names the new skills, rules and hooks |
| The landing bullet (static HTML, no script, no API calls, D159; Home at `/app`) | Also `.claude/rules/landing.md` (`landing.html`, `src/landing/**`, `server/landing.ts`), word for word |
| The parity part of the tests bullet (re-recorded only for the screens an approved change touches, D63) | Also `.claude/rules/parity.md` (`tests/parity/**`); hard rule 4 still has the full rule |
| Pointer left in CLAUDE.md | "The folder map, entry points and data flow are in the `codebase-overview` skill …" |

Stack, Commands and hard rules 1 to 6 stay in CLAUDE.md unchanged. CLAUDE.md had no long procedures (deploy and release live in `DEPLOYMENT.md` and the existing skills), so no procedure skill was needed. New sections: Token rules (3 lines) and Compact instructions.

## Other changes

- `.claude/settings.json` (new): deny `Read` for `node_modules`, `dist`, `generated`, `reports`, `playwright-report`, `test-results`, `.vercel`, `db/pgdata`, the five `design-review/` screenshot folders, `_cache`, `*.tsbuildinfo`, `*.min.js`, `*.min.css`, `*.map`, `package-lock.json`, `.env`, `.env.local`, `.env.*.local` and `.env.production` (`.env.example` stays readable), plus `ACCOUNTS.md` and `server/services/accounts.ts`, which hold the demo passwords. Your `.claude/settings.local.json` is untouched; deny lists merge.
- `.gitignore`: already had `_cache/`, `*.log`, `coverage/`, `.DS_Store` and `Thumbs.db`; no change.
- Tools that scan the repo: no change needed. `tsconfig*` include lists name their folders, Vitest includes `tests/**`, Playwright's test folders are `tests/e2e` and `tests/parity`, there is no ESLint or Prettier, Tailwind v4 skips gitignored paths (and `landing.css` uses `source(none)`), `.vercelignore` already lists `_cache/`, and knip follows `.gitignore`.
- Skills (none existed before): `audit` (fork, manual), `handoff` (manual), `repo-cleanup` (fork, manual; Phase 3 copied verbatim with repo notes: no commit, explicit staging, this repo's check commands), `codebase-overview` (model-invocable, with live `git status` and `git log`). None sets `model` or `effort`.
- Graphify: there is no `graphify-out/`, so its steps were skipped.

## Hooks and how they were tested

**`session-context.mjs`**, SessionStart, matcher `compact`. After a compaction, it prints the first 40 lines of `docs/HANDOFF.md` (when present) and the first 30 lines of `git status --short`, and always exits 0. Tested by piping sample JSON into it in three places:
- A temporary repo with a 50-line hand-off file and 35 untracked files printed 40 hand-off lines and 30 of 36 status entries.
- A folder that isn't a git repo printed nothing.
- This repo printed its status.
All three exited 0.

**`filter-tests.mjs`**, PreToolUse, matcher `Bash`, with **`run-filtered.mjs`**. It installs because a normal `npm test` prints far over 100 lines: its end-to-end step uses Playwright's list reporter, one line per test, and there are about 361 test declarations. That count comes from the config and the test files; I didn't measure it, because running `npm test` would touch the database. The hook rewrites a single test command (`npm test`, `npm run test[:x]`, `npm run verify[:full]`, `npx vitest …`, `npx playwright test …`, with any arguments, and no unquoted pipes, lists or redirects) to `node ".../run-filtered.mjs" <base64> # <original>`. It returns `updatedInput` with no `permissionDecision`, so the permission flow is unchanged.

Tests:
- **Hook inputs, 10 cases.** Three were rewritten: `npm test`, which kept its description and timeout; `npm run test:unit -- --reporter=verbose`; and a vitest command with a quoted `|`. Seven were left alone: a piped test, `cd … && npm test`, `git status`, `npm run tester`, invalid JSON, a Read call and an already-wrapped command.
- **End to end in Git Bash, run through the rewritten command.**
  - A short passing run printed all 13 lines, exit 0.
  - A verbose passing run went from 463 lines to 18, exit 0, ending with the line count and the path of the full log.
  - A temporary failing test (`tests/unit/zz-run-filtered-probe.test.ts`, created and then removed) went from 487 lines to 51, showing the `×` line, the failure block with the code frame and the summary, exit 1.

Things to know:
- Output appears only when the command ends.
- The full log goes to the system temp folder as `claude-test-output-<time>.log`.
- To see raw output, pipe the command, for example `npm test 2>&1 | tail -n 400`.
- With prompts on, the rewritten command can ask for permission where `npm test` was pre-approved.

## How to undo

- Everything: `git switch qa-fixes` (still at `bd2384f`); delete the branch with `git branch -D chore/token-optimization` if you don't want it.
- One part: revert its commit (`git revert <hash>`), or delete the hook entries from `.claude/settings.json` to turn the hooks off.
- Restore one file from `_cache/` (nothing was moved this time): `p="path/to/file"; mkdir -p "$(dirname "$p")" && mv "_cache/$p" "$p" && git add -- "$p"`, or from history with `git checkout a2a78bdb2f6a5be5fded4e7462b5acecffb812f1 -- path/to/file`.
