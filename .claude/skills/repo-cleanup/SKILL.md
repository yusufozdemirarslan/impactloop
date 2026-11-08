---
name: repo-cleanup
description: Move newly redundant files to _cache/ with the safe-move rules. Run only when asked.
context: fork
disable-model-invocation: true
---

# Repo cleanup

1. Record the check commands' baseline: run each once and note pass or fail, error count and output length in lines.
   - `npm run typecheck`, `npm run lint:content`, `npm run data:verify`, `npm run test:unit`, `npm run build`.
   - Not `npm test` or `npm run verify`: they reset a scratch database and ask the live model. Run them only if the user asks.
2. Follow the procedure below, copied verbatim from the token-optimization prompt, with these repo notes. Where they conflict, the notes win:
   - Do not commit. The "Commit" step below is replaced by step 3.
   - Stage only the paths you moved (`git add -A -- <path> ...`), never a bare `git add -A`: the working tree can hold the owner's untracked work.
   - "typecheck and lint" means `npm run typecheck` and `npm run lint:content`; "every check" means the step 1 list.
   - Never read `.env*`, `ACCOUNTS.md` or `server/services/accounts.ts`, and keep them out of every search.
   - The manifest is a new `_cache/INDEX-YYYY-MM-DD.md`, written with the Write tool: one line per moved file (what it is, where it came from), the pre-move commit and how to restore. `_cache/INDEX.md` holds the November 8, 2026 cleanup (D187), and reading `_cache/` is denied, so never append to it; `docs/ai/cache-manifest.md` was archived.
   - If the deny rule blocks a shell command that names `_cache/`, do the moves from one script that never prints file contents.
3. Report what moved (path, category, evidence), the "Needs my review" list, and the checks before and after. Leave the changes uncommitted.

## Procedure (verbatim)

PHASE 3 — MOVE REDUNDANT FILES TO _cache/
A file qualifies only if it is one of:
1. An exact duplicate that nothing references.
2. A backup or leftover (*.bak, *.old, *.orig, *.tmp, *~, or names with copy/backup/old) whose newer version exists and that nothing references.
3. Unused code: knip flags it AND a repo-wide search (outside _cache/) finds no reference to its path, import path (relative or alias) or file name without extension.
4. A stale doc: an AI session note, summary or plan that's superseded and linked from nowhere.
5. A tracked log, temp file, or editor/OS junk file.

Never move, whatever the evidence:
- Anything committed or changed in the last 14 days.
- README, LICENSE, CHANGELOG, CONTRIBUTING, CLAUDE.md files, .claude/, docs/HANDOFF.md, docs/ai/.
- Root config files, package.json, lockfiles, tsconfig*, .env*, .gitignore, .github/, Dockerfile/compose, CI and deploy config.
- Files loaded by framework convention (Next.js app/ and pages/ routes, layout, page, route, middleware, instrumentation, and other frameworks' equivalents).
- Migrations, schemas and seeds (prisma/, supabase/, drizzle/ and similar).
- public/, static/, assets/, uploads/, storage/, templates/ (may be referenced from the database or at runtime).
- Operational scripts: *.sh, *.ps1, *.bat, *.cmd, and anything in scripts/, bin/, ops/, deploy/, infra/ or backup folders (may run from a server, cron or by hand).
- Test files, and modules referenced only by their own tests.
- graphify-out/.
- Anything uncertain: list it under "Needs my review" instead.

How:
- Move with the file system (not git mv), then `git add -A`, so the original leaves tracking but stays in git history and the copy sits in ignored _cache/.
- Log every move in docs/ai/cache-manifest.md: the pre-move commit hash, the exact command to restore one file, and a table of original path, category, evidence.
- Batches of up to 20 files. After each batch run typecheck and lint; if anything is worse than baseline, move the batch back and list it under "Needs my review". Files whose only references are now inside _cache/ can qualify in a later batch.
- After the last batch run every check; each must match or beat baseline, otherwise restore batches until it does.
- Add "Read(./_cache/**)" to the deny rules.
- If graphify-out/ exists and the graphify CLI is installed, rebuild code-only with `graphify update .` with _cache/ excluded (see `graphify --help`). Never run /graphify; it sends docs and images through the model.
- Commit: "chore(repo): move redundant files to _cache".
