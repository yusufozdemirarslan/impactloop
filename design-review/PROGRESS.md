# UI/UX quality pass, November 7, 2026: progress log

Branch `ui-polish-2026-11-07`, from `chore/token-optimization` at `d9f4ebd` (tag `pre-ui-polish-2026-11-07`). Rollback: `ROLLBACK.md`. Issues: `AUDIT.md`. QA: `QA.md`. Final report: `REPORT.md`.

## Working rules for this pass

- CLAUDE.md hard rule 4 holds: looks-only changes keep `npm run test:parity` identical. An accessibility fix that changes ARIA or axe results re-records only its screens, in its own `test(parity)` commit listing every record; axe counts only go down.
- Model calls: every automated run blocks Azure (`AZURE_OPENAI_ENDPOINT=http://127.0.0.1:9`), so `npm test`'s "Live model" step fails by design; every other step must pass. The one real question is the Phase 10 production check.
- Screenshots: `npm run design:shoot -- before|after [filters] --widths=1440,1024,768,390` into `design-review/before|after/` (named `<screen>-<width>.png`). The project's Read deny rules cover those folders, so review copies go to the session scratchpad.
- Never read or grep `ACCOUNTS.md` or `server/services/accounts.ts`; sign in through `DEMO_ACCOUNTS`.
- Never stop port 3000 (the owner's `npm run dev`); my servers use ports 3310 and up and are stopped by their recorded tree.

## Baseline (untouched app, `d9f4ebd` plus the shoot script; `npm test` with Azure blocked, 2026-11-07)

| Step | Result |
|---|---|
| Local PostgreSQL, scratch reset | pass |
| Type check, content check, data determinism | pass |
| Unit tests | 450 of 450 |
| Integration tests | 609 of 609 |
| Live model | fails by design: Azure blocked (the brief's no-paid-calls rule) |
| End-to-end, Chromium | 319 of 319 |
| Parity | 102 of 102 |

## Phases

| Phase | State | Notes |
|---|---|---|
| 0 Save state | done | snapshot `d9f4ebd`, backup branch and tag dated 2026-11-07 (undated names taken), no remote |
| 1 Tools | done | impeccable 4.8.0 and frontend-design (plugins), web-design-guidelines and webapp-testing (project skills) already installed; @playwright/test 1.64.1, @axe-core/playwright 4.14 and Chromium present. Nothing installed |
| 2 Before state | done | baseline below; `design:shoot` extended (`--widths`, `--review`, `--inventory`, landing page, Home loading and error, empty interventions list); tokens were already central (no arbitrary sizes or colors in components; `brand.test.ts` enforces it), so consolidation was a no-op |
| 3 Safety net | done | already in place: every e2e and parity test fails on a console error, page error, failed request or 4xx/5xx (`tests/e2e/fixtures.ts`); parity holds ARIA snapshots, control inventories and axe for all 44 screens at 1440 and 390; Ask replays stored answers, so no test calls the model. Added: inventories and axe at 1024 and 768 through `design:shoot --inventory`, compared before and after |
| 4 References | done | hero: Attio (supahero.io); header: Tabs (navbar.gallery, Simple). `refs/REFERENCES.md` |
| 5 Audit | done | four blind design reviews (A) and the detector (B) over 50 shots × 4 widths; `AUDIT.md` lists every finding, fix and status |
| 6 Fixes | done, uncommitted | global (rail, measures, loading skeleton, compact tile), shell, landing, every flagged screen; typecheck, content lint and 450 unit tests pass |
| 7 Verify | **blocked** | the after-shot run was reaped for low memory on 2026-11-07 at about 20:40 (Chromium crashed: "Target crashed"); 390 and 768 finished and were reviewed; 1024 and 1440 still to shoot; inventory diff, parity, `npm test` not yet run. Waiting for the owner's OK to rerun browser work (the reap rule) |
| 8 Final polish | | |
| 9 Local production QA | | |
| 10 Vercel | | |
| Report | | |
