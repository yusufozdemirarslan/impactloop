---
name: codebase-overview
description: "Map of this codebase: architecture, key folders, entry points, data flow and conventions. Use before exploring code you haven't read this session."
allowed-tools: Bash(git status --short) Bash(git log --oneline -8)
---

# ImpactLoop codebase overview

## What it does

ImpactLoop tracks team interventions (weekly one-on-ones, coaching, recognition, ...) that managers and HR business partners log, and judges each one against Gallup Q12 survey quarters and weekly outcomes (turnover, absenteeism, productivity, CSAT) with fixed rules (PRD Section 7).
Every number, verdict label (Meaningful improvement, No meaningful change, Mixed result, Decline), tier (1-3) and confidence comes from `server/analysis/`; Loopy, the Ask agent, only routes questions to read-only tools and writes explanations that a code check must pass.
Five roles (`hrbp`, `manager`, `leader`, `reviewer`, `admin`) on one seeded demo account that switches role (D35); all data is synthetic and team-level only.

## Folders (moved from CLAUDE.md)

- `server/analysis/`: PRD Section 7 rules (engine, panel, reports, false-start test). The only place numbers and verdicts come from.
- `server/agent/`: Ask agent (scoped read-only tools, answer check, prompts, LLM client).
- `server/routes/`, `server/services/`, `server/auth.ts`, `server/scope.ts`: API, access control and data scope.
- `server/data/` and `data/`: seeded synthetic data generator, CSVs, prepared quarters, `ground_truth.json`, reference content.
- `shared/`: domain constants and API types used by server and client (`shared/pricing.ts`: the price, D160). `src/`: the React app.
- `landing.html`, `src/landing/` and `server/landing.ts`: the public landing page at `/`, static HTML the server fills in (no script, no API calls, D159); Home is at `/app`.
- `tests/unit`, `tests/integration`, `tests/live`, `tests/e2e`, `tests/parity` (parity records: ARIA snapshots, control inventories and axe results, re-recorded only for the screens an approved change touches, D63); `scripts/` for setup, data, model and verification commands; `design-review/` for the redesign's screenshot and Gallup reference scripts and its before and after results (`BASELINE.md`, `RESULTS.md`).
- `.claude/skills/`: `verify`, `run-impactloop`, `synthetic-data`, `webapp-testing`, `gallup-design-system`, `web-design-guidelines`, `pm-ux-audit`; and, run only when asked, `audit`, `handoff`, `repo-cleanup`. `.claude/rules/`: path-scoped rules. `.claude/hooks/`: Claude Code hooks.

## Entry points

- `server/index.ts`: local server; `npm run dev` (Vite middleware, 127.0.0.1) or `npm start` (`--prod`, serves `dist/`). Calls `createApp()`.
- `server/app.ts` `createApp()`: helmet, `/api/health`, JSON body (64 kb, NUL removed), database sessions, Passport, same-origin JSON guard, the `/api` routers, then the page guard (sign-in, notice, role and scope checked before the app shell is sent).
- `server/vercel.ts`: the Vercel function (the same app in `prod` mode); `scripts/vercel-build.ts` bundles it with `data/` (Build Output API, `maxDuration` 300).
- `src/main.tsx` (`createBrowserRouter`) → `src/App.tsx` → `src/pages/*Page.tsx`; `src/lib/api.ts` is the one fetch wrapper (401 → `/login`, 428 → `/welcome`, 403 listeners, Back/Forward response memory).
- Ask UI: `src/components/ask/AskWidget.tsx` (floating widget, D165) and `AskChat.tsx`; shell in `src/components/layout/`, UI kit in `src/components/ui/`, charts in `src/components/charts/charts.tsx` (the Recharts drawings load on their own from `drawings.tsx`, colors in `paint.ts`, D197).
- Landing: `landing.html` + `src/landing/landing.css`, filled per request by `server/landing.ts` `fillLanding()` (HTML-escaped `{{name}}` values).
- Scripts: `verify.ts` (npm test), `local-db.ts`, `reset-db.ts`, `seed.ts`, `generate-data.ts`, `verify-data.ts`, `lint-content.ts`, `eval.ts`, `llm-smoke.ts`, `e2e-prep.ts`, `screen-changes.ts`, `vercel-build.ts`.

## Data model (`db/schema.prisma`, 30 models)

- App: `AppState` (one row: `currentDate`, `loadedThrough`, `dataRevision`, reviewer modes `pauseVerdicts` / `limitToDescriptions`), `AiSpend` (monthly AI spend), `RateLimit` (AI limit counters), `Session` (express-session rows), `AuditLog` (audit trail and R-11 success-metric events).
- Organization: `Unit`, `Department`, `Team`, `User` (`allRoles` on the demo account), `UserUnit` (HRBP → units), `ManagerTeam` (manager → teams).
- Measures: `Quarter` (calendar, `loaded` flag), `TeamWeek` (weekly outcomes, headcount), `TeamQuarter` (Q12 survey per team and quarter), `DataLoad` (quarter adds and resets).
- Interventions: `MenuOption` (Active or Retired), `Intervention` (`assessed*` fields follow corrections only within `LOCK_DAYS` = 14 of logging), `InterventionChange` (history), `CheckIn` (schedule and answers).
- Ask and governance: `AgentQuery` (one Ask turn: answer JSON, `cacheKey`, `checkStatus`, soft delete `deletedAt`), `AnswerFeedback`, `ReviewItem`, `Notification`, `Risk`, `PlaybookWithdrawal`, `LeadershipSummary` (Draft → Approved, then frozen).
- Reference: `GallupItem` (Q00-Q12), `ReferenceDoc` (JSON: `gallup`, `data_contract`), `LibraryEntry`, `TestReport`.

## Main flows

- Log: `POST /api/interventions` (`server/routes/write.ts`): zod validation, scope per team, duplicate refusal (409), intervention plus check-in schedule in one transaction, `dataRevision` bump; `/interventions/preview` gives the earliest verdict date.
- Check-ins: `POST /api/check-ins/:id` and `/undo` record Done as planned / Partly done / Not done with conditional `updateMany` writes; answers set completion, which gates verdicts.
- Rules: `server/services/data.ts` builds one `Engine` (`server/analysis/engine.ts`) per `dataRevision`; `panel.ts` applies the privacy minimum (4) and reportability, `engine.ts` assesses (baseline vs after quarters, similar teams, tier, confidence), `reports.ts` shapes dashboards, team results, the playbook and summary facts.
- Reports: `server/routes/read.ts` (dashboard, teams, interventions, check-ins, playbook) and `summaries.ts` (leadership summaries, wording check, HTML download) apply reviewer modes (`applyModes`) before replying.
- Ask (Loopy): `POST /api/ask` → `server/agent/agent.ts` `ask()`: scope and modes → stored answer by `cacheKey` (question, scope, role, data revision, prompt version, history) → up to 6 rounds over `tools.ts` (`list_teams`, `list_decisions`, `compute_impact`, `get_metric_trend`, `get_playbook`, `get_leadership_summary`, `search_library`, `final_answer`) → `check.ts` (numbers, teams, direction) → `passed` / `rewritten` / `rule-based-only` / `withheld` → `AgentQuery` row.
- AI plumbing: `llm.ts` (Azure OpenAI Chat Completions), `metered.ts` (monthly spend limit and alerts), `server/ratelimit.ts` (per-account AI limits in the database), `history.ts` (how a stored turn shows now: corrections, retractions, scope).
- Review: flags and answers that fail the check enter `ReviewItem`; reviewers confirm, correct (re-checked) or retract, set reviewer modes, withdraw playbook cells and edit risks (`server/routes/review.ts`).
- Auth: `server/auth.ts` (Passport local, bcrypt, `PrismaSessionStore`, `requireRole` → 401/428/403); `server/routes/auth.ts` (login with rate limits, logout, `/me`, role switch, data-use notice).
- Scope: `server/scope.ts` `scopeFor()` gives team and unit ids per role (leader unit-level only, admin no results); `shared/access.ts` maps roles to screens and home paths.
- Admin: `server/routes/admin.ts` with `server/services/quarters.ts` (add the next prepared quarter from `data/quarters/`, reset to the original data).

## Conventions

- Numbers, labels, tiers and confidence only from `server/analysis/`; the model never computes them (hard rule 3).
- Scope on the server: `requireRole(...)` on every route, `scopedIntervention` / `teamInScope` for ids, a scope check inside every agent tool; no numbers below the privacy minimum (4).
- Races: writes that can collide use a conditional `updateMany` (or `FOR NO KEY UPDATE`) and answer 409 when they lose; every data change bumps `AppState.dataRevision`.
- Dates: business dates are ISO strings on the app's clock (`AppState.currentDate`, `server/services/clock.ts`); helpers in `shared/dates.ts`.
- Colors only as `--il-*` tokens in `src/styles/impactloop.css`, named in `src/styles/theme.css`; follow the `gallup-design-system` skill; parity records change only with an approved change (D62, D63).
- PRD wording exactly; never the causal words in `BANNED_PHRASES` (`shared/domain.ts`), enforced by `npm run lint:content`.
- Decisions are `Dnnn` entries in `EXECUTION_PLAN.md` (latest D187); comments cite them, PRD ids (FR-nn, R-nn, UX-nn) and QA ids (`auth-5`, `api-8`).
- Constants and API shapes shared by server and client live in `shared/` (`domain.ts`, `api.ts`, `types.ts`, `access.ts`).

## Check commands

- `npm run typecheck` (`tsc -b`), `npm run lint:content` (no mock data, placeholders or causal wording), `npm run data:verify` (byte-identical regeneration, planted stories, false-start test), `npm run test:unit` (vitest unit project), `npm run build` (`tsc -b && vite build`).
- `npm test` = `scripts/verify.ts`: starts the local cluster, resets a scratch database, runs the checks above plus integration tests, two live-model questions (Azure OpenAI) and Chromium end-to-end, and parity when screen files differ from main; `npm run verify:full` adds Firefox, every live question, parity and `npm run eval`.

## Live state

!`git status --short`

!`git log --oneline -8`
