---
name: verify
description: Verify ImpactLoop before every commit. Default is a fast check (reset a scratch database, type check, content check, data check, unit and integration tests, two live-model questions, Chromium end-to-end without the live-model questions, and parity when files that can change a screen differ from main); "full" runs everything on Chromium and Firefox with every live-model question, parity and the FR-25 evaluation. Use before committing, after changes, or when asked to test.
argument-hint: "[full]"
---

# Verify ImpactLoop

Run from the repo root in PowerShell.

- Fast check (default, before every commit):
  ```powershell
  npm test
  ```
- Full check (argument `full`, before a release or after large changes):
  ```powershell
  npm run verify:full
  ```

Both print a PASS/FAIL table and exit non-zero on any failure. Step 1 starts the local PostgreSQL (127.0.0.1:54329, `scripts/local-db.ts`) and step 2 resets a scratch database on it, `impactloop_verify` (`VERIFY_DATABASE_URL` picks another database on the local cluster; anything else is refused), never `impactloop` or the database `DATABASE_URL` names, so your local data survives. The suites run on their own databases on the same cluster: copies of `impactloop_test_template` (integration and live), `impactloop_e2e` and `impactloop_parity`. Every step runs without `PARITY_UPDATE` (a parity re-record left in the shell), so the parity step compares and never re-records; only `npm run parity:rerecord` records (D63). Only the full check's live-model end-to-end tests get a retry (one, for an AI service failure: a retried question gets its stored answer back, so a wrong answer fails again, but a withheld answer is never reused, so the retry asks the model again); everything else runs once.

## Before a long run

Low free memory stops Playwright workers ("worker process exited unexpectedly", exit code 3221225794). Before `npm test`, the full check or `npm run test:parity`:

1. Close Chrome and Edge, and stop the VS Code Playwright test server.
2. Check free memory: `(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB` (GB). Under 4 GB, `npm test` and the full check warn, and browser steps may stop; if one does, wait a minute and run it again.
3. Run one check at a time: never parity, end-to-end and the eval together (`npm test` runs its steps one after another).
4. Nothing may listen on ports 3100, 3101 or 3300 (the test servers). Keep the dev server (port 3000) stopped during long runs, and start it with `npm run dev` only when you want to use the app. Port 54329 is the local PostgreSQL, which the checks start and leave running (`npm run db:stop` stops it).

## Steps

| Step | Command on its own |
|---|---|
| Start the local PostgreSQL | `npm run db:start` |
| Reset a scratch database, `impactloop_verify` | `$env:DATABASE_URL='postgresql://postgres@127.0.0.1:54329/impactloop_verify'; npm run reset-db; Remove-Item Env:DATABASE_URL` (plain `npm run reset-db` wipes your local data) |
| Type check | `npm run typecheck` |
| Content check: no mock data, placeholder copy or leftover markers (TODO, FIXME, HACK and the like) in the app, server, scripts and tests, and no banned causal phrase in the app's text | `npm run lint:content` |
| Data determinism and planted stories | `npm run data:verify` |
| Unit tests | `npm run test:unit` |
| Integration tests | `npm run test:integration` (each file on its own copy of `impactloop_test_template`, which is rebuilt only when the data, migrations or seed code change) |
| Live model | `npm run test:live` (needs `GW_AZURE_OPENAI_KEY` in `.env`, and the template from an integration run); the fast check runs only the smoke test and IL-1042 |
| End-to-end | `npm run test:e2e` (Chromium, without the tests tagged `@live`) or `npm run test:e2e:full` (Chromium and Firefox, every test) |
| Parity: every screen keeps its ARIA, controls and axe results | `npm run test:parity` (dummy AI key; about 3 minutes). The fast check runs it when a file under `src`, `shared`, `server`, `data`, `db/migrations`, `public`, `tests/parity`, `index.html`, `vite.config.ts`, the package files or `scripts/reset-db.ts` differs from `main` (committed or not; the list is in `scripts/screen-changes.ts`); the full check always does |
| FR-25 evaluation (full check only) | `npm run eval` (writes a dated report shown in the Data guide) |

## Paid model calls

| Check | Questions to the live model |
|---|---|
| `npm test` | 2: the smoke test and IL-1042. End-to-end asks none: the Ask tests are tagged `@live`. |
| `npm run verify:full` | About 40 (the smoke test and 19 ground-truth questions, plus 10 Ask questions in each browser), then the eval's 198 |
| `npm run test:parity` | None: Ask replays stored answers |

Each real call made through the app's meter is also logged in `reports/ai-spend.jsonl`; `npm run ai:spend` totals it by month (estimates at the configured token prices, not a bill).

If a live step fails with an authentication error, the key is invalid or expired: run `npm run llm:smoke` and fix `.env`. Fix failures at the cause; never weaken a test to pass. Browser checks beyond the committed tests use the `webapp-testing` skill.
