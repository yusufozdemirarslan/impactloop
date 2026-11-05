# Landing page: what was built, and how it was checked

The branch `landing-page` (from `deploy/vercel`, November 4 and 5, 2026). The first page (D159 to D161) is kept as the
tag `landing-v1`; this page rebuilt it in the structure of Gallup's own product pages (D162), after research recorded in
[LANDING-RESEARCH.md](LANDING-RESEARCH.md). The product before any landing page and the baseline are in
[LANDING-NOTES.md](LANDING-NOTES.md); rolling back is in [ROLLBACK-landing.md](ROLLBACK-landing.md).

## Routes

| Path | Before the landing page | Now |
| --- | --- | --- |
| `/` | Home (signed out: 302 to `/login?next=%2F`) | The public landing page, for every visitor (`landing.html`, filled in by `server/landing.ts`) |
| `/app` | (none) | Home, with the page guard Home had: sign-in first, 403 for roles without Home |
| `/login` | Sign-in | Unchanged; a signed-in visitor still goes to the role's own home |
| `/landing.html` | (none) | 301 to `/`; no spelling of it returns the raw template |

Each role lands where it did: HR business partner, people manager and leader on Home (now `/app`), reviewer on the
review queue (`/review`), administrator on Administration (`/admin`).

## The page

- **Header:** the wordmark; How it works, Privacy and Pricing from 64rem, Pricing alone below that; and Sign in, or
  Open app to the role's own first screen.
- **Hero:**
  - Gallup's one green kicker and a centered serif title: "ImpactLoop: See What Changed After Your Teams' Engagement
    Actions".
  - The copy beside Team V's real verdict card (Meaningful improvement, Tier 3, High confidence).
  - Sign in, and a line saying what this release is.
- **How ImpactLoop Works:** a black band of four numbered steps: log, check in, ask, decide.
- **What Each Role Does in ImpactLoop:** people managers, HR business partners and leaders, each with a real phone
  screen on a gray panel.
- **Fixed Rules Behind Every Verdict:**
  - The evidence minimum as a stat row on the pale green highlight (3 of 4, 2, 4, 30), with what never gets a verdict
    and what counts as meaningful.
  - The three tiers in the PRD's words, Show your work at its real size, and the false-start test.
- **Fixed Rules Decide. The AI Explains.:** a black band with a real Ask answer that passed the answer check, what the
  AI does, and how answers are checked.
- **How ImpactLoop Protects Employee Privacy:** six rules, each under a green rule.
- **Pricing:** US$25 per manager seat per month, who needs a seat, a worked example (10 people managers: US$250 a
  month), what is included, Sign in, and "Shown for reference: nothing is billed."
- **Footer:** links, the synthetic-data line, "ImpactLoop is not a Gallup product and is not endorsed by Gallup." and
  Gallup's notice.

The page runs no script and calls no API. Every picture is a real screen on the synthetic data, captioned beside it,
and shown at its real size. Every rule number is filled in from the rules engine's constants, and the price and its
example from `shared/pricing.ts`.

## Checks

The brief allows no real model call in automated tests. So every run below used every `npm test` step except the
live-model one, with the model's endpoint pointed at a closed local port, and one real agent question was asked by hand.

| Check | Result |
| --- | --- |
| Build, type check, content check, data check | passed |
| Unit | 346 passed (335 with the first page) |
| Integration | 527 passed |
| End-to-end, Chromium | 219 passed, 33 of them the landing page's (`tests/e2e/landing.spec.ts`). The last run's one failure was the Pricing-jump check, which expected a gap the design removed; the corrected check passes, with the landing spec re-run in full. |
| Parity: every screen of every role, ARIA, controls and axe | 100 passed; no app screen changed (the engine's constants refactor changed no result or message) |
| Accessibility (axe, WCAG 2.0, 2.1 and 2.2, A and AA) | 0 violations: landing page at 1440 and 390, signed out and signed in; sign-in page at 1440 and 390 |
| Production server (`npm start` build, port 3310) | 25 of 25 `@smoke` landing tests |
| Lighthouse 13.5.0 (`npm run landing:lighthouse`, production build) | mobile 96 / 100 / 100 / 100; desktop 100 / 100 / 100 / 100 (performance, accessibility, best practices, SEO); layout shift 0 |
| Widths 1440, 1280, 1024, 768, 390 and 320 | no horizontal scroll, no console error; the first black band starts at 818 px on a 1440 x 900 screen |
| One real agent question by hand (`npx vitest run --project live -t "IL-1042"`) | passed: the live model's answer matched the rules engine's verdict, tier, confidence and numbers; 3 calls on gpt-5.4, about US$0.02 |

## How it was reviewed

- **Before the build:** three critics checked the plan: truth against the PRD and the code, Gallup's look and the
  design system, and the buyer's view (LANDING-RESEARCH.md).
- **After the build:** five reviewers checked the page: design, a technical audit, the vendored web-interface
  guidelines, the code and the copy. An adversarial verifier re-checked each one's findings. 36 of 48 were confirmed,
  and all but one were applied.
- **The one not applied:** the refactor commit `dbac3ce` also carries the deletion of the first page's pictures, so that
  commit alone does not build a working page; the next commit does. Splitting it again would rewrite history, which the
  brief rules out.

## Open points, decided

The owner asked on November 5, 2026 for every open design point to be decided on their behalf (D164). Each item below
keeps its note, followed by the decision.

- **The not-a-Gallup-product line:** "ImpactLoop is not a Gallup product and is not endorsed by Gallup." is new copy in
  the footer, added because the page now closely follows Gallup's own product pages. It is yours to approve or reword.
  **Decided:** kept as written. A page built in the structure of Gallup's own product pages must not read as Gallup's,
  and the app already carries Gallup's notice beside its Q12 content.
- **Footer links:** research on footers says they should link to privacy, terms and contact pages. None exists, so the
  footer links only to the page's own sections and to sign-in. **Decided:** no privacy, terms or contact page in this
  release, which collects nothing beyond the one demo account and bills nothing; such pages need the owner's own legal
  text, which cannot be invented, before any real launch.
- **No FAQ:** the brief excluded one. Its usual answers live in the privacy rules, the AI band and the price card.
  **Decided:** no FAQ, as the brief said.
- **What this release is:** the page says plainly that there is one demo account, no sign-up and nothing billed, as the
  sign-in page does. A real sales path (a contact address, sign-up) would need its own decision. **Decided:** no sales
  path in this release; the page states plainly what the release is.
- **Vercel Hobby:** the plan is for non-commercial use (DEPLOYMENT.md), and a page showing a price may need another plan
  before it is published. Nothing was deployed. **Decided:** Hobby stays while nothing is sold: the price is shown for
  reference only. A move to a paid plan belongs with any decision to bill.
- **Cookies:** with SameSite=Strict, a signed-in visitor arriving from another site sees Sign in, which still opens
  their home screen, rather than Open app. **Decided:** SameSite=Strict stays, a protection against cross-site requests
  that costs one extra click.
