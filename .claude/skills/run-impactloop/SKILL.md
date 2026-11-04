---
name: run-impactloop
description: Launch ImpactLoop locally from a clean clone in PowerShell (install, .env, local PostgreSQL, migrate, seed, start) and open it. Use when asked to run, start, demo or screenshot the app.
---

# Run ImpactLoop

Runs on Node.js 24 (`engines` in package.json, `.nvmrc`) and needs Git. All commands are PowerShell, from the repo root.
The database is a local PostgreSQL 18 from the `embedded-postgres` package (no install, no admin rights), on
127.0.0.1:54329 with its data in `db/pgdata`. The deployed copy is https://impactloop-app.vercel.app (DEPLOYMENT.md).

1. Install, create `.env`, start the local database, create, migrate and seed `impactloop` (or keep one already
   migrated), and download test browsers:
   ```powershell
   npm run setup
   ```
   If setup stops because `.env` still names a SQLite file (`DATABASE_URL=file:...`), leave `DATABASE_URL` blank; to keep
   the old data, run `npm run db:migrate` and `npx tsx scripts/import-sqlite.ts db/impactloop.db` first.
2. Put the Azure OpenAI key in `.env` (`GW_AZURE_OPENAI_KEY=`). Never print or commit it. Check it with:
   ```powershell
   npm run llm:smoke
   ```
3. Start (both start the local database first if it is stopped):
   ```powershell
   npm run dev      # development with hot reload: http://localhost:3000
   npm start        # production build: http://localhost:3000
   ```
4. Sign in as jordan.ellery@example.com (password in `ACCOUNTS.md`), the only account. It holds every role: it starts as HR business partner and switches with "Demo role" and "Switch" in the top bar. It accepts the data-use notice once.

Other commands:

- `npm run reset-db`: wipe and reseed the database identically (it refuses a database off this computer without `--remote`).
- `npm run db:status`, `npm run db:start`, `npm run db:stop`: the local PostgreSQL, which keeps running after the app stops.
- `npm run db:migrate`, then `npm run db:seed`: apply new migrations; the seed fills an empty database and changes nothing in a seeded one.
- `$env:PORT=3001; npm run dev`: another port.
- Without a key, every screen works except Ask, which shows that it is paused.

If port 3000 is busy, find the process with `Get-NetTCPConnection -LocalPort 3000` and stop it, or use another port.
