---
name: run-impactloop
description: Launch ImpactLoop locally from a clean clone in PowerShell (install, .env, migrate, seed, start) and open it. Use when asked to run, start, demo or screenshot the app.
---

# Run ImpactLoop

Tested on Node.js 24 LTS (22.12 or later; `.nvmrc`) and needs Git. All commands are PowerShell, from the repo root.

1. Install, create `.env`, migrate, seed data and accounts, and download test browsers:
   ```powershell
   npm run setup
   ```
2. Put the Azure OpenAI key in `.env` (`GW_AZURE_OPENAI_KEY=`). Never print or commit it. Check it with:
   ```powershell
   npm run llm:smoke
   ```
3. Start:
   ```powershell
   npm run dev      # development with hot reload: http://localhost:3000
   npm start        # production build: http://localhost:3000
   ```
4. Sign in as jordan.ellery@example.com (password in `ACCOUNTS.md`), the only account. It holds every role: it starts as HR business partner and switches with "Demo role" and "Switch" in the top bar. It accepts the data-use notice once.

Other commands:

- `npm run reset-db`: wipe and reseed the database identically.
- `$env:PORT=3001; npm run dev`: another port.
- Without a key, every screen works except Ask, which shows that it is paused.

If port 3000 is busy, find the process with `Get-NetTCPConnection -LocalPort 3000` and stop it, or use another port.
