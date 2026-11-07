# ImpactLoop audit report

Report only, November 7, 2026, branch `chore/token-optimization`. No code changed. Scope: `server/` (auth, scope, routes, services, agent, analysis), `shared/` and the client's data handling in `src/`. Every finding below was checked by reading the cited lines. Items fixed in the QA pass (D176-D183) and items decided by design (for example per-instance sign-in limits, D154; one shared demo account, D35) are left out.

Format: severity · location · why it matters · suggested fix.

## Critical bugs

No Critical or High bug found. One Medium:

- **Medium** · `server/routes/auth.ts:33-40` · `req.login(user, async (e) => …)`: Passport ignores the callback's promise, and its three awaits (`user.update`, `audit`, `scope`) have no try/catch. A database error after the password check becomes an unhandled rejection. No `unhandledRejection` handler exists (`server/index.ts`), so Node 25 ends the process for every user of `npm run dev` / `npm start`, and the sign-in request never gets a reply.
  Fix: wrap the callback body in try/catch and pass errors to `next(e)`, as `server/auth.ts:120-128` does for the strategy.

## Security

None found. Checked: `requireRole` on every route in `server/routes/*.ts`; scope checks for team, intervention, check-in, answer and summary ids; scope checks in every agent tool (`server/agent/tools.ts:166-284`); Ask cache key includes scope, role and data revision (`server/agent/agent.ts:94-96`); session fixation (Passport 0.7 regenerates on login); CSRF (`server/app.ts:77-92` plus SameSite=Strict); open redirect (`src/lib/safeNext.ts`); HTML escaping in the landing fill and the summary download; no `dangerouslySetInnerHTML` in `src/`.

## Data integrity

- **Medium** · `server/services/quarters.ts:143-160` · `resetData` deletes everything inside one transaction (144-156), then reseeds outside it (`seedMenu`, `seedOriginalData`, `seedExampleSummary`, 157-159). If the reseed fails or the function stops partway (Vercel `maxDuration` 300), the workspace is left with no menu, weeks, surveys or interventions until someone resets again. Requests made during the reseed read a partial dataset (the comment at 139-141 says so).
  Fix: pass the transaction client to the seed functions and reseed inside the same transaction, with a raised `timeout`.
- **Low** · `server/routes/summaries.ts:287,292` and `303,306` · An edit checks `status !== 'Approved'` on an earlier read, then writes with `update({ where: { id } })`. An edit that races an approval rewrites a summary that is already approved, and Approved summaries are supposed to be frozen. Two approvals sent at once both write and both notify leaders.
  Fix: `updateMany({ where: { id, status: 'Draft' } })` and answer 409 when the count is 0, as categorizing (`write.ts:344`) and menu edits (`write.ts:489`) do.
- **Low** · `server/routes/write.ts:237,265-281` · A correction checks `stoppedDate` before its transaction, and the transaction's writes have no `stoppedDate: null` condition. If a stop lands in between, the stopped intervention is corrected and gets a new future check-in schedule, which the stop had just deleted (`write.ts:318`).
  Fix: start the transaction with `updateMany({ where: { id, stoppedDate: null } })` and answer 409 on count 0.

## Performance

- **Medium** · `server/auth.ts:57-91,99-100` with `server/app.ts:143-156` · Every signed-in request reads its session, loads the user with units and teams (`deserializeUser`), and writes the session back: express-session calls `touch` → `updateMany` on every unmodified session. Most routes then call `scopeFor` (`server/scope.ts:17-18`, which loads all units and all teams) and `s.data.state()`. That is five or more sequential Neon round trips before the route's own queries.
  Fix: skip `touch` when `expiresAt` was renewed in the last few minutes, and compute the scope once per request (`res.locals`).
- **Low** · `server/routes/read.ts:121-129` · `/meta`, loaded on every app start, runs nine independent queries one after another. Other handlers have the same pattern.
  Fix: `Promise.all` for the independent reads.
- **Low** · `server/services/data.ts:102-107` · There is no in-flight guard. After a `dataRevision` bump, every concurrent request rebuilds the whole `Engine` from the database (all team weeks, surveys and interventions), and a page load sends several such requests at once.
  Fix: keep the build promise per revision so concurrent callers share one build.
- **Low** · `server/routes/ask.ts:65-76` · `/ask/conversations` parses and re-checks up to 300 stored answers on every call. With one shared demo account (D35), every visitor's turns count toward that cap.
  Fix: cache the list per user, role and `dataRevision`, or lower the cap.
- **Low** · `server/routes/metrics.ts:53` · `/success-metrics` loads every sign-in and metric row of the audit log with no bound, and the log gains a row per tracked page event.
  Fix: aggregate in SQL, or limit to a date window.
- **Low** · `server/routes/read.ts:320` · `/data-guide` reads and parses the 59 KB `data/ground_truth.json` synchronously on every request.
  Fix: read it once at module load; the file ships with the build (`scripts/vercel-build.ts:90`).

## Error handling

- **Low** · `server/routes/ask.ts:176-202` · The AI-fill `try` also wraps `s.audit` and `changeSession`. A database error there gets the reply "The AI could not fill the form" (502) and is never logged.
  Fix: narrow the `try` to the model call and the parse, or `next(e)` for anything that is not an `LlmError`.
- **Low** · `server/routes/review.ts:240-242` · Restoring a playbook withdrawal reads the row, then calls `delete`. When two restores are sent at once, the second `delete` throws P2025 and the user gets a 500.
  Fix: `deleteMany({ where: { id } })`, and answer 404 when the count is 0.

## Dead code and duplication left in place

- **Low** · Exports with no reference anywhere in `server/`, `shared/`, `src/`, `tests/` or `scripts/`: `server/auth.ts:177` `requireUser`, `shared/domain.ts:76` `isOutcome`, `shared/dates.ts:34` `mondayOf`, `src/components/charts/charts.tsx:275` `VERDICT_COLORS`, `server/data/generator.ts:17` `LAST_BASE_WEEK`.
  Fix: delete them.
- **Low** · knip lists 50 more exports as unused outside their own file. Spot-checked ones are used inside it: `WORDING_KEYS`, `directionOf`, `checkInStats`, `unitFollowThrough`, `companyAverage`, `DbRateLimitStore`. Counts by file: `server/data/generator.ts` 6, `shared/calendar.ts` 5, `tests/parity/support.ts` 5, `server/analysis/reports.ts` 3, `src/components/charts/charts.tsx` 2, `shared/dates.ts` 2, `server/services/seed.ts` 2, `server/services/quarters.ts` 2, `server/routes/write.ts` 2, `src/components/ui/primitives.tsx` 2, `tests/parity/records.ts` 2, and 1 each in 17 other files (one is `server/services/accounts.ts:36`, not read). The parity entries are unreliable, because knip could not load `tests/parity/playwright.config.ts`.
  Fix: drop `export` where the use is file-local.
- **Low** · knip lists 14 unused exported types: `shared/domain.ts` 2, `server/data/generator.ts` 2, `server/agent/agent.ts` 2, `shared/impactloop.tokens.ts` 2, and 1 each in `reports.ts`, `write.ts` (re-export of `AuthUser`), `Toast.tsx`, `check.ts`, `shared/types.ts` and `server/data/contract.ts`.
  Fix: same as above.
- **Low** · `scripts/db-check.ts` · A manual tool, already updated for PostgreSQL. Only the old proofs at `EXECUTION_PLAN.md:207-208` name it, and no npm script runs it.
  Fix: add a `db:check` script, or delete it. `design-review/gallup-reference.ts` is a documented manual command (`DESIGN.md:7`); keep it.
- **Info** · knip false positives, to keep: `server/vercel.ts`, `src/landing/landing.css`, `tests/parity/prepare-db.ts`, `scripts/import-sqlite.ts`.
- **Low** · `public/brand/` · 51 of its 63 files (3.4 MB in all, including the 2048 and 4096 px PNG masters) are named nowhere, yet ship in the static output. `DESIGN.md:176` keeps them on purpose.
  Fix: move the masters out of `public/` if the owner agrees.
- **Info** · `public/favicon.ico` and `public/apple-touch-icon.png` duplicate the files in `public/brand/icons/`. They are root fallbacks that browsers request by fixed path; keep them. `docs/api/GW_Azure_AI_Foundry_Student_Sandbox_Access_Guide.docx` (22.5 KB) is named nowhere.

## Unused dependencies (from knip, not removed)

- **Low** · `axe-core` is unlisted but imported at `tests/parity/support.ts:11`. It resolves only as a dependency of `@axe-core/playwright` (4.14.0).
  Fix: add `axe-core` to `devDependencies` at the same version.
- **Info** · `@prisma/client` is flagged unused. That is a false positive: the generated client in `generated/prisma/` imports its runtime. Keep it.
- **Info** · `embedded-postgres` is flagged unused. Nothing imports it, but it installs the `@embedded-postgres/<platform>-<arch>` binaries that `scripts/local-db.ts:32` imports dynamically. Keep it.

## Token hotspots

- `EXECUTION_PLAN.md`: 325 lines but 226 KB (longest line 8,935 characters), with one decision per line. A single grep hit returns kilobytes, and reading the whole file costs about 55k tokens.
  Use: `grep -o '.\{0,200\}D154.\{0,300\}'`, or split the decisions into an index plus files by range.
- `docs/open-issues/solutions-2026-11-01.md` (3,019 lines, 316 KB) and `open-issues-2026-11-01.md` (1,459 lines, 146 KB): every item is done, yet repo-wide greps still hit them.
  Use: archive them, or exclude `docs/open-issues/` from routine searches.
- Large source files to read by line range after a grep: `src/components/ask/AskChat.tsx` 1,421 lines (71 KB), `src/pages/ReviewQueuePage.tsx` 954, `src/components/ask/AskWidget.tsx` 935, `src/pages/DataGuidePage.tsx` 844, `src/pages/LogInterventionPage.tsx` 774, `src/pages/LeadershipSummaryPage.tsx` 766, `server/analysis/engine.ts` 700, `server/routes/summaries.ts` 566, `server/agent/check.ts` 536.
- Data and test files never to read whole: `data/csv/team_weeks.csv` 7,597 lines, `data/ground_truth.json` 1,842 lines (query it with `node -e`), `data/csv/check_ins.csv` 1,128, `tests/e2e/ask-widget.spec.ts` 1,112, `tests/e2e/qa-client-b.spec.ts` 1,008, parity baseline ARIA and inventory files at 762-1,041 lines each, and `package-lock.json` (6,430 lines; use `npm ls`).
- Noisy commands: `npm test` streams every step (`scripts/verify.ts:90`, `stdio: 'inherit'`) and Playwright's list reporter (`playwright.config.ts:20`) over about 361 e2e tests, so a normal run prints several hundred lines. The PreToolUse hook (`.claude/hooks/filter-tests.mjs` → `run-filtered.mjs`) now shortens test output over 100 lines. `npm run build` prints about 45 lines and `npm run data:verify` about 25.
