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
| 6 Fixes | done | global (rail, measures, loading skeleton, compact tile), shell, landing, every flagged screen; then a second batch from the code review and visual round 1 (below) |
| 7 Verify | done | Session 2, 2026-11-07 to 08 (the owner's re-sent brief taken as the go-ahead): after shots at all four widths, one width at a time; code review (5 dimensions with verifiers) and three visual rounds (7, 7 and 4 reviewers with verifiers); every High and Medium fixed; final scores 8 or more on every dimension except those held by locked choices (AUDIT.md, Scores). Inventories and axe of all 200 shots identical to the untouched app |
| 8 Final polish | done | web-design-guidelines review on the changed files (in the code review); one-word last lines, measures and consistency sweep (rounds 1 to 3); Lighthouse: mobile 95/100/100/100, desktop 100/100/100/100; landing pictures re-shot from the current app |
| 9 Local production QA | **blocked on the last run** | `design-review/QA.md`: tsc, content check, build, unit 450, integration 609 pass on the final code; crawl clean (84 screens, 130 toggles, 189 links, 29 assets); end-to-end 323/323 and parity 102/102 passed on the round-2 state, but the final `npm test` lost its browser steps to low memory (0xC0000142), and Claude Code then reaped it. Waiting for the owner's OK to rerun |
| 10 Vercel | not started | logged in (CLI 65.12.1), project linked; every variable the code reads is already set in Vercel, none to add. Needs: final `npm test` green, then commits, then preview and production deploys |
| Report | | |

## Next steps (to resume)

1. With the owner's OK and at least 4 GB free, close other apps if needed, then run `AZURE_OPENAI_ENDPOINT=http://127.0.0.1:9 npm test` (only "Live model" may fail).
2. Commit in groups: shared components and shell, then each screen, then landing (page, pictures, `scripts/landing-shots.ts`), then tests, then docs. No parity re-record is needed: records are unchanged.
3. Phase 10: `npx vercel deploy` (preview), then `npx vercel deploy --prod --yes`; production check on https://impactloop-app.vercel.app (read-only, demo account, at most one real question); `vercel inspect` and `vercel logs`; Vercel steps in ROLLBACK.md; REPORT.md.
