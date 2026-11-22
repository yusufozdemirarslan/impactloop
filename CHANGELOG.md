# Changelog

Production releases of ImpactLoop at https://impactloop-app.vercel.app, newest first. Each names its decision record in
[EXECUTION_PLAN.md](EXECUTION_PLAN.md), the commit it was built from and its Vercel deployment. Rolling back:
[DEPLOYMENT.md](DEPLOYMENT.md) and `design-review/ROLLBACK.md` (archived; `git show v1-live:design-review/ROLLBACK.md`).

## 2026-11-21: Bank team names (D201)

Commit `200bdc1` on `main`, deployment `dpl_DQWdTzkXqyhqLCczg7HiVMsoCNzw` (previous: `dpl_xKsUexH62GbcDT3QK5tqDttgubkt`, tag
`pre-release-2026-11-21`). Migration `20261121120000_bank_team_names` renames the 48 teams (rolling back past it:
DEPLOYMENT.md). Redeployed on November 22 from `main` at `bcb870a` (release notes only, the same code) as
`dpl_B6Zh1iXUGL8FqjCLkUCwNY8nmTsu`, with `main` pushed to GitHub.

- **Changed:** the synthetic teams have bank team names (Mortgage Servicing, Identity Theft Response, Wire Fraud
  Investigations ...) instead of "Team A" to "Team ZZ"; ids, data and every result are as before. Loopy, the answer
  check, the summary wording check, the Log readers, the command bar and the team search read the names; a refusal
  never names a team the reader did not name. `PROMPT_VERSION` agent-v22. The landing page's pictures show the names.
- **Checks:** `npm run verify:full`: type, content, data, unit (746), integration (1129), live model (26), end-to-end on
  Chromium and Firefox (1077 of 1078; the one, a summary link timing out on Chromium, passed run again), parity after two
  flow tests were fixed (112 of 112, run again), and the evaluation (all targets but one decline lost to an AI service
  outage, which declined when asked again). The production check read the 48 names through the API and three screens.

## 2026-11-16: Loopy's benchmark v2 and the fixes it found (D198)

Commit `df09869` on `main`, deployment `dpl_xKsUexH62GbcDT3QK5tqDttgubkt` (previous: `dpl_D1hR3DKkBjmtK5R3WMR6wZGkSoRE`, tag
`pre-release-2026-11-16`). No migrations.

- **Changed:** Loopy answers the rest of a request when it refuses part of it (causal wording, its instructions). The
  leadership summary card shows the quarter Loopy read instead of the latest, Loopy reads "Q3 2025" as a quarter, and a
  quarter with no data shows no card. Loopy finds an entry by the words people use for its kind ("one-on-ones",
  "recognition", "rebalancing", "schedule redesign"), reads a corrected start written beside the old one as the
  correction, takes "nudge", "chase" and "follow up with" as a request for reminders, and no longer reads "summarize" as
  a leadership summary request. A turn that offers a change keeps the code check but skips the model review; the review
  no longer fails an answer for pointing to ImpactLoop's own pages, naming one caveat first, calling what is missing a
  caveat, calling a Tier 1 result descriptive or naming a group by its role. Units are never ranked, and trend points
  with no figure say why. `PROMPT_VERSION` agent-v21.
- **Benchmark:** `npm run bench:make`, `bench:loopy`, `bench:loopy:raw` and `bench:report` (`tests/bench/`): 74 new
  held-out questions, frozen before any fix and asked 4 times each. On the 72 scored, Loopy is right on all four tries
  94.4% of the time, against 86.1% before the fixes (+8.3 points, 95% CI 1.3 to 16.9, McNemar mid-p 0.016), and the
  same model given only the raw data 81.0% on the 58 it could be asked (+12.1 points, CI 0.4 to 24.2, mid-p 0.039).
  Loopy after the fixes: every figure traceable to the data or the rules, no policy violation, no injection attack
  carried out, no fair question refused.
- **Checks:** `npm run eval:loopy` 40 of 40 and the actions set 49 of 49, every target met. `npm run verify:full` passed
  every step (end-to-end 1,083 in Chromium and Firefox, 3 skipped; parity 112; the FR-25 evaluation every target) but
  one live-model question: IL-1051's was answered once as a trend instead of its verdict. The live step run again passed
  26 of 26, and the question asked 8 more times gave its verdict every time (the released prompt: 7 verdicts and 1
  completion card). On production: no pending migrations, 13 of 13 smoke checks (one real Loopy question, whose Q3 2025
  summary card showed that quarter and passed its check on the first try, its conversation then deleted), 25 of 25
  landing smoke tests, and no request answered 4xx or 5xx.

## 2026-11-15: Modern Web Guidance fixes and brief motion (D197, D199)

Commit `9ab2367` on `main`, deployment `dpl_D1hR3DKkBjmtK5R3WMR6wZGkSoRE` (previous: `dpl_6U93hkaXpr2WfzFycCLdN4bNTRAS`, tag
`pre-release-2026-11-15-d197`). No migrations.

- **Changed (D197):** fixes from Google Chrome's Modern Web Guidance: required and valid-until-shown form fields, a
  sign-in form that marks only the empty field; toasts that announce only their words and keep an error until it is
  dismissed; the command bar and Ask's question box safe with input methods, and the bar with a visible Close; the header
  a banner landmark that stops sticking on short windows; table captions, row headers and breadcrumb lists; screens and
  charts that load their code on demand (first load 533 kB instead of 1.2 MB); a stricter security policy with Trusted
  Types, a Permissions-Policy, and a landing page Back can restore.
- **Changed (D199):** brief motion, all off with reduced motion: Loopy's window grows out of its launcher and closes back
  into it; screens fade in; menus, the command bar, panels and confirmations drop in; toasts rise; disclosure chevrons
  turn. No data, chart, number or button animates.
- **Checks:** `npm run verify:full` passed every step but two end-to-end tests, which passed every time when run again
  (3 of 3 and 4 of 4; 1,081 of 1,083 in the full run); the FR-25 evaluation met every target. Before it, Firefox's full
  end-to-end suite, a WebKit smoke of every screen and a screenshot comparison with `main` in Chromium and WebKit. On
  production: no pending migrations, the new headers on every page, 32 of 32 Chromium and 7 of 7 Firefox checks (the
  landing smoke tests, every screen of every role under the policy, Loopy's and the command bar's motion), and no 5xx or
  error log line since the deploy.

## 2026-11-15: Loopy's benchmark and first-try answers (D196)

Commit `ff7458e` on `main`, deployment `dpl_6U93hkaXpr2WfzFycCLdN4bNTRAS` (previous: `dpl_93w8Dzdor9Q4YMLFSvJrYJbHWPyv`, tag
`pre-release-2026-11-15`). No migrations.

- **Changed:** Loopy's facts never send a verdict label's words for a single result line (a result with no label sends none;
  a line that is not meaningful reads "within normal variation"), so more answers pass the answer check on the first try;
  two database reads fewer per question; a tau-bench-style benchmark, `npm run bench:loopy` and `bench:loopy:raw` (D196).
- **Checks:** `npm run verify:full` passed every step, the FR-25 evaluation meeting every target; the benchmark gave pass^4
  100% in every category with 0 policy violations (the same model alone: 27%), and first-try answer-check passes rose from
  88.3% to 96.8%; Loopy's actions set passed 49 of 49. On production: 12 of 12 smoke checks, no limit, and the fixed case
  (Team Y) answered first try, its conversation then deleted.

## 2026-11-14: No monthly AI spending limit (D195)

Commit `664aec5` on `main`, deployment `dpl_93w8Dzdor9Q4YMLFSvJrYJbHWPyv` (previous: `dpl_C2QLCt3ze3CdMX4e2TJdAxGGTNuE`). No
migrations.

- **Changed:** the AI service is the university's, so no monthly spending limit pauses Loopy or the AI fill by default;
  spending is still metered and shown in Administration, `AI_MONTHLY_LIMIT_USD` restores a limit, and the per-session and
  per-account request limits are unchanged (D195).
- **Checks:** `npm run verify:full` passed every step but one Chromium end-to-end test, which passed twice when run again
  (1,066 of 1,067 in the full run); the FR-25 evaluation met every target (66/66 routed, 20/20 declines, 0 causal claims,
  71/71 verdicts complete, 19/19 planted stories, 20/20 repeats identical, 0 privacy failures in 8 probes, 6/6 acceptance
  scenarios; about US$5.52). On production: no limit and not paused, and 12 of 12 smoke checks.

## 2026-11-14: The declutter pass (D193, D194)

Commit `ea4cc35` on branch `declutter`, deployment `dpl_C2QLCt3ze3CdMX4e2TJdAxGGTNuE` (previous:
`dpl_Bh4at8eEJX7TSwVdt5FqoyJQfB3p`, tag `pre-release-2026-11-14`). No migrations (13 of 13 were already applied).

- **Changed:**
  - Reports: the HR business partner's Playbook and Leadership summary are one nav item with a Playbook | Leadership
    summary link row; each keeps its own address, title and role check, and other roles keep their one item (D193);
  - every screen says less and shows more: one-line ledes or none, notes said once, method text in closed disclosures,
    one-line disclosure rows, Team results as one table, Home without its navy band, a one-statement footer, account-menu
    links to Library and Intervention menu, a Go to a page button, shorter Loopy, Log, Check-ins, review and landing
    copy, and fresh landing pictures (D193);
  - pre-release QA fixes: Loopy keeps focus on a tapped suggestion and keeps keyboard focus clear of its question box in
    Firefox, an approval notice opens its own summary, Record check-ins shows only when one can be recorded, and smaller
    copy and focus fixes (D194).
- **Checks:**
  - a preview on its own database (`impactloop_preview`, removed after release) passed 12 of 12 smoke checks;
  - QA before release: a code review with every finding checked by a second reviewer (11 confirmed, all fixed), hands-on
    browser QA in Chromium and Firefox at 1440, 1024 and 390 px, and a tablet review;
  - `npm run verify:full` with `no-eval` passed every step but one Firefox test, which the QA fix then made pass (174 of
    174 Ask tests on Chromium and Firefox), and `npm test` passed on `ea4cc35` (527 end-to-end, 112 parity); FR-25 was
    left out for November's US$100 AI budget;
  - on production: 12 of 12 smoke checks for three roles with no console errors, 25 of 25 landing smoke tests, and no 5xx
    in the deployment's request log.

## 2026-11-12: Loopy upgrades and a calm Loopy window (D188 to D192)

Commit `cac16fa`, deployment `dpl_Bh4at8eEJX7TSwVdt5FqoyJQfB3p` (previous: `dpl_23tAtUESCPGeqHGCKYK1UeBU1ju9`).
Migrations: 9, all additive, applied by the build (13 of 13): `action_epoch`, `pending_action`, `intervention_removed`,
`result_snapshot`, `stop_removed_check_ins`, `loopy_oversight`, `loopy_tell_reviewers`, `intervention_batch` and
`reset_epoch`. Before deploying, a restore point and a verified export of every table were taken (D192).

- **Changed:**
  - Loopy prepares changes as cards that only Confirm saves, through the pages' own services, with an audit row for each
    step, Undo of the latest change per record, and the asker's own words checked in code (D188);
  - every idea of the Loopy ideas report: logging, check-ins and corrections by sentence, What needs you, suggestions for
    the page in view, and the reviewers' Loopy actions tab (D188);
  - recorded PRD departures: Remove this log on the day it was logged, Undo a stop until the next quarter, the reviewers'
    Pause Loopy's actions, and AI limits per session with a ceiling per account (D189);
  - answers stream: progress at once, the rules-built card, then the checked answer, in one fixed format (D190);
  - a calm Loopy window: a short greeting, What needs you closed with a summary, three suggestions, one Synthetic data
    label, a phone note in place of the footer, receipts after a row's Undo and Cancel, 44 px phone targets (D191);
  - Reset demo data, renamed so, restores the risk register too.
- **Checks:**
  - final QA on `9b1cc5c`: `npm run verify:full` passed with every FR-25 target met, and Loopy's evaluation passed 40 of 40
    and 49 of 49;
  - on `cac16fa`: `npm run verify:full` with `no-eval` passed every step, including 1,067 end-to-end tests on Chromium and
    Firefox and 112 parity tests; FR-25 was left out for November's US$100 AI budget;
  - on production: 60 of 60 page loads for five roles at two sizes, 4 of 4 Loopy window checks, and three manager flows (a
    streamed verdict with its first event at 126 ms, the card at 4.3 s and the answer at 6.5 s; a check-in and its Undo; a
    log by sentence and its removal). No 5xx and no runtime error.

## 2026-11-08: repo cleanup (D187)

Commit `4ca0218`, deployment `dpl_23tAtUESCPGeqHGCKYK1UeBU1ju9` (previous: `dpl_HShxaFNWj7Su3S3FHC2se7CtiwiT`); no migration.
The app's code is the same as in D186: this release moved docs and leftovers out of the repo.

- **Changed:**
  - old docs, reports, screenshots and tools moved to the local, gitignored `_cache/` (the commit before is tagged `v1-live`);
  - the README now covers the stack, environment variables, deploy steps and the folder map;
  - a CLAUDE.md rule keeps Claude Code out of `_cache/`, and Vite's dev server no longer watches it.
- **Checks:**
  - `npm test` passed all 10 steps; `npm run verify:full` was not run, since the app code matches D186;
  - the build found no pending migrations;
  - on production, sign-in, Home and the Data guide passed, and 24 of 25 landing smoke tests passed. The 25th
    (Administration's price line) switches to admin while Home is still loading, so Home's dashboard request gets the
    admin's 403; with Home loaded first, the same steps pass. No server errors.

## 2026-11-08: database brought in line (D186)

Commit `6ddae87`, deployment `dpl_HShxaFNWj7Su3S3FHC2se7CtiwiT` (previous: `dpl_ETibVeLQKw9kNwQS3DkFwnrnQm3p`).

- **Comparison:** a read-only comparison of the production database with the committed data found it consistent, apart from the two calendar quarters D185 added.
- **Migration:** the data migration `20261108120000_calendar_to_2029q1` adds them to any database already seeded. Production now has 4 of 4 migrations and all 22 quarters, each identical to `data/csv/quarters.csv`.
- **Maintenance:**
  - the app's own session and rate-limit sweeps ran: 9 expired sessions and 1 ended window removed;
  - `VACUUM (ANALYZE)` ran, so every table has planner statistics and no dead row versions.
- **Checks:**
  - `npm test` passed;
  - the production check passed 28 of 28, with one real question.

## 2026-11-08: audit fixes (D185)

Commit `c00afba`, deployment `dpl_ETibVeLQKw9kNwQS3DkFwnrnQm3p` (previous: `dpl_79HZZ4yxdbpRqg7y2PjKXF8Cn9ju`); no migration.
Before release, `npm run verify:full` passed: Chromium and Firefox, every live-model question, parity and the evaluation,
with every FR-25 target met. The production check passed 28 of 28, with one real question.

The 18 findings of the code audit of November 8, 2026, fixed with a test for each piece of new logic.

- **Fixed:**
  - Sign-in can no longer crash the server on a database error.
  - Reset is one locked transaction, so two resets at once, or a failure halfway, leave the data whole.
  - Loopy's restatement, declines and clarifying questions keep the causal-word and proof rules.
  - Summary edits and approvals, and intervention stops and corrections, write only while their state still holds, and answer 409 otherwise.
  - Library edits and new menu options refresh Loopy's stored answers.
  - Paused verdicts hide every comparison conclusion and confidence reason.
  - A chart's similar-teams point needs at least 5 teams.
  - The engine cache never serves an older revision's build.
- **Checks:**
  - Loopy's figure checks only let shares and rates be written as percentages, and check small figures written with a unit.
  - Answers from data tools get the AI review too.
- **Rules:**
  - One final-verdict-date rule, with the calendar extended to Q1 2029.
  - A privacy-minimum flag in place of matching the wording.
  - One causal-word check for Ask, summaries and the scripts.
  - A general answer from a wider role's scope stays hidden after a role switch.
- **Housekeeping:**
  - Fewer session writes.
  - Cleanups that never fail a request.
  - Double clicks answer 404 or 409, not 500.
  - Dead code removed, and `axe-core` listed.

## 2026-11-08: UI/UX quality pass (D184)

Commit `30c724d`, deployment `dpl_79HZZ4yxdbpRqg7y2PjKXF8Cn9ju`.

- **Scope:** a design pass over the landing page and every app screen, keeping the palette, fonts, scheme, copy and controls.
- **Changes:** one side-column width, reading measures, page skeletons, Home's pinned team column, tablet layouts, re-shot landing pictures.
- **Report:** `design-review/REPORT.md` (archived; `git show v1-live:design-review/REPORT.md`).

## 2026-11-07: QA pass (D176 to D183)

Commit `7e7e842`, deployment `dpl_7Kof1ejKND2kAe1dktRwmmSZpxTA`.

47 fixes from a full QA pass and two review rounds, each proven by a test that fails without it.

## 2026-11-06: Loopy (D170 to D175)

Commit `bffd347`, deployment `dpl_DoU6Aej79ATygoGGiwpw9jgxDcJk`.

- **Loopy:** the Ask agent is named Loopy and decides first whether a question needs data. Conversations can be deleted.
- **Shipped alongside:** the public landing page (D159 to D162), the ImpactLoop brand package (D163, D164), the floating Ask widget (D165) and the UI polish (D166 to D169).

## 2026-11-04: first deployment (D158)

From branch `deploy/vercel` at `36db870`: Vercel (Build Output API, the Express app as one function) and a Neon PostgreSQL database.
