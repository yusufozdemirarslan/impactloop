# Local production QA: UI/UX quality pass, November 7 to 8, 2026

Phase 9 of the brief, on branch `ui-polish-2026-11-07`. Everything ran against a production build (`vite build`, server `--prod`) on local databases only. The AI was configured but unreachable (`AZURE_OPENAI_ENDPOINT=http://127.0.0.1:9`, or an `.invalid` host), so no automated run called the model. Ask was checked with stored, replayed answers.

## Builds and static checks (final code)

| Check | Result |
|---|---|
| Type check (`tsc -b`) | pass |
| Content check (`npm run lint:content`; the repo has no ESLint) | pass |
| Production build (`vite build`) | pass |

## Test suites

| Suite | Final code | Last full run |
|---|---|---|
| Unit | 450 of 450 | 450 of 450 |
| Integration | 609 of 609 | 609 of 609 |
| Live model | fails by design: the model is blocked (the brief's no-paid-calls rule); the one real question is Phase 10's | same |
| End-to-end, Chromium (every flow and role, console and network guards) | **not run: stopped for low memory** (see below) | 323 of 323, before the round-3 fixes |
| Parity (ARIA snapshots, control inventories, axe on 44 screens at 1440 and 390, 11 flows) | not run, for the same reason | 102 of 102, at the round-2 state |

The final `npm test` passed unit and integration. Its end-to-end step then failed within 38 s with "worker process exited unexpectedly (code=3221225794)" (0xC0000142: a browser worker could not start for lack of memory, the known false failure on this PC). After that, Claude Code stopped the run because the system was critically low on memory. Per the standing rule, it is not restarted without the owner's OK.

What covers the final code in the meantime:

- every round-3 change is class-only or a display helper;
- the control inventories and axe results of all 200 shots (50 screens and states at 1440, 1024, 768 and 390) match the untouched app's, taken after round 3 and again after the last five fixes.

## Accessibility

- **axe** (WCAG 2.0, 2.1 and 2.2, A and AA) on every screen and state at four widths, through `design:shoot --inventory`. Every rule's count is identical to the untouched app's. A round-1 fix had added one `target-size` element on the manager's Home; it was caught and fixed, so every link there keeps at least a 24 px target.
- **Parity's ARIA snapshots and control inventories** at 1440 and 390: unchanged (102 of 102 at round 2). No control was added, removed, renamed or reordered at any width.
- **New keyboard test:** a link in Home's table that takes keyboard focus scrolls clear of the pinned Team column, never under it (`tests/e2e/layout.spec.ts`, 320 px).

## Exploratory QA (crawler, production build, 1440 and 390)

`qa-crawl.mts` (session scratchpad) did the following:

- signed in through the API;
- visited every screen of every role at 1440 and at 390, with the phone viewport using touch;
- opened every tab;
- opened and closed every disclosure, acting inside the open dialog where one covers the page (Ask);
- followed every internal link as the role that saw it, at 1440;
- fetched every asset and download;
- failed on any console error, page error, failed request or 4xx/5xx response.

| Covered | Count |
|---|---|
| Screen visits | 84 |
| Tabs and disclosures used | 130 |
| Internal links followed | 189 |
| Assets fetched | 29 |
| Downloads | 1 |
| Unexpected problems | **0** |

The crawler flagged eight items, all expected:

- the not-found page's 404 and its console line;
- an HR business partner's Not available page at /review (403) and its console line;
- each of those two pages' skip link, which points to the page itself and so lands on that page by design.

## Flows (covered by the end-to-end suite; 323 of 323 on the last full run)

| Brief item | Where |
|---|---|
| Sign in and out per role, wrong password, protected-route redirect and return, data-use notice | `auth.spec.ts`, `first-run.spec.ts`, `accounts.spec.ts` |
| Correct home per role, every main-menu item of every role | `screens.spec.ts`, parity flows |
| Forms with valid, invalid and empty input | `forms.spec.ts`, `log-decision.spec.ts`, `review.spec.ts`, `menu.spec.ts`, `check-ins.spec.ts`, `unsaved.spec.ts` |
| Tabs, filters, dropdowns, menus, notices, the demo bar | `accessibility.spec.ts`, `interventions.spec.ts`, `notices.spec.ts`, `demo-bar.spec.ts`, `buttons.spec.ts`, `focus.spec.ts` |
| Charts and tables with data, plus empty, loading and error states | `team-results.spec.ts`, `states.spec.ts`, `layout.spec.ts`, `screens.spec.ts`, `error-pages.spec.ts` |
| AI and chat features with mocked answers, and with the model unavailable | `ask.spec.ts`, `ask-widget.spec.ts`, `loopy.spec.ts`, `agent.spec.ts`, `model-unavailable.spec.ts` |
| Landing page links, pictures, header and footer | `landing.spec.ts` |

## Layout measurements (final code, scripted)

- **Interventions table:** fits its box at 640, 680, 720, 768, 900 and 1023 px. It spilled 57 px at 640 before the round-1 fix.
- **Sideways scroll:** no screen of any role scrolls sideways at 320, 390, 768, 1024 or 1440.
- **Demo bar:** one row (36 px plus its rule) from 640 to 1023.
- **Not available:** the title fits 320 px. It overflowed by 10 px after a round-1 change, which was fixed.

## Lighthouse (landing page, production build)

| Run | Performance | Accessibility | Best practices | SEO | LCP | CLS |
|---|---|---|---|---|---|---|
| Mobile (slow 4G, 4x CPU) | 95 | 100 | 100 | 100 | 2.9 s | 0 |
| Desktop | 100 | 100 | 100 | 100 | 0.6 s | 0 |

Each run hit Lighthouse's intermittent `NO_NAVSTART` trace error once and finished on the next try.

## Bugs

| ID | Found by | Severity | Repro | Expected vs. actual | Fix | Status |
|---|---|---|---|---|---|---|
| QA1 (CR1) | Code review | Medium | Home, manager, 320 to 390 px, table open: focus a Team link, press Tab | The focused intervention link should show whole; it scrolled until its start sat under the pinned Team column | `bringClear` measures against the pin; new e2e test | Fixed (this pass's regression) |
| QA2 | Inventory diff | Medium | Manager Home at 1440: axe `target-size` | 0 elements expected, 1 found (the first link in a cell was 22 px tall) | The first link is pulled up by its own padding and keeps its target | Fixed (this pass's regression) |
| QA3 | Visual round 2 | Medium | `npm run landing:shots -- ai-ask` | The picture should start at the question; it started at the top of the Ask panel, because the matcher found the same words in the list of past conversations | The matcher looks among the conversation's turns | Fixed (tooling) |
| QA4 | Visual round 1 | Low | Not available at 320 px | The title should fit; it overflowed by 10 px | Kept the role name together only from 640 px | Fixed (this pass's regression) |
| QA5 | Visual round 1 | Low | Any footer at 768 to 1440 | "1993-1998" should stay whole; it breaks as "1993- / 1998" | The text comes from server data (`gallup.notice`); keeping it whole means a non-breaking hyphen in that data, a content change | Logged, not fixed |
| QA6 | Visual round 2 | Low | Verdict explanations, every width | "one-on-ones" should not split; it breaks at its hyphen | Needs a change to the shared `wholeDates` text helper, which the unit tests pin | Logged, not fixed |

No other pre-existing bug was found.
