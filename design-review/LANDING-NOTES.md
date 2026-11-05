# Landing page: what the product is, and the baseline

Notes taken before the landing page was built (branch `landing-page`, from `deploy/vercel` at `8a787af`, 2026-11-04).
They describe ImpactLoop as it stood then. `docs/PRD.md` stays the source of truth; file references are where each fact
lives.

## What ImpactLoop does

In the PRD's words (docs/PRD.md:28): ImpactLoop helps people managers and HR business partners decide whether to
continue, expand, adjust, or discontinue an engagement intervention, using team-level survey results, operational outcomes
such as turnover, and a log of the interventions teams carried out, by comparing each team's results before and after
the intervention and against similar teams, then explaining the verdict in plain language with its confidence and limits.

- Fixed, tested rules produce every number, label, tier and confidence (`server/analysis/`); the AI only routes questions
  and writes explanations that an answer check tests against the fixed results (PRD Section 9, FR-21).
- Each intervention has two headline measures: one Q12 survey item (the focus item, such as "Q05 Someone Cares About Me")
  and one outcome (voluntary turnover, absenteeism, productivity or customer satisfaction) (shared/domain.ts:61-89).
  Response rate is a data-quality gate only, and completion comes from check-ins: neither is compared before and after.
- Verdicts use the PRD's labels: Meaningful improvement, No meaningful change, Mixed result, Decline; evidence tiers 1-3
  (descriptive, before/after, compared with similar teams); High, Moderate or Low confidence with its reasons.
- Team level only: no individual answers, no group under the privacy minimum of 4. Never causal wording ("coincided
  with", "consistent with"; banned list in shared/domain.ts:125). Synthetic data only: Corvane Bank, a fictional bank's
  contact centers with no real employees.

## Roles (shared/access.ts)

| Role | What it does | Screens | Lands on after sign-in |
| --- | --- | --- | --- |
| HR business partner (`hrbp`) | All manager actions for its units, the intervention menu, leadership summaries | Home, Ask, Interventions, Log, Check-ins, Team results, Playbook, Leadership summary, Library, Menu | Home (`/`) |
| People manager (`manager`) | Logs and checks in on its teams' interventions, asks about them | Home, Ask, Interventions, Log, Check-ins, Team results, Playbook, Library | Home (`/`) |
| Leader (`leader`) | Reads approved summaries and the dashboard by unit; no Ask | Home, Leadership summary, Library | Home (`/`) |
| Reviewer (`reviewer`) | Reviews flagged and sampled answers; no Ask | Review queue, Data guide, Playbook, Library | Review queue (`/review`) |
| Administrator (`admin`) | Accounts, quarterly data loads, reset; sees no results | Administration, Menu, Library | Administration (`/admin`) |

Accounts (D35): the demo profile seeds one account, Jordan Ellery, that holds every role and switches with the "Demo
role" select; a new sign-in starts as HR business partner. The test profile adds seven one-role accounts (three managers,
one each of the other roles). No account can be added. Passwords live only in ACCOUNTS.md.

## Real features

Ask (plain-language questions answered with a verdict, chart, confidence, caveats and next step), Log intervention
(under two minutes, with an optional AI fill), Check-ins ("Did we do what we said we would?": Done as planned, Partly
done, Not done), Interventions, Team results, Playbook ("What has worked for similar teams"), Leadership summary, Review
queue, Data guide, Library, Menu, Administration, notices in the app.

## Stack

Vite 8 (Rolldown), React 19, TypeScript, Tailwind CSS 4 with the tokens in src/styles/theme.css, React Router 8 data
router, Recharts; Express 5 run with tsx; Passport local with express-session in PostgreSQL; Prisma 7 over PostgreSQL
(a local cluster on 127.0.0.1:54329, Neon in production); Vercel (one Express function, Build Output API); the Azure
OpenAI sandbox for the model. The client is one 1,026 KB script (293 KB gzipped) with no code splitting.

## Routing and sign-in

- Every HTML page goes through one Express page guard (server/app.ts): a signed-out request for any page, `/` included,
  gets a 302 to `/login?next=<path>`; a signed-in account that has not accepted the data-use notice goes to `/welcome`;
  a screen the role may not open answers 403, an unknown one 404. Pages are sent `no-store` (E2E-03, K12).
- The client is one React Router data router (src/main.tsx, src/App.tsx): `/login` and `/welcome` outside the app shell,
  everything else inside AuthProvider and AppShell. `/` was the Home screen.
- The sign-in page is `/login` (src/pages/LoginPage.tsx): Email, Password, Sign in. It posts `/api/auth/login`; a wrong
  password shows "The email or password is incorrect." in an alert. On success it goes to `next` (made safe by
  src/lib/safeNext.ts) or the role's home (`user.home`, from ROLE_HOME), through `/welcome` the first time. Failed
  sign-ins are limited to 10 per address and email and 50 per address in 15 minutes. The session cookie
  `impactloop.sid` is HttpOnly and SameSite=Strict, 8 hours, rolling. Sign out posts `/api/auth/logout` and goes to
  `/login`.
- Vercel sends `/assets/*` and public files to its CDN and every other path, `/` included, to the Express function.

## How the GPT API is called

Only on the server, in AzureLlm (server/agent/llm.ts): Azure OpenAI Chat Completions with tools at
`AZURE_OPENAI_ENDPOINT/openai/deployments/<LLM_MODEL>/chat/completions`, the key `GW_AZURE_OPENAI_KEY` sent only in the
`api-key` header, gpt-5.4 with gpt-5 as the fallback. Every call is metered (server/agent/metered.ts) against a monthly
limit (US$100) and per-account limits (20 a minute, 300 a day). Nothing in src/ or shared/ reads an environment
variable, so the key and endpoint never reach the browser. Tests avoid the model with a fake client (integration), an
unreachable `.invalid` endpoint (parity, design review) and the `@live` tag (end-to-end).

## Baseline before any change

Run on 2026-11-04 with every `npm test` step except the live-model one (the brief forbids real GPT calls in automated
tests), and with `AZURE_OPENAI_ENDPOINT` pointed at a closed local port so no step could reach the model.

| Check | Command | Result |
| --- | --- | --- |
| Build | `npm run build` | passed |
| Type check | `npm run typecheck` | passed |
| Lint (the content check; the project has no ESLint) | `npm run lint:content` | passed |
| Data determinism | `npm run data:verify` | passed |
| Scratch database reset | `npm run reset-db` on impactloop_verify | passed |
| Unit | `npx vitest run --project unit` | 315 passed (30 files) |
| Integration | `npx vitest run --project integration` | 516 passed (29 files) |
| End-to-end, Chromium, no live-model questions | `npm run test:e2e` | 186 passed (4.9 min) |
| Parity (ARIA, controls, axe on every screen) | `npm run test:parity` | 100 passed (3.0 min) |

Every end-to-end test passed with the model unreachable, so none of them needs the real model.
