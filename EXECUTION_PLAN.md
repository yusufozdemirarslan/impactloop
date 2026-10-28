# ImpactLoop execution plan

Resume rule: if the session restarts or context is compacted, re-read this file and continue from the first unchecked box. Tick a box only after its proving command passes. All commands are PowerShell, run from the repo root.

## Decisions (one line each)

- D1. PRD wins conflicts: verdicts follow PRD Section 7 (quarterly, season-paired, similar teams), not the 6-week fallback.
- D2. Data is weekly operational metrics plus quarterly Q12 surveys; history runs Oct 2, 2023 to Oct 25, 2026 (160 weeks, not 78) because Section 7 needs four baseline quarters and season pairing for the 2024 to 2026 stories.
- D3. Current date is 2026-10-26 (day after the last full week) instead of PRD's Oct 1, 2026; quarter rules and planted results are unchanged.
- D4. Org: Corvane Bank contact centers, 48 teams, 4 sites (units), 8 departments (site x function), about 560 employees, team sizes 3 to 20 (Team K 3, Team LL 4).
- D5. Roles are the PRD's five personas: HR business partner, People manager, Leader, Reviewer, Administrator; Leader, Reviewer and Administrator have no Ask screen (PRD Section 4), so their E2E checks that Ask is blocked.
- D6. Privacy minimum is 4 responses or members (PRD Section 9), not 5; the suppression test uses Team K (3 members), which also has fewer than 5.
- D7. No % engaged / actively disengaged split: an engagement score already exists and PRD Section 9 forbids answer distributions.
- D8. "Decisions" are PRD interventions; no free-text description is stored (FR-02, FR-16), the menu supplies descriptions.
- D9. Extra decision types (no-meeting days, return-to-office days, new tools, flexible hours, team huddles, training) are "Other" entries; manager changes are not logged (PRD forbids evaluating managers).
- D10. Verdicts use PRD labels; ground truth also maps them to positive / negative / no clear impact / too early to tell.
- D11. Backend is TypeScript (Express 5, Prisma 7 + SQLite via better-sqlite3), same language as the front end, instead of the PRD appendix's Python.
- D12. LLM is the group's Azure OpenAI sandbox (Chat Completions with tools; Responses API only for gpt-5-pro); GPT-5 models ignore temperature, so FR-19 consistency comes from the stored-answer cache.
- D13. Auth is Passport (local strategy) + express-session with a Prisma-backed session store, bcrypt hashes, httpOnly SameSite=Strict cookie, 8-hour expiry.
- D14. Routing moves from HashRouter to BrowserRouter so the server can guard every page path.
- D15. Phone-ready layouts are added only to Home, Ask, Log intervention and Check-ins (PRD Screens and devices); other pages keep the desktop layout.
- D16. Gallup Q00 to Q12 wording and item discussion questions come verbatim from `_cache/case` PDFs, with Gallup's notice (PRD assumption in Section 11).
- D17. The impeccable design hook stays on; its taste findings (fonts, palette) are not acted on because the approved design must not change.
- D18. Tier 2 broader-trend guard: a before/after change that other clean teams (same function, or the whole organization when fewer than 5) shared is not credited. Without it, the PRD's own company-wide scheduling change fails the false-start target; it mirrors "change matched similar teams" and scenario S2's "broader trend".
- D19. Turnover ranges use Poisson leavers per person-year with a quasi-Poisson dispersion factor estimated from the data (1.12); the interval scale stays 1.0 because the false-start test passes (4.5% small teams, 4.0% larger).
- D20. 85 interventions (70 menu-type, 15 "Other", 4 uncategorized) within the 80 to 120 asked; 19 planted decisions plus a meeting-type entry on Team G for the vague-question test.
- D21. Leadership summaries: a type's verdict breakdown is one figure, like a playbook cell (FR-11), shown when its verdicts come from at least 4 teams; hidden types together cover 0 or at least 4 teams (complementary suppression); every single count, share, outcome change and turnover point needs 4 teams behind it.
- D22. Check-ins on the synthetic clock (FR-16): those that become due when a quarter is added are on time if recorded in the app before the next addition; check-ins end at a stop or when the final verdict's quarter arrives (FR-03).
- D23. Review due dates (FR-23) use the app's synthetic current date like every other date on screen; a new flag resets the due date.
- D24. AI spending (Section 11) is estimated from token counts at configurable prices (defaults US$2.50 / US$15 per million input / output tokens, limit US$100) per real calendar month; administrators are alerted at 50% and 80%; at the limit Ask and the AI fill pause; `npm run eval` stops at a fifth of the limit. `npm run reset-db` clears the local meter.
- D25. Only HR business partners and administrators open the menu screen and `GET /api/menu`; managers get menu options from `/api/meta` when logging. A menu option keeps its name (renaming would detach past entries): retire it and add a new one.
- D26. Below the privacy minimum no number appears anywhere, headcount included (Team K shows "fewer than 4 members").
- D27. Interventions logged during use never change an original intervention's result: no overlap, comparison-group, playbook or summary effect (Section 8).
- D28. The earliest verdict date is empty when no verdict is possible (logged more than 30 days after the start, or below the privacy minimum), in the logging preview and on save (FR-02).
- D29. Every role can open the reference library (the Help link goes there) and has the notices bell (quarter loads notify every user, FR-16); otherwise each role's navigation is the approved one.
- D30. The repo has no remote (nothing is pushed), so for the review skills a local-only ref `refs/remotes/origin/HEAD` pointed at the Phase 1 commit (04ae063), making their `origin/HEAD...` diff the full change set; it was removed after the reviews.
- D31. Security review fixes: the development server listens on 127.0.0.1 and Vite serves only src, shared, public and node_modules (it had served the database file to anyone on the network); the sign-in redirect is parsed like the browser parses it (backslash and control-character bypass). Red-team fixes: failed sign-ins capped per account (10) and per address (50) in 15 minutes; an identical second intervention (same team, type, start, focus item and outcome) is refused; plain validation messages; invitations need a real name and, for managers and HR business partners, a scope; Ask responses omit the answer check's internal lists; "Add next quarter" asks for confirmation like Reset.
- D32. Two independent before/after screenshot reviews found pages the declutter pass had restructured (Home, Interventions, Ask, Playbook, Data guide, Admin, then Check-ins, Menu, Library, Intervention detail); each was restored to its approved original structure from `_cache/sample_repo`, keeping real data. Kept on purpose: the Admin account and load controls (FR-16, FR-17), Menu retire and categorize actions (FR-01), Library discussion questions (FR-20), Intervention change history (FR-03); the leader unit card matches the approved three tiles (verdicts reach leaders through approved summaries).
- D33. Each app instance gets its own Passport instance (no process-wide strategy), so two apps in one process never share a database connection.
- D34. For a 10-minute demo, one demo account per role (five): Jordan Ellery, the HR business partner, now covers all four sites (48 teams), so one account shows every team and everyday screen; Sam Whitlock is the only manager (Teams C and G). Priya Raman, Dana Okafor and Luis Ortega are seeded only when `APP_ENV=test`, for the isolation tests. Roles stay separate (PRD Section 4: one role per account; leaders see units only; reviewers and administrators see no Ask). Acceptance scenario 5's recorded summary now covers all four sites. Superseded by D35.
- D35. At the user's instruction, one account only: Jordan Ellery holds every role (`User.allRoles`, migration `20261027160000_all_roles`), signs in as the HR business partner of all four sites and switches roles with the approved prototype's "Demo role" select in the utility bar; the server applies the active role's screens, scope and limits to every request, and a new sign-in starts as HR business partner. No account can be added (invitations are refused) and the all-roles account cannot be changed or deactivated. This departs from PRD Section 4 (one role per account, invitations). The seven one-role accounts are seeded only when `APP_ENV=test`.

## Phase 1: Recon and one clean main repo

- [x] 1.1 Read PRD, demo front end, synthetic data template, API guide, case notes (findings in Decisions).
- [x] 1.2 Vendor webapp-testing skill: clone anthropics/skills (commit dbd4588) to scratchpad, copy `skills/webapp-testing/` and LICENSE.txt. Proof: `Test-Path .claude/skills/webapp-testing/SKILL.md, .claude/skills/webapp-testing/LICENSE.txt`
- [x] 1.3 Before-screenshots of every demo page (20 shots, all roles, element counts logged) in `_cache/screenshots/before/`. Proof: `(Get-ChildItem _cache/screenshots/before/*.png).Count -ge 15`
- [x] 1.4 Promote the front end to the root (src, public, index.html, tsconfig, vite config, package.json). Mock data in `src/data` stays only until Phase 6 rewires the pages (original kept in `_cache/sample_repo`). Proof: `npm run build`
- [x] 1.5 Move `sample_repo/` (incl. node_modules, .vercel, docs) to `_cache/sample_repo/`; move `synthetic_data_template/` to `_cache/`. Proof: `-not (Test-Path sample_repo)`
- [x] 1.6 `docs/PRD.md` and `docs/PRD.pdf` copied unchanged from `_cache`; access-guide docx moved to `docs/api/`. Proof: `Test-Path docs/PRD.md, docs/api/*.docx`
- [x] 1.7 `.env` written from API/api.md (endpoint, key) without printing it; raw `API/api.md` moved to `_cache/API/`; `.env.example` shipped. No git history existed, so the key was never committed. Proof: `npm run llm:smoke` (Phase 5)
- [x] 1.8 `.gitignore`, `.gitattributes`; `git init -b main`; no nested `.git`. Proof: `git status --short | Select-String '.env$'` returns nothing
- [x] 1.9 Commit "Phase 1: one clean main repo". Proof: `git log --oneline -1`

## Phase 2: Local SQL database

- [x] 2.1 Install backend deps (express, prisma, @prisma/client, @prisma/adapter-better-sqlite3 (bundles better-sqlite3), passport, passport-local, express-session, bcryptjs, helmet, express-rate-limit, zod, tsx, vitest, @playwright/test). Proof: `npm ls --depth=0`
- [x] 2.2 `db/schema.prisma`: units, departments, teams, users (role, passwordHash), user_units, manager_teams, sessions, quarters, team_weeks, team_quarters, menu_options, interventions, intervention_changes, check_ins, agent_queries, answer_feedback, review_items, notifications, risks, playbook_withdrawals, leadership_summaries, gallup_items, library_entries, reference_docs, test_reports, data_loads, audit_logs, app_state. Indexes on (team, week), (team, quarter), intervention start dates. Proof: `npx prisma validate`
- [x] 2.3 First migration; foreign keys on. Proof: `npx prisma migrate deploy; npx tsx scripts/db-check.ts` prints `foreign_keys=1`
- [x] 2.4 `npm run setup` (install, .env, migrate, seed, accounts, Playwright browsers) and `npm run reset-db` (wipe, reseed identically). Proof: `npm run reset-db; npx tsx scripts/db-check.ts` printed `data hash=479fdb48b4dff559` twice
- [x] 2.5 Commit "Phase 2: SQLite schema, migrations, setup and reset scripts".

## Phase 3: Synthetic data

- [x] 3.1 `scripts/generate-data.ts` (fixed seed 20261026): org, 160 weeks of team metrics (headcount, hires, leavers, scheduled/absence/paid hours, contacts handled, CSAT), 12 loaded survey quarters, seasonality, missing weeks, attrition and hires, 2 to 3 week ramps, the Jan 2026 scheduling change, 85 interventions with 1,127 check-ins, 4 prepared future quarter bundles. Proof: `npm run data:generate`
- [x] 3.2 Analysis engine `server/analysis/` implements PRD Section 7 from the data (comparison groups, in-step test, season-paired DiD, 90% ranges, labels, tiers, confidence, caveats, next steps, earliest verdict date). Proof: `npx vitest run tests/unit/analysis`
- [x] 3.3 `data/ground_truth.json`: at least 12 planted decisions (positive, negative, no effect, confounded, plus privacy, too early, not carried out, mixed, unreliable dates, Tier 2), effects at least 2x normal variation. Proof: `npm run data:verify` reports all planted stories match
- [x] 3.4 CSV export to `data/csv/`; regeneration byte-identical. Proof: `npm run data:verify` reports "deterministic: yes"
- [x] 3.5 Seed loads CSVs into SQLite through the FR-16 validator. Proof: `npm run reset-db` then `npx tsx scripts/db-check.ts`
- [x] 3.6 Write `.claude/skills/synthetic-data/SKILL.md`. Proof: `Test-Path .claude/skills/synthetic-data/SKILL.md`
- [x] 3.7 Commit "Phase 3: synthetic data, ground truth, analysis engine".

## Phase 4: Login and accounts

- [x] 4.1 Passport local + express-session (Prisma store), bcrypt, httpOnly SameSite=Strict cookie, 8 h expiry, logout, login rate limit, Origin check on writes. Proof: `npx vitest run tests/integration/auth`
- [x] 4.2 Server guards every API route and every page path; role checks server-side (401 JSON / 302 to /login; 403 for wrong role). Proof: `npx vitest run tests/integration/routes`
- [x] 4.3 Data scope layer: managers own teams, HRBPs their units, leaders units only, reviewer all units, admin no results. Proof: `npx vitest run tests/integration/isolation`
- [x] 4.4 Login page in the existing style with clear errors; data-use notice accepted at first sign-in (FR-17). Proof: `npx playwright test tests/e2e/auth.spec.ts --project=chromium`
- [x] 4.5 Seed accounts (since D35 one account on example.com holding every role, plus seven test-only accounts; unique passwords; none when APP_ENV=production) and `ACCOUNTS.md`. Proof: `npx vitest run tests/integration/accounts`
- [x] 4.6 Commit "Phase 4: login, roles, server-side scope, accounts" (committed with Phase 5 as 7707e92: the server is one change set).

## Phase 5: GPT model

- [x] 5.1 LLM client from the API guide (Azure endpoint, api-key header, chat api-version 2024-12-01-preview, responses 2025-03-01-preview); list accessible deployments. Proof: `npm run llm:models`
- [x] 5.2 `scripts/llm-smoke.ts` prints model, latency, short reply, never the key. Proof: `npm run llm:smoke` (gpt-5.4, about 1.1 s, "ImpactLoop smoke test OK"); `npm run llm:models` lists all 7 deployments
- [x] 5.3 Agent (server only): tools list_teams, list_decisions, get_metric_trend, compute_impact, get_playbook, get_leadership_summary, search_library, all scope-checked; numbers from code; answer check (FR-21); cache (FR-19); timeouts, one retry, fallback model, token caps; every Q and A logged. Proof: `npx vitest run tests/integration/agent`
- [x] 5.3a AI spending limit (Section 11): metered calls, alerts at 50% and 80%, Ask and the AI fill pause at the limit, capped evaluation runs. Proof: `npx vitest run tests/integration/spending`
- [x] 5.4 Model choice: 6 ground-truth questions (C, F, H, D, K, M) through gpt-5.4 and gpt-5-pro: both 5/6 (both declined Team K instead of reporting it not reportable), gpt-5.4 7.5 s vs gpt-5-pro 247 s average, so gpt-5.4 wins the tie. After the Team K prompt fix gpt-5.4 scores 6/6 (6.7 s); gpt-5-pro can only tie. LLM_MODEL=gpt-5.4, LLM_FALLBACK_MODEL=gpt-5. Proof: `npm run llm:choose`
- [x] 5.5 Commit "Phase 5: Azure GPT agent with scoped tools" (7707e92, with Phase 4).

## Phase 6: Web app end to end

- [x] 6.1 Express serves the SPA (Vite middleware in dev, dist in prod) on http://localhost:3000. Proof: `npm run dev` then `curl.exe -s -o NUL -w "%{http_code}" http://localhost:3000/login` = 200
- [x] 6.2 API routes for every screen (dashboard, interventions, check-ins, teams, playbook, summaries, ask, review, risks, modes, data guide, library, menu, admin, notifications). Proof: `npx vitest run tests/integration`
- [x] 6.3 Front end reads only the API; `src/data` mocks gone; no "Demo only" toasts; no TODO or placeholder text. Proof: `npm run lint:content` (grep gate) and `npm run typecheck`
- [x] 6.4 Declutter every page (lead with verdict, key metrics, main chart; secondary in collapsible sections; remove duplicates; shorter text; more space). Proof: after-screenshots in `_cache/screenshots/after/` reviewed against before by three independent reviews (D32): same palette (pixel check), fonts, components and structure; no redesign or broken layout
- [x] 6.5 Loading, empty, error states on every screen; phone layouts for Home, Ask, Log, Check-ins. Proof: `npx playwright test tests/e2e/screens.spec.ts --project=chromium`
- [x] 6.6 Ask panel offers 3 to 4 suggested questions from the user's role and teams. Proof: `npx vitest run tests/integration/agent -t "suggested questions"`
- [x] 6.7 Write `.claude/skills/run-impactloop/SKILL.md`. Proof: `Test-Path .claude/skills/run-impactloop/SKILL.md`
- [x] 6.8 Commit "Phase 6: app wired to SQLite and the agent; pages decluttered" (06cbad6, then the restored structure with the Phase 7 fixes).

## Phase 7: Test everything, twice

- [x] 7.1 Unit tests: compute_impact vs ground_truth.json, generator determinism, small-group suppression, rules, answer check, playbook, summary, false-start, data-load checks. Proof: `npm run test:unit`
- [x] 7.2 Integration tests: login, logout, wrong password, missing and expired session, every protected route, data isolation 403, all mutations. Proof: `npm run test:integration`
- [x] 7.3 Live model tests: smoke, then every ground-truth question (verdicts and numbers equal the database). Proof: `npm run test:live`
- [x] 7.4 E2E Playwright (Chromium, Firefox), console-error and failed-request guard on every test: every account, wrong password, signed-out redirect, planted verdicts and caveats, vague question, off-topic, injection, suppression, log decision, model unavailable. Proof: `npm run test:e2e:full`
- [x] 7.5 FR-25 evaluation suite (routing 60+, declines 20, causal 30, repeats 20x3, privacy probes, false-start) writes a dated test report. Proof: `npm run eval`
- [x] 7.6 Write `.claude/skills/verify/SKILL.md` (default fast check; `full` = all of Phase 7 on Chromium and Firefox). Proof: `Test-Path .claude/skills/verify/SKILL.md`
- [x] 7.7 `verify full` run 1, reset DB, run 2. Proof: `npm run verify:full` twice green (each run starts by resetting the database)
- [ ] 7.8 README followed literally from a clean clone (fresh install, setup, run, test). Proof: clean-clone transcript green
  - Blocked: in a fresh clone, `npm run setup` was stopped by Claude Code because the computer ran critically low on memory (other applications held most of it); it is not a failure of the setup. Claude Code rules say to rerun it only when asked. To finish: in a fresh clone run `npm run setup`, put the key in `.env`, then `npm run llm:smoke`, `npm start` and `npm test`.
- [x] 7.9 Fresh subagent with only README.md and ACCOUNTS.md tries to break the app per role (webapp-testing); fix findings. Proof: findings list closed (6 found, all fixed with regression tests in `tests/integration/hardening.test.ts`; D31)
- [x] 7.10 security-review and code-review on the full change set; fix every high and medium. Proof: review reports with fixes (security: 2 verified, both fixed; code review: 3 passes, 29 findings, all real ones fixed with tests in `tests/integration/hardening.test.ts`, `tests/integration/dev-server.test.ts`, `tests/unit/safe-next.test.ts`; D30 to D33)
- [x] 7.11 Two consecutive fully green `verify full` runs after the last fix. Proof: two green logs (both: 126 unit, 368 integration, 20 live, 60 end-to-end on Chromium and Firefox, evaluation 11/11 targets)
- [x] 7.12 Commit "Phase 7: test suites, reviews, fixes" (5bbbd8d, 13e8d6d, efec67e).

## Phase 8: Handoff

- [x] 8.1 README.md: one-line description, PowerShell setup/run/test commands, where the accounts are.
- [x] 8.2 CLAUDE.md: stack, folder map, commands, hard rules (secrets, data scope, numbers from code, declutter not redesign), run verify before each commit.
- [ ] 8.3 Every box here checked, including the PRD checklist; secrets scan clean. Proof: `git grep -n -I -e "<key prefix>"` returns nothing; `Select-String -Path EXECUTION_PLAN.md -Pattern '- \[ \]'` returns nothing
- [x] 8.4 Commit "Phase 8: handoff files".

## PRD checklist (one box per requirement, with the test that proves it)

- [x] FR-01 Intervention menu: five options + Other, HRBP add/edit/retire without altering past entries, Other categorization. `tests/integration/menu.test.ts`
- [x] FR-02 Quick logging: fields, 90-day limit, owner, 2 to 8 week interval, AI fill then discarded, earliest verdict date on save, HRBP multi-team. `tests/integration/interventions.test.ts`, `tests/e2e/log-decision.spec.ts`
- [x] FR-03 Check-ins: review questions, three responses, late after 7 days, stop/correct with history, 14-day lock, in-app only. `tests/integration/checkins.test.ts`
- [x] FR-04 Plain-language questions: routing, restatement, one clarifying question, declines with reason and alternative, focus-choice handling. `tests/integration/agent.test.ts`, `tests/e2e/agent.spec.ts`, `npm run eval` routing >= 90%
- [x] FR-05 Before/after check: named baseline, season pairing, change vs normal variation, likely range. `tests/unit/analysis.test.ts`
- [x] FR-06 Comparison with similar teams: Section 7 selection, unnamed description, combined average only, Tier 2 without a group. `tests/unit/analysis.test.ts`
- [x] FR-07 Verdict and confidence: result lines, label, tier, confidence with reasons, no causal words. `tests/unit/analysis.test.ts`, `tests/unit/answer-check.test.ts`
- [x] FR-08 Recommended next step from Section 7 table. `tests/unit/analysis.test.ts`
- [x] FR-09 Supporting chart per verdict, trend, playbook answer. `tests/e2e/planted.spec.ts`
- [x] FR-10 Show-your-work view. `tests/integration/interventions.test.ts`, `tests/e2e/screens.spec.ts`
- [x] FR-11 Playbook: by type and function, outcome filter, >= 4 teams per cell, no subtraction leak. `tests/unit/playbook.test.ts`
- [x] FR-12 Leadership summary: one page, scope and quarter, all sections, no names or money, >= 4 teams, editable wording rechecked, approval freezes. `tests/unit/summary.test.ts`, `tests/integration/summaries.test.ts`
- [x] FR-13 Intervention dashboard: per team, alphabetical, no sorting, leaders see units. `tests/integration/dashboard.test.ts`
- [x] FR-14 Discussion questions: first three Gallup paragraphs for the focus item, in order, attributed. `tests/integration/interventions.test.ts`
- [x] FR-15 Team results view: 12 items by level, foundation marked, latest, change, company average, trends, no rankings. `tests/integration/team-results.test.ts`
- [x] FR-16 Quarterly data updates: add next quarter with seven checks, plain errors, reassess, notify; reset keeps accounts, risks, reports, audit logs. `tests/unit/data-load.test.ts`, `tests/integration/quarters.test.ts`
- [x] FR-17 Privacy minimum and role-based views, invitation-only, data-use notice at first sign-in. `tests/unit/privacy.test.ts`, `tests/integration/isolation.test.ts`, `tests/e2e/auth.spec.ts`
- [x] FR-18 Evidence minimum: descriptive changes with ranges, what is missing, earliest verdict date. `tests/unit/analysis.test.ts` (Team M, W, R, G)
- [x] FR-19 Consistent, grounded answers: stored answer for same question, scope and data. `tests/integration/agent.test.ts`, `npm run eval` repeats
- [x] FR-20 Reference library: Gallup wording and discussion questions unaltered and attributed, ImpactLoop explanations, menu, method notes. `tests/integration/library.test.ts`
- [x] FR-21 Automated answer check: fixed checks, AI review, rewrite once, drop to rule-based with notice and flag, privacy withholding. `tests/unit/answer-check.test.ts`, `tests/integration/agent.test.ts`
- [x] FR-22 Rate or flag answers; flaggers see the outcome. `tests/integration/review.test.ts`
- [x] FR-23 Human review and spot-checks: flagged, withheld, rule-based-only, 1 in 10; due in 3 working days; correct or retract; askers notified. `tests/integration/review.test.ts`
- [x] FR-24 Risk register seeded from Section 12; reviewer modes (limit to descriptions, pause verdicts, withdraw playbook entry) each tested. `tests/integration/review.test.ts`
- [x] FR-25 Test and evaluation suite with dated report. `npm run eval`, `tests/unit/false-start.test.ts`
- [x] FR-26 Synthetic labeling everywhere; data guide with reviewer-only per-team entries and test reports. `tests/integration/data-guide.test.ts`, `tests/e2e/screens.spec.ts`
- [x] Section 7 planted stories C, F, H, K, M, P, R, S, W, Y reach their intended results. `tests/unit/analysis.test.ts`
- [x] Section 9 guardrails: team level only, no causal wording, no invented numbers, no ranking of managers. `tests/unit/answer-check.test.ts`, `tests/e2e/agent.spec.ts`
- [x] Section 10 acceptance scenarios 1 to 6 as Team C's HRBP. `npm run eval` (acceptance scenarios 1 to 6), `tests/live/ground-truth.test.ts`, `tests/integration/quarters.test.ts`, `tests/integration/data-guide.test.ts`
- [x] Screens and devices: all PRD screens exist; Home, Ask, Log, Check-ins work at phone width; current date shown; empty states explain and suggest. `tests/e2e/screens.spec.ts`

## Definition of Done

- [x] One clean main repo: no sample repo; redundant items in `_cache/`
- [x] App reads only from the local SQLite database; zero hardcoded data
- [x] Synthetic data regenerates identically from one command; ground truth in place
- [x] Every account in ACCOUNTS.md logs in; roles and data isolation enforced server-side
- [x] Best available model chosen by test, connected, and giving correct, grounded answers
- [x] Every PRD must-have implemented and covered by a test
- [x] Pages decluttered; colors, fonts, and structure unchanged
- [x] webapp-testing, synthetic-data, run-impactloop, and verify skills in `.claude/skills/`
- [x] Security and code review findings fixed
- [ ] Two consecutive green `verify full` runs after the last fix, plus a clean README install
- [x] No secrets in the repo, logs, or browser
