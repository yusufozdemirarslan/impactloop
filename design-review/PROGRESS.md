# UI/UX quality pass, November 7, 2026: progress log

Branch `ui-polish-2026-11-07`, from `chore/token-optimization` at `d9f4ebd` (tag `pre-ui-polish-2026-11-07`). Rollback: `ROLLBACK.md`. Issues: `AUDIT.md`. QA: `QA.md`. Final report: `REPORT.md`.

## Working rules for this pass

- CLAUDE.md hard rule 4 holds: looks-only changes keep `npm run test:parity` identical. An accessibility fix that changes ARIA or axe results re-records only its screens, in its own `test(parity)` commit listing every record; axe counts only go down.
- Model calls: every automated run blocks Azure (`AZURE_OPENAI_ENDPOINT=http://127.0.0.1:9`), so `npm test`'s "Live model" step fails by design; every other step must pass. The one real question is the Phase 10 production check.
- Screenshots: `npm run design:shoot -- before|after [filters] --widths=1440,1024,768,390` into `design-review/before|after/` (named `<screen>-<width>.png`). The project's Read deny rules cover those folders, so review copies go to the session scratchpad.
- Never read or grep `ACCOUNTS.md` or `server/services/accounts.ts`; sign in through `DEMO_ACCOUNTS`.
- Never stop port 3000 (the owner's `npm run dev`); my servers use ports 3310 and up and are stopped by their recorded tree.

## Phases

| Phase | State | Notes |
|---|---|---|
| 0 Save state | done | snapshot `d9f4ebd`, backup branch and tag dated 2026-11-07 (undated names taken), no remote |
| 1 Tools | | |
| 2 Before state | | |
| 3 Safety net | | |
| 4 References | | |
| 5 Audit | | |
| 6 Fixes | | |
| 7 Verify | | |
| 8 Final polish | | |
| 9 Local production QA | | |
| 10 Vercel | | |
| Report | | |
