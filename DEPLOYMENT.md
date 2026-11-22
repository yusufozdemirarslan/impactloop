# Deploying ImpactLoop on Vercel

ImpactLoop runs as one Vercel project on the free Hobby plan, with a free Neon Postgres database from the Vercel
Marketplace. Everything the app does locally works the same way in production: sign-in and roles, the dashboard and
decision numbers, Ask and the other AI features, quarterly loads and resets.

- **Production URL:** https://impactloop-app.vercel.app (the earlier address, https://impactloop-one.vercel.app,
  redirects to it permanently, path and query kept; `impactloop.vercel.app` belongs to another Vercel account)
- **Vercel project:** `impactloop` in the `yusuf-725b` Hobby scope (https://vercel.com/yusuf-725b/impactloop)
- **Database:** Neon resource `impactloop-db` (Vercel dashboard → Storage), AWS US East 1 (N. Virginia)
- **Demo sign-in:** the one demo account in [ACCOUNTS.md](ACCOUNTS.md) (every role; switch roles from the account menu)

## How the app is laid out on Vercel

```
Browser ──► Vercel CDN (iad1)
             ├─ /assets/*, /brand/*, /favicon.ico, /site.webmanifest  static files from the Vite build (assets hashed,
             │                                     cached for a year; /brand/ holds the brand package's logos and icons)
             └─ every other path ................. one Vercel Function: the Express app (server/vercel.ts)
                                                     ├─ /api/* ........ the API (sign-in, data, Ask, admin)
                                                     ├─ / ............. the public landing page (landing.html, filled
                                                     │                   in by server/landing.ts: Sign in or Open app)
                                                     └─ other pages ... the HTML shell, after the server's sign-in,
                                                                         role and data-scope checks (302/403/404)
             Function ──► Neon Postgres (pooled connection, same region)
             Function ──► Azure OpenAI (the group's sandbox; server side only)
```

- **Build.** `vercel.json` sets the Build Command to `npm run vercel-build` (`scripts/vercel-build.ts`). Vercel runs it in
  the cloud after `npm ci`. It writes Vercel's [Build Output API](https://vercel.com/docs/build-output-api) layout:
  - `.vercel/output/static/`: Vite's assets. There is deliberately no `index.html` or `landing.html` there, so every page
    reaches the server, as it does locally.
  - `.vercel/output/functions/index.func/`: the server bundled by esbuild into one ES module, plus the files it reads at
    run time (the page shell, the landing page's template, `data/`, two font files).
  - `config.json`: routes, in order: immutable caching for `/assets`, then static files, then the function.
- **Why not Vercel's zero-config Express or `api/` functions.** Both were checked against the current docs. Zero-config
  Express serves only files that exist in `public/` before the build (not Vite's output) and does not bundle, so this
  repo's extensionless TypeScript imports would not load. An `api/` function with rewrites would serve a static
  `index.html` for `/`, skipping the server's sign-in redirect.
- **Runtime.** Node.js 24 (`engines` in package.json and the project setting). Fluid compute, 2 GB, region `iad1`. The
  function may run up to 300 s, the Hobby maximum. An AI request stops starting new model calls at 270 s
  (`AI_REQUEST_DEADLINE_MS`), so it ends with the app's own "AI unavailable" message instead of a platform timeout.
- **Sessions.** Sessions are stored in the database (`Session` table), so every function instance shares them. On Vercel
  the app trusts the platform's one proxy hop. Session cookies are therefore `Secure`, as well as `HttpOnly` and
  `SameSite=Strict`, as locally.
- **Landing page.** `/` is public: the function sends `landing.html` with the price and its worked example
  (`shared/pricing.ts`), the rules it quotes (`shared/domain.ts`), the Q12 notice and the header's account link filled
  in, no-store, and starts no session. Its canonical and link-preview
  address is `https://` plus Vercel's `VERCEL_PROJECT_PRODUCTION_URL` (a system variable the platform sets), so every
  deployment URL names the production page; locally it is the address asked for. The session cookie is
  `SameSite=Strict`, so a signed-in visitor who arrives here from another site sees Sign in, which still opens their home
  screen. A link from another site to an app page (an email's `/ask?q=…` or `/log?…`) is different (J2): the page
  reloads its own address once, which sends the cookie, so a signed-in visitor goes straight on and anyone else signs in
  first and lands on it after. The page shows a price: Vercel's Hobby plan is for non-commercial use (see Teammates and
  the Hobby plan), so check the plan before presenting it as a product for sale.
- **AI.** Every model call is made on the server. Each signed-in session may make 20 AI requests a minute and 300 a day
  (Ask, the Log form's AI fill and a summary's wording together; Q11b), and each account at most three sessions' worth
  a day (900), since a new sign-in starts new session counts. The limits are counted in the database
  (`RateLimit` table), so they hold across instances, and they are checked after sign-in and before any model call.
  Over a limit, Ask and the AI fill show a message on screen with when to try again. A leadership summary is still made,
  with its rule-based wording and no model call, as it is whenever the AI is not used. Spending is metered in the
  production database's `AiSpend` table, which Administration shows, with no monthly limit: the university provides
  the AI service (D195). Setting `AI_MONTHLY_LIMIT_USD` restores one (Ask pauses at it, with alerts at 50% and 80%).
- **Protection.** Vercel's standard Deployment Protection is on: previews and generated deployment URLs need a Vercel
  sign-in, and the production domain is public (behind the app's own sign-in). Leave it that way.

## The database (Neon)

- **What it is.** Free plan, provisioned through the Vercel Marketplace and connected to the project for Production,
  Preview and Development. It runs PostgreSQL 18.6 with the `C.UTF-8` builtin collation (the same code-point order
  SQLite used) and time zone GMT.
- **No per-deployment branching.** There is one database. Previews use the production database, so test carefully on
  previews, and only production deployments run migrations.
- **Variables the integration sets** (on Vercel, for all three environments):
  - `DATABASE_URL`: pooled (PgBouncer). The app uses it.
  - `DATABASE_URL_UNPOOLED`: direct. The Prisma CLI (migrations) uses it.
  - `PGHOST`, `PGHOST_UNPOOLED`, `PGUSER`, `PGDATABASE`, `PGPASSWORD`, `POSTGRES_URL`, `POSTGRES_URL_NON_POOLING`,
    `POSTGRES_URL_NO_SSL`, `POSTGRES_PRISMA_URL`, `POSTGRES_USER`, `POSTGRES_HOST`, `POSTGRES_PASSWORD`,
    `POSTGRES_DATABASE`, `NEON_PROJECT_ID`: not used by the app.
- **Reaching it.**
  - Console: Vercel dashboard → Storage → `impactloop-db` → Open in Neon Console. Neon's SQL Editor runs queries in the
    browser.
  - From your computer: pull the variables into a file that is never committed, use them, then delete the file
    (`vercel env pull` writes values in plain text):
    - Bash: `vercel env pull ../impactloop-prod.env -e production --yes`
    - PowerShell: `vercel env pull ..\impactloop-prod.env -e production --yes`
- **Free-plan limits:**
  - 1 GB storage (the seeded data is about 10 MB).
  - 100 compute-hours a month, with up to 2 CU.
  - The compute scales to zero after 5 minutes idle. The first request after that wakes it in a few hundred
    milliseconds.
  - At the compute-hours limit, Neon suspends the compute until the next month, and `/api/health` then returns 503.
    Nothing is deleted.

## Environment variables (names only; values live in Vercel)

| Name | Production / Preview | Development | Purpose |
|---|---|---|---|
| `APP_ENV` | `production` | `development` | Secure cookies and a strict session secret in production |
| `SEED_PROFILE` | `development` | `development` | Seeds and admin resets keep the demo account and the example leadership summary |
| `SESSION_SECRET` | random, its own per environment (Sensitive) | random | Signs session cookies |
| `AZURE_OPENAI_ENDPOINT` | the sandbox URL | same | Azure OpenAI resource |
| `GW_AZURE_OPENAI_KEY` | the key (Sensitive) | same | Azure OpenAI key |
| `AZURE_OPENAI_CHAT_API_VERSION`, `AZURE_OPENAI_RESPONSES_API_VERSION` | as in `.env` | same | API versions |
| `LLM_MODEL`, `LLM_FALLBACK_MODEL` | `gpt-5.4`, `gpt-5` | same | Model deployments |
| `AI_RATE_LIMIT_PER_MINUTE`, `AI_RATE_LIMIT_PER_DAY` | `20`, `300` | same | Per-session AI request limits (an account's day: three times the session's) |
| `AI_REQUEST_DEADLINE_MS` | `270000` | same | Time budget of one AI request (keep it well above 5000: no model call starts with under 5 s left) |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `PG*`, `POSTGRES_*` | from the Neon integration | same | Database |

Optional: `AI_MONTHLY_LIMIT_USD`, `AI_PRICE_INPUT_PER_MTOK`, `AI_PRICE_OUTPUT_PER_MTOK`, `LLM_TIMEOUT_MS` and
`LLM_MAX_OUTPUT_TOKENS` use the defaults in `server/env.ts` unless set. `.env.example` lists every name with a one-line
description.

- **Changing a value.** Run `vercel env add NAME production --force` and type or pipe the value. Then redeploy, because
  existing deployments keep the values they were built with.
- **No variable holds the site's address.** The app compares a request's `Origin` with its `Host`, so nothing needs the
  production URL.

## Deploying

Deploys use the Vercel CLI (`npm i -g vercel`, then `vercel login`) from the repo root, which is linked to the project
(`.vercel/project.json`, made by `vercel link --yes --project impactloop`).

```bash
vercel deploy          # preview: builds in the cloud; the URL needs a Vercel sign-in
vercel deploy --prod   # production: migrates the database, then serves https://impactloop-app.vercel.app
```

- **Domains.** Domains are set per project, in Vercel → Settings → Domains or with `vercel domains add <name>.vercel.app impactloop`
  (any free `*.vercel.app` name costs nothing; a domain you buy does). Production domains follow every production
  deployment. `impactloop-one.vercel.app` stays on the project as a 308 redirect to `impactloop-app.vercel.app`.

- **Uploads.** `.vercelignore` keeps `.env*`, local databases, backups, tests and tool output on your computer (Vercel
  does not read `.gitignore` for CLI uploads). Check what would be uploaded with `vercel deploy --dry`.
- **Rolling back.** `vercel rollback` (or Vercel dashboard → Deployments → Promote) serves an earlier deployment again.
  Migrations are not undone, so keep them additive.
  - Before rolling back past `20261109120000_intervention_removed` (a deployment from before Loopy's same-day removal,
    H3): older code reads every `Intervention` row, so an entry removed since would come back as running with no
    check-ins. Delete the removed rows first, in the Neon SQL editor: `DELETE FROM "Intervention" WHERE "removedDate" IS
    NOT NULL;` (their history rows go with them), or reset the data after the rollback.
  - Before rolling back past `20261121120000_bank_team_names` (D201): older code reads teams only as "Team <id>", so
    set the names back first, in the Neon SQL editor: `UPDATE "Team" SET "name" = 'Team ' || "id";`.
- **Logs.** Hobby keeps runtime logs for under an hour, so `--since` reaches back at most `59m` (`1h` is refused):
  - `vercel logs --environment production` lists the function's log lines of the last 30 minutes (each AI call writes
    an `[ai-spend]` line; errors are logged as `level:error`, which `-q "level:error"` selects).
  - `vercel logs requests --environment production --since 59m` lists the CDN's request records with their HTTP status.
- **Git.** This repo has no Git remote, so deployments come from the CLI. To deploy on every push, create a repository
  under your personal GitHub account, push to it, and run `vercel git connect`. On Hobby, Vercel deploys private-repo
  commits only from the account owner.

## Migrating and seeding

- **Production migrations run automatically.** Every production deployment runs `prisma migrate deploy` over the direct
  connection. Preview builds never touch the schema.
- **Running one by hand** (Bash):

  ```bash
  vercel env pull ../impactloop-prod.env -e production --yes
  DATABASE_URL="$(grep '^DATABASE_URL_UNPOOLED=' ../impactloop-prod.env | cut -d= -f2- | tr -d '"')" npx prisma migrate deploy
  rm ../impactloop-prod.env
  ```

- **Reference data that changes** after a database is seeded, such as new calendar quarters, ships as a data migration
  that fills only a database already seeded (`20261108120000_calendar_to_2029q1`, D186), so production gets it on its
  next deployment and a new database still gets every row from the seed.
- **Seeding** (`npm run db:seed`, `scripts/seed.ts`) fills only empty tables and changes nothing in a database that is
  already seeded, so running it again is safe. Production was seeded with `SEED_PROFILE=development`: the synthetic
  data, the reference content, the demo account and the approved example summary, as a local install has. Seed by hand
  with the same pulled-file steps as above: run `npm run db:seed` with `DATABASE_URL` set to the direct URL and
  `SEED_PROFILE=development`.
- **Resetting.** To restore the original data, sign in as the admin role and choose Administration → Reset demo data. It keeps
  accounts and logs. `npm run reset-db` wipes everything, so it refuses any database that is not on your computer
  unless you add `--remote`.

## Local development

- **The database is a local PostgreSQL 18.6** from the `embedded-postgres` npm package. It needs no install, no admin
  rights and no Docker. It runs on 127.0.0.1:54329 with data in `db/pgdata` (gitignored).
- **Setup.** Run `npm run setup` once. Then `npm run dev` starts the database if needed, and the app at
  http://localhost:3000.
- **Managing the database.** `npm run db:start`, `db:stop` and `db:status`. `npm run reset-db` reseeds the local database.
- **Moving data from the old SQLite file.** Point `DATABASE_URL` at a new, migrated database and run
  `npx tsx scripts/import-sqlite.ts db/impactloop.db`. It copies every table; the SQLite file is only read.
- **Tests.** `npm test` and the other suites run on scratch databases on the same local cluster: `impactloop_verify`,
  `impactloop_test_*`, `impactloop_e2e` and `impactloop_parity`. They never touch `impactloop`.
- **Who can reach the local database.** It listens on localhost only (no network access, no Unix socket) with trust
  sign-in, like a SQLite file anyone on the computer could open. That is fine on a personal computer; on a shared one,
  stop it when you are done (`npm run db:stop`).
- **Running as root.** On Linux and macOS, PostgreSQL refuses to run as root, so `npm run setup` fails in a root-only
  container. Run it as an ordinary user.

## Teammates and the Hobby plan

- **Membership.** A Hobby account has one member, so teammates cannot be added to this Vercel project.
- **Ways to contribute.** Teammates work in the repo as usual, and the account owner deploys with the CLI. If the code
  moves to the owner's personal GitHub repository and that repository is connected, commits the owner pushes deploy
  automatically. A teammate who wants their own copy can link the repo to a Vercel project of their own with their own
  Neon database (both free).
- **Sharing the app.** Anyone can use the production URL with the demo account. Previews need the owner's Vercel sign-in.

## Free-tier limits to watch

- **Vercel Hobby, each month:**
  - 1 million function invocations, 4 hours of active CPU and 360 GB-hours of provisioned memory.
  - 100 GB of fast data transfer.
  - 100 deployments a day.
  - Hobby is for non-commercial use.
  - Waiting on Azure or the database costs memory-hours, not CPU.
- **Neon Free:** 100 compute-hours, 1 GB storage, 5 GB egress and 10 branches per project (see the database section).
- **Azure OpenAI:**
  - Every Ask question about the data makes about 3 model calls, roughly US$0.02; a greeting or thanks usually makes one.
  - The per-account limits (20 a minute, 300 a day) cap a public demo. Every visitor shares the one demo account, so they
    share those limits too.
  - No monthly spending limit pauses the AI (D195); set `AI_MONTHLY_LIMIT_USD` to restore one. The production meter is
    separate from local runs, which meter their own databases.

## Troubleshooting

- **`/api/health` returns 503.** The database is unreachable. Check Neon in Storage: the compute may be suspended at the
  plan limit, or the integration's variables may be missing. Redeploy after reconnecting the integration.
- **Sign-in seems to work, but the next page asks you to sign in again.** The session cookie was not kept. Use the
  `https://` production URL. `APP_ENV=production` cookies are `Secure` and are not sent over plain HTTP.
- **Ask or the AI fill says the AI is paused.** The reason is one of:
  - `GW_AZURE_OPENAI_KEY` or `AZURE_OPENAI_ENDPOINT` is missing (then redeploy).
  - A monthly limit set with `AI_MONTHLY_LIMIT_USD` was reached (Administration shows it).
  - Azure is unavailable.
- **"Too many questions in a minute" or the daily-limit message.** The per-account AI limits were reached. They reset by
  themselves, and the message says when.
- **A build fails at `npm ci`.** `package-lock.json` is out of date. Run `npm install` locally and commit the lockfile.
- **The build log shows `npm warn install-scripts ... not yet covered by allowScripts`.** It is npm's notice about the
  install scripts of Prisma, esbuild and embedded-postgres, and builds succeed with it. If a later npm stops running them
  and a build then fails at `prisma generate`, `prisma migrate deploy` or the esbuild step, approve them as the notice
  says (`npm install-scripts approve <package>`).
- **Migration errors on a production build.** Run `prisma migrate status` against the direct URL, as in Migrating and
  seeding.
- **A page shows old assets after a deploy.** Reload the page. Hobby has no Skew Protection, so a tab left open across a
  deploy can ask for files from the previous build.
