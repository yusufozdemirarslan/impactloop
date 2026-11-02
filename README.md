# ImpactLoop

An AI agent that tells managers and HR business partners whether an engagement intervention coincided with a meaningful change on their team, on synthetic data.

Tested on Node.js 24 LTS (22.12 or later). Run in PowerShell from the repo root.

## Set up

```powershell
npm run setup
```

Then put the Azure OpenAI key in `.env` as `GW_AZURE_OPENAI_KEY=...` and check it:

```powershell
npm run llm:smoke
```

## Run

```powershell
npm run dev       # http://localhost:3000 (hot reload)
npm start         # production build on http://localhost:3000
npm run reset-db  # wipe and reseed the database in .env (db/impactloop.db, your local data)
```

## Test

```powershell
npm test              # fast check, before every commit
npm run verify:full   # full check, before a release
npm run test:parity   # parity alone: every screen keeps its ARIA, controls and axe results
npm run parity:rerecord -- hrbp-menu   # an approved change only: re-record the parity records of the screens it touches
npm run design:shoot -- after   # screenshots of every screen at 1440 and 390 wide, into design-review/after/ (not committed)
npm run eval          # the FR-25 evaluation alone (198 paid live-model questions); its dated report goes to the database in .env
npm run ai:spend      # real AI spending on this computer, by month
```

- **Fast check:** resets a scratch database (`db/verify-scratch.db`, never `db/impactloop.db`), then runs the type check, content check, data check, unit and integration tests, two live-model questions (the smoke test and IL-1042), Chromium end-to-end without the tests that ask the live model (tagged `@live`), and parity when a file that can change a screen differs from `main` (`src`, `shared`, `server`, `data`, `db/migrations`, `public`, `tests/parity`, `index.html`, `vite.config.ts`, the package files or `scripts/reset-db.ts`, committed or not).
- **Full check:** everything on Chromium and Firefox with every live-model question, about 40 (the smoke test, 19 ground-truth questions and 10 Ask questions in each browser), then parity and the evaluation suite's 198 questions. The end-to-end live-model tests get one retry, for an AI service failure: a retried question gets its stored answer back, so a wrong answer fails again, but a withheld answer is never reused, so the retry asks the model again.
- **AI spending:** each call the app's meter makes through the real Azure client is also logged in `reports/ai-spend.jsonl` (gitignored), whichever database metered it; `npm run ai:spend` totals it by month. The figures are estimates at the configured token prices, not the Azure bill.
- **Parity records:** a looks-only change keeps every record. A behavior, ARIA or copy change the owner approved (D62) re-records only the screens it touches, and its records are committed on their own after the code (D63, `DESIGN.md`). `npm run parity:rerecord` is the only command that records: `npm test` and `npm run test:parity` compare even with a `PARITY_UPDATE` left in the shell.

Before a long run (low memory stops the browser checks):

1. Close Chrome and Edge, and stop the VS Code Playwright test server.
2. Check free memory: `(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB` (GB). Under 4 GB, `npm test` warns. If a browser step stops with "worker process exited unexpectedly", wait a minute and run it again.
3. Run one check at a time (never parity, end-to-end and the eval together), and keep the dev server stopped until you want to use the app.

## Demo account

The demo account, and what each of its roles can see, are in [ACCOUNTS.md](ACCOUNTS.md).
