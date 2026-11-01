---
name: verify
description: Verify ImpactLoop before every commit. Default is a fast check (reset a scratch database, type check, data check, unit and integration tests, Chromium end-to-end, one live-model question); "full" runs everything on Chromium and Firefox plus the live ground-truth questions and the FR-25 evaluation. Use before committing, after changes, or when asked to test.
argument-hint: "[full]"
---

# Verify ImpactLoop

Run from the repo root in PowerShell. Stop any dev server on ports 3100 and 3101 first (the end-to-end servers use them).

- Fast check (default, before every commit):
  ```powershell
  npm test
  ```
- Full check (argument `full`, before a release or after large changes):
  ```powershell
  npm run verify:full
  ```

Both print a PASS/FAIL table and exit non-zero on any failure. Retries are off.

| Step | Command on its own |
|---|---|
| Reset a scratch database, `db/verify-scratch.db` (or `VERIFY_DATABASE_URL`), never `db/impactloop.db` | `$env:DATABASE_URL='file:./db/verify-scratch.db'; npm run reset-db; Remove-Item Env:DATABASE_URL` (plain `npm run reset-db` wipes your local data) |
| Type check | `npm run typecheck` |
| Data determinism and planted stories | `npm run data:verify` |
| Unit tests | `npm run test:unit` |
| Integration tests | `npm run test:integration` |
| Live model | `npm run test:live` (needs `GW_AZURE_OPENAI_KEY` in `.env`) |
| End-to-end | `npm run test:e2e` (Chromium) or `npm run test:e2e:full` (Chromium and Firefox) |
| FR-25 evaluation | `npm run eval` (writes a dated report shown in the Data guide) |

If a live step fails with an authentication error, the key is invalid or expired: run `npm run llm:smoke` and fix `.env`. Fix failures at the cause; never weaken a test to pass. Browser checks beyond the committed tests use the `webapp-testing` skill.
