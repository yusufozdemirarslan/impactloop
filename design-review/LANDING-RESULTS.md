# Landing page: what was built, and how it was checked

The branch `landing-page` (from `deploy/vercel`, November 4, 2026). The product before the change and the baseline are
in [LANDING-NOTES.md](LANDING-NOTES.md); the decisions are D159 to D161 in `EXECUTION_PLAN.md`; rolling back is in
[ROLLBACK-landing.md](ROLLBACK-landing.md).

## Routes

| Path | Before | Now |
| --- | --- | --- |
| `/` | Home (signed out: 302 to `/login?next=%2F`) | The public landing page, for every visitor (`landing.html`, filled in by `server/landing.ts`) |
| `/app` | (none) | Home, with the page guard Home had: sign-in first, 403 for roles without Home |
| `/login` | Sign-in | Unchanged; a signed-in visitor still goes to the role's own home |
| `/landing.html` | (none) | 301 to `/`; no spelling of it returns the raw template |

Each role lands where it did: HR business partner, people manager and leader on Home (now `/app`), reviewer on the
review queue (`/review`), administrator on Administration (`/admin`). A notice stored with Home's old link (`/`) opens
Home, and a sign-in whose `next` is `/` goes to the role's own home.

## The landing page

Header (wordmark; Pricing; Sign in, or Open app to the role's own first screen when signed in), hero (headline, one
sentence, Sign in, a real verdict with its chart), How it works (three steps), What you get (three points, two with real
screenshots), Pricing (US$25 per manager seat per month, what is included, Sign in, "Accounts are invitation-only."),
footer (wordmark, Sign in, copyright and the Q12 notice the screenshots need). No script, no API call; every screenshot
is labeled as synthetic sample data. Favicons from the app's mark, an Open Graph image, robots.txt.

The price is set once in `shared/pricing.ts`; the landing page and Administration's Accounts card read it. The card
adds what the manager seats come to (1 × US$25 in the demo) and says nothing is billed.

## Checks

The brief allows no real model call in automated tests, so every run below used every `npm test` step except the
live-model one, with the model's endpoint pointed at a closed local port; one real agent question was asked by hand.

| Check | Result |
| --- | --- |
| Build, type check, content check, data check | passed |
| Unit | 335 passed (315 before) |
| Integration | 527 passed (516 before) |
| End-to-end, Chromium | 218 passed: 186 existing, 32 landing (`tests/e2e/landing.spec.ts`) |
| Parity: every screen of every role, ARIA, controls and axe | 100 passed; records changed only for Home's new URL (144 records) and the price line on Administration (2 records) |
| Accessibility (axe, WCAG 2.0, 2.1 and 2.2, A and AA) | 0 violations: landing page at 1440 and 390, signed out and in; sign-in page at 1440 and 390 |
| Production server (`npm start`, port 3000) | 24 of 24 `@smoke` landing tests; every screen of every role (28) opened with no console error |
| Vercel build (`npm run vercel-build`, not deployed) | the function carries both page templates; the CDN folder holds no HTML |
| Lighthouse 13.5.0 (`npm run landing:lighthouse`, local production build) | mobile 95 / 100 / 100 / 100; desktop 100 / 100 / 100 / 100 (performance, accessibility, best practices, SEO); layout shift 0 |
| Impeccable detector | 1 finding, a false positive (it cannot compile Tailwind v4 utilities, so it reads every heading at 16 px) |
| One real agent question by hand (`npx vitest run --project live -t "IL-1042"`) | passed: the live model's answer matched the rules engine's verdict, tier, confidence and numbers; 4 calls on gpt-5.4, about US$0.02 |

## The design review

Five independent reviews of the first draft (Impeccable's critique as a design review and as detector evidence, kept
apart; its technical audit; the web-design-guidelines rules; a code review), every finding re-checked by a verifier.
The critique scored 23/32 (two heuristics not applicable) and the audit 15/20. Acted on: the header now wraps at 320 px
and with larger text; the hero shows the answer at the app's scale instead of the app's header; no verdict repeats; the
copy is shorter and active; the template is never served raw and the page carries no developer notes; the canonical
address comes from the production domain; the landing style sheet holds only its own classes (20.9 KB instead of
58.7 KB, the app's CSS byte-identical); new tests for the gaps the review found. Not acted on: switching every Sign in
link to Open app (the brief asks for the header only), and `translate="no"` on the product name in body copy (the app
does not use it there either). The record is `.impeccable/critique/2026-11-05T02-49-07Z__landing-html.md`.

## Open points for the owner

- The sign-in page still says "No new accounts can be added." and points to ACCOUNTS.md; the landing page says accounts
  are invitation-only. A real sales path (contact address, sign-up) would need its own decision.
- Vercel's Hobby plan is for non-commercial use (DEPLOYMENT.md); a page showing a price may need another plan before it
  is published. Nothing was deployed.
- With SameSite=Strict cookies, a signed-in visitor arriving from another site sees Sign in (which still opens their
  home screen) rather than Open app.
