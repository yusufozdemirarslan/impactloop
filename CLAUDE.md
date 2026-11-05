# ImpactLoop

Intervention-effectiveness agent for the Gallup-sponsored GWSB case competition. `docs/PRD.md` is the source of truth; `EXECUTION_PLAN.md` records decisions.

## Stack

- Front end: Vite, React 19, TypeScript, Tailwind CSS v4 (color values only in `src/styles/impactloop.css`, the brand package's `--il-*` tokens; `src/styles/theme.css` names them and holds every other token), React Router's data router (`createBrowserRouter`, D14, D75), Recharts.
- Server: Express 5 in TypeScript (`tsx`), Passport local + express-session (database store), bcrypt.
- Data: Prisma 7 over PostgreSQL through `@prisma/adapter-pg`: Neon in production, a local PostgreSQL 18 cluster for development and tests (`scripts/local-db.ts`, 127.0.0.1:54329, data in `db/pgdata`); `DATABASE_URL`, `db/schema.prisma`, migrations in `db/migrations`.
- Deployment: one Vercel project (Hobby), Build Output API from `scripts/vercel-build.ts`, the Express app as one function (`server/vercel.ts`), production at https://impactloop-app.vercel.app. `DEPLOYMENT.md` has the layout, environment variables and commands.
- AI: the group's Azure OpenAI sandbox (`LLM_MODEL=gpt-5.4`, fallback `gpt-5`), Chat Completions with tools.

## Folders

- `server/analysis/`: PRD Section 7 rules (engine, panel, reports, false-start test). The only place numbers and verdicts come from.
- `server/agent/`: Ask agent (scoped read-only tools, answer check, prompts, LLM client).
- `server/routes/`, `server/services/`, `server/auth.ts`, `server/scope.ts`: API, access control and data scope.
- `server/data/` and `data/`: seeded synthetic data generator, CSVs, prepared quarters, `ground_truth.json`, reference content.
- `shared/`: domain constants and API types used by server and client (`shared/pricing.ts`: the price, D160). `src/`: the React app.
- `landing.html`, `src/landing/` and `server/landing.ts`: the public landing page at `/`, static HTML the server fills in (no script, no API calls, D159); Home is at `/app`.
- `tests/unit`, `tests/integration`, `tests/live`, `tests/e2e`, `tests/parity` (parity records: ARIA snapshots, control inventories and axe results, re-recorded only for the screens an approved change touches, D63); `scripts/` for setup, data, model and verification commands; `design-review/` for the redesign's screenshot and Gallup reference scripts and its before and after results (`BASELINE.md`, `RESULTS.md`).
- `.claude/skills/`: `verify`, `run-impactloop`, `synthetic-data`, `webapp-testing`, `gallup-design-system`, `web-design-guidelines`, `pm-ux-audit`.

## Commands

`npm run setup` · `npm run dev` · `npm start` · `npm run reset-db` · `npm run db:start` / `db:stop` / `db:status` · `npm run db:migrate` / `db:seed` · `npm run vercel-build` · `npm test` · `npm run verify:full` · `npm run test:parity` · `npm run parity:rerecord` · `npm run design:shoot` · `npm run landing:shots` / `landing:lighthouse` · `npm run data:generate` / `data:verify` · `npm run llm:smoke` · `npm run eval` · `npm run ai:spend`

## Hard rules

1. Secrets live only in `.env` (gitignored) and, for the deployment, in the Vercel project's environment variables (`DEPLOYMENT.md`). Never print, log, commit or send the key to the browser.
2. Data scope and roles are enforced on the server (`requireRole`, `scope.ts`, tool checks), never only in the UI. Below the privacy minimum (4), no numbers anywhere.
3. Numbers come from code: the rules engine computes every number, label, tier and confidence; the model only routes questions and writes checked explanations.
4. Gallup's design language, in the ImpactLoop brand package's colors, logo and icons (D163; files in `public/brand/`), is the approved design (`DESIGN.md` and the `gallup-design-system` skill): theme tokens only; keep components, navigation and page structure; visual changes must leave `npm run test:parity` green. Behavior, ARIA, copy and structure change only as the owner approves, item by item (D62); such a change re-records the parity records of only the screens it touches, in its own commit listing every changed record, axe counts may only go down, and PRD wording changes come only from the approved list (CNT-03, D63).
5. PRD wording exactly; never causal words (caused, proved, because of, due to, led to, drove, resulted in).
6. Run the `verify` skill (`npm test`) before each commit; `full` before releases.
