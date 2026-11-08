# ImpactLoop

An AI agent that tells managers and HR business partners whether an engagement intervention coincided with a meaningful change on their team, on synthetic data.

`/` is the public landing page (`landing.html`, D159), built in the structure of Gallup's own product pages (D162);
its Sign in opens the sign-in page, and the app's Home is at `/app`. The price, US$25 per manager seat per month, is set
once in `shared/pricing.ts` (D160). Colors, the logo and the icons come from the ImpactLoop brand package v1.0.0 (D163):
its tokens in `src/styles/impactloop.css`, named for Tailwind in `src/styles/theme.css`, and its files in `public/brand/`.

Runs on Node.js 24 (`engines` in package.json, `.nvmrc`). Run in PowerShell from the repo root. Deployed on Vercel with a
Neon Postgres database: [DEPLOYMENT.md](DEPLOYMENT.md) (production: https://impactloop-app.vercel.app).

## Project structure

```text
src/            React 19 app (Vite, Tailwind CSS v4): pages/, components/ (ui, layout, charts, ask), lib/, styles/, landing/
server/         Express 5 API in TypeScript: app.ts, auth.ts, scope.ts, routes/, services/, agent/ (Loopy, the Ask agent),
                analysis/ (the rules engine: every number, verdict, tier and confidence), data/ (synthetic data generator)
shared/         Domain constants, API types and calendar shared by server and client
db/             Prisma schema and migrations (PostgreSQL)
data/           Generated synthetic data (csv/), prepared quarters, ground_truth.json and reference content
public/         Static files: the ImpactLoop brand package (logos, icons), favicons
tests/          unit/, integration/, live/ (real model), e2e/ (Playwright), parity/ (ARIA, controls and axe records)
scripts/        Setup, local database, data, verification, evaluation, deployment build and landing-page tooling
design-review/  Design passes: screenshot scripts, audits, results, QA and rollback notes
docs/           PRD, audits and reports
index.html      The app's entry; landing.html is the public landing page at /
```

## Documentation

| Document | What it holds |
|---|---|
| [docs/PRD.md](docs/PRD.md) | The product requirements: the source of truth |
| [EXECUTION_PLAN.md](EXECUTION_PLAN.md) | Every decision (D1 to D185), with the owner's approvals |
| [CHANGELOG.md](CHANGELOG.md) | Each production release and what it changed |
| [DESIGN.md](DESIGN.md) | The design system: Gallup's design language in the ImpactLoop brand |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel and Neon: layout, environment variables, commands, rollback |
| [design-review/REPORT.md](design-review/REPORT.md) | The latest design pass: changes, scores, QA and deployment |
| [docs/ai/audit-report.md](docs/ai/audit-report.md) | The latest code audit and its findings |

## Set up

```powershell
npm run setup
```

Setup installs everything, creates `.env` from `.env.example` (with a session secret and the Azure endpoint), starts the
local PostgreSQL 18 database (from the `embedded-postgres` package: no install, no admin rights, data in `db/pgdata`,
on 127.0.0.1:54329) and creates and seeds the `impactloop` database, or keeps one that is already migrated. Then put the
Azure OpenAI key in `.env` as `GW_AZURE_OPENAI_KEY=...` and check it:

```powershell
npm run llm:smoke
```

Coming from the SQLite version? Setup stops if `.env` still says `DATABASE_URL=file:...`: leave `DATABASE_URL` blank (the
local database), and to keep the old data run `npm run db:migrate` and `npx tsx scripts/import-sqlite.ts db/impactloop.db`
before `npm run setup` (the SQLite file is only read).

## Run

```powershell
npm run dev        # http://localhost:3000 (hot reload): the landing page, then Sign in; starts the local database first
npm start          # production build on http://localhost:3000
npm run reset-db   # wipe and reseed the database DATABASE_URL names (impactloop on the local cluster, your local data)
npm run db:status  # the local PostgreSQL: db:start, db:stop (it keeps running after the app stops)
npm run db:migrate # apply new migrations; npm run db:seed fills an empty database and changes nothing in a seeded one
```

`reset-db` refuses a database that is not on this computer unless you add `--remote` (see DEPLOYMENT.md).

## Test

```powershell
npm test              # fast check, before every commit
npm run verify:full   # full check, before a release
npm run test:parity   # parity alone: every screen keeps its ARIA, controls and axe results
npm run parity:rerecord -- hrbp-menu   # an approved change only: re-record the parity records of the screens it touches
npm run design:shoot -- after   # screenshots of every screen at 1440 and 390 wide, into design-review/after/ (not committed)
npm run landing:shots             # the landing page's product screenshots, taken again from the app (src/landing/img/)
npm run landing:lighthouse        # Lighthouse on the landing page, mobile and desktop, at http://localhost:3000 (BASE= another)
npm run eval          # the FR-25 evaluation alone (198 paid live-model questions); its dated report goes to the database in .env
npm run ai:spend      # real AI spending on this computer, by month
```

- **Test databases:** every suite runs on the local cluster, never on `impactloop`: `impactloop_verify` (the fast check's
  scratch database; `VERIFY_DATABASE_URL` picks another on the cluster), `impactloop_test_template` (rebuilt only when the
  data, migrations or seed code change) and the per-app copies made from it, `impactloop_e2e` and `impactloop_parity`.
  Copies left over from a stopped run are dropped after 6 hours.
- **Fast check:** starts the local database, resets the scratch database `impactloop_verify`, then runs the type check, content check, data check, unit and integration tests, two live-model questions (the smoke test and IL-1042), Chromium end-to-end without the tests that ask the live model (tagged `@live`), and parity when a file that can change a screen differs from `main` (`src`, `shared`, `server`, `data`, `db/migrations`, `public`, `tests/parity`, `index.html`, `vite.config.ts`, the package files or `scripts/reset-db.ts`, committed or not).
- **Landing page:** `tests/e2e/landing.spec.ts` runs in both checks (sections, links, the rules and the price it states,
  sign-in for each role, Open app, axe, screenshots at 1440, 1024, 768 and 390 into `design-review/website/`), and
  `tests/unit/landing.test.ts` keeps its numbers, words and pictures in step with the code. No test there reaches the model.
  Its `@smoke` tests need only the demo account, so they also run against any running server, such as `npm start`:
  `$env:E2E_BASE='http://localhost:3000'; npx playwright test landing.spec.ts --project=chromium` (only `@smoke` runs).
- **Full check:** everything on Chromium and Firefox with every live-model question, about 40 (the smoke test, 19 ground-truth questions and 10 Ask questions in each browser), then parity and the evaluation suite's 198 questions. The end-to-end live-model tests get one retry, for an AI service failure: a retried question gets its stored answer back, so a wrong answer fails again, but a withheld answer is never reused, so the retry asks the model again.
- **AI spending:** each call the app's meter makes through the real Azure client is also logged in `reports/ai-spend.jsonl` (gitignored), whichever database metered it; `npm run ai:spend` totals it by month. The figures are estimates at the configured token prices, not the Azure bill. The deployed app meters its own calls in its database (Administration shows the month); they are not in this local ledger.
- **Parity records:** a looks-only change keeps every record. A behavior, ARIA or copy change the owner approved (D62) re-records only the screens it touches, and its records are committed on their own after the code (D63, `DESIGN.md`). `npm run parity:rerecord` is the only command that records: `npm test` and `npm run test:parity` compare even with a `PARITY_UPDATE` left in the shell.

Before a long run (low memory stops the browser checks):

1. Close Chrome and Edge, and stop the VS Code Playwright test server.
2. Check free memory: `(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB` (GB). Under 4 GB, `npm test` warns. If a browser step stops with "worker process exited unexpectedly", wait a minute and run it again.
3. Run one check at a time (never parity, end-to-end and the eval together), and keep the dev server stopped until you want to use the app.

## Demo account

The demo account, and what each of its roles can see, are in [ACCOUNTS.md](ACCOUNTS.md).
