# ImpactLoop

An AI agent that tells managers and HR business partners whether an engagement intervention coincided with a meaningful change on their team, on synthetic data.

Requires Node.js 22.12 or later. Run in PowerShell from the repo root.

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
npm test              # fast check: reset a scratch database (db/verify-scratch.db, never db/impactloop.db), type check, data, unit, integration, Chromium end-to-end, one live question
npm run verify:full   # everything on Chromium and Firefox, all live questions, and the evaluation suite
```

## Accounts

Demo accounts and what each one can see are in [ACCOUNTS.md](ACCOUNTS.md).
