# Open issues: proposed solutions

**Status, November 3, 2026:** the 80 items are now implemented, except as [status-2026-11-03.md](status-2026-11-03.md) lists.

November 1, 2026. Companion to [open-issues-2026-11-01.md](open-issues-2026-11-01.md), which describes each item.

This file gives the most practical fix for each of the 80 open items: the one that gets the result with the fewest changes, keeps the tests meaningful and spends the least on paid model calls. Nothing has been implemented yet.

The file has three parts:

- **Part 1:** the decisions only you can make, each with a recommended answer.
- **Part 2:** the work in batches, in the order that wastes the least.
- **Part 3:** the full fix for every item.

References (`file:line`, `scratchpad/`, `tasks/` and transcript lines) work as the register's "How it was built" section describes.

**Quickest way through:**

1. Read Part 1. Your reply can be as short as one of these:
   - "defaults", to accept every recommended answer;
   - "defaults, except UX-03: reload only; CNT-10: ask the organizers";
   - one decision at a time, if you'd rather go slowly.
2. Say which batches in Part 2 to run.

## Part 1: Decisions

### Decide these first

These six decide what the rest of the work may touch, what it may spend and where it happens.

| # | Decision | Recommended answer | What it unblocks |
|---|---|---|---|
| 1 | **Scope of the next phase.** May fixes change behavior, ARIA and copy where you approve them, and not only looks? Today's rules (CLAUDE.md rule 4, the `gallup-design-system` skill) allow looks only. | Yes, item by item as approved in this file. Reword rule 4 to match (ENG-10). | Batches 4 and 5 |
| 2 | **Parity re-records (ENG-03).** May the frozen parity records be re-recorded for approved changes? | Yes, per change and only for the screens it touches, in a separate commit that lists every changed record. Axe counts may only go down (ENG-19). You sign off PRD wording changes as a list (CNT-03). | 16 items, in whole or in part, including 5 accessibility fixes (batch 5) |
| 3 | **Paid model calls (ENG-04, ENG-05, ENG-08).** | Approve these three uses. Every dollar figure is the app's own meter at the default token prices, an estimate rather than a bill.<br>• **ENG-08, first:** move the e2e suite's 10 live Ask questions out of `npm test`. Each `npm test` then makes only the live step's few calls instead of about 25 (about US$0.15).<br>• **ENG-04's probe:** about 14 questions, about US$0.2.<br>• **ENG-05, at the very end:** two consecutive full checks of about 238 questions each (the eval's 198 plus 40). That is about US$3.6 each, so about US$7 to US$8 for two, plus about US$3.6 for any rerun. | The release check (batch 6) |
| 4 | **Backup and location (ENG-02, ENG-01).** | Today: make a git bundle and a zip of the untracked files, and copy them off this PC. Then move the repo out of the Google Drive-synced Desktop to `C:\dev\impactloop`. Ask the group's sandbox admin whether the Azure key should be rotated, since `.env` has been syncing to Drive. | Safe work from here on |
| 5 | **Sign-offs on choices already made.** Phase 1 decisions D37 to D53 (UX-09); the check-in undo rule D38 (UX-08); the two removed frames (CNT-13); the design-hook suppressions (ENG-16); custom reviews instead of Impeccable (ENG-25); the free stand-in fonts (CNT-10). | Approve all as recorded. | One docs commit (batch 1) |
| 6 | **Merge (ENG-09).** | After two green full checks: two `--no-ff` merges into `main`, the audit branch first. Then a fresh backup bundle. | The release |

### All other decisions

Each row has the recommended answer first. The other options are in Part 3.

#### Accessibility

| ID | Decision | Recommended | Other options |
|---|---|---|---|
| A11Y-01 | Where does focus go after a page change, and when a confirmation opens? | The new page's title after an in-app page change. A confirmation's confirm button when it opens, Reset data included. Keep the standard focus ring on the title. | Announce the page name only. Focus Cancel for Reset data. Hide the ring on headings. |
| A11Y-02 | Page title format | `<screen> · ImpactLoop`, with the id on detail pages (`IL-1042 · Interventions · ImpactLoop`). Title the Library page "Library". | Data-rich titles per page. "Reference library", the PRD name. |
| A11Y-03 | Account button's spoken name | "JE, Jordan Ellery, HR business partner", re-recording the 86 records | Hide the initials from the name: axe passes, but voice control by the visible initials still fails. |
| A11Y-04 | Keyboard stops on the three sideways-scrolling phone tables | Only while a table scrolls sideways. Name them "Accounts", "Menu options" and "Results by intervention type", and re-record 5 phone records. | Always focusable, which adds a tab stop on desktop |
| A11Y-05 | Make the titles real headings, and add a table caption, a row header and `aria-current` on Help | Yes. Re-record about 42 ARIA and 4 inventory records. Hidden disclosure headings use the short label ("Show your work"). | The longer serif title as the heading |
| A11Y-07 | Errors on the Menu option form | One message at a time, under the failing field | Every problem at once, each under its field, like the Log form (D41) |
| A11Y-08 | Reading order of the intervention page on phones | Choose the layout by screen width: desktop unchanged, 6 phone records re-recorded | Duplicated cards, or a grid that changes the desktop look |
| A11Y-11 | Tab counts for screen readers | A hidden space, so it reads "With a verdict 53", re-recording 8 records. No `tabindex` on tab panels. | A hidden comma, which Playwright records as "With a verdict , 53" |

#### Behavior and flows

| ID | Decision | Recommended | Other options |
|---|---|---|---|
| UX-01 | Retracted Ask answers in the model's follow-up context | Drop the retracted turn entirely. It can never repeat the withdrawn answer. | Keep its question with a "[withdrawn by a reviewer]" placeholder |
| UX-02 | Wide tables on phones | Fix each table the smallest way. For Interventions, show the result under the name on phones and re-record 4 phone records. | A hidden visual copy, with no re-record. Reorder columns at all sizes. Keep sideways scrolling (D59). |
| UX-03 | Warning before leaving unsaved changes | Use React Router's data router and one app-level guard covering navigation, Back, reload, role switch and sign-out, with the browser's own confirm dialog. | Warn on reload and tab close only. No warning. A styled in-app dialog. |
| UX-04 | Which dates follow the app's synthetic date | Every date the UI shows. Audit logs, metric events, read times and test reports keep the real clock. | Optionally, also clear notices on Reset |
| UX-05 | Printed leadership summary length | Tune it to fit one Letter or A4 sheet. If it can't, use two pages with no split sections. | Drop the Print button and rely on Download |
| UX-06 | Disabled submit buttons | Disabled only while the field is empty. Otherwise the button is enabled and the form shows what's missing. | Always enabled, which re-records 8 Ask records |
| UX-07 | Ask's conversation list | Links that keep `?c=` in the address, so Back, new tabs and shared links open the right conversation (reload already does), re-recording 8 Ask records. Scroll restoration follows after UX-03. | Keep the buttons |
| UX-08 | Who may undo a check-in, and for how long | D38 as recorded: anyone with the team in scope, on the same synthetic day | The recorder only. A short real-time window. Edit in place. |
| UX-09 | Phase 1 decisions D37 to D53 | Approve all as recorded | Name the ones to change |
| UX-10 | Testers for the F-27 restatement target | 10 volunteers now, and ask Gallup for evaluators in parallel | Wait for Gallup. A paid panel. Report it as untested. |
| UX-11 | Undoing an "Other" category | A small API change: categorize returns a `changeId`, undo sends it back, and a conflict gets a 409 | Refuse same-value changes only. Leave as is. |
| UX-13 | "Needs attention" counts on Home and Interventions | Use Home's rule in both places | Rename the tab and keep two rules |
| UX-18 | Narrow verdict-bar segments on phones | A digit-aware threshold and a narrower label column | Draw the count past the bar's end. A minimum segment width, which distorts the bar. |
| UX-21 | Success-metric distortions | Add the active role (an enum, no names) to each event, and show HR business partner use separately | Also count only events after a release date |
| UX-22 | Mixed-team Ask answers on reload | Keep R-13's conservative rule, which hides them | Relax it for teams the answer showed no results for |
| UX-24 | Header shift at about 940 to 1008 px wide | Accept and record it: from 1024 px the bar can't shift. Add a thin nav scrollbar for mouse users. | Reserve the Switch space at rest |
| UX-25 | Edge cases for future one-role accounts | Fix items 1 and 5 now. Record 2 and 4, which matter little even with one-role accounts. Decide item 3 with UX-08. | Fix all four now. Leave all until one-role accounts return. |

#### Content and visual design

| ID | Decision | Recommended | Other options |
|---|---|---|---|
| CNT-01 | Playbook's triple counts | Drop the per-row bar; the side chart stays, since it carries the screen-reader table the e2e checks use. Move "· function" out of the visible labels; it stays in the screen-reader caption. | Drop the side chart instead. Drop the bar only. |
| CNT-03 | Copy fixes held back by the PRD-wording rule | Typography fixes (apostrophes, ellipsis) plus "Go to your home screen". Keep the PRD's spelled-out numbers and "Correct". | Typography only. The full guideline pass, which departs from PRD wording. |
| CNT-04 | Repeated facts on the summary and the line-chart legend | Three trims, with one small re-record:<br>• The chip reads "Frozen" instead of "Approved · frozen". The "Approved … by …" line stays.<br>• The sheet's own "Synthetic data" tag shows only in print and in the download, leaving the utility bar's label on screen.<br>• The legend reads "Similar teams, combined average (dashed)". | Fix the legend only. Also trim the IL-1051, IL-1077 and IL-1050 repeats, which edits rules-engine and PRD text. |
| CNT-05 | Home kicker | Change it to "Home", with the scope as a quiet line under the lede | Put the scope inside the lede. Show it nowhere on Home. |
| CNT-06 | Gallup notice shown twice | Keep both | Shorten the in-card lines to the source only |
| CNT-07 | Team results numbers alignment | Accept the one-space ARIA change ("4.60 company 4.50") | Leave the column ragged |
| CNT-10 | Fonts | Keep the free stand-ins. Optionally ask the organizers for licensed files. | Buy an Adobe Fonts web licence (paid) |
| CNT-11 | Fonts in the downloaded summary | Embed both (about 210 KB more) | The serif only (about 115 KB). System fonts, rewording D46. |
| CNT-12 | Side-rail widths | Keep the page-specific widths and fix the code leftovers | Two shared rail tokens. Six tokens. |
| CNT-13 | The two removed frames | Keep both frameless | Frame the sheet for HR business partners only. Restore both. |
| CNT-14 | The Show/Hide chevron | Remove it on both screens | Keep it |
| CNT-15 | Chart titles and source notes | Keep plain titles and method captions. Record that FR-09 takes precedence over the redesign prompt's chart-title rule. | A muted source line. Finding-stating titles. |

#### Engineering, process and environment

| ID | Decision | Recommended | Other options |
|---|---|---|---|
| ENG-01 | Where the repo lives | `C:\dev\impactloop`, after the ENG-02 backup. Purge the Drive copy, and ask about rotating the Azure key. | Stop Drive backing up the Desktop. Leave it as is. |
| ENG-02 | Off-machine backup | A git bundle and a zip, copied by hand to a USB drive or another disk. Repeat after each milestone. | A private GitHub repo, after the secrets scan. Both. |
| ENG-03 | Parity re-records | See decision 2 above | — |
| ENG-04 | Scenario 4 gets a clarifying question instead of result cards | Narrow the clarify rule in the prompt (agent-v6), and measure it with a 10-question probe, about 14 live questions in all | Force the answer in code. Accept the variance and retry. |
| ENG-05 | The full check | Two consecutive runs at the end, after ENG-04 and ENG-07: about US$7 to US$8 by the app's meter | One now and one after the merge. Firefox e2e only for now. |
| ENG-06 | Memory and the dev server | Close Chrome, Edge and VS Code's Playwright server before test runs. Start the dev server only when you want to use the app. | — |
| ENG-07 | `npm test` resets `db/impactloop.db` | Reset a scratch database instead. The eval keeps adding its report to `db/impactloop.db`. | — |
| ENG-08 | Live model calls in every `npm test` | Move the 10 live e2e questions to `verify:full`, split out of their tests so the other checks stay. Retry once there, for service errors only. Track spend in the Azure cost view if you can see it, otherwise in a local ledger. | A fake model server for e2e. Retries for everything. |
| ENG-09 | Merge | See decision 6 above. Delete the duplicate `backup/pre-gallup-ui` branch once a bundle exists; the tag stays. | Fast-forward `main`. Merge the audit branch now. |
| ENG-10 | CLAUDE.md rule 4 | Approve the rewrite, reworded to match decisions 1 and 2 | Approve as written. Restore the old rule. |
| ENG-11 | Example summary in the local database | Administrator Reset in the app, which drops only the Draft | `npm run reset-db`, which wipes all local data. Approve the Draft, which is dated on the real clock. |
| ENG-12 | Secrets scan | Run it in batch 6. It reads the key inside a script and prints only match counts. | — |
| ENG-13 | Where parity runs | In the full check, and in the fast check when files that can change the screens differ from `main` (UI, server, data, package files) | The full check only. Always. |
| ENG-14 | Recharts workaround | Pin Recharts to 3.10.1, and do a one-off WebKit and print check | — |
| ENG-15 | Docs drift | Keep the October 27 audit PDFs with a note. Delete the unused `brand-night` token. | Regenerate the PDFs. Document the token as reserved. |
| ENG-16 | Design-hook suppressions | Approve, and commit them as shared config. The hook's own rules allow this kind of suppression, disclosed. | Keep them private. Delete them and live with 16 findings. Restyle the field. |
| ENG-17 | Demo password in `ACCOUNTS.md` | Keep it while the repo is private and the demo is local | Rotate it, or move it out of the repo, if it goes public or is hosted |
| ENG-19 | Axe ratchet | Yes: counts may only go down | — |
| ENG-20 | Linting | Extend `lint:content` now, with no new dependency | oxlint or Biome. ESLint. |
| ENG-22 | Code splitting | Only if phones will load the app over a network during judging | Split now |
| ENG-23 | Node version | Switch this PC to Node 24 LTS | Keep 25 and test only a clean clone on 24 |
| ENG-25 | Impeccable | Accept the custom reviews and record that. Run Impeccable's detector at the start of the next visual phase. | Run it now |
| ENG-26 | Shared demo account on demo day | No change for a local demo with one presenter | If judges share a hosted instance, key Ask's limit by session |
| ENG-27 | The guidelines skill fetches its rules live | Vendor the November 1 copy | Keep fetching the latest |

### Items that need no decision

These need only your go-ahead; there is one sensible fix:

[A11Y-06](#a11y-06), [A11Y-09](#a11y-09), [A11Y-10](#a11y-10), [A11Y-12](#a11y-12), [UX-12](#ux-12), [UX-14](#ux-14), [UX-15](#ux-15), [UX-16](#ux-16), [UX-17](#ux-17), [UX-19](#ux-19), [UX-20](#ux-20), [UX-23](#ux-23), [CNT-02](#cnt-02), [CNT-08](#cnt-08), [CNT-09](#cnt-09), [CNT-16](#cnt-16), [ENG-18](#eng-18), [ENG-21](#eng-21), [ENG-24](#eng-24) (19 items).

## Part 2: Execution plan

### Ground rules for every batch

- **Branch:** work on a new branch from `gallup-ui-redesign`, for example `open-issues`. Never commit to `main` before ENG-09. Never force-push or rewrite history.
- **Commits:**
  - One commit per item, or per tightly linked group (shown with `+`).
  - Parity re-records go in their own commit after the code commit: `test(parity): re-record <screens> for <ID>`.
- **Checks before every code commit:**
  - `npm test` on a scratch database. Until ENG-07 lands, `npm test` resets `db/impactloop.db`.
  - Until ENG-08 lands, each `npm test` also makes about 25 live model calls (about US$0.15 by the app's meter).
  - `npm run test:parity` for any UI change.
  - Docs-only commits skip both.
- **Memory:**
  - Run one browser suite at a time, with Chrome and Edge closed (ENG-06).
  - Afterwards, kill any leftover `npx tsx server/index.ts` process.
- **Unchanged rules:**
  - Never commit `.env` or `.claude/settings.local.json`.
  - Keep PRD wording exactly, unless CNT-03 approves a change. Never use causal words.
  - Below the privacy minimum (4), no numbers anywhere.
  - Use local test data only, and make no paid calls beyond what Part 1 approves.

### Order and why

The batches run in this order:

1. Protect the work first.
2. Write down the decisions.
3. Make testing cheaper and safer before the many small commits that follow.
4. Fix what's already allowed.
5. Make the behavior fixes that leave the parity records alone.
6. Make the fixes that need a parity re-record, grouped by screen so each family is recorded once.
7. Finish with the AI prompt fix and the two paid full checks. They run once, at the end, after all code changes, so no paid run is repeated.

Effort codes:

- **XS:** a few lines in one file.
- **S:** a few files, under half a day.
- **M:** several files plus new tests, about a day.

Priority codes:

- **P1:** do first, for safety, correctness, Level A accessibility or because it blocks other work.
- **P2:** next.
- **P3:** when time allows.

#### Batch 0: protect the work (no code)

Back up, move the repo out of Drive, settle the memory routine, and restore the example summary in the local database. Most of it is a few commands; the Drive settings need you.

| ID | Issue | Fix | Priority | Effort |
|---|---|---|---|---|
| [ENG-02](#eng-02) | No off-machine backup: no git remote, so all history lives only on this PC | Git bundle plus artifacts zip, stored off the PC | P1 | XS |
| [ENG-01](#eng-01) | The repo sits in a Google Drive-synced Desktop folder, including .env, the live databases and .git | Move the repo out of Drive's backed-up folders | P1 | S |
| [ENG-06](#eng-06) | Low free memory stops long test runs and Playwright workers; the dev server is stopped | Run checklist plus a memory warning | P1 | XS |
| [ENG-11](#eng-11) | The local demo database has no approved leadership summary and no test reports | Administrator Reset in the app | P2 | XS |

4 items: 3 XS, 1 S.

#### Batch 1: record the decisions (docs only)

Write your Part 1 answers into `EXECUTION_PLAN.md` as D61 onward, and reword CLAUDE.md rule 4. Commit `.impeccable/config.json` or ignore it, as ENG-16 decides. This makes one docs commit, with no test run.

| ID | Issue | Fix | Priority | Effort |
|---|---|---|---|---|
| [UX-09](#ux-09) | Phase 1 product decisions D37 to D53 are waiting for sign-off | Approve all as recorded | P2 | XS |
| [UX-08](#ux-08) | Check-in undo policy: who may undo, and for how long | Confirm D38 as is | P2 | XS |
| [ENG-10](#eng-10) | `CLAUDE.md` hard rule 4 was rewritten and D17 superseded without explicit owner sign-off | Approve and reword | P2 | XS |
| [CNT-13](#cnt-13) | Two frames were removed without the team confirmation the reviews asked for | Keep both frameless and record it | P3 | XS |
| [ENG-16](#eng-16) | Design-hook suppressions in `.impeccable/config.json` await a decision, and the file is untracked but not ignored | Approve and commit it as shared config | P3 | XS |
| [ENG-25](#eng-25) | Impeccable wasn't run as the redesign prompt asked, and its full detector never ran | Accept the custom reviews and record that | P3 | XS |
| [CNT-10](#cnt-10) | Fonts are free stand-ins for Gallup's licensed fonts | Keep the stand-ins | P3 | XS |
| [CNT-06](#cnt-06) | Gallup copyright notice appears twice on the Library Q12 tab and on Team results | Keep both and record the choice | P3 | XS |
| [CNT-15](#cnt-15) | Chart titles don't state the finding, and charts have no source note | Keep plain titles and method captions, record it | P3 | XS |
| [ENG-17](#eng-17) | The demo password is committed in plaintext and appeared in session tool output | Keep it for a private repo and a local demo | P3 | XS |
| [ENG-26](#eng-26) | One shared demo account means shared rate limits on demo day | No change for a local demo with one presenter | P3 | XS |

11 items: 11 XS.

#### Batch 2: cheaper, safer testing

Do these before the many small commits that follow:

- `npm test` stops wiping the local database (ENG-07) and stops making most of its paid calls (ENG-08).
- Parity runs whenever files that can change the screens change (ENG-13).
- The re-record tooling (ENG-03) and the axe ratchet (ENG-19) are ready before batch 5.

| ID | Issue | Fix | Priority | Effort |
|---|---|---|---|---|
| [ENG-07](#eng-07) | npm test (the verify skill) wipes the local dev database | Reset a scratch database in step 1 | P1 | XS |
| [ENG-08](#eng-08) | Every npm test makes paid, nondeterministic model calls with no retries, and real AI spend isn't tracked | Split the live Ask steps out of npm test into the full check | P2 | S |
| [ENG-13](#eng-13) | The parity suite isn't part of npm test or verify:full | Full check, plus the fast check when screen-affecting files differ from main | P2 | XS |
| [ENG-03](#eng-03) | The parity baseline can never be re-recorded, which blocks most accessibility and behavior fixes | Deliberate, per-change re-record with guard rails | P1 | S |
| [ENG-19](#eng-19) | The axe baseline doesn't ratchet, so fixed target sizes can regress unnoticed | Lower the records now and ratchet | P2 | XS |
| [ENG-14](#eng-14) | Chart label workaround: the Recharts measuring issue is unfixed, and Safari/WebKit and print are unchecked | Pin, then a one-off WebKit and print check | P2 | S |
| [ENG-18](#eng-18) | Test gaps: a concurrency test that can't fail, a Windows-only key step, and an untested fail-open notice map | Fix all three in tests and types | P3 | S |
| [ENG-20](#eng-20) | Linting is thin: no ESLint, and lint:content checks only markers | Extend lint:content | P3 | XS |
| [ENG-23](#eng-23) | This PC runs Node 25.0.0, a short-lived release line past its end of life | Switch this PC to Node 24 LTS | P2 | S |
| [ENG-27](#eng-27) | The web-design-guidelines skill downloads its rules from a moving branch | Vendor the rules | P3 | XS |

10 items: 5 XS, 5 S.

#### Batch 3: looks-only fixes allowed today

These are classes, tokens and CSS only, so `npm run test:parity` must stay 100 of 100 with no re-record.

| ID | Issue | Fix | Priority | Effort |
|---|---|---|---|---|
| [CNT-02](#cnt-02) | Search box is 4 px taller than the selects beside it on desktop (a polish regression) | Finish the height pair | P2 | XS |
| [CNT-08](#cnt-08) | Three consistency gaps the polish left | Fix the three consistency gaps | P3 | XS |
| [CNT-09](#cnt-09) | Administration team lists break inside team names | Keep each team name on one line | P3 | XS |
| [CNT-12](#cnt-12) | Pixel one-offs remain: side-rail widths differ by page, inline bar heights, missing tabular figures | Fix the code leftovers; keep page-specific rail widths | P3 | XS |
| [CNT-14](#cnt-14) | Skipped declutter pick: the Show/Hide chevron | Remove both chevrons | P3 | XS |
| [CNT-16](#cnt-16) | Older visual nits on Check-ins and the intervention page on phones | Re-check at 390 px; nowrap spans only where a date still splits | P3 | XS |
| [UX-17](#ux-17) | Many controls give no press feedback on touch screens | A press style beside each hover style | P3 | S |
| [UX-18](#ux-18) | Narrow verdict-bar segments show no count on phones | Digit-aware threshold plus a narrower label column on phones | P3 | S |
| [UX-24](#ux-24) | Header layout edge cases accepted in phase 1 were not re-checked after the redesign | Accept and record the shift; add a thin nav scrollbar | P3 | XS |
| [A11Y-09](#a11y-09) | The bottom toast can cover the focused control (WCAG 2.4.11) | Add bottom scroll padding so the toast never covers the focused control | P2 | XS |
| [ENG-21](#eng-21) | Fonts aren't preloaded, so text visibly swaps on first load | Two font preload links in `index.html` | P3 | XS |

11 items: 9 XS, 2 S.

#### Batch 4: behavior fixes that leave the parity records alone

Do the P1 items first: UX-01 (retracted answers), UX-04 (real-clock dates), and A11Y-01 + A11Y-02 (focus and page titles, one change). Then:

- **Forms:** A11Y-07 + UX-06 + UX-12 + UX-19, one pass over the same components.
- **Notices:** A11Y-10 + A11Y-12 + UX-14.
- **Navigation:** UX-03, with the scroll part of UX-07 after it.
- **Everything else** in the table.

Each change adds its own e2e, unit or integration tests. Parity must stay green with no re-record.

| ID | Issue | Fix | Priority | Effort |
|---|---|---|---|---|
| [UX-01](#ux-01) | Retracted Ask answers still reach the browser and the AI's follow-up context | Strip retracted answers on the server, for the browser and the model context | P1 | S |
| [UX-04](#ux-04) | Some on-screen dates come from the real clock, not the app's synthetic date | Stamp on the app clock at write time | P1 | M |
| [A11Y-01](#a11y-01) | Focus is lost after page changes and when a button hides or disables itself | Focus the page title, plus one shared hand-off hook | P1 | M |
| [A11Y-02](#a11y-02) | Every screen has the same page title (WCAG 2.4.2) | One title from AppShell | P1 | S |
| [A11Y-07](#a11y-07) | Form errors aren't tied to their fields and don't take focus | Tie each error to its field, show it there and focus the first one | P2 | M |
| [UX-06](#ux-06) | Submit buttons stay disabled until unstated rules pass, and some editors ignore Enter | Disable only while empty, otherwise show messages | P2 | M |
| [UX-12](#ux-12) | Rating and flagging can send twice, and a double flag can notify reviewers twice | Busy state while sending; flag only once | P2 | S |
| [UX-19](#ux-19) | Fields lack name, autocomplete and spellcheck attributes | autoComplete off and spellCheck where it matters, no name | P3 | XS |
| [A11Y-10](#a11y-10) | Notices open screens through buttons, not links | Make each notice a link | P3 | XS |
| [A11Y-12](#a11y-12) | Bell reads '1 unread notices' with one notice | Singular label, and one shared test locator for the bell | P3 | XS |
| [UX-14](#ux-14) | Missing loading, error and empty states the audit listed | Add the missing states with existing components | P3 | S |
| [UX-03](#ux-03) | No warning before leaving unsaved changes | Data router plus one app-level guard | P2 | M |
| [A11Y-06](#a11y-06) | Filter results aren't announced to screen readers (WCAG 4.1.3) | A hidden live region that announces the result count after a filter change | P2 | S |
| [UX-15](#ux-15) | Date and number formatting: timestamps shown as their UTC day, hand-built formats, no translate='no' | Settle dates through UX-04, small fixes for the rest | P3 | S |
| [UX-11](#ux-11) | Undoing an 'Other' category can take back the wrong change or get stuck | Undo names the change it reverses (changeId; 409 on conflict) | P2 | S |
| [UX-16](#ux-16) | Typing re-renders whole pages, and Playbook blanks its results when the outcome changes | Memoize the pages; Playbook keeps its results while reloading | P3 | S |
| [UX-05](#ux-05) | The printed leadership summary has never been checked and is only partly tuned for print | Print CSS pass plus an automated print check | P2 | M |
| [UX-21](#ux-21) | Success-metric counts have known distortions | Role on each metric event, plus three small fixes and a note | P3 | M |
| [UX-22](#ux-22) | Ask conversation history trade-offs accepted at demo scale | Keep the conservative rule; fix three cheap gaps (rate limit, toast, sticky column) | P3 | S |
| [UX-23](#ux-23) | Log links: small gaps left by R-12 | Five small fixes to Log links | P3 | S |
| [UX-25](#ux-25) | Edge cases judged unreachable under the one-account setup (D35) | Fix items 1 and 5; record 2 and 4; decide 3 with UX-08 | P3 | S |
| [CNT-11](#cnt-11) | The downloaded leadership summary names the app's fonts but doesn't embed them | Embed the two fonts in the download | P3 | S |
| [ENG-22](#eng-22) | One 930 kB JavaScript bundle with no code splitting | Route-level lazy loading | P3 | S |

23 items: 3 XS, 13 S, 7 M.

#### Batch 5: approved changes that re-record parity

This batch needs decision 2. Group the work by screen family so each family is re-recorded once, with one reviewed diff:

| Screen family | Items |
|---|---|
| App shell, on every signed-in screen | A11Y-03 |
| Phone tables | A11Y-04 + UX-02 |
| Intervention and Team results pages | A11Y-05 + A11Y-08 |
| Interventions and Review queue tabs | A11Y-11 + UX-13 |
| Ask | UX-07 |
| Data-use notice | UX-20 |
| Playbook | CNT-01 |
| Copy | CNT-03 |
| Summary | CNT-04 |
| Home | CNT-05 |
| Team results | CNT-07 |

| ID | Issue | Fix | Priority | Effort |
|---|---|---|---|---|
| [A11Y-03](#a11y-03) | Account button's accessible name leaves out its visible initials (axe label-content-name-mismatch, 86 records) | Initials first in the name | P1 | S |
| [A11Y-04](#a11y-04) | Sideways-scrolling phone tables can't be scrolled from the keyboard (axe scrollable-region-focusable, 4 records) | A ScrollRegion that is focusable only while it scrolls | P1 | S |
| [UX-02](#ux-02) | On phones, the columns that matter sit off-screen in wide tables | Smallest fix per table; on Interventions, the result under the name on phones | P2 | M |
| [A11Y-05](#a11y-05) | Titles that look like headings aren't headings; Interventions rows lack a row header; the Help link has no current-page state | Make the titles real headings; add a caption, a row header and aria-current on Help | P2 | M |
| [A11Y-08](#a11y-08) | Intervention page on phones: keyboard and screen-reader order differs from what is shown | Choose the layout by screen width | P2 | M |
| [A11Y-11](#a11y-11) | Tab counts run into the tab name for screen readers ('With a verdict53') | A hidden separator between tab name and count | P3 | S |
| [UX-13](#ux-13) | Home's 'Needs attention' list and the Interventions 'Needs attention' tab count by different rules | One shared rule, Home's | P2 | S |
| [UX-07](#ux-07) | Filters, tabs and scroll position are lost on Back, reload or a shared link (Ask's open conversation survives a reload) | One URL-state hook for filters, tabs and the open conversation | P2 | M |
| [UX-20](#ux-20) | The data-use notice drops the utility bar and its Synthetic data badge | Shared entry bar | P3 | XS |
| [CNT-01](#cnt-01) | Playbook shows the same verdict counts three times and names the function three times | Drop the per-row bar and trim the labels | P2 | S |
| [CNT-03](#cnt-03) | Copy fixes held back by the PRD-wording rule | Typography plus one label | P3 | S |
| [CNT-04](#cnt-04) | Repeated facts and labels on the summary header, intervention pages and chart legend | Minimal trim: "Frozen" chip, print-only sheet tag, legend wording | P3 | S |
| [CNT-05](#cnt-05) | Home kicker carries the user's whole scope | Kicker 'Home', scope as a quiet line under the lede | P2 | S |
| [CNT-07](#cnt-07) | Team results key numbers don't share a right edge | A fixed-width suffix column so the numbers align | P3 | S |

14 items: 1 XS, 9 S, 4 M.

#### Batch 6: AI fix, full check and release

1. Make the prompt fix and its small paid probe (ENG-04).
2. Run the two consecutive full checks (ENG-05).
3. Finish the release checklist, the secrets scan and the clean-clone install (ENG-12).
4. Merge (ENG-09).
5. Make a new backup bundle.
6. Update the docs (ENG-15, ENG-24).

| ID | Issue | Fix | Priority | Effort |
|---|---|---|---|---|
| [ENG-04](#eng-04) | The FR-25 evaluation fails: acceptance scenario 4 missed in 3 of the last 4 runs | Narrow the clarify rule in the prompt | P1 | S |
| [ENG-05](#eng-05) | verify:full hasn't run on the redesigned UI | Two consecutive full runs, as the Definition of Done asks | P1 | M |
| [ENG-12](#eng-12) | Release checklist boxes in `EXECUTION_PLAN.md` are still open, and the recorded test counts are stale | Scan now, install check and Definition of Done later | P1 | S |
| [ENG-09](#eng-09) | The UX-audit and redesign branches are not merged into main | Two --no-ff merges into main | P2 | S |
| [ENG-15](#eng-15) | Docs drift after the UX audit and the redesign | One docs-only commit | P3 | S |
| [ENG-24](#eng-24) | The redesign's after results are recorded only in the chat | A new `design-review/RESULTS.md` with the after results | P3 | XS |

6 items: 1 XS, 4 S, 1 M.

#### Outside the code

| ID | Issue | Fix | Priority | Effort |
|---|---|---|---|---|
| [UX-10](#ux-10) | The F-27 restatement target and the audit's user hypotheses need human testers | Moderated sessions with volunteers | P2 | M |

1 items: 1 M.

## Part 3: Solutions by item

Each entry gives the recommended fix, its steps, the other options considered, what it does to the tests, and what it depends on. "Your decision" repeats the question from Part 1.

### Accessibility (A11Y)

<a id="a11y-01"></a>

#### A11Y-01 · Focus is lost after page changes and when a button hides or disables itself

**P1** · effort **M** · open · [register entry](open-issues-2026-11-01.md#a11y-01)

**Why it happens.** AppShell resets the scroll position when the path changes but never moves focus or announces the new page. Several components show their trigger only while the panel is closed, or disable it while the panel is open. They lack the focus hand-off that ModeSwitch, EntryRow and the Check-ins rows already have.

**Recommended (1. Focus the page title, plus one shared hand-off hook).** In two commits. (a) Route focus, built into the same AppShell effect as A11Y-02's page title. After an in-app navigation (never on the first load), focus the new page's h1 through a temporary tabindex='-1' that is removed on blur, using preventScroll. Some pages load their data before showing the h1 (Home, Interventions, Teams, Team results, Intervention detail, Leadership summary); for those, wait for the h1 with a MutationObserver on main. Leave focus alone if the page has already put it inside main (Check-ins ?intervention=, Menu ?entry=) or if the reader has moved on. (b) One useFocusHandoff hook, applied to eleven triggers: the seven listed (Edit wording, Approve for leaders, Add next quarter, Reset data, Library Edit, Menu row Edit, risk register Edit), plus New summary, Add option, Withdraw an entry and the answer that leaves the review queue. When a panel opens, focus its confirm button or first field. On Cancel or a failed save, return focus to the trigger. After a success that removes the trigger, focus the nearest remaining control: Download after approval, Reset data when Add next quarter disappears, the next open answer's first button in the review queue. Confirmation panels get role='group', aria-labelledby pointing at their question, and aria-describedby from the confirm button to the sentence that explains the result, as EntryRow does.

**Steps:**

1. `src/components/layout/AppShell.tsx:330-348`: add a ref on `<main>`. In the path effect, keep window.scrollTo(0, 0). Skip when the path equals the last one seen; this covers the first load and React StrictMode's second run. Remember document.activeElement. Then, if focus is on `<body>` or still on the remembered element, focus main's h1: set tabindex='-1' just before focusing, remove it on blur, and call focus({ preventScroll: true }). If no h1 exists yet, observe main with a MutationObserver; disconnect it on the next path change or after 10 s.
2. `src/components/ui/primitives.tsx`: add useFocusHandoff(open, { onOpen, onClose, fallback }), generalized from `ReviewQueuePage.tsx:417-426` and `MenuPage.tsx:433-446`. When open turns true and focus is on `<body>` or the trigger, focus onOpen. When it turns false and focus is on `<body>`, focus onClose, or fallback if that control is gone.
3. `src/pages/LeadershipSummaryPage.tsx` SummaryView (:178-330), Edit wording: when the draft opens, focus the Intro wording textarea (id wording-intro, :597); when it closes, focus Edit wording.
4. `src/pages/LeadershipSummaryPage.tsx` SummaryView, approval: when confirming starts, focus Approve and freeze; when it ends, focus Approve for leaders, or the Download link once the summary is approved. Give the panel at :293 role='group', aria-labelledby on its sentence, and aria-describedby on Approve and freeze.
5. `src/pages/LeadershipSummaryPage.tsx` Summaries (:121-137): New summary moves focus to the Quarter select in RequestForm (:146-176). On Cancel or once the summary is created, focus returns to New summary.
6. `src/pages/AdminPage.tsx` QuarterlyData (:301-421): add refs to both triggers and both confirm buttons, and use the hook for confirmAdd and confirmReset. Give the panels at :378 and :394 role='group' with aria-labelledby and aria-describedby. When no prepared quarter is left, fall back from Add next quarter to Reset data.
7. `src/pages/LibraryPage.tsx` EntryCard (:142-221): opening the editor focuses the Title input; Cancel or Save returns focus to Edit.
8. `src/pages/MenuPage.tsx` Options (:104-215): keep a ref map of each row's Edit button by option id. Opening the edit row focuses its first field (OptionForm gets an autoFocus prop); closing it focuses that row's Edit button.
9. `src/pages/MenuPage.tsx` MenuPage (:42-86): opening Add option focuses the Name input; closing returns focus to Add option.
10. `src/pages/ReviewQueuePage.tsx` RiskRegister (:572-643): use a ref map by risk id. Opening the edit row focuses the Likelihood select; closing focuses that row's Edit button.
11. `src/pages/ReviewQueuePage.tsx` Withdrawals (:468-568): opening the form focuses the Intervention type select; closing returns focus to Withdraw an entry.
12. `src/pages/ReviewQueuePage.tsx` Queue (:100-139): after a saved review removes an item, focus the next open item's Confirm button. If none is left, focus the empty state's 'Check the risk register' button.
13. Optional, same hook: in `src/pages/LogInterventionPage.tsx` LoggedPanel (:622-660), focus the 'Intervention logged' heading after a save. Its role='status' already announces it.
14. Test, route change (new `tests/e2e/focus.spec.ts`): after a nav click, the h1 is focused and the page title matches A11Y-02; after Back, the h1 is focused again.
15. Test, Leadership summary (as HR business partner): Edit wording focuses the Intro textarea and Cancel returns focus to Edit wording; Approve for leaders focuses Approve and freeze and Cancel returns focus to Approve for leaders. These tests need a Draft summary: serve one with page.route, or use the port-3101 server, whose key is deliberately invalid; its draft falls back to rule-based wording and calls no model.
16. Test, Administration: opening Add next quarter or Reset data focuses the confirm button, and Cancel returns focus to the trigger. Never confirm, so the shared e2e database keeps its date.
17. Test, Library, Menu (row Edit and Add option) and Risk register: opening focuses the first field, and Cancel returns focus to the trigger.
18. Re-run the existing focus tests: `check-ins.spec.ts`, `interventions.spec.ts`, `menu.spec.ts`, `review.spec.ts` and `accounts.spec.ts`.
19. Run npm run test:parity: all 100 tests should pass with the baseline unchanged.

**Options considered:**

- **1. Focus the page title, plus one shared hand-off hook** **(recommended)** · effort M. Route changes: in AppShell's path effect, after an in-app navigation, focus main's h1 through a temporary tabindex that is removed on blur. While the page loads, wait for the h1. Never override focus that a page has already placed inside main. Panels: a useFocusHandoff hook in `primitives.tsx`, generalized from ModeSwitch and EntryRow, applied to all ten triggers. *Risk:* Low. The rule 'leave focus a page has already placed inside main' must keep Check-ins ?intervention= and Menu ?entry= working. Only the Check-ins case is covered by an in-app e2e click (`interventions.spec.ts:48-59`); the Menu ?entry= test opens the page with page.goto, a full load where the route focus never runs, so add an in-app case. After keyboard navigation, keyboard users see the global focus ring around the title. *Trade-offs:* The standard single-page-app pattern. No parity record changes. Needs new e2e tests and touches six files.
- **2. Announce only, keep triggers enabled** · effort S. A polite hidden live region in AppShell reads the new page title. Triggers stay enabled as aria-expanded toggles, as Correct and Stop on Intervention detail already are, so focus stays on them. *Risk:* Only half a fix. Focus still falls to the page when the clicked link or the Edit, New summary or Add option button disappears, and opened panels are not announced. *Trade-offs:* Fewer focus moves, but keyboard users still have to Tab past Download and Print to reach the Approve confirmation.
- **3. Focus `<main>` on route change** · effort S. Same as the first option, but focus the main landmark (with a temporary tabindex) instead of the h1. *Risk:* Some screen readers then read the whole main region, or only say 'main landmark', which tells the user less than the page title. *Trade-offs:* No need to wait for the h1, but less informative.

**Checker's notes.** (1) The Select primitive (`src/components/ui/primitives.tsx:265-282`) accepts no ref and no autoFocus. Three steps focus a Select: the Quarter select (`LeadershipSummaryPage.tsx:165`), the Likelihood select (`ReviewQueuePage.tsx:673`) and the Intervention type select (`ReviewQueuePage.tsx:538`). Select needs an autoFocus prop (React focuses on mount without writing a DOM attribute, so parity is unaffected), or a wrapper ref with querySelector('select'). (2) Step 1's rule, taken literally ('focus is on `<body>` or still on the remembered element'), would take focus away from an element that a page focuses in a mount effect of the same commit, because child effects run before AppShell's. Keep the explicit 'focus already inside main' check from the recommended text. No page does this today: the Check-ins, Menu and Home focus effects all run after their data loads. (3) Add an in-app Home → Menu ?entry= case to `focus.spec.ts`. (4) Minor: the port-3101 server does send the draft request. `llm.ts:76-78` treats any key as available. The invalid key is refused and draftWording falls back to template wording (`summaries.ts:53-74`), so nothing is billed. The draft lands in the `db/e2e.db` that 3100 also uses (`playwright.config.ts:5`, :21-22).

**Tests and parity.** Parity: no record should change, so no re-baseline is needed. The screen records are taken after a full page load and before any click. The h1's tabindex exists only while the h1 holds focus after an in-app navigation, and the new group attributes render only while a panel is open. The flows check URLs, aria-current and that h1s are visible; moving focus does not affect those checks. e2e: a new `tests/e2e/focus.spec.ts`. The existing focus checks should keep passing (`check-ins.spec.ts:30-35`, `interventions.spec.ts:47-68`, `menu.spec.ts:23-58`, `review.spec.ts:49-52`, `accounts.spec.ts:128-182`), since the route focus leaves alone any focus a page has already placed inside main. Unit and integration: none. PRD wording and the privacy minimum are untouched; no visible text is added.

**Depends on.** A11Y-02 (same AppShell effect; ship them together). Not blocked by ENG-03, since no parity record changes, but the looks-only list in `.claude/skills/gallup-design-system/SKILL.md:12-15` (keyboard behavior, ARIA attributes) needs the next-phase exception that this plan grants. Coordinate with UX-03 (the unsaved-changes guard touches the same edit flows) and UX-07 (scroll restoration on Back; preventScroll keeps the two independent). Test runs need ENG-06's memory headroom and a scratch DATABASE_URL (ENG-07).

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** (1) After an in-app page change, should focus move to the new page's title (recommended), or stay where it is, with only a hidden announcement of the page name? (2) When a confirmation opens, focus its confirm button, as reviewer modes already do (recommended for Approve for leaders and Add next quarter). For the destructive Reset data, use the same rule (recommended, for consistency) or focus Cancel instead? (3) After keyboard navigation, keyboard users will see the standard green focus ring around the title. Keep it (recommended, no CSS change) or hide it on headings?

<a id="a11y-02"></a>

#### A11Y-02 · Every screen has the same page title (WCAG 2.4.2)

**P1** · effort **S** · open · [register entry](open-issues-2026-11-01.md#a11y-02)

**Why it happens.** This is a single-page app, and nothing replaces the static title from `index.html` after a route change.

**Recommended (1. One title from AppShell).** A pure pageTitle() in `shared/access.ts`, applied in AppShell's path effect (shared with A11Y-01), plus one-line effects on Sign in and the data-use notice.

**Steps:**

1. `shared/access.ts`: add SCREEN_NAMES: Record`<Screen, string>` with Home, Ask, Interventions, Log intervention, Check-ins, Team results, Playbook, Leadership summary, Review queue, Data guide, Library, Menu and Administration. Add pageTitle(path, screens), returning '`<name>` · ImpactLoop' for a screen; 'IL-nnnn · Interventions · ImpactLoop' for /interventions/IL-nnnn; 'Team `<id>` · Team results · ImpactLoop' for /teams/`<id>` (team names are 'Team `<id>`', `server/data/org.ts:52`); 'Page not found · ImpactLoop' for an unknown path; 'Not available · ImpactLoop' for a screen the role cannot open.
2. `src/components/layout/AppShell.tsx`: build the NAV labels from SCREEN_NAMES so the two lists cannot drift, and set document.title = pageTitle(pathname, user.screens) in the effect at :332, with pathname and user.screens as dependencies.
3. `src/pages/LoginPage.tsx` and `src/pages/WelcomePage.tsx`: add a useEffect that sets 'Sign in · ImpactLoop' and 'Data-use notice · ImpactLoop'. 'Data-use notice' is the PRD's name for that page.
4. Keep `index.html:9` as the title shown before the script runs.
5. Tests: a new `tests/unit/page-title.test.ts` covering every screen, detail ids, not found and not available. In `tests/e2e/screens.spec.ts`, add await expect(page).toHaveTitle(...) to expectScreen() so every role's screens are checked. A11Y-01's focus test checks the title after a nav click.

**Options considered:**

- **1. One title from AppShell** **(recommended)** · effort S. A pure pageTitle(path, screens) function in `shared/access.ts`. It uses the nav names and adds the id on detail pages. AppShell sets document.title from it in its path effect; Sign in and the data-use notice each set their own title in a one-line effect. *Risk:* Very low. *Trade-offs:* One place to maintain, and unit-testable. Detail pages carry the id, not the team or intervention type.
- **2. React 19 `<title>` in each page** · effort M. Each page renders a `<title>` from its own data, for example 'Weekly one-on-ones on Team C · ImpactLoop'. *Risk:* `index.html`'s static `<title>` has to go, or the document ends up with two titles. Titles also change once the data loads. *Trade-offs:* Richer titles, but about 18 files to change.
- **3. Title from the h1 text** · effort S. Once the page's h1 appears, set document.title to its text plus ' · ImpactLoop'. This can reuse A11Y-01's observer. *Risk:* The h1s are sentences ('Keep ImpactLoop running', 'Did we do what we said we would?') that don't name the screen. *Trade-offs:* Automatic, but less clear in tabs and history.

**Tests and parity.** Parity: none. The ARIA snapshots cover `<body>`, the inventory lists controls, and axe's document-title rule already passes. Run npm run test:parity once to confirm. e2e: toHaveTitle checks in `screens.spec.ts`. Unit: one new test of a pure function. PRD wording: titles reuse the existing screen names. The PRD calls the Library 'Reference library', which is also the page's own eyebrow. No causal words; the privacy minimum is untouched.

**Depends on.** A11Y-01 (same effect). Not blocked by ENG-03.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** Confirm the format '`<screen>` · ImpactLoop', with the id on detail pages ('IL-1042 · Interventions · ImpactLoop', 'Team C · Team results · ImpactLoop') (recommended), rather than data-rich titles per page (option 2). Small sub-choice: title the Library page 'Library' (the nav name; recommended) or 'Reference library' (the PRD name).

<a id="a11y-03"></a>

#### A11Y-03 · Account button's accessible name leaves out its visible initials (axe label-content-name-mismatch, 86 records)

**P1** · effort **S** · open · [register entry](open-issues-2026-11-01.md#a11y-03)

**Why it happens.** The button's accessible name comes from an aria-label with the full name and role, while its only visible text is the initials. The visible label is therefore not part of the accessible name.

**Recommended (1. Initials first in the name).** Aria-label={`${user.initials}, ${user.name}, ${user.roleLabel}`}, which reads 'JE, Jordan Ellery, HR business partner'. It keeps ', ', so the /,\\s/ locators still match. `support.ts:40` drops its ^ anchor.

**Steps:**

1. `src/components/layout/AppShell.tsx:222`: aria-label={`${user.initials}, ${user.name}, ${user.roleLabel}`}, with no parentheses.
2. `tests/parity/support.ts:40`: match new RegExp(`${DEMO.name},`) without the ^ anchor. `design-review/shoot.ts` reuses this act.
3. Run `tests/e2e/accounts.spec.ts` and `tests/e2e/auth.spec.ts`. signOut in `fixtures.ts:61` finds the button by /,\\s/.
4. Re-baseline in its own commit (see ENG-03). In PowerShell: `$env:PARITY_UPDATE='1'`; npx playwright test -c `tests/parity/playwright.config.ts` --project=desktop --project=phone --no-deps; Remove-Item Env:PARITY_UPDATE. `support.ts:15` reads PARITY_UPDATE. --no-deps skips the notice project (signIn accepts the notice itself, `support.ts:99-105`), so the four sign-in and notice records stay untouched.
5. After the re-record, restore the hand-written 'Last sign-in' regex at `tests/parity/baseline/aria/admin-admin-desktop.yml:39-40` and `admin-admin-phone.yml:39-40`. A re-record overwrites it with today's date.
6. Review git diff tests/parity/baseline: it should show only the button name, its aria-label and the removed label-content-name-mismatch entries. Then run npm run test:parity twice without PARITY_UPDATE.
7. Update `design-review/BASELINE.md:61` (86 to 0) and record the re-baseline (date, reason, records) in D58, `EXECUTION_PLAN.md:64`.

**Options considered:**

- **1. Initials first in the name** **(recommended)** · effort S. aria-label={`${user.initials}, ${user.name}, ${user.roleLabel}`}, which reads 'JE, Jordan Ellery, HR business partner'. It keeps ', ', so the /,\\s/ locators still match. `support.ts:40` drops its ^ anchor. *Risk:* Low. Every signed-in record changes (86 ARIA, 86 inventory and 86 axe records), so the fix needs the ENG-03 re-baseline. `support.ts:40` must change in the same commit; otherwise the user-menu screen and its screenshot cannot open the menu. *Trade-offs:* Meets WCAG 2.5.3 in substance: voice-control users can say what they see. Screen readers hear the initials before the name.
- **2. Hide the initials, keep the spoken name** · effort S. aria-hidden on the initials span, no aria-label, and an sr-only span that reads 'Jordan Ellery, HR business partner'. *Risk:* axe passes, since the rule only checks controls named by aria-label or aria-labelledby. But the visible 'JE' is still missing from the name, so voice control by what is on screen still fails. *Trade-offs:* The ARIA names stay the same, but 86 ARIA snapshots change (the 'JE' child disappears), 86 inventories change and 86 axe records lose the rule. Option 2 therefore needs the same 86-record ARIA re-record as option 1.
- **3. Initials in parentheses** · effort XS. 'Jordan Ellery (JE), HR business partner'. *Risk:* Doesn't pass: axe 4.14 strips text in parentheses before matching, so all 86 failures stay. *Trade-offs:* Not viable. Listed only because the earlier notes suggested it.

**Checker's notes.** Step 6's expected diff is incomplete. A PARITY_UPDATE run rewrites every axe file (`support.ts:209-213`), so `hrbp-menu-desktop.json` and `hrbp-menu-phone.json` (target-size, 10 nodes each) and `manager-home-desktop.json` (target-size, 2 nodes) also lose their target-size entries. The redesign already fixed these (22 to 0, transcript line 11841, and `axe-now.json` has none). Expect those three removals as well. Parity's axe check fails only when violations increase (`support.ts:198`), so rewriting the 86 axe records is needed only for ENG-19's lock at 0.

**Tests and parity.** Parity: a deliberate re-baseline in its own reviewed commit, covering 86 ARIA snapshots (button name), 86 inventories (name and aria-label) and 86 axe records (rule gone). e2e: no locator change apart from `support.ts:40`; run `accounts.spec.ts` and `auth.spec.ts`. Unit and integration: none. PRD wording and the privacy minimum are untouched.

**Depends on.** ENG-03: an approved re-baseline rule that amends D58 (`EXECUTION_PLAN.md:64`), `DESIGN.md:182-184` and `.claude/skills/gallup-design-system/SKILL.md:27` ('Never update tests/parity/baseline'). ENG-19: re-recording locks the axe count at 0. Batch with A11Y-04, A11Y-05, A11Y-08 and A11Y-11 so that one reviewed parity run covers all of them; see ENG-06 on memory.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** Approve the spoken name 'JE, Jordan Ellery, HR business partner' and the re-record of the 86 records (recommended)? The alternative is option 2: axe passes, but voice control by the visible initials still fails.

<a id="a11y-04"></a>

#### A11Y-04 · Sideways-scrolling phone tables can't be scrolled from the keyboard (axe scrollable-region-focusable, 4 records)

**P1** · effort **S** · open · [register entry](open-issues-2026-11-01.md#a11y-04)

**Why it happens.** On phones, wide tables scroll sideways inside overflow-x-auto wrappers. When the table holds no link or button, nothing in the scrolling area can take keyboard focus, so keyboard users can't scroll the hidden columns into view.

**Recommended (1. A ScrollRegion that is focusable only while it scrolls).** For the three flagged wrappers. If UX-02 needs the same component for other wide tables, it can reuse it.

**Steps:**

1. `src/components/ui/primitives.tsx`: add ScrollRegion({ label, className, children }), a div with overflow-x-auto and focus-visible:-outline-offset-2. A ResizeObserver on the div and its first child, as in useEdgeFade, sets scrolls = scrollWidth &gt; clientWidth + 1. Only while scrolls is true does the div get tabIndex={0}, role='region' and aria-label={label}.
2. `src/pages/AdminPage.tsx:122` becomes `<ScrollRegion label='Accounts' className='relative'>`.
3. `src/pages/MenuPage.tsx:141` becomes `<ScrollRegion label='Menu options'>`.
4. `src/pages/LeadershipSummaryPage.tsx:440` becomes `<ScrollRegion label='Results by intervention type' className='-mx-6 mt-5 px-6 sm:mx-0 sm:px-0'>`.
5. e2e: a new test in `tests/e2e/accessibility.spec.ts` at 390x844, on /admin and /menu as administrator and on /summary as HR business partner: Tab reaches the region, and ArrowRight raises its scrollLeft. The e2e database starts with no leadership summary, so the /summary case must create one first, either on the port-3101 server (template wording) or with page.route on /api/summaries. At 1440x900 the wrappers have no tabindex.
6. Re-baseline the phone records admin-admin, admin-menu, hrbp-menu (its table also scrolls), hrbp-summary and leader-summary, with `PARITY_UPDATE=1`, --project=phone --no-deps -g 'admin-admin|admin-menu|hrbp-menu|hrbp-summary|leader-summary'. Then restore the admin-admin 'Last sign-in' regex lines (`aria/admin-admin-phone.yml:39-40`). Check that the diff shows only the new region and its inventory entry, the 4 removed scrollable-region-focusable entries, and the removed target-size entry (10 nodes) in `axe/hrbp-menu-phone.json`, which the redesign already fixed.
7. Update `design-review/BASELINE.md:63` (4 to 0).

**Options considered:**

- **1. A ScrollRegion that is focusable only while it scrolls** **(recommended)** · effort S. A new primitive in `primitives.tsx`: a wrapper that measures scrollWidth &gt; clientWidth with a ResizeObserver on itself and its table. Only while that holds does it get tabIndex=0, role='region' and an aria-label. When focused it shows the global :focus-visible ring, drawn inside the edge with focus-visible:-outline-offset-2 for the edge-to-edge summary table. *Risk:* Low: one extra state update after mount. At tablet widths the region appears wherever the table overflows. *Trade-offs:* Desktop tab order is unchanged; only phone records change.
- **2. Always focusable** · effort XS. Unconditional tabIndex=0, role='region' and aria-label on the three wrappers. *Risk:* Adds a dead tab stop on desktop, where nothing scrolls. The desktop and phone records of 5 screens change (10 records). *Trade-offs:* Simplest code, but a worse desktop keyboard path.
- **3. Restack the tables on phones** · effort L. Render the rows as blocks below sm. *Risk:* D59 rejected this to keep table semantics. It is a large design change and overlaps UX-02. *Trade-offs:* Removes the scrolling altogether, at a high cost.

**Checker's notes.** Minor: useEdgeFade observes only the element itself plus its scroll event (`primitives.tsx:179-182`), not a first child. Observing the wrapper is enough for viewport changes. Add the table only if its width can change after mount.

**Tests and parity.** Parity: re-record 5 phone records. Each ARIA snapshot gains a named region and each inventory gains one focusable div; the axe records of 4 screens lose scrollable-region-focusable. Desktop records stay identical: nothing overflows at 1440, which is why axe flags only phone records. e2e: one new phone test. Unit and integration: none. PRD wording: three new region names, with no causal words. The privacy minimum is untouched.

**Depends on.** ENG-03. UX-02: if phones get a different table layout, reuse ScrollRegion there instead of reworking the tables twice. ENG-19.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** Approve keyboard stops on these phone tables, only while they scroll sideways, named 'Accounts', 'Menu options' and 'Results by intervention type', with a re-record of 5 phone records (recommended)? The alternative is always-focusable wrappers that add a desktop tab stop (option 2).

<a id="a11y-05"></a>

#### A11Y-05 · Titles that look like headings aren't headings; Interventions rows lack a row header; the Help link has no current-page state

**P2** · effort **M** · open · [register entry](open-issues-2026-11-01.md#a11y-05)

**Why it happens.** Section titles were built as styled `<p>` and `<span>` elements, some of them inside `<summary>`, where a heading loses its role. Two lists and one table have no heading or caption, the Team cell on Interventions is a `<td>`, and Help shows the current page by color alone.

**Recommended (1. Headings with the existing patterns).** Visible titles become h2 with the same classes: the two on Ask, Intervention details, the Correct and Stop form titles, and Administration's current date. Disclosures get an sr-only h2 just before `<details>`, the Check-ins pattern; this goes in the shared Disclosure components of Intervention detail and Team results, and before Home's dashboard and the Review queue lists. Menu gets an sr-only caption, the Team cell on Interventions becomes a row header, and Help gets aria-current.

**Steps:**

1. `src/pages/AskPage.tsx:331` and :373: `<p>` becomes `<h2>` with the same classes. The sections keep their aria-label, so the region names the tests use stay the same.
2. `src/pages/HomePage.tsx`: add `<h2 className='sr-only'>`Intervention dashboard`</h2>` just before the `<details>` at :317.
3. `src/pages/InterventionDetailPage.tsx`: :165 `<p>` becomes `<h2>`. Disclosure (:182-195) returns &lt;&gt;`<h2 className='sr-only'>`{eyebrow}`</h2>``<details …/>``</>`. sr-only's border-width: 0 outranks Tailwind v4's zero-specificity divide-y rule, so the ruled lists look the same. :432 and :501 `<p>` become `<h2>`.
4. `src/pages/TeamResultsPage.tsx` Disclosure (:92-109): the same sr-only h2 before `<details>`.
5. `src/pages/AdminPage.tsx:362`: `<p>` becomes `<h2>` with the same classes. The 'Quarterly data' line above it stays the quiet label, as in CardHeader.
6. `src/pages/ReviewQueuePage.tsx`: add `<h2 className='sr-only'>`Open answers`</h2>` before the Card at :107, and `<h2 className='sr-only'>`Reviewed answers`</h2>` before the `<details>` at :126.
7. `src/pages/MenuPage.tsx:142`: add `<caption className='sr-only'>`Menu options`</caption>` as the table's first child.
8. `src/pages/InterventionsPage.tsx:216`: `<td>` becomes `<th scope='row' className='sticky left-0 z-10 bg-canvas py-4 pl-0 pr-3 text-left font-normal max-sm:shadow-edge-r'>`.
9. `src/components/layout/AppShell.tsx:110-118`: add const helpCurrent = pathname.startsWith('/library') && (user.role === 'hrbp' || user.role === 'manager'); use it for the color at :114, and add aria-current={helpCurrent ? 'page' : undefined}.
10. Run npm run design:shoot -- after on the changed screens to confirm that nothing looks different.
11. Re-baseline the affected records in one reviewed commit; see test_impact. Restore the admin-admin regex lines afterwards.
12. Optional: make Ask's multi-team answer titles (`AskPage.tsx:625`) h2, to match the verdict h2 that single answers already have (`verdict.tsx:89`).

**Options considered:**

- **1. Headings with the existing patterns** **(recommended)** · effort M. Visible titles become h2 with the same classes: the two on Ask, Intervention details, the Correct and Stop form titles, and Administration's current date. Disclosures get an sr-only h2 just before `<details>`, the Check-ins pattern; this goes in the shared Disclosure components of Intervention detail and Team results, and before Home's dashboard and the Review queue lists. Menu gets an sr-only caption, the Team cell on Interventions becomes a row header, and Help gets aria-current. *Risk:* Low. The global h1-h3 base style in `global.css:28-35` (serif, 600, ink, balanced wrapping) matches the current classes, so no visual change is expected; confirm with design:shoot. About 44 ARIA and 4 inventory records need re-recording. *Trade-offs:* Reuses patterns already in the repo; screen-reader heading navigation reaches every section.
- **2. Headings inside `<summary>`** · effort S. Wrap the disclosure titles in h2 or h3 inside the `<summary>`. *Risk:* Some browser and screen-reader pairs flatten summary content, so the heading is lost. The repo already chose the outside pattern (comment at `CheckInsPage.tsx:178-179`). *Trade-offs:* No hidden duplicate text, but unreliable.
- **3. Visible titles only** · effort S. Only the `<p>`-to-`<h2>` swaps, the row header and aria-current; no sr-only headings and no caption. *Risk:* The disclosures and the Menu and Review queue lists stay out of reach of heading navigation. *Trade-offs:* Fewer records to re-record.

**Checker's notes.** If the 'Open answers' heading should also mark the empty state, place it before the switch between the open list and the empty state. Then the two reviewer-review records change as the test_impact assumes.

**Tests and parity.** Parity: about 42 ARIA records change: Ask 8, Home 8 (including notices-open and user-menu-open), Intervention detail 8, Team results 6, Interventions 6, Menu 4 and Administration 2. The two Review queue records stay the same: the parity database's queue is empty, so the new headings never render there. The inventories of hrbp-library and manager-library, at both sizes, gain aria-current on Help (4 records); Playwright's snapshots don't print aria-current. A PARITY_UPDATE re-record rewrites the axe file of every re-recorded screen. hrbp-menu-desktop and hrbp-menu-phone (target-size, 10 nodes each) and manager-home-desktop (target-size, 2 nodes) lose entries the redesign already fixed. e2e: no locator collisions were found among the getByRole('heading') uses (accounts, first-run, log-decision, menu, metrics, planted, team-results). `helpers.ts:28` homeTeams() reads row headers on Home only, so the new Interventions row header doesn't affect it. Unit and integration: none. PRD wording: only existing visible labels are reused. The privacy minimum is untouched.

**Depends on.** ENG-03. A11Y-08 changes the layout of the same two pages (Intervention detail and Team results): do it first or in the same pass. UX-02: the pinned Team column keeps its sticky classes on the new th.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** Approve the headings, caption, row header and aria-current, with a re-record of about 42 ARIA and 4 inventory records (recommended)? Sub-choice for the hidden disclosure headings: the short label, such as 'Show your work' (recommended), or the longer serif title, such as 'Data, method and rules behind this result'.

<a id="a11y-06"></a>

#### A11Y-06 · Filter results aren't announced to screen readers (WCAG 4.1.3)

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#a11y-06)

**Why it happens.** Filtering redraws the list in place on every change without any status message, and the empty-state swap is not a live region.

**Recommended (1. A hidden live region that speaks only after a change).** A persistent `<div aria-live='polite' aria-atomic='true' className='sr-only'>` next to each list. It is empty on load and is filled 500 ms after the reader changes a filter or the search, with '12 interventions shown' or the empty state's title. With no text on load, this generic div adds nothing to the ARIA snapshot or the inventory.

**Steps:**

1. `src/pages/InterventionsPage.tsx`: add const [changed, setChanged] = useState(false). Set it to true in setParam for any key except 'view' (:82-88), in searchTeam (:89-92) and in showAll (:93-96).
2. `src/pages/InterventionsPage.tsx`: text = changed ? (shown.length ? plural(shown.length, 'intervention') + ' shown' : view.empty.title) : ''. Show it 500 ms after the last change, with a small setTimeout effect. Render `<div aria-live='polite' aria-atomic='true' className='sr-only'>`{text}`</div>` right after the filter row (:169), outside the tabpanel's switch between the table and EmptyState.
3. `src/pages/TeamsPage.tsx`: the same flag, set in the Unit, Function and Team handlers and in Show all teams. The text is plural(shown.length, 'team') + ' shown', or 'No teams match these filters'. Render the region right after PageHeader, outside the switch between the grid and EmptyState (:45-70).
4. Tests in `tests/e2e/interventions.spec.ts`: after typing 'Team C', the live region matches /^\\d+ interventions? shown$/; after a search that matches nothing, it reads 'No interventions match these filters'. Add a similar Teams test. npm run test:parity stays green.

**Options considered:**

- **1. A hidden live region that speaks only after a change** **(recommended)** · effort S. A persistent `<div aria-live='polite' aria-atomic='true' className='sr-only'>` next to each list. It is empty on load and is filled 500 ms after the reader changes a filter or the search, with '12 interventions shown' or the empty state's title. With no text on load, this generic div adds nothing to the ARIA snapshot or the inventory. *Risk:* Low. Announcements depend on how each screen reader queues them. *Trade-offs:* Parity stays green; there is no visual change.
- **2. A role='status' count, always rendered** · effort XS. An sr-only role='status' line that holds the count from the first load. *Risk:* Changes 10 ARIA records of 5 screens (hrbp-interventions, hrbp-interventions-improvements, manager-interventions, hrbp-teams and manager-teams, at two sizes) and so needs ENG-03. *Trade-offs:* Simplest code, but more re-recording.
- **3. A visible 'Showing N of M' line** · effort S. A visible count under the filters. *Risk:* A design change that also alters the parity records. *Trade-offs:* Helps sighted users too, but needs design sign-off.

**Checker's notes.** Keep the region a `<div>`, as the steps say. The Ask pattern it cites is a `<p>` (`AskPage.tsx:290`), and that empty paragraph appears in the snapshot (`aria/hrbp-ask-desktop.yml:46` '- paragraph'). A `<p>` would change the 10 Interventions and Teams records. In the new tests, scope the locator to main, since the toast container (`Toast.tsx:19`) and Ask also carry aria-live='polite'.

**Tests and parity.** Parity: none. On load the region is an empty generic div, and Playwright's snapshots print no generic nodes; none appears in any baseline. It isn't a control either. Run test:parity to confirm. e2e: new assertions. Unit: none. PRD wording: new hidden text with no causal words. Privacy minimum: these are counts of listed interventions or teams, not team results, and the tabs already show such counts.

**Depends on.** UX-16: typing re-renders whole pages, and the 500 ms delay keeps announcements calm. UX-07: only the reader's own edits are announced, not Back or Forward. Not blocked by ENG-03.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** None beyond approving the fix.

<a id="a11y-07"></a>

#### A11Y-07 · Form errors aren't tied to their fields and don't take focus

**P2** · effort **M** · open · [register entry](open-issues-2026-11-01.md#a11y-07)

**Why it happens.** These forms predate D41's field-level error pattern. They show one alert, mark fields invalid without pointing them at it (or not at all), and leave focus on the submit button.

**Recommended (1. Link, place and focus).** With FieldError and invalidProps moved to `src/components/ui/fields.tsx` so UX-06 can reuse them.

**Steps:**

1. Move FieldError and invalidProps from `src/pages/LogInterventionPage.tsx:76-104` into a shared `src/components/ui/fields.tsx` and add an id-prefix argument. The Log form keeps its behavior.
2. `src/pages/MenuPage.tsx` OptionForm (:218-333): problem() returns { field, message }, where field is name, description, definitionOfDone, focusItem or outcome. Render the message under that field, with an id from useId(). Give that control aria-invalid and aria-describedby, and focus it on submit (refs). Add aria-[invalid=true]:border-danger to the control class at :23. Keep the Alert at :322 for server errors only.
3. `src/pages/LoginPage.tsx`: give the alert at :72 id='login-error'. While error is set, both inputs (:49 and :61) get aria-describedby='login-error'. On an error, focus the first empty field, otherwise Email, using refs and no new permanent ids.
4. `src/pages/InterventionDetailPage.tsx` StopForm (:475-522): FormError takes an id. While an error shows, the date input at :507 gets aria-invalid and aria-describedby, and it takes focus on the error. CorrectForm (:390-473): on a server error, focus its FormError (tabIndex -1).
5. `src/pages/LeadershipSummaryPage.tsx` SummaryView fail() (:194-200): after a failed save, focus the first Words textarea with problems (ids wording-`<part>`, :597), otherwise the alert at :307 (tabIndex -1).
6. Test, `tests/e2e/menu.spec.ts`: submitting an empty Add option focuses Name, which has aria-invalid=true and is described by the message.
7. Test, `tests/e2e/auth.spec.ts`: an empty submit focuses Email, which is described by the alert. Keep the wrong-password test at :4-12.
8. Test, intervention Stop form: clearing the stop date and submitting focuses the date input, which has aria-invalid.
9. Test, summary wording: saving a wording with a banned causal phrase focuses the Intro textarea. Get a Draft summary from page.route or from the invalid-key server on port 3101, so no model is called.

**Options considered:**

- **1. Link, place and focus** **(recommended)** · effort M. Menu: one message at a time, shown under the failing field. That control gets aria-invalid and aria-describedby and takes focus; a red rule marks it. Login: both fields point at the alert while it shows; focus moves to the first empty field, otherwise Email. Stop: the date input is linked to its error and takes focus. Summary: after a failed save, focus the first textarea with problems, otherwise the alert. *Risk:* Low. Ids and attributes exist only while an error shows, so parity is unaffected. *Trade-offs:* Small changes that reuse D41's helpers.
- **2. A full D41 port** · effort M. The Menu form checks every field at once and shows a message under each, using FieldError and invalidProps moved into a shared module. *Risk:* Low; more code. *Trade-offs:* Matches the Log form exactly, but the Menu form can then show several messages at once.
- **3. Focus only** · effort XS. On an error, move focus to the alert and change nothing else. *Risk:* The fields are still not described by the error, so WCAG 1.3.1 stays only partly met. *Trade-offs:* Cheapest option, and not a full fix.

**Checker's notes.** Minor. On server-side failures (a wrong password, a failed wording save) the button is disabled while busy, and this codebase's own comments say focus falls to the page in that state (`MenuPage.tsx:441`, `AppShell.tsx:37`). Focus may therefore be on `<body>` rather than on Sign in or Save; the fix is the same. The wording test can save on port 3100 without a model call, since checkWording is rule-based (`summaries.ts:31-50`); only creating the draft calls the model.

**Tests and parity.** Parity: none. The Log form's error state is recorded (hrbp-log-problems, desktop and phone), and its inventories hold 57 aria-describedby 'log-error-…' references each. Moving FieldError and invalidProps into `fields.tsx` must keep the log-error-`<field>` ids exactly, or those two records fail.: the sign-in records are taken before submitting, and the Menu, Stop and wording editors are closed. The new attributes and ids exist only while an error shows. Don't add permanent ids to inputs, since the inventory keeps the 'id' attribute. e2e: the new cases above. Unit: none. PRD wording: existing messages only; the summary check still rejects causal wording. The privacy minimum is untouched.

**Depends on.** UX-06: the same forms pre-disable Save; reuse `fields.tsx` there. UX-12: the flag form's errors (`verdict.tsx`). UX-19: name and autocomplete on the same inputs. Not blocked by ENG-03.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** For the Menu option form: one message at a time under the failing field (recommended, the smallest change), or every problem at once, each under its own field, like the Log form (D41)?

<a id="a11y-08"></a>

#### A11Y-08 · Intervention page on phones: keyboard and screen-reader order differs from what is shown

**P2** · effort **M** · open · [register entry](open-issues-2026-11-01.md#a11y-08)

**Why it happens.** Below lg, both columns become display: contents and CSS order rearranges the cards. That changes only what is drawn: the DOM order, and with it Tab and reading order, stays column by column.

**Recommended (1. Choose the layout by screen width).** For both pages.

**Steps:**

1. New `src/lib/media.ts`: useMediaQuery(query) built on useSyncExternalStore over window.matchMedia, subscribed to 'change'. Export useWide() for '(min-width: 64rem)', Tailwind's lg breakpoint.
2. `src/pages/InterventionDetailPage.tsx:104-152`: build the verdict, chart, next step, details and the two ruled lists once. On wide screens, render today's two columns without the contents and order-\* classes. Otherwise, render one column in today's phone order: verdict, next step, chart, details, the aside list, then the main list. Keep max-lg:-mt-8 max-lg:border-t-0 so the two lists still read as one.
3. `src/pages/TeamResultsPage.tsx:73-84`: the same approach, with the phone order outcomes, items, interventions, discussion, trends.
4. Update the layout comments. Run npm run design:shoot -- after on the intervention and team screens at 390 and 1440 to confirm that both pages look unchanged.
5. e2e at 390x844: on /interventions/IL-1042, Tab reaches 'Log the same intervention for more teams' before the 'Show your work' summary. On /teams/C, the outcomes come before the items table in reading order.
6. Re-baseline the phone records hrbp-intervention-IL-1042, -IL-1051, -IL-1077, manager-intervention-IL-1050, hrbp-team-C and manager-team-G. Desktop records must not change.

**Options considered:**

- **1. Choose the layout by screen width** **(recommended)** · effort M. A useMediaQuery('(min-width: 64rem)') hook (useSyncExternalStore over matchMedia) in src/lib. On wide screens, render today's two columns unchanged. On phones, render one column in today's phone order: verdict, next step, chart, details, the aside list, then the main list. For Team results: outcomes, items, interventions, discussion, trends. Each card is built once, and the layout places it. *Risk:* Crossing 1024 px (for example, rotating a tablet) remounts the cards and closes any open disclosures. Phones lose the complementary landmark. *Trade-offs:* Both looks stay exactly as they are, and desktop records don't change.
- **2. Duplicate the cards that move** · effort S. Render NextStepCard and DetailsCard twice (and for Team results, Outcomes and Trends), using lg:hidden and max-lg:hidden. *Risk:* Duplicate markup and charts. getByText locators could match twice under strict mode, and the Trends charts would mount while hidden. *Trade-offs:* CSS only, but heavier pages.
- **3. R-06-style grid placement** · effort M. Put the DOM in phone order and place items with an explicit lg grid. *Risk:* Grid rows tie the two columns together, which opens gaps on desktop: a visible design change, and desktop records change too. *Trade-offs:* No JavaScript, but the approved desktop layout changes.

**Tests and parity.** Parity: in 6 phone records, the ARIA and inventory order changes and the phone aside landmark disappears. Desktop records are identical. Team K uses the privacy-minimum branch, which has no order classes, so it stays unchanged. e2e: one phone Tab-order test. The existing team-results and planted tests run at desktop size. Unit and integration: none. PRD wording and the privacy minimum are untouched.

**Depends on.** ENG-03. A11Y-05 changes the same Disclosure components. If done in the same pass, CNT-16 (older visual nits on the intervention page on phones).

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** Approve choosing the layout by screen width (desktop unchanged, phones keep today's look but lose the aside landmark) and the re-record of 6 phone records (recommended)? The alternatives are duplicated cards (option 2) or a grid that changes the desktop look (option 3).

<a id="a11y-09"></a>

#### A11Y-09 · The bottom toast can cover the focused control (WCAG 2.4.11)

**P2** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#a11y-09)

**Why it happens.** The page reserves scroll padding for the sticky header only, so scrolling a focused control into view can leave it under the fixed toast.

**Recommended (1. scroll-padding-bottom).** Html { scroll-padding-bottom: calc(var(--spacing) \* 30) }. Toast lines are 21 px (text-sm is 14 px with line-height 1.5), so a three-line phone toast needs 24 + 24 + 63 = 111 px. ×30 (120 px) clears it with a margin; ×28 (112 px) would clear it by only 1 px, and the review's ×20 (80 px) clears only one line.

**Steps:**

1. `src/styles/global.css:13-15`: add scroll-padding-bottom: calc(var(--spacing) \* 30) to the html rule.
2. Test in `tests/e2e/check-ins.spec.ts` at 390x844: record the lowest visible check-in, wait for the status toast, and check that the Undo button's box ends above the toast's top edge.

**Options considered:**

- **1. scroll-padding-bottom** **(recommended)** · effort XS. html { scroll-padding-bottom: calc(var(--spacing) \* 30) }. Toast lines are 21 px (text-sm is 14 px with line-height 1.5), so a three-line phone toast needs 24 + 24 + 63 = 111 px. ×30 (120 px) clears it with a margin; ×28 (112 px) would clear it by only 1 px, and the review's ×20 (80 px) clears only one line. *Risk:* Focus scrolling keeps more room free at the bottom; nothing else changes. *Trade-offs:* WCAG technique C43. Covers every toast and every focus move.
- **2. Toasts at the top on phones** · effort S. Move the toast below the sticky header below sm. *Risk:* A design change that crowds the sticky header. *Trade-offs:* Avoids covering controls at the bottom, but needs design sign-off.
- **3. Center Undo when it takes focus** · effort XS. At `CheckInsPage.tsx:256`, call undoRef.current?.scrollIntoView({ block: 'center' }) before focusing. *Risk:* Fixes only Check-ins. *Trade-offs:* Narrow.

**Checker's notes.** Unverified: that programmatic focus() honors scroll-padding for an element already inside the viewport. The planned phone e2e assertion will show it. On desktop the extra bottom padding also moves the scrollIntoView({block:'center'}) jumps (`CheckInsPage.tsx:80`, `MenuPage.tsx:360`) up by about 18 px. That is harmless for the existing toBeInViewport checks.

**Tests and parity.** Parity: none. The change is CSS only; records and full-load screenshots stay the same. e2e: one phone assertion. Unit: none. PRD wording and the privacy minimum are untouched.

**Depends on.** UX-08 (the undo policy may change how the toast is used). Not blocked by ENG-03.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** None beyond approving the fix.

<a id="a11y-10"></a>

#### A11Y-10 · Notices open screens through buttons, not links

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#a11y-10)

**Why it happens.** Notices navigate through a click handler on a `<button>` instead of being links.

**Recommended (1. Link).** `<Link to={to} onClick={() =>` setOpen(false)} className='block w-full px-4 py-3 text-left text-sm leading-snug text-ink-soft no-underline hover:bg-surface hover:no-underline focus-visible:-outline-offset-2 active:bg-surface'&gt;, and drop useNavigate.

**Steps:**

1. `src/components/layout/AppShell.tsx:191-200`: replace the button with the Link above, and remove useNavigate (:2 and :157).
2. `tests/e2e/review.spec.ts:33`: use page.getByRole('link').filter(...).
3. `tests/parity/flows.spec.ts:54`: replace 'li button' with a selector scoped to the notices panel, for example the list under its 'Notices' title, not a bare 'li a'. An unscoped 'li a' also matches Home's own list links. With no notices, the branch would then click the Start here link and pass without testing a notice. Left as 'li button', that branch is skipped for good; today it is skipped anyway, since the parity database has no notices.
4. Run `tests/e2e/review.spec.ts` and npm run test:parity.

**Options considered:**

- **1. Link** **(recommended)** · effort XS. `<Link to={to} onClick={() =>` setOpen(false)} className='block w-full px-4 py-3 text-left text-sm leading-snug text-ink-soft no-underline hover:bg-surface hover:no-underline focus-visible:-outline-offset-2 active:bg-surface'&gt;, and drop useNavigate. *Risk:* Low. The classes override the global link color and underline, so it looks the same. *Trade-offs:* Real link semantics: a notice can open in a new tab, shows its address and can be copied.
- **2. role='link' on the button** · effort XS. Keep the button and add role='link'. *Risk:* There is still no href, so no new tab or copyable address; it remains a button underneath. *Trade-offs:* Fixes only the announcement.

**Checker's notes.** Today 'li button' matches nothing on Home, so the branch is skipped. After the change to 'li a', the flow would stay green while exercising an unrelated Home link. Use a panel-scoped locator so the branch runs only when a real notice exists.

**Tests and parity.** Parity: no record changes, since no notice item is ever recorded. The flows selector must change to stay meaningful. e2e: `review.spec.ts:33`. Unit and integration: `tests/unit/notices.test.ts` covers noticeTarget and is unaffected. PRD wording and the privacy minimum are untouched.

**Depends on.** A11Y-12 (same component; one e2e pass covers both). Not blocked by ENG-03, contrary to the original assumption.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** None beyond approving the fix.

<a id="a11y-11"></a>

#### A11Y-11 · Tab counts run into the tab name for screen readers ('With a verdict53')

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#a11y-11)

**Why it happens.** Only a margin separates the count from the label, and the browser joins the two text runs into one accessible name with no space between them.

**Recommended (1. sr-only separator).** With a hidden space instead of the hidden comma: Playwright would record the comma as 'With a verdict , 53' (a space before the comma), while a hidden space reads 'With a verdict 53' in both Playwright and axe. Leave tab panels without tabindex: that is a WAI-ARIA Authoring Practices suggestion, not a WCAG failure, and R-17 skipped it to avoid adding a focus ring.

**Steps:**

1. `src/components/ui/primitives.tsx:258`: `<span className='tabular ml-1.5 font-normal text-muted'>``<span className='sr-only'>` `</span>`{o.count}`</span>`.
2. Re-baseline with `PARITY_UPDATE=1`, --project=desktop --project=phone --no-deps -g 'hrbp-interventions|manager-interventions|reviewer-review' (8 records). Confirm in the diff that the only changes are the new tab and tab-panel names, for example tab 'With a verdict 53' and tabpanel 'All 85'.
3. Run `tests/e2e/accessibility.spec.ts`, which matches /^With a verdict/, and `review.spec.ts`.

**Options considered:**

- **1. sr-only separator** **(recommended)** · effort S. Inside the count span, before the number: `<span className='sr-only'>`, `</span>`. The name becomes 'With a verdict, 53'. *Risk:* Confirm the exact spacing of the new name in the re-recorded snapshot. *Trade-offs:* No visual change. Fixes the tab and tab-panel names together.
- **2. A real space** · effort XS. {o.label}{' '} before the count, with ml-1.5 reduced to ml-0.5 to keep the same gap. *Risk:* A sub-pixel visual shift in the tab lists. *Trade-offs:* Plain markup, but it touches looks.
- **3. aria-label on each tab** · effort XS. aria-label={`${label}, ${count}`}. *Risk:* axe would flag label-content-name-mismatch on every tab with a count, since the visible text still runs together. *Trade-offs:* Not viable.

**Checker's notes.** The example name in the decision ('With a verdict, 53') is probably not what the ARIA record will show. Tailwind's sr-only is position:absolute, so its computed display is block. Playwright 1.64.1's name computation pads every non-inline child with spaces (`node_modules/playwright-core/lib/coreBundle.js`: 'if (display !== "inline" ...) token = " " + token + " "'). The re-recorded YAML would then read tab 'With a verdict , 53' and tabpanel 'All , 85', with a space before the comma. The inventory is named by axe-core 4.14, which adds spaces only around non-phrasing tags (`node_modules/axe-core/axe.js:21511-21526`), so it would read 'With a verdict, 53'. Either approve the name as recorded, or use an sr-only space; both tools then give 'With a verdict 53'.

**Tests and parity.** Parity: re-record 8 ARIA and 8 inventory records. The tab names change, and so do the Interventions and Review queue tab-panel names, which come from their tabs. Axe: no change. e2e: existing tab locators use prefixes or exact names without counts. Unit and integration: none. PRD wording and the privacy minimum are untouched.

**Depends on.** ENG-03.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** Approve the spoken form 'With a verdict 53' (a hidden space between name and count) and the re-record of the 8 records (recommended)? And skip tabindex on tab panels (recommended)?

<a id="a11y-12"></a>

#### A11Y-12 · Bell reads '1 unread notices' with one notice

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#a11y-12)

**Why it happens.** The label template always uses the plural, and the earlier fix was reverted, since six test locators look for the word 'notices'.

**Recommended (1. Singular label and one shared locator).** Aria-label={unread ? plural(unread, 'unread notice') : 'Notices'}, with plural from `src/lib/format.ts:17`. Add a shared BELL = /^(notices|\\d+ unread notices?)$/i in `tests/e2e/fixtures.ts` and use it in all six locators.

**Steps:**

1. `src/components/layout/AppShell.tsx:171`: aria-label={unread ? plural(unread, 'unread notice') : 'Notices'}, and import plural from '../../lib/format'.
2. `tests/e2e/fixtures.ts`: export const BELL = /^(notices|\\d+ unread notices?)$/i.
3. Use BELL in `tests/e2e/review.spec.ts:21`, `tests/e2e/screens.spec.ts:107`, `tests/e2e/interventions.spec.ts:45`, `tests/e2e/accounts.spec.ts:133`, `tests/parity/flows.spec.ts:47` and `tests/parity/support.ts:36`.
4. Run `review.spec.ts` and `screens.spec.ts`, the two that failed before, then `interventions.spec.ts`, `accounts.spec.ts` and npm run test:parity.
5. Update D60 at `EXECUTION_PLAN.md:66` to record the change.

**Options considered:**

- **1. Singular label and one shared locator** **(recommended)** · effort XS. aria-label={unread ? plural(unread, 'unread notice') : 'Notices'}, with plural from `src/lib/format.ts:17`. Add a shared BELL = /^(notices|\\d+ unread notices?)$/i in `tests/e2e/fixtures.ts` and use it in all six locators. *Risk:* None for parity, since unread is 0 in every record. *Trade-offs:* Fixes the grammar and stops tests from depending on the plural.
- **2. 'Notices: 3 unread'** · effort XS. Keep 'Notices' first, so /notices/i keeps matching. Only `accounts.spec.ts:133` (/notices$/i) and `review.spec.ts:32` change. *Risk:* A new label shape. Avoid a comma: 'Notices, 1 unread' would also match the account-button locator /,\\s/ (`fixtures.ts:61`). Avoid parentheses: axe drops them, so the visible badge number would no longer be in the name. *Trade-offs:* Fewer test edits, and voice-control users can always say 'Notices'.

**Tests and parity.** Parity: no record changes, since unread is 0 whenever the bell is recorded. e2e: six locators move to one shared pattern. Unit and integration: none. PRD wording: the label is not PRD text. The privacy minimum is untouched.

**Depends on.** A11Y-10 (same component). Not blocked by ENG-03.

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** None beyond approving the fix (D60 gets a one-line update).

### Behavior and flows (UX)

<a id="ux-01"></a>

#### UX-01 · Retracted Ask answers still reach the browser and the AI's follow-up context

**P1** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-01)

**Why it happens.** Retraction is applied only when the browser renders a turn and in the answer cache. The history route and the follow-up context run scope and mode checks that never read the retracted flag. withModes picks what to blank by the answer's shape, so a general or trend answer keeps text written before a pause.

**Recommended (1. Strip at the source).** It makes three small server changes in the files that already own these checks: the history map in `ask.ts`, the history query in `agent.ts`, and withModes in `history.ts`. The label test reuses VERDICT_LABELS and `check.ts`'s rule that 'Decline' counts only when capitalized. No client change is needed, since AskPage already shows only the notice for retracted turns.

**Steps:**

1. `server/agent/history.ts`: add retractedTurn(q), which returns a typed AnswerDto stub: restatement '', explanation null, explanationSource 'rule-based', verdicts [], trend/playbook/summary null, library [], decline null, clarifyingQuestion null, notes [], model '', synthetic true, and the row's checkStatus.
2. `server/routes/ask.ts:74-84`: when q.retracted, spread retractedTurn(q) instead of publicAnswer(withModes(a, modes)). Keep id, conversationId, question, answerType, fromCache, latencyMs, retracted, rating and flagged.
3. `server/agent/agent.ts:80`: add retracted: false to the where clause. Keep take: 6, so the window holds six live turns.
4. `server/agent/check.ts:78-84`: export labelsNamed(text) holding the existing label-matching logic. `server/agent/history.ts:94`: restate is also true when a mode is on, a.answerType !== 'decline', and labelsNamed(restatement + explanation) is not empty.
5. `tests/integration/conversations.test.ts` (extend the case at :149-172): after a retraction, GET /api/ask/history returns turns[0] with retracted true and no explanation, verdicts or restatement. Ask a follow-up and assert that the captured llm.calls messages never contain the retracted explanation (same pattern as :187-190).
6. `tests/unit/ask-history.test.ts`: under pauseVerdicts, a general answer whose explanation says 'Meaningful improvement' reopens with explanation null, and one without a label keeps its text.
7. Run npm run test:unit and npm run test:integration. Both use FakeLlm and their own template database, so no paid calls and the dev database is untouched.

**Options considered:**

- **1. Strip at the source** **(recommended)** · effort S. The history route sends a stub for retracted turns (id, conversationId, question, answerType, retracted, rating, flagged, empty content). The follow-up context query adds retracted: false. withModes also clears a pre-mode explanation that names a verdict label in any non-decline answer. *Risk:* Low. Three server edits. Cache keys change once for follow-ups in conversations that hold a retracted turn. *Trade-offs:* The model no longer sees the withdrawn turn's question. The asker still has 'Ask again'.
- **2. Mask the answer, keep the question** · effort S. Same history stub. In the follow-up context, keep the user's question and replace the assistant text with '[withdrawn by a reviewer]'. Same withModes change. *Risk:* Low to medium. The model may mention the withdrawal in its next answer. *Trade-offs:* Follow-ups such as 'what about Team G?' keep their context.
- **3. Blank every pre-mode explanation** · effort XS. While any reviewer mode is on, withModes sets explanation to null for every answer type. Plus the same history stub and context filter. *Risk:* During a pause, general answers lose all their text. *Trade-offs:* Simplest and safest, but more answers reopen empty.

**Checker's notes.** Step 4 sets restate when labelsNamed(restatement + explanation) finds a label, but withModes nulls only the explanation (`server/agent/history.ts:102`). The restatement is the model's one-sentence restating of the question (`server/agent/prompt.ts:32`). Take a general answer to 'Did coaching bring a meaningful improvement?': it would lose an explanation that has no label, and a label in the restatement would still show. Test the explanation alone, or blank the restatement too. Minor: AgentQuery.answerType is a plain String (`db/schema.prisma:289`), so the retracted stub needs a cast to AnswerDto['answerType'].

**Tests and parity.** Parity: none. The fixture has no retracted turns (all 8 rows in `tests/parity/fixtures/ask-conversations.json` have retracted 0) and no reviewer mode is on. Integration: existing checks at `tests/integration/review.test.ts:325` and `conversations.test.ts:172` read only .retracted, so they still pass; the new cases above are added. e2e: none. The PRD wording and the retraction notice text are unchanged. Privacy minimum untouched; this change narrows what reaches the browser and the model.

**Depends on.** None

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** Should the AI's follow-up context drop a retracted turn entirely (recommended: simplest, and it can never repeat the withdrawn answer), or keep its question with a '[withdrawn by a reviewer]' placeholder (better continuity for follow-ups)?

<a id="ux-02"></a>

#### UX-02 · On phones, the columns that matter sit off-screen in wide tables

**P2** · effort **M** · open · [register entry](open-issues-2026-11-01.md#ux-02)

**Why it happens.** On phones the tables keep their desktop column order and a fixed minimum width (D59), so the column readers need most sits beyond the 390 px viewport. On Team results, the narrow change column wraps its long header.

**Recommended (1. Smallest fix per table).** Two of its four fixes, the summary pin and the Team results header, are CSS only and keep parity green. The Interventions and Admin phone blocks are the smallest change that puts the result and the scope on screen with correct semantics. The cost is a deliberate phone re-baseline of 4 records; Admin can wait until UX-04 makes its sign-in date fixed.

**Steps:**

1. `src/pages/LeadershipSummaryPage.tsx:448`, :557, :586: add 'max-sm:sticky max-sm:right-0 max-sm:bg-canvas max-sm:shadow-edge-l' to the Recommendation th and both td. At :566, add 'max-sm:min-w-40' to the Verdicts td.
2. `src/pages/TeamResultsPage.tsx:185`: change the '(last quarter)' span's class to 'block max-sm:sr-only'.
3. `src/pages/InterventionsPage.tsx`: move the result cell body (:250-261) into a ResultBlock component. Render it in the Intervention cell (:220-232) inside a 'mt-2 sm:hidden' div, letting TierBadge wrap there. Add 'max-sm:hidden' to the Current result th (:204) and td (:249).
4. `src/pages/AdminPage.tsx:144-145`: add a 'sm:hidden' line showing linkedTo(x) under the email. Add 'max-sm:hidden' to the Linked to th (:128) and td (:148).
5. Check the screens at 390 and 1440 px with npm run design:shoot: hrbp-interventions, hrbp-interventions-improvements, manager-interventions, hrbp-summary, leader-summary, hrbp-team-C, admin-admin.
6. Re-baseline only the changed phone records, in their own commit (see test_impact). Then run npm run test:parity.

**Options considered:**

- **1. Smallest fix per table** **(recommended)** · effort M. Summary: pin Recommendation to the right edge below sm (Menu's pattern) and give the Verdicts cell a phone minimum width. Team results: mark '(last quarter)' max-sm:sr-only, so phones show 'Change since Q2 2026' while the accessible name stays whole. Interventions: show the result block under the intervention name below sm and hide the result column below sm. Admin: show 'Linked to' under the name below sm and hide that column below sm. *Risk:* Low. The phone ARIA records for Interventions (3) and Admin (1) change. *Trade-offs:* The result markup renders twice, one copy hidden at each size; one shared component keeps them in step.
- **2. Looks-only everywhere** · effort S. Summary and Team results as in option 1. Interventions: an aria-hidden visual copy of the result under the name below sm, with max-sm:sr-only on the result cell. Admin unchanged. *Risk:* A screen-reader user exploring by touch hears nothing on the visible copy, since it is aria-hidden. *Trade-offs:* Parity stays green with no re-baseline.
- **3. Reorder columns** · effort S. Move 'Current result' to column 2 on Interventions and Recommendation to column 2 on the summary, at every size. *Risk:* Desktop reading order and ARIA change on 6 or more records, and at 390 px the column is still partly off-screen. *Trade-offs:* One markup for all sizes, but desktop changes too.
- **4. Phone card lists** · effort L. Render a separate sm:hidden list for each table and hide the table below sm. *Risk:* Two templates to maintain, and many phone records change. *Trade-offs:* Best reading on phones, most code.

**Checker's notes.** On Admin, hiding 'Linked to' below sm keeps the table's min-w-140 (560 px, `src/pages/AdminPage.tsx:123`). At 390 px the table still scrolls and the Actions column stays off-screen. Add a phone min-width override if the scroll should end too. The other steps fit the code. The Menu pin pattern and edge tokens exist (`MenuPage.tsx:155`, :188; `theme.css:97-98`), and the summary sheet is bg-canvas (`LeadershipSummaryPage.tsx:348`). An sr-only '(last quarter)' still counts as a block in Playwright's name computation, so the header name at `hrbp-team-C-phone.yml:51` and the locator at `tests/e2e/team-results.spec.ts:8` stay the same.

**Tests and parity.** Parity: desktop records unchanged. Phone ARIA records change for hrbp-interventions, hrbp-interventions-improvements and manager-interventions (the result moves into the Intervention cell and the 'Current result' header is hidden), and for admin-admin (Linked to moves). The summary and Team results changes are CSS only, with unchanged accessible names, so `tests/e2e/team-results.spec.ts:8` still matches. Re-baseline in PowerShell: `$env:PARITY_UPDATE='1'`; npx playwright test -c `tests/parity/playwright.config.ts` --project=phone --no-deps -g "interventions|admin-admin". `tests/parity/support.ts:14-15` and :205-213 rewrite the aria, inventory and axe files for the matched screens. Clear the variable afterwards, review git diff tests/parity/baseline (the axe files included, ENG-19), and commit the baseline alone. Re-recording admin-admin overwrites the hand-written Last sign-in regex at `tests/parity/baseline/aria/admin-admin-phone.yml:39-40`, so re-apply it by hand or do UX-04 first. D58 currently forbids re-recording (ENG-03). PRD wording unchanged ('(last quarter)' stays in the accessible name). Privacy minimum untouched (the summary shows the same figures).

**Depends on.** ENG-03 (re-baseline policy for the 4 phone records); A11Y-04 (same scroll regions, fix in the same pass and re-baseline once); UX-04 (only to re-record admin-admin without the hand-written regex); ENG-06 (memory to run Playwright)

**Cost.** None

**Your decision.** Approve the per-table approach? For Interventions on phones, choose: (a) result under the name with the column hidden below sm, plus a phone re-baseline (recommended); (b) an aria-hidden visual copy with no re-baseline; (c) reorder columns at every size; (d) keep sideways scrolling as D59 says.

<a id="ux-03"></a>

#### UX-03 · No warning before leaving unsaved changes

**P2** · effort **M** · open · [register entry](open-issues-2026-11-01.md#ux-03)

**Why it happens.** The app has no notion of unsaved state. With BrowserRouter, in-app navigation cannot be intercepted, since React Router's blocker needs a data router.

**Recommended (1. Data router plus one app-level guard).** One provider and one hook keep a single blocker (React Router supports one active blocker at a time). The router swap is about five lines in `src/main.tsx`, and it also enables ScrollRestoration for UX-07. One catch from the check: role switch and Sign out end in a full page load, so confirmLeave() must switch the beforeunload listener off for that navigation; otherwise the browser asks a second time after the server has already switched role or signed out.

**Steps:**

1. `src/main.tsx`: replace BrowserRouter with const router = createBrowserRouter([{ path: '\*', element: `<App />` }]) and render `<RouterProvider router={router} />`.
2. New `src/lib/unsaved.tsx`: an UnsavedChangesProvider that counts dirty editors and calls useBlocker(({ currentLocation, nextLocation }) =&gt; count &gt; 0 && currentLocation.pathname !== nextLocation.pathname). An effect runs window.confirm('Leave this page? Changes you have not saved will be lost.') and then blocker.proceed() or blocker.reset(). Add a beforeunload listener while count &gt; 0. Export useUnsavedChanges(dirty) and confirmLeave().
3. `src/App.tsx`: wrap the Routes in the provider, inside ToastProvider.
4. Call useUnsavedChanges in: LogForm (any field differs from its prefill snapshot); CorrectForm ('dirty'); the summary editor (draft differs from s.wording); Library EntryCard (editing && changed); ReviewForm (text or note changed); the withdraw form; RiskForm (Object.keys(changes).length &gt; 0); and the Menu and Admin editors. Not Ask's draft question.
5. `src/components/layout/AppShell.tsx` RoleSwitch.apply and the user menu's Sign out: return early unless confirmLeave() is true, since both call the server before reloading.
6. tests/e2e: new spec. Type in Log, click Home in the nav, dismiss the dialog and stay on /log; click again, accept, and leave. Then audit existing specs that fill a form and navigate without saving, and add page.once('dialog', d =&gt; d.accept()) where leaving is intended.

**Options considered:**

- **1. Data router plus one app-level guard** **(recommended)** · effort M. Create the router with createBrowserRouter([{ path: '\*', element: `<App />` }]) and RouterProvider; App's Routes keep working as descendant routes. Add an UnsavedChanges provider with a useUnsavedChanges(dirty) hook for editors. The provider owns the single useBlocker (pathname changes only) with window.confirm, plus a beforeunload listener while anything is dirty. Role switch and Sign out ask before they call the server. *Risk:* Medium. The router swap touches every screen, and e2e specs that leave a dirty form will meet a dialog. *Trade-offs:* Covers nav clicks, Back, reload, tab close, role switch and sign-out. The native confirm cannot be styled.
- **2. beforeunload only** · effort S. Add useBeforeUnload while dirty. No router change. *Risk:* Low. *Trade-offs:* Covers reload, tab close, role switch and sign-out (full page loads), but not nav clicks or Back, which are the main case.
- **3. Guard the links** · effort M. A click handler on NavLink and Link that asks for confirmation while dirty. *Risk:* Misses Back, Forward and programmatic navigate(). *Trade-offs:* No router change, but leaky.
- **4. Autosave drafts** · effort M. Keep the Log and summary drafts in sessionStorage and restore them. *Risk:* Stale drafts, and free text kept in browser storage. *Trade-offs:* No prompts at all.

**Checker's notes.** Option 1 asks confirmLeave() before role switch and Sign out, but both then end in window.location.assign (`AuthContext.tsx:27`, :35). While the provider's beforeunload listener is on (count &gt; 0), that navigation fires beforeunload, so the user gets a second, native 'Leave site?' prompt. Cancelling it leaves the page open after the server has already switched role or signed out. confirmLeave() has to turn the beforeunload listener off for that navigation. e2e will not catch this, since Playwright accepts beforeunload dialogs and dismisses confirm dialogs on its own (playwright-core `coreBundle.js`, Dialog._close).

**Tests and parity.** Parity: no ARIA or inventory change expected, since the router swap renders the same DOM. Run the full parity suite with its 10 flows to confirm. e2e: Playwright dismisses dialogs by default, so a spec that leaves a dirty form and navigates will now stay on the page; audit tests/e2e/\*`.spec.ts`. The confirm message is new copy and must avoid causal words. No PRD wording or privacy-minimum change.

**Depends on.** None (UX-07's scroll restoration builds on this router change)

**Cost.** None

**Your decision.** Which guard: (a) data router plus an app-level confirm on nav, Back, reload, role switch and sign-out (recommended); (b) beforeunload only (reload and tab close); (c) none? And use the native window.confirm (recommended: accessible, no design work), or a styled in-app dialog (needs a `DESIGN.md` recipe)?

<a id="ux-04"></a>

#### UX-04 · Some on-screen dates come from the real clock, not the app's synthetic date

**P1** · effort **M** · open · [register entry](open-issues-2026-11-01.md#ux-04)

**Why it happens.** Only review items (D23) and the seeded summary were moved to the synthetic clock. Every other displayed timestamp still comes from the database default now() or new Date(), so it shows the real day.

**Recommended (1. Stamp on the app clock at write time).** Reusing onAppDate. Move it into a shared server helper so auth, write, summaries and quarters can import it. This also makes the admin parity record deterministic, which removes the hand-written regex that blocks a clean re-record (ENG-03).

**Steps:**

1. Add `server/services/clock.ts` with appNow(s) = onAppDate((await s.data.state()).currentDate). Keep onAppDate exported from `server/routes/review.ts` as a re-export.
2. `server/routes/auth.ts:28`: set lastLoginAt to await appNow(s).
3. `server/services/index.ts:48` and :69, and `server/agent/metered.ts:71`: pass createdAt from appNow.
4. `server/routes/write.ts:214`, :248, :263, :288, :352: add changedAt: onAppDate(st.currentDate). Read st where the handler does not already have it (:263, :288).
5. `server/routes/summaries.ts:123` (createdAt) and :154 (approvedAt): use appNow. `server/services/quarters.ts:81`, :94, :118: stamp load rows with the date the load moves to (the new current date, or CURRENT_DATE for a reset).
6. `server/routes/read.ts:62` and `server/routes/admin.ts:65`: order by id desc. `server/routes/read.ts:328`: keep id as the tiebreak.
7. Integration tests: after sign-in, GET /api/admin/users shows lastLoginAt on the synthetic date; a correction's history 'at' and a flag notice's createdAt fall on the current date; an approval's approvedAt falls on the current date.
8. Parity: replace the regex at `admin-admin-desktop.yml:39-40` and `admin-admin-phone.yml:39-40` with the literal date, in a small baseline commit (optional, since the regex still matches).

**Options considered:**

- **1. Stamp on the app clock at write time** **(recommended)** · effort M. Pass onAppDate(currentDate) (the synthetic date plus the real time of day) wherever a displayed timestamp is written. Sort notices and load history by id, so a Reset that moves the date back cannot reorder them. Keep audit logs, metric events, notice read times and test reports on the real clock. *Risk:* Low to medium: about 12 write sites, and some lists switch to id order. *Trade-offs:* Every date on screen agrees with the header. Stored values are synthetic by design.
- **2. Map at display time** · effort M. Keep real timestamps, and show the app date for anything stamped after the latest data load. *Risk:* Wrong for demos that run over several days and after a Reset. *Trade-offs:* No stored data changes, but the logic is fragile.
- **3. Hide these dates** · effort S. Show 'Last sign-in this session', and drop dates from notices and history. *Risk:* Removes information that FR-03's history and FR-12's approval date need. *Trade-offs:* Least code, loses content.

**Checker's notes.** appNow(s) needs Services, but MeteredLlm holds only inner, db and cfg (`server/agent/metered.ts:17-21`, created at `server/app.ts:58`). The AI-spend notice at `metered.ts:71` therefore needs a Db-based variant that reads appState id 1, as `server/services/seed.ts:181` does. A rejected load (`quarters.ts:81`) does not move the date, so stamp it with the current date rather than 'the date the load moves to'.

**Tests and parity.** Parity: no record changes. The parity bell and IL-1042's change history are empty (`tests/parity/baseline/aria/hrbp-notices-open-desktop.yml:33`), and the admin regex still matches; it can become a literal afterwards. Integration: new assertions as listed; any test that relies on createdAt order should move to id order. e2e: none expected. No PRD wording or privacy-minimum change. FR-16 Reset behavior is unchanged unless the decision below adds clearing notices.

**Depends on.** None (it unblocks the admin part of ENG-03 and settles the UTC-day part of UX-15)

**Cost.** None

**Your decision.** Which timestamps follow the synthetic date? Recommended: every date the UI shows (sign-in, notices, change history, summary request and approval, load history). Keep the real clock for audit logs, success-metric events, notice read times and test reports, which record real runs. Optional: also clear notices on Reset (FR-16 does not list notices among kept data), so dates from a discarded timeline never show.

<a id="ux-05"></a>

#### UX-05 · The printed leadership summary has never been checked and is only partly tuned for print

**P2** · effort **M** · partly-open · [register entry](open-issues-2026-11-01.md#ux-05)

**Why it happens.** The sheet was tuned for screens. Print was handled by one section's variants and a body font size that rem-based Tailwind sizes ignore, the breakpoints never match the narrower printed page, and nobody ran a print check.

**Recommended (1. Print CSS pass plus an automated print check).** Measured. Make the print CSS changes, then run the print-to-PDF check. If Letter still needs two pages, apply option 2's rule (no split sections) and record the decision in `EXECUTION_PLAN.md`.

**Steps:**

1. `src/styles/global.css` print block (:94-107): add @page { size: letter; margin: 12mm } and html { font-size: 11px }; hide the footer (or add no-print at `src/components/layout/AppShell.tsx:318`).
2. `src/pages/LeadershipSummaryPage.tsx`: add print:py-4 at :391, :393, :436, :463, :520 and :530, print:break-inside-avoid on each section, and print:pb-4 on the header at :349. Keep :393 and :463 single-column in print unless the check shows the chart fits.
3. `server/routes/summaries.ts:228`: mirror the print rules in the download CSS (@page, tighter section padding, break-inside: avoid).
4. Add a print check script, for example `design-review/print-summary.ts`: open the leader's /summary on the parity database, call page.emulateMedia({ media: 'print' }) and `page.pdf`({ format: 'Letter' }) and again with A4, count the pages, and save the PDFs. Look at them, including the foreignObject chart labels (ENG-14).
5. Record the outcome (one or two pages) in `EXECUTION_PLAN.md`.

**Options considered:**

- **1. Print CSS pass plus an automated print check** **(recommended)** · effort M. In `global.css` @media print: @page { size: letter; margin: 12mm }, html { font-size: 11px } (this scales every rem size), and the footer hidden. On the sheet: print:py-4 on the py-8 sections and break-inside-avoid on sections and tables. Keep chart sections single-column, since Recharts keeps its screen width when printing. Mirror the rules in the download CSS. A script prints the sheet to PDF with the repo's Playwright Chromium and counts the pages for Letter and A4. *Risk:* Low: print-only variants, the screen is unchanged. *Trade-offs:* The sheet may still need two pages; the check will tell.
- **2. Accept two pages** · effort S. Add only the break rules and hide the footer, so no section splits. Record that FR-12's 'one page' means one web page. *Risk:* The PRD reads as one page. *Trade-offs:* Least work.
- **3. Server-side PDF** · effort L. Render a PDF with headless Chromium on the server. *Risk:* A new runtime dependency and more memory use. *Trade-offs:* Exact output, but it goes against the no-new-dependency rule.

**Checker's notes.** The download CSS already puts break-inside:avoid on every section (`server/routes/summaries.ts:213`) and sets print section padding to 16 px (:228). Only @page and a smaller root font size are missing there. `LeadershipSummaryPage.tsx:530` is pt-8, not py-8, so adding print:py-4 there adds bottom padding instead of trimming it.

**Tests and parity.** Parity: none, since print-only variants leave the screen DOM and ARIA unchanged. e2e: optionally, a Chromium-only test that `page.pdf`() of /summary has the agreed page count. The download's token-color unit test (D46) should still pass; update any snapshot of the downloaded HTML if `summaries.ts` CSS changes. No PRD wording or privacy-minimum change; FR-12's 'One page' is the requirement being checked.

**Depends on.** ENG-14 (how the foreignObject chart labels print); ENG-06 (memory to run Chromium); ENG-11 (a local approved summary to print, or use the parity database)

**Cost.** None

**Your decision.** Must the printed summary fit one Letter or A4 sheet? (a) Yes, tune until it does (recommended to try first); (b) two pages are fine as long as no section splits; (c) drop the Print button and rely on Download.

<a id="ux-06"></a>

#### UX-06 · Submit buttons stay disabled until unstated rules pass, and some editors ignore Enter

**P2** · effort **M** · open · [register entry](open-issues-2026-11-01.md#ux-06)

**Why it happens.** Each editor encodes its validation rule in the button's disabled state instead of a message. Four editors are plain divs, so the browser's built-in Enter-to-submit never applies.

**Recommended (1. Disable only while empty, otherwise show messages).** It removes the dead-button cases (a 1- or 2-character reason, an unchanged form, a missing date) and adds Enter-to-submit. Every editor's empty, resting state renders as it does now, so no parity re-baseline is needed. Do it in one pass with A11Y-07 (errors tied to fields) and UX-12 (busy state in RateFlag).

**Steps:**

1. Move FieldError, invalidProps and goToField from `src/pages/LogInterventionPage.tsx:71-104` into `src/components/ui/fields.tsx`, with an id-prefix argument. Log keeps using them.
2. `src/pages/AskPage.tsx:269`: use disabled={busy || !draft.trim()}. In ask() at :119-121, show 'Ask a question of at least 3 characters.' as a message tied to the textarea (aria-describedby) when there are 1 or 2 characters.
3. `src/components/ui/verdict.tsx:226-235`: wrap the flag input and button in a `<form onSubmit>`. Disable Send flag only while empty or sending; under 3 characters, show 'Give a reason of at least 3 characters.'
4. `src/pages/LibraryPage.tsx:186-204`: make it a `<form onSubmit={save}>`. Save stays enabled unless busy, with messages for a title under 3 characters, text under 10, and 'Nothing to save yet: change the title or text.' when unchanged.
5. `src/pages/ReviewQueuePage.tsx:246-283` (correction under 10 characters), :537-552 (reason under 3, or no type or function) and :670-687 (no change, or a missing date): apply the same pattern.
6. `src/pages/InterventionDetailPage.tsx:462` and `src/pages/LogInterventionPage.tsx:337`: keep the buttons enabled when not busy, and show the rule as a message ('Nothing to save yet', 'Describe it in at least 10 characters') instead of a dead button.
7. e2e tests (`tests/e2e/review.spec.ts`, `agent.spec.ts`, or a new `forms.spec.ts`): a 2-character flag reason shows its message and keeps the form open; Enter in the Library title submits; a short correction shows its message.

**Options considered:**

- **1. Disable only while empty, otherwise show messages** **(recommended)** · effort M. Disable a submit only while sending or while its required text is empty. Every other rule (minimum length, nothing changed, missing date) shows as a field message on submit. Wrap the Library, review, withdraw, risk and flag editors in `<form onSubmit noValidate>`. Reuse the Log page's FieldError and invalidProps, moved to a shared component. *Risk:* Low. *Trade-offs:* Rest states stay identical (an empty field keeps its button disabled), so parity stays green.
- **2. Always enabled** · effort M. Enable every submit except while sending; every rule becomes a message. *Risk:* Ask's empty-state button changes in 8 parity records. *Trade-offs:* Closest to the guideline, but needs a re-baseline.
- **3. State the rules as hints only** · effort S. Keep the disabled logic and add a hint under each field, such as 'At least 3 characters'. *Risk:* Buttons still look dead, and Enter is still ignored. *Trade-offs:* Least code.

**Checker's notes.** Button defaults to type='button' (`src/components/ui/primitives.tsx:66`). In a `<form>` with no submit button, Enter submits only when the form has a single blocking field. The risk editor has two date inputs (`ReviewQueuePage.tsx:676-677`), so its Save needs type='submit' for Enter to work. Step 6 also keeps Log's 'Fill the form' enabled whenever it is not busy, which goes against option 1's rule (disabled while the text is empty). Parity is unaffected either way, since that panel is a closed `<details>` in the Log records.

**Tests and parity.** Parity: no change at rest. Every editor is closed in the recorded screens, and an empty field keeps its submit disabled, so 'button "Ask" [disabled]' at `tests/parity/baseline/aria/hrbp-ask-desktop.yml:44` stays; confirm with npm run test:parity. e2e: `tests/e2e/first-run.spec.ts:31` (Ask enabled once a question is typed) still passes; add the new cases. The new messages must avoid causal words. No PRD wording or privacy-minimum change; the minimum lengths match the server's. This also addresses WCAG 3.3.2 (instructions for required input).

**Depends on.** A11Y-07 (shared field-error helper); UX-12 (same RateFlag component)

**Cost.** None

**Your decision.** Keep a submit disabled while its field is empty (recommended: parity-neutral, and the common chat pattern), or enable every submit at all times (needs an Ask re-baseline of 8 records)?

<a id="ux-07"></a>

#### UX-07 · Filters, tabs and scroll position are lost on Back, reload or a shared link (Ask's open conversation survives a reload)

**P2** · effort **M** · open · [register entry](open-issues-2026-11-01.md#ux-07)

**Why it happens.** These screens keep filters and tabs in useState, and the shell resets scroll on every path change. useApi refetches on every mount with no cache, so even a restored scroll position would land on a page that is still loading.

**Recommended (1. One URL-state hook).** Now, following the rules Interventions already uses (replace history, leave defaults out). Do the scroll part (option 2) only after UX-03 lands, as its own item.

**Steps:**

1. New `src/lib/urlParam.ts`: useUrlParam`<T extends string>`(key, fallback, allowed) returns [value, set]. set calls setParams((p) =&gt; ..., { replace: true }) and deletes the key when the value equals the default.
2. Use it in TeamsPage (unit and fn; keep the free-text query in local state copied to the URL on every change with replace, as Interventions does (it has no debounce)), PlaybookPage (fn, outcome), the TeamResultsPage Trends period, LibraryPage (tab), DataGuidePage (section), ReviewQueuePage (tab) and InterventionDetailPage HeadlineChart (measure), each with its own key.
3. `src/pages/AskPage.tsx:162-170`: keep c in the URL and drop only 'turn'. Set ?c= (replace) when an answer starts a conversation (:135), and remove it in startOver (:173-186). In Conversations (:383-392), render a Link to '?c=`<id>`' with aria-current, keeping the dimmed look while busy.
4. e2e, per screen: set a filter or tab, open a detail, go Back, and expect the filter or tab restored; a reload keeps it; reloading Ask keeps the open conversation.

**Options considered:**

- **1. One URL-state hook** **(recommended)** · effort M. Add useUrlParam(key, fallback, allowed) over useSearchParams (history replaced, defaults left out of the URL) and use it on the 7 screens. In Ask, keep ?c= in the URL while a conversation is open, and make the list items links to ?c=. Leave scroll as it is. *Risk:* Low to medium. *Trade-offs:* Back, reload and shared links keep filters and tabs; scroll still resets.
- **2. Option 1 plus scroll restoration** · effort L. After UX-03's data router, add ScrollRestoration, keep the scroll reset for push navigations, and give useApi a small in-memory cache so a Back render is full height at once. *Risk:* Medium: cache staleness, and every in-page setParams needs preventScrollReset. *Trade-offs:* Full 'return to where I was'.
- **3. sessionStorage per screen** · effort S. Remember filters per screen in sessionStorage. *Risk:* Links cannot carry the state, and it differs from Interventions' URL pattern. *Trade-offs:* No URL change.

**Checker's notes.** The planned e2e check 'reloading Ask keeps the open conversation' already passes at HEAD through localStorage, so it does not test the change. Test instead that a fresh browser opening /ask?c=`<id>` shows the conversation, or that Back returns to the previous conversation. If ?c= is also written for a conversation restored from storage, the toHaveURL(/\\/ask$/) waits at `tests/e2e/helpers.ts:9` and `first-run.spec.ts:29` need a look.

**Tests and parity.** Parity: default screens render the same (no params, same defaults), so the 7 screens do not change. Turning Ask's list items into links changes ARIA and inventory in hrbp-ask, hrbp-ask-verdict, hrbp-ask-decline and manager-ask at both sizes (8 records; all four include 'Your conversations'), and `tests/parity/flows.spec.ts:77` and `tests/e2e/agent.spec.ts:33` must switch to getByRole('link'). Re-baseline them in their own commit: `$env:PARITY_UPDATE='1'`; npx playwright test -c `tests/parity/playwright.config.ts` --project=desktop --project=phone --no-deps -g "ask". No PRD wording or privacy-minimum change; history and scope checks stay on the server.

**Depends on.** UX-03 (only for scroll restoration); A11Y-10 (same links-versus-buttons pattern); ENG-03 (Ask re-baseline)

**Cost.** None

**Your decision.** Should Ask's conversation list become links that keep ?c= in the address (recommended: Back between conversations, open-in-new-tab and shared links work (reload already restores the conversation), at the cost of an Ask re-baseline), or stay buttons with ?c= kept only for reload? Is scroll restoration worth a follow-up after the router change (option 2)?

<a id="ux-08"></a>

#### UX-08 · Check-in undo policy: who may undo, and for how long

**P2** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#ux-08)

**Why it happens.** The implementing agent chose the undo rule (D38) without the team's answer to the one-pager question. The server's window (the whole synthetic day, which lasts until the next quarter is added) also differs from the page's visit-only Undo.

**Recommended (1. Confirm D38 as is).** Answer the one-pager question with D38 and record the sign-off. Add UX-25's precise-undo guard (the record route returns a token that the undo must send) when one-role accounts return; under D35 it changes nothing visible.

**Steps:**

1. `EXECUTION_PLAN.md:44`: add 'Approved by `<owner>` on `<date>`' to D38, or replace D38 with the chosen option.
2. `docs/ux-audit/ux-audit-2026-10-27-one-pager.md:32`: record the team's answer.
3. If option 2: in `server/routes/write.ts` after :338, return 403 'Only the person who recorded this answer can undo it.'; in `tests/integration/checkins.test.ts`, a second in-scope one-role account (seeded under APP_ENV=test) gets 403.
4. If option 3: add a migration for CheckIn.recordedAt, set it at `write.ts:319` and check it at :342, with integration tests inside and outside the window.

**Options considered:**

- **1. Confirm D38 as is** **(recommended)** · effort XS. Anyone with the team in scope may undo, for answers recorded in the app on the current synthetic date; history is kept, and Undo shows only for this visit. *Risk:* Low: every undo is in the change history and the result is reassessed at once. *Trade-offs:* Matches PRD Section 4. The server window is long while the demo date stays frozen.
- **2. Recorder only** · effort XS. Add 'if (c.recordedById !== user.id) return 403' after `write.ts:338`. *Risk:* An HR business partner cannot fix a manager's mis-tap. Nothing changes visibly under D35. *Trade-offs:* Matches the R-02 spec, departs from PRD Section 4.
- **3. Short real-time window** · effort S. Add a CheckIn.recordedAt column (migration) and allow undo for, say, 15 minutes. *Risk:* Mixes real and synthetic time, which the spec ruled out. *Trade-offs:* Closes the long window.
- **4. Edit in place** · effort M. Allow changing the answer directly on the same day. *Risk:* More UI and more history rules. *Trade-offs:* One step instead of undo then record.

**Tests and parity.** Option 1: none. Option 2: one integration test; no parity or e2e change, since the demo account is always the recorder. Option 3: a migration plus integration tests; no parity change. No PRD wording change. PRD Section 4 (HR business partners hold all manager actions) is the rule option 2 would depart from.

**Depends on.** UX-09 (same sign-off session); UX-25 item 3 (precise undo guard)

**Cost.** None

**Your decision.** Who may undo a check-in, and for how long? (a) Anyone with the team in scope, on the same synthetic day (D38, recommended); (b) only the person who recorded it; (c) a short real-time window; (d) edit in place.

<a id="ux-09"></a>

#### UX-09 · Phase 1 product decisions D37 to D53 are waiting for sign-off

**P2** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#ux-09)

**Why it happens.** The audit run was told to decide alone and report. It recorded its choices, but the owner never confirmed them.

**Recommended (1. Approve all as recorded).** With one note on D44: keep credentials off the page, and hand out the demo account details together with the URL (see `ACCOUNTS.md` and ENG-17). D37 (scrolling nav row), D45 (one primary button per screen; wording kept on purpose), D47 (no names, ids or free text in metrics; counts, not percentages), D48 (no preselected teams, per FR-06), D49 (conversations kept as the FR-19 review record) and D52 (outcomes only in roles that may reopen them) are consistent with the PRD and tested. D38 is decided separately in UX-08.

**Steps:**

1. `EXECUTION_PLAN.md`: after D53, add 'D37 to D53 reviewed and approved by `<owner>` on `<date>`', noting any exception.
2. If D44 changes: add a development-only line to `src/pages/LoginPage.tsx` naming where to get demo access (never the password), then re-baseline login-desktop and login-phone.

**Options considered:**

- **1. Approve all as recorded** **(recommended)** · effort XS. Add one sign-off line to `EXECUTION_PLAN.md`. *Risk:* Low. *Trade-offs:* Fastest, and keeps behavior that is already tested.
- **2. Approve with changes** · effort M. Approve the rest, but revisit D44 and/or D37 (a menu button on phones). For D44: the sign-in page already says where demo access is ('The demo email and password are in `ACCOUNTS.md`, in the ImpactLoop project folder.'), so someone given only a URL needs the details sent with the URL, or a contact or demo email on the page. *Risk:* A D37 change touches every phone screen and its parity records. *Trade-offs:* An easier cold start for judges.
- **3. Review each in a meeting** · effort S. Walk through D37 to D53 with the team. *Risk:* None. *Trade-offs:* Costs meeting time.

**Checker's notes.** Step 2's D44 change ('add a development-only line ... naming where to get demo access') repeats `src/pages/LoginPage.tsx:83-85`, so it changes nothing for a URL-only evaluator. Re-baselining the login or phone records conflicts with D58 ('reverted, never re-recorded', `EXECUTION_PLAN.md:64`), so those paths need ENG-03, which depends_on leaves out.

**Tests and parity.** Option 1: none. A D44 change alters the login records (tests/parity/baseline/aria/login-\*.yml) and needs a re-baseline; a D37 change alters every phone record. No PRD wording or privacy-minimum change for option 1.

**Depends on.** UX-08 (D38); ENG-10 (owner sign-off on the other unapproved changes, in the same session)

**Cost.** None

**Your decision.** Approve D37 to D53 as recorded (recommended)? If not, which should change: D37 phone nav (scrolling row or menu button), D44 sign-in page shows no credentials, D45 secondary header button and kept wording, D47 metric privacy, D48 no preselected teams, D49 conversations never deleted or renamed, or D52 review outcomes only in roles that may reopen them?

<a id="ux-10"></a>

#### UX-10 · The F-27 restatement target and the audit's user hypotheses need human testers

**P2** · effort **M** · open · [register entry](open-issues-2026-11-01.md#ux-10)

**Why it happens.** These targets measure what people understand and how fast they act, which only sessions with people can show. Under D35 one account holds every role, so the in-app counts are sign-ins, not people.

**Recommended (1. Moderated sessions with volunteers).** Now, with 10 people if possible (the PRD states the target as 8 of 10), and send option 2's request in parallel. Report the counts in the audit and the deck.

**Steps:**

1. Write a one-page script and score sheet in docs/ux-audit/: the tasks, the timing rules, and what counts as a correct restatement (the label, the confidence level and the next step all named).
2. Prepare a scratch database (DATABASE_URL pointing to a scratch file, then npm run reset-db against it) so the sessions never touch `db/impactloop.db`. Use the demo account, one phone and one laptop.
3. Run the sessions. Per tester, record yes or no for verdict, confidence and next step, and the logging time on the phone. Store no names.
4. Update `docs/ux-audit/ux-audit-2026-10-27.md:906-909` (Blocked becomes Done, with the counts) and `EXECUTION_PLAN.md`; optionally update the Data guide sentence at `src/pages/DataGuidePage.tsx:657`.

**Options considered:**

- **1. Moderated sessions with volunteers** **(recommended)** · effort M. 5 to 10 non-technical classmates or friends, about 20 minutes each, following a script: 30 seconds on Team C's intervention (IL-1042), then restate the verdict, confidence and next step; then log an intervention on a phone, timed. Hypotheses 2 and 5 are optional. *Risk:* A small sample that may not represent HR business partners or managers. *Trade-offs:* Free, fast, and directional.
- **2. Ask the Gallup sponsors for evaluators** · effort S. Send the one-pager's question 3 with the script attached. *Risk:* Timing depends on the sponsors. *Trade-offs:* Closest to real users.
- **3. Paid unmoderated panel** · effort S. Use a remote testing service. *Risk:* Fees and a licence; data leaves the team. *Trade-offs:* Fast and at scale, but not needed.
- **4. State it as a limitation** · effort XS. Say in the deck and the Data guide that the target is untested. *Risk:* The PRD target stays unmet. *Trade-offs:* Honest, but gives no evidence.

**Checker's notes.** If every tester logs the same scripted intervention, the second and later saves get a 409, since the app allows one intervention per team, type, start, focus item and outcome (`server/routes/write.ts:127-129`, :163). Give each tester a different team or type, or reset the scratch database between testers. Also clear browser storage between testers: the Start here card's dismissal is kept per browser (D44, `EXECUTION_PLAN.md:50`).

**Tests and parity.** No code or parity change, unless the Data guide sentence changes; it sits in the Test reports tab, not in the recorded default tab of reviewer-data-guide. No PRD wording change; the PRD target is what gets measured. Keep score sheets free of personal data.

**Depends on.** ENG-09 (test the branch you will ship); ENG-06 (memory to run the app)

**Cost.** None for volunteer sessions; a paid panel would add participant or licence fees

**Your decision.** Who will the testers be? (a) 10 volunteers now (recommended); (b) wait for evaluators from Gallup; (c) a paid panel; (d) report it as untested.

<a id="ux-11"></a>

#### UX-11 · Undoing an 'Other' category can take back the wrong change or get stuck

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-11)

**Why it happens.** Neither request states which state it expects. Categorize does not require the entry to still be waiting, and undo does not name the change it takes back, so a stale tab can stack a same-value change and then undo it.

**Recommended (1. Expected-state guards).** It is the conditional-write pattern the check-in routes already use (`server/routes/write.ts:318-320`, :350), applied to categorize, plus naming the change on undo. Undo keeps its current behavior when no changeId is sent, so an old tab still works.

**Steps:**

1. `server/routes/write.ts:260-266`: inside a $transaction, run updateMany where { id, playbookCategory: null }. If count is 0, return 409. Otherwise create the change row and return { category, changeId }.
2. `server/routes/write.ts:272-283`: read an integer req.body.changeId. If it is present and last.id !== changeId, return the existing 'already undone' 409. Keep the old behavior when it is absent.
3. `src/pages/MenuPage.tsx:451-454`: keep res.changeId with the saved row; at :465, send { changeId }.
4. `tests/integration/menu.test.ts`: a second categorize of the same entry gets 409; a stale undo with an old changeId gets 409 and leaves the category in place; Promise.all of two categorize calls ends with exactly one change row (the old code writes two, so this test can fail, which closes ENG-18's gap for this route).

**Options considered:**

- **1. Expected-state guards** **(recommended)** · effort S. Categorize writes only while the entry is still uncategorized: a conditional updateMany on playbookCategory: null, with the change row in the same transaction and a 409 'This entry was categorized meanwhile. Reload to see it.' Categorize returns the change id, and undo takes { changeId } and refuses unless it is the latest categorize change for that entry. *Risk:* Low. *Trade-offs:* A small API change: one new body field and one new 409.
- **2. Refuse same-value only** · effort XS. Return 400 when menu.type === iv.playbookCategory. *Risk:* A stale tab can still undo someone else's categorization. *Trade-offs:* Stops the stuck state only.
- **3. Leave as is** · effort XS. Document it. *Risk:* A stuck entry needs a database fix. *Trade-offs:* None.

**Checker's notes.** (1) The existing test at `tests/integration/menu.test.ts:272-292` re-categorizes IL-1068 from Weekly one-on-ones to Coaching and expects 200. If categorize accepts only entries with no category, that call returns 409, so the test must be rewritten. D51's 'restores the category from before the latest in-app categorization' (`EXECUTION_PLAN.md:57`) and MenuPage's back-to-an-earlier-category branch (`MenuPage.tsx:383-386`) would also become unreachable. test_impact lists only new cases. (2) The Promise.all categorize test fails on today's code (two unguarded writes), but it cannot tell an atomic conditional write from a read-then-check. The R-15 review found that requests do not interleave locally (w84zwgda0.output review finding [5]), so this test does not close ENG-18's gap. (3) A simpler fix: with the categorize guard, nobody can stack a second category, and only the tab that categorized shows Undo. That fixes the reported UI cases without changeId, which would then only protect direct API calls.

**Tests and parity.** Parity: none. The Menu flow in `tests/parity/flows.spec.ts` categorizes and undoes once, which still passes. Integration: the new cases above. e2e: `tests/e2e/menu.spec.ts` is unchanged unless it re-categorizes a categorized entry. The new 409 text must avoid causal words. No PRD wording or privacy-minimum change.

**Depends on.** ENG-18 (the concurrency test should be able to fail)

**Cost.** None

**Your decision.** Approve a small change to the R-15 API: categorize returns a changeId, undo sends it back, and a new 409 appears when the entry was categorized meanwhile. Options: yes (recommended), refuse same-value only, or leave as is.

<a id="ux-12"></a>

#### UX-12 · Rating and flagging can send twice, and a double flag can notify reviewers twice

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-12)

**Why it happens.** The client sends on every tap with no busy state. On the server, the 'notify once' rule is a read followed by a separate write rather than one conditional write.

**Recommended (1. Busy state plus one conditional transition).** Done together with UX-06's RateFlag changes, since both touch the same component. Use a ref that ignores clicks while a request runs rather than disabling the pressed button, so keyboard focus stays on it.

**Steps:**

1. `src/components/ui/verdict.tsx`: add const [sending, setSending] = useState&lt;'rate' | 'flag' | null&gt;(null), set and cleared around the two api() calls with try/finally. Set disabled={sending !== null} on both thumbs and on Send flag, which reads 'Sending…' while sending.
2. `server/routes/review.ts:34-37`: replace the read-then-upsert. Try create (catch the unique-constraint error); otherwise updateMany({ where: { queryId: id, OR: [{ status: { not: 'Open' } }, { reason: { not: 'Flagged' } }] }, data: { reason: 'Flagged', status: 'Open', dueBy: due } }). Notify only when the item was created or count is 1.
3. `tests/integration/review.test.ts`: Promise.all of two flags on one answer gives one 'flag' notice per reviewer and one Open item; a third flag after the review closes notifies again.
4. e2e (`tests/e2e/review.spec.ts` or `agent.spec.ts`): double-clicking Send flag shows one toast.

**Options considered:**

- **1. Busy state plus one conditional transition** **(recommended)** · effort S. RateFlag keeps a sending state: both thumbs and Send flag are disabled, and the label reads 'Sending…'. The flag route creates the review item, or moves it to Open and Flagged, with one conditional write (create, else updateMany where it is not already Open and Flagged), and notifies only when that write changed something. *Risk:* Low. *Trade-offs:* None notable.
- **2. Client only** · effort XS. Add the busy state; no server change. *Risk:* Two tabs or a resent request can still notify twice. *Trade-offs:* Fixes the common double tap.
- **3. Server only** · effort S. Add the conditional transition; no busy state. *Risk:* Duplicate audit rows remain. *Trade-offs:* The data is correct; the UI is unchanged.

**Checker's notes.** (1) Disabling the thumb a keyboard user just pressed drops focus to the page. The app restores focus after busy states elsewhere (`MenuPage.tsx:441-446`, `AppShell.tsx:37`), but step 1 has no restore. A ref that ignores clicks while a request runs stops the double send without losing focus. (2) The e2e check 'double-clicking Send flag shows one toast' cannot fail today, since ToastProvider shows one toast at a time (`src/components/ui/Toast.tsx:9-14`). Count the POST /flag requests instead, as `tests/e2e/menu.spec.ts:16-17` does. (3) The Promise.all integration test may also pass on today's read-then-upsert, since local requests did not interleave in the R-15 review (w84zwgda0.output review finding [5]). It needs ENG-18's barrier hook to show that the fix works.

**Tests and parity.** Parity: none, since rest states are unchanged and the flag form is closed at rest. Integration and e2e: the new cases above. 'Sending…' is new UI copy. No PRD wording or privacy-minimum change.

**Depends on.** UX-06 (same component, same pass)

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="ux-13"></a>

#### UX-13 · Home's 'Needs attention' list and the Interventions 'Needs attention' tab count by different rules

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-13)

**Why it happens.** The two lists were written separately, Home's on the server and the tab's in the page, and R-04 aligned only their names, not their rules.

**Recommended (1. One shared rule, Home's).** One rare difference remains: Home counts items, so an intervention that is both overdue and uncategorized is two items on Home but one row in the tab. Accept it, or have Home's count name interventions.

**Steps:**

1. New `shared/attention.ts`: attentionReasons(iv) returns the item kinds in Home's order, from overdue, assessment.state, checkInsOpen, type and categorized; needsAttention(iv) = attentionReasons(iv).length &gt; 0.
2. `server/analysis/reports.ts:96-105`: build the notices from attentionReasons, with their texts unchanged.
3. `src/pages/InterventionsPage.tsx:26` and :33: make inView('attention') use needsAttention. At :21, change the empty text to: 'No check-ins are overdue, none is marked not carried out or completion unknown, and no "Other" entry waits to be categorized.'
4. New `tests/unit/attention.test.ts`: for each seeded scope, the interventionIds in dashboard(...).notices equal the ids the tab shows.
5. Re-baseline the interventions records whose counts change (see test_impact).

**Options considered:**

- **1. One shared rule, Home's** **(recommended)** · effort S. A needsAttention(iv) predicate in shared/ (overdue, not carried out, completion unknown while check-ins are open, uncategorized 'Other'), used by `reports.ts` for the item kinds and by the tab's filter. Update the tab's empty-state text to mention uncategorized entries. *Risk:* Low. *Trade-offs:* The tab gains uncategorized entries and drops completion-unknown entries whose check-ins have closed.
- **2. One shared rule, the tab's** · effort S. Home drops uncategorized entries. *Risk:* Breaks FR-13, which asks the dashboard to list uncategorized entries. *Trade-offs:* Not viable.
- **3. Different names** · effort XS. Keep both rules and rename the tab, for example 'Needs follow-up'. *Risk:* A wording change, and two concepts to explain. *Trade-offs:* No logic change.

**Tests and parity.** Parity: manager-interventions (desktop and phone) changes its tab count from 1 to 2 (`manager-interventions-desktop.yml:41`). Under Home's rule the HR business partner's counts stay at 13, and at 1 in the improvements view. Only manager-interventions (desktop and phone) changes, from 1 to 2, in both its ARIA and inventory records. Command: `$env:PARITY_UPDATE='1'`; npx playwright test -c `tests/parity/playwright.config.ts` --project=desktop --project=phone --no-deps -g "interventions". Review the diff (only tab counts should differ). Unit: the new test. Integration: update `tests/integration/dashboard.test.ts` if it pins notice kinds. The empty-state text change must avoid causal words. No PRD wording or privacy-minimum change.

**Depends on.** ENG-03 (re-baseline of the interventions records); UX-02 (same records; re-baseline once for both)

**Cost.** None

**Your decision.** Use Home's rule for both lists (recommended, since FR-13 keeps uncategorized entries on the dashboard), or rename the tab and keep two rules?

<a id="ux-14"></a>

#### UX-14 · Missing loading, error and empty states the audit listed

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-14)

**Why it happens.** These views treat 'no data yet' and 'request failed' as the empty case, and the bell and Admin lists have no loading or empty branch. The notices route cuts its list to 30 before marking notices read.

**Recommended (1. Add the missing states with existing components).** Reusing LoadingState, ErrorState and EmptyState from `src/components/ui/states.tsx`, with three changes from the check: the missing-chart message must give the privacy reason (the only empty case is a stopped intervention on a team below the privacy minimum), and steps 4 and 5 can go (step 4's branch can never render, and step 5 has no visible effect).

**Steps:**

1. `src/components/layout/AppShell.tsx:158`: also take loading and error from useApi. At :178-210: on error with no data, show a short error line with a 'Try again' button (reload); while loading with no data, show `<LoadingState className="py-4" label="Loading notices" />`; otherwise the list or the empty text.
2. `src/pages/LogInterventionPage.tsx` near :355: when menu.length === 0, show a muted note: 'No menu options are active right now. Choose Other, or ask an HR business partner to restore an option on Menu.'
3. `src/pages/InterventionDetailPage.tsx:111`: when d.charts.length === 0 and the result is reportable, render a small EmptyState, worded with the privacy reason, since the only empty case is a stopped intervention on a team below the privacy minimum.
4. Skip the Admin empty row: the list always includes the signed-in administrator, so it can never render.
5. Skip the notices change: older unread rows never reach the list or the unread count, so it has no visible effect.

**Options considered:**

- **1. Add the missing states with existing components** **(recommended)** · effort S. Bell: a compact LoadingState while loading without data, and an inline error with retry on failure. Log: a note when no menu option is active. Detail: a one-line 'No chart yet' panel for a reportable result without a chart. Admin: an empty row. Notices: mark every visible unread notice read, not only the 30 shown. *Risk:* Low. *Trade-offs:* A few new sentences of copy.
- **2. Bell only** · effort XS. Fix the bell, which is on every screen, and leave the rest. *Risk:* Low. *Trade-offs:* Partial.

**Checker's notes.** (1) Step 3's copy gives the wrong reason for a missing chart. A chart is built for any result that is not 'not reportable' on a team that is not below the privacy minimum, even before any after quarter (`server/routes/read.ts:334`; `server/analysis/engine.ts:551-576`). A team below the minimum is 'not reportable' unless the intervention is stopped (`engine.ts:339-340`). So the only empty case is a stopped intervention on such a team, where 'it appears once a quarter after the start has results' is false. The message should give the privacy reason (hard rule 2). No seeded intervention reaches this case (`scratchpad/verify/empty-chart.ts`). (2) Step 4 adds a branch that can never render. (3) Step 5 has no visible effect today. Older unread rows never reach the list or the unread count, which both use the same 30 (`read.ts:297-298`; `specs/R-16.md:408`). The read also still stops at the 300 newest (`read.ts:62`).

**Tests and parity.** Parity: none. The settled bell in hrbp-notices-open still shows the empty text, and the other new states appear on no recorded screen. Integration: one new notices test. e2e: optionally, a bell error test with a routed 500. The new copy must avoid causal words. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="ux-15"></a>

#### UX-15 · Date and number formatting: timestamps shown as their UTC day, hand-built formats, no translate='no'

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-15)

**Why it happens.** The date helpers were written for ISO business dates in UTC and then reused for timestamps. Number formatting is hand-written with toFixed, and nothing marks names or ids as not to be translated.

**Recommended (1. Settle dates through UX-04, small fixes for the rest).** The visible gains are thousands separators on large chart values and protection of the wordmark and ids from page translation. UX-04 settles it for the timestamps it restamps. Under UX-04's own decision, test report dates stay on the real clock, so the Data guide still shows them by their UTC day.

**Steps:**

1. `shared/dates.ts` and `src/lib/format.ts:19-20`: add a comment that displayed timestamps are stamped on the app clock (UX-04), so their UTC day is the app day.
2. `src/lib/format.ts`: add formatNumber(v, decimals) = new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v). Use it at `charts.tsx:154` and :210, in the tooltip formatter (chartValue) and in the chart tables, keeping the minus-sign rules of formatRange.
3. `src/components/layout/Logo.tsx:17`: put translate="no" on the name span. Add translate="no" where intervention ids (IL-xxxx) and item ids (Qxx) render as standalone text, for example `src/pages/InterventionsPage.tsx:225`. Team names can stay translatable.
4. `tests/unit/chart-tables.test.ts`: a value of 4405 reads '4,405'.

**Options considered:**

- **1. Settle dates through UX-04, small fixes for the rest** **(recommended)** · effort S. Once UX-04 stamps displayed timestamps on the app clock, their UTC day is the app day by construction, so keep slice(0, 10) and document why. Keep the hand-written month names (their output matches Intl en-US). Format chart ticks, tooltips and chart tables with one Intl.NumberFormat('en-US') helper. Add translate="no" to the wordmark and to intervention and item ids. *Risk:* Low. *Trade-offs:* Dates stay UTC-based, consistent with business dates.
- **2. Local-time timestamps with Intl** · effort S. Show timestamps in the viewer's time zone with Intl.DateTimeFormat. *Risk:* With app-clock stamps, a viewer west of UTC would see the day before the header's date. *Trade-offs:* Only correct for real-clock stamps.
- **3. Full Intl rewrite** · effort S. Replace the formatting in `shared/dates.ts` with Intl pinned to en-US and UTC. *Risk:* Touches server wording (answers and summaries), which must stay identical. *Trade-offs:* No visible gain in en-US.

**Checker's notes.** Step 1's comment ('displayed timestamps are stamped on the app clock') would be wrong for test reports (`DataGuidePage.tsx:615`). Step 3's example at `InterventionsPage.tsx:224-226` renders the id inline with the status ('{iv.id} · {iv.status}'), so the id needs its own span.

**Tests and parity.** Parity: translate is not a recorded attribute (`tests/parity/support.ts:163` kept list) and the chart drawings are aria-hidden, so nothing changes unless a chart table in a default view shows a value of 1,000 or more. Check the team records hrbp-team-C, hrbp-team-K and manager-team-G; the weekly view, where such values appear, is not the default. Unit: update the chart-tables test. No PRD wording or privacy-minimum change; server text is untouched.

**Depends on.** UX-04

**Cost.** None

**Your decision.** None beyond approving the fix (it follows the clock choice in UX-04).

<a id="ux-16"></a>

#### UX-16 · Typing re-renders whole pages, and Playbook blanks its results when the outcome changes

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-16)

**Why it happens.** Typing updates state high in the tree with no memoization below it. The Playbook remount throws away the data useApi would otherwise keep while the next response loads.

**Recommended (1. Memoize and keep data).** The Playbook part alone is a one-line fix with a clear visible gain.

**Steps:**

1. `src/pages/AskPage.tsx:80`: const thread = useMemo(() =&gt; mergeTurns(loaded?.turns ?? [], turns), [loaded, turns]). At :492, wrap AnswerView in React.memo.
2. `src/pages/LeadershipSummaryPage.tsx:340-342`: useMemo for bars, turnover and reported, keyed on s.facts. `src/components/charts/charts.tsx`: wrap VerdictBars and TrendChart in memo.
3. `src/pages/InterventionsPage.tsx:89-92`: keep setTeam immediate, and write ?team= after 300 ms without typing (clear the timer on unmount and in showAll).
4. `src/pages/PlaybookPage.tsx:53`: remove key={outcome} and update the comment, since `src/lib/api.ts:50-63` already ignores an older response. Add aria-busy={state.loading} on the panel wrapper.
5. Check with the React DevTools Profiler before and after: type 20 characters in Ask with 6 answers open, and in a summary wording box.

**Options considered:**

- **1. Memoize and keep data** **(recommended)** · effort S. Ask: useMemo the merged thread and wrap AnswerView in memo. Summary: useMemo the chart data and wrap VerdictBars and TrendChart in memo. Interventions: debounce the URL write (the list already filters from local state). Playbook: drop key={outcome} so useApi keeps the old results while loading, with aria-busy on the panel. *Risk:* Low. *Trade-offs:* None notable.
- **2. Move state down** · effort M. A QuestionBox component owns the Ask draft, and each wording box owns its own text, reporting changes on blur. *Risk:* More prop plumbing for submit and validation. *Trade-offs:* Even fewer renders.
- **3. Leave it** · effort XS. Fine on desktop; only low-end phones lag. *Risk:* Playbook still collapses on every outcome change. *Trade-offs:* None.

**Checker's notes.** Step 3: a pending URL write builds on window.location.search (`InterventionsPage.tsx:82-87`). If a link or Back changes the address within 300 ms, the late write puts ?team= back while the box shows the new value (the effect at :77-79 has already reset it). Clear the timer on navigation too. Step 4: the useApi state lives in PlaybookResults (`PlaybookPage.tsx:59-60`), not in the panel wrapper (:51). React also writes aria-busy="false" at rest unless the value is state.loading || undefined. Neither affects parity, since aria-busy is not recorded.

**Tests and parity.** Parity: none. There is no DOM change at rest, and aria-busy is set only while loading, so settled screens are unchanged. e2e: `tests/parity/flows.spec.ts:98-99` (team search) still passes, since toHaveURL waits; any test that reads ?team= right after fill() must wait for it. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="ux-17"></a>

#### UX-17 · Many controls give no press feedback on touch screens

**P3** · effort **S** · partly-open · [register entry](open-issues-2026-11-01.md#ux-17)

**Why it happens.** The 1602497 polish added active: states to buttons and header controls only. The other controls rely on hover:, which Tailwind v4 applies only on devices that can hover, and the native tap highlight is turned off.

**Recommended (1. Add an active: class beside each hover:).** Following the recipe 1602497 already used for buttons, so every tappable surface shows a press on touch screens.

**Steps:**

1. Add active: classes at the 22 locations above, plus these hover-only controls the list missed: `AppShell.tsx:84` (Switch), :285 (main nav links, which `guidelines-3.txt` [5] flagged as :275), `ReviewQueuePage.tsx:443` (reviewer mode switch), `LogInterventionPage.tsx:361` (intervention option cards), and the summaries at `AskPage.tsx:468` and `ReviewQueuePage.tsx:713`. Rows and summaries get 'active:bg-surface'; tabs (`primitives.tsx:254`) get 'active:text-ink'; the Log toggles (:451, :498), the thumbs (`verdict.tsx:210`, :213) and `TeamsPage.tsx:83` get 'active:border-ink-soft active:bg-surface'; the flag button (`verdict.tsx:221`) gets 'active:bg-brand-tint'.
2. Check by hand with phone touch emulation, then run npm run test:parity to confirm no record changes.

**Options considered:**

- **1. Add an active: class beside each hover:** **(recommended)** · effort S. active:bg-surface on rows and summaries, active:text-ink on tabs, active:border-ink-soft and active:bg-surface on toggles and thumbs, active:bg-brand-tint on the flag button. *Risk:* Low (looks only). *Trade-offs:* About 22 class edits.
- **2. Restore a tokenized tap highlight** · effort XS. In `global.css`, set -webkit-tap-highlight-color to var(--color-brand-tint) instead of transparent. *Risk:* A flash on every tap (WebKit and Blink only), which does not look like Gallup. *Trade-offs:* One line.
- **3. Shared press utility** · effort S. A @utility pressable in `global.css` sets the hover and active backgrounds, replacing the class pairs. *Risk:* Low. *Trade-offs:* Cleaner over time.

**Tests and parity.** Parity: none, since class names are not recorded. This is looks-only, which `CLAUDE.md` rule 4 and `DESIGN.md` allow. e2e: none. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="ux-18"></a>

#### UX-18 · Narrow verdict-bar segments show no count on phones

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-18)

**Why it happens.** The label rule uses one fixed width for any number. On phones the fixed 160 px category column leaves about 120 px for the bars, so a count of 1 is narrower than 18 px.

**Recommended (1. Digit-aware threshold plus a narrower label column on phones).** Then check the phone captures. Add option 2 only if a narrow middle segment still lacks its count.

**Steps:**

1. `src/components/charts/charts.tsx:252`: const need = String(value).length \* 7 + 4; if (!value || w &lt; need) return null.
2. `src/components/charts/charts.tsx:274-286`: read the container width (ResponsiveContainer's onResize or a wrapper ref) and pass width={narrow ? 120 : 160} to the YAxis. CategoryTick (:238-245) uses the same width minus 8.
3. Check phone shots from npm run design:shoot for hrbp-playbook, manager-playbook, hrbp-summary and an Ask playbook answer.

**Options considered:**

- **1. Digit-aware threshold plus a narrower label column on phones** **(recommended)** · effort S. A label needs digits × 7 + 4 px. The category column shrinks to 120 px when the chart is narrower than about 480 px, and CategoryTick follows. *Risk:* Low; category labels wrap to two lines more often. *Trade-offs:* True proportions are kept.
- **2. Count past the bar's end** · effort S. When the last segment is too narrow, draw its count in ink just past the end of the bar. *Risk:* Does not help a narrow middle segment, and can collide with the right margin. *Trade-offs:* Works at any width.
- **3. Minimum segment width** · effort XS. Set Recharts minPointSize. *Risk:* Distorts proportions (a 1 looks like a 2). *Trade-offs:* Simplest.

**Checker's notes.** Step 3: npm run design:shoot shoots only the parity screens (`design-review/shoot.ts:80` loops over SCREENS). The parity fixtures hold 7 verdict turns and 1 declined question and no playbook answer (`tests/parity/fixtures/ask-conversations.json`; `support.ts:17-18`). Checking an Ask playbook answer therefore needs a stored fixture or a live question. Also, a 120 px column leaves 112 px for labels in a 36 px box (`charts.tsx:242`). Menu names can be up to 60 characters (`server/routes/write.ts:363`), so long names may wrap past two lines and overlap the next bar.

**Tests and parity.** Parity: none. The drawing is aria-hidden, and the chart table carries every count (`src/components/charts/charts.tsx:297`). Unit: none needed. No PRD wording or privacy-minimum change; the bars only show cells that already pass the minimum.

**Depends on.** None

**Cost.** None

**Your decision.** How should phones show narrow verdict segments: (a) digit-aware threshold with a narrower label column (recommended); (b) the count drawn past the bar's end; (c) a minimum segment width (distorts)?

<a id="ux-19"></a>

#### UX-19 · Fields lack name, autocomplete and spellcheck attributes

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#ux-19)

**Why it happens.** The fields are controlled React inputs, which work without name or autocomplete, so browsers fall back to their own autofill guesses.

**Recommended (1. autoComplete off and spellCheck where it matters, no name).** AutoComplete="off" on the search and free-text inputs (SearchField covers most searches); spellCheck={false} on the sign-in email, the team search and the 'Other' short name. Leave name off, since no form posts natively.

**Steps:**

1. `src/components/ui/primitives.tsx:291`: add autoComplete="off" and spellCheck={false} to SearchField's input.
2. `src/pages/LogInterventionPage.tsx:388` (the 'Other' short name, also spellCheck={false}) and :428 (team search): add autoComplete="off".
3. Add autoComplete="off" to the single-line inputs at `src/components/ui/verdict.tsx:231`, `src/pages/LibraryPage.tsx:189`, `src/pages/MenuPage.tsx:279`, `src/pages/ReviewQueuePage.tsx:274` and :542, and `src/pages/InterventionDetailPage.tsx:451`. Textareas need nothing.
4. `src/pages/LoginPage.tsx:49-57`: add spellCheck={false} and autoCapitalize="none" to the email field.

**Options considered:**

- **1. autoComplete off and spellCheck where it matters, no name** **(recommended)** · effort XS. autoComplete="off" on the search and free-text inputs (SearchField covers most searches); spellCheck={false} on the sign-in email, the team search and the 'Other' short name. Leave name off, since no form posts natively. *Risk:* Low. *Trade-offs:* Parity-neutral.
- **2. Full attributes** · effort S. Also add name to every field. *Risk:* Every visible field's inventory entry changes, so many records need a re-baseline. *Trade-offs:* Matches the guideline to the letter, with no functional gain.

**Tests and parity.** Parity: none, since autocomplete, spellcheck and autocapitalize are not recorded attributes (`tests/parity/support.ts:163`); confirm with npm run test:parity. e2e: none. Placeholder wording stays with CNT-03. No PRD wording or privacy-minimum change.

**Depends on.** CNT-03 (placeholder wording, handled separately)

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="ux-20"></a>

#### UX-20 · The data-use notice drops the utility bar and its Synthetic data badge

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#ux-20)

**Why it happens.** The sign-in page copied the utility bar inline instead of sharing a component, and the welcome page was never given one.

**Recommended (1. Shared entry bar).** Move LoginPage's bar into `src/components/layout/EntryBar.tsx` and render it on both LoginPage and WelcomePage.

**Steps:**

1. Create `src/components/layout/EntryBar.tsx` from `src/pages/LoginPage.tsx:35-40`. Use it in LoginPage, and at the top of WelcomePage inside the same 'flex min-h-screen flex-col' frame LoginPage uses at :33.
2. Check the welcome page at 390 and 1440 px.
3. Re-baseline welcome-desktop and welcome-phone on a fresh parity database, where the notice is still pending: `$env:PARITY_UPDATE='1'`; npx playwright test -c `tests/parity/playwright.config.ts` --project=notice. Review the diff (only that one text line should be added) and commit it alone.

**Options considered:**

- **1. Shared entry bar** **(recommended)** · effort XS. Move LoginPage's bar into `src/components/layout/EntryBar.tsx` and render it on both LoginPage and WelcomePage. *Risk:* Low. *Trade-offs:* The welcome records gain two text nodes and need a re-baseline.
- **2. Badge only** · effort XS. Add only the Synthetic data badge above the welcome title. *Risk:* Low. *Trade-offs:* The page still differs from the others.
- **3. Leave it** · effort XS. The notice already says the data is synthetic (`WelcomePage.tsx:44`). *Risk:* None. *Trade-offs:* The badge stays missing for one step.

**Tests and parity.** Parity: the welcome-desktop and welcome-phone ARIA records each gain one line, '- text: Corvane Bank · Contact Centers Synthetic data', before '- main:'. The login records stay identical, since the same markup moves into a component; the notice project re-records them too, with no diff expected. e2e: none. No PRD wording or privacy-minimum change; existing text is reused.

**Depends on.** ENG-03 (re-baseline of the two welcome records)

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="ux-21"></a>

#### UX-21 · Success-metric counts have known distortions

**P3** · effort **M** · open · [register entry](open-issues-2026-11-01.md#ux-21)

**Why it happens.** The R-11 event fields were kept minimal (D47), and the page sends an event for every intermediate filter state. First-run steps are counted per step rather than within visits that recorded 'shown'.

**Recommended (1. Three small fixes and a note).** Add option 3's cutoff only if the demo numbers matter.

**Steps:**

1. `server/services/metrics.ts:43`: add role: userOf(req).role to the stored detail.
2. `server/analysis/successMetrics.ts`: add a by-role split (HR business partner, manager) for filters and verdict views. At :90, compute firstRun only from visits that have the 'shown' step.
3. `src/lib/metrics.ts`: add a useTrack(event, { settleMs }) option; `src/pages/InterventionsPage.tsx:81` passes settleMs: 800.
4. `src/pages/DataGuidePage.tsx:655-657`: extend the note with the limits (demo and test use are counted; visits before deployment have no key).
5. `tests/unit/success-metrics.test.ts`: the role split works, and first-run counts never exceed 'Card shown'. `tests/integration/metrics.test.ts`: the stored detail includes role and no other new field.

**Options considered:**

- **1. Three small fixes and a note** **(recommended)** · effort S. Add the active role (an enum, not a name or id) to every event in recordMetric. Send interventions_filtered only once the view settles (an 800 ms trailing debounce in useTrack for that event). Count first-run steps only within visits that have a 'shown' event. State in the Data guide note that counts include the team's own demo and test use, and that sessions open at deployment have no visit key. *Risk:* Low. *Trade-offs:* D47 still holds: no names, ids or free text.
- **2. Document only** · effort XS. Add the five limits to the Data guide note. *Risk:* None. *Trade-offs:* The numbers stay distorted.
- **3. Count from a release date** · effort S. A read-time 'since `<date>`' cutoff for the metrics, instead of deleting rows (FR-16 keeps audit logs). *Risk:* Low. *Trade-offs:* Cleaner demo numbers.

**Checker's notes.** Adding role in recordMetric (`server/services/metrics.ts:43`) puts it on every metric event. That breaks existing exact-shape assertions in `tests/integration/metrics.test.ts` at :90, :139, :149, :156, :211, :216, :232-233 and :240 (toEqual or an exact key list). It also breaks the closed-set check at :292-303, whose allowed set holds no role values. test_impact says only 'as listed' and leaves these out. Showing the by-role split also needs a SuccessMetricsDto change (`shared/api.ts:287`) and new rows in DataGuidePage metricGroups (:680-744), which the steps omit. The filters toEqual at `metrics.test.ts:333` would change too. A trailing 800 ms debounce has to flush on unmount; otherwise a view chosen just before opening an intervention is never counted.

**Tests and parity.** Parity: none. The metrics sit at the end of the Data guide's Test reports tab, which reviewer-data-guide does not record (it records the default tab). Unit and integration: as listed. The note's new text must avoid causal words. Privacy: role is an enum, consistent with D47. No PRD wording change.

**Depends on.** None

**Cost.** None

**Your decision.** Add the active role to each metric event (recommended: an enum, with no names or ids) and show HR business partner use separately? Optionally, count only events after a release date.

<a id="ux-22"></a>

#### UX-22 · Ask conversation history trade-offs accepted at demo scale

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-22)

**Why it happens.** R-13 chose a conservative scope check and fixed caps sized for the demo (accepted in its spec). The toast and the sticky column were not written for these edge cases.

**Recommended (1. Fix the three cheap ones, accept two).** Keep R-13's conservative rule (privacy first) and the 20-turn cap at demo scale. Two changes from the check: key the new GET limiter by session, not by user, since under D35 every viewer shares one account; and try the column cap on the default Ask screen first, since with five conversations listed it may add an inner scrollbar there.

**Steps:**

1. `server/routes/ask.ts`: add a reads limiter, rateLimit({ windowMs: 60_000, limit: 120, keyGenerator: the session id }, since under D35 every viewer shares one user), on GET /ask/suggestions, /ask/conversations and /ask/history.
2. `src/pages/AskPage.tsx:184`: keep the 'Reopen the earlier one from Your conversations' half of the toast only when conversations.data?.conversations includes the current conversation; otherwise toast 'New conversation started.'
3. `src/pages/AskPage.tsx:295`: add 'lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto' to the sticky column. Check first that the default Ask screen, with five conversations listed, doesn't get an inner scrollbar, and give the column inner padding so focus outlines aren't clipped.
4. `tests/integration/conversations.test.ts`: the 121st history read within a minute gets 429. Check by hand at 1440x900 with 20 conversations.

**Options considered:**

- **1. Fix the three cheap ones, accept two** **(recommended)** · effort S. Add a per-user rate limit to GET /ask/\* (express-rate-limit is already a dependency). Show the 'Reopen…' half of the toast only when the earlier conversation is in the list. Cap the sticky column at the window height with its own scroll. Keep (1) and (3) as accepted trade-offs. *Risk:* Low. *Trade-offs:* Mixed-team answers still disappear on reload.
- **2. Also relax the scope rule** · effort S. Treat teams the asker named, for which the answer shows no results and which the stored allowedTeams marked as outside scope when asked, as the asker's own words for every answer type. *Risk:* Medium: it loosens a privacy check and needs careful tests. *Trade-offs:* Mixed-team answers stay visible in the role that asked them.
- **3. Accept all five** · effort XS. Document them. *Risk:* Low at demo scale. *Trade-offs:* None.

**Checker's notes.** Step 3: the R-13 spec puts the left column at about 850-950 px with five conversations at 900 px tall (`specs/R-13.md:479`), and R-13 impl openIssues[2] says about 1,000 px. Both are above calc(100vh-5rem) = 820 px. The parity Ask data already lists 5 conversations plus 'Show 3 more' (`hrbp-ask-desktop.yml:58-71`). So the cap would likely add an inner scrollbar to the default Ask screen, not only with 'Show N more' open; those heights were measured before the redesign. overflow-y:auto also clips sideways, which would cut the 2 px-offset global focus outline (`src/styles/global.css:55-57`) of the full-width conversation buttons (`AskPage.tsx:388`) unless the column gets inner padding. Step 1: under D35 every demo viewer shares one account, so a user-`<id>` key gives them all one 120/min bucket. The events limiter keys by session for exactly that reason (`server/routes/metrics.ts:27-28`).

**Tests and parity.** Parity: none. No recorded screen has 'Show N more' open, and the toast appears only after New conversation. Integration: one rate-limit test. The shorter toast is new copy. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** None

**Your decision.** Keep R-13's conservative rule that hides a mixed-team answer on reload (recommended), or relax it for teams the answer showed no results for?

<a id="ux-23"></a>

#### UX-23 · Log links: small gaps left by R-12

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-23)

**Why it happens.** logPrefill relies on its caller for the team limit and for active options, and the link carries the 'Other' name as a URL parameter. The link label is the same however many other teams there are.

**Recommended (1. Five small fixes).** Minus its cap on linked teams: dropping teams the user linked without a message is what an earlier review rejected on purpose, so keep the Save message. Pass meta.menu only to the logPrefill call at :148, not to the menu that also feeds the type cards.

**Steps:**

1. Keep the linked teams as they are (an earlier review kept the Save message on purpose). Filter o.menu by status === 'Active' inside logPrefill (Choices.menu gains a status field), and pass meta.menu only to the logPrefill call at `src/pages/LogInterventionPage.tsx:148`.
2. `src/pages/LogInterventionPage.tsx`: on mount, if prefill.type is set and its option (inside #log-field-type) is off screen, scroll it into view with block 'center', respecting reduced motion.
3. `src/pages/InterventionDetailPage.tsx:130`: link to logLink({ type, focus, outcome }) with state={{ name: iv.otherName }}. logPrefill reads location.state.name before params.get('name'). TextLink needs a state prop, and LogForm must read useLocation().state and pass it to logPrefill.
4. `src/pages/InterventionDetailPage.tsx:130`: show 'Log the same intervention for another team' when meta.teams.length === 2.
5. `tests/unit/log-link.test.ts`: a retired option is ignored, and a name from router state is used.

**Options considered:**

- **1. Five small fixes** **(recommended)** · effort S. Cap linked teams at MAX_LOG_TEAMS. Scroll the prefilled type option into view on first render when it is off screen. Pass the 'Other' name through router state instead of ?name=, while still reading ?name= from old links. Label the link 'Log the same intervention for another team' when the user has exactly one other team. Move the Active filter into logPrefill so the unit test can include a retired option. *Risk:* Low. *Trade-offs:* New links no longer show the name in the address.
- **2. Only the two correctness fixes** · effort XS. Fixes (1) and (5). *Risk:* Low. *Trade-offs:* The rest stays as is.

**Checker's notes.** Step 1's linked.slice(0, MAX_LOG_TEAMS) silently drops linked teams. The R-12 reviewer weighed exactly this and kept the Save message on purpose: 'Dropping teams the user linked without a message would be worse' (w78u0dqhy.output review.findings[2]). Step 1 also says ':136 passes meta.menu unfiltered', but menu at :136 also feeds the type cards (:355) and lookups (:170, :206, :227). Only the logPrefill call at :148 should get meta.menu, or retired options appear on the form. Step 3 needs more than it names: TextLink (`src/components/ui/primitives.tsx:91`) has no state prop, and logPrefill(params, o) has no access to location, so LogForm must read useLocation().state and pass it in.

**Tests and parity.** Parity: none expected. Only hrbp-intervention-IL-1042 (both sizes) has the link; its type is not 'Other' and the HR business partner has 48 teams, so its href and label stay the same. Unit: the new cases. e2e: check `tests/e2e/log-decision.spec.ts` for any use of ?name=. The new label variant is new copy. No privacy-minimum change.

**Depends on.** None

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="ux-24"></a>

#### UX-24 · Header layout edge cases accepted in phase 1 were not re-checked after the redesign

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#ux-24)

**Why it happens.** The Switch button adds width only after a pick, and below lg the bar wraps instead of reserving that width. The redesign then changed fonts and spacing after these ranges were measured.

**Recommended (2. Accept and document).** Without the re-measure: from 1024 px the bar doesn't wrap and the workspace name truncates, so the shift can only happen in windows about 940 to 1008 px wide, never at common laptop widths. Record that in `EXECUTION_PLAN.md`, and add option 1's thin nav scrollbar for mouse users.

**Steps:**

1. No re-measure is needed: from 1024 px the bar can't shift (see the checker's notes), and design:shoot can't take these widths anyway.
2. Only if you choose to reserve the space instead (option 1): at `src/components/layout/AppShell.tsx:79-88`, always render the button, with className 'invisible' and tabIndex -1 while choice === user.role.
3. `src/components/layout/AppShell.tsx:277` (the nav className holding [scrollbar-width:none]): add a thin scrollbar for fine pointers, for example '[@media(pointer:fine)]:[scrollbar-width:thin]'.
4. Record the result in `EXECUTION_PLAN.md` (D37 or D50).

**Options considered:**

- **1. Re-measure, then reserve the space if needed** · effort S. Screenshot the header at 900-1023 px and at 320 and 360 px, with and without a pending pick. If the jump remains, render Switch at rest with 'invisible' (visibility hidden keeps it out of the accessibility tree and the inventory), so the group's width never changes. Show a thin scrollbar on the nav row for mouse users (pointer: fine). *Risk:* Low (looks only). *Trade-offs:* A blank gap the width of Switch sits in the bar at rest, a small change to the approved look.
- **2. Accept and document** **(recommended)** · effort XS. Record the re-measured ranges in `EXECUTION_PLAN.md`. *Risk:* None. *Trade-offs:* The jump stays.
- **3. Apply the role from the select** · effort S. Drop Switch and apply the role on change, with a confirm. *Risk:* Undoes D50 (a role applies only after an explicit Switch). *Trade-offs:* One control fewer.

**Checker's notes.** Step 1: npm run design:shoot cannot take these widths. It shoots only the VIEWPORTS sizes, 1440x900 and 390x844 (`design-review/shoot.ts:1-2`, :48-52; `tests/parity/support.ts:20-23`), so the measurement needs its own Playwright script. From lg (1024 px) the bar is lg:flex-nowrap and the workspace name truncates (`AppShell.tsx:100-102`), so the jump cannot happen at common laptop widths of 1280 px and up. The recommendation's condition 'unless the jump still shows at common laptop widths' is therefore always false; only windows narrower than 1024 px matter.

**Tests and parity.** Parity: none. An invisible button fails checkVisibility in `tests/parity/support.ts:165` and is left out of the ARIA snapshot. e2e: `tests/e2e/accounts.spec.ts:113` and :126 expect Switch to have count 0 at rest, which still holds for a visibility-hidden button with getByRole. No PRD wording or privacy-minimum change.

**Depends on.** ENG-06 (memory to take the screenshots)

**Cost.** None

**Your decision.** Accept the header shift at about 940-1008 px (recommended: it can't happen at 1024 px and wider), or reserve the Switch space at rest (a small gap in the approved bar)?

<a id="ux-25"></a>

#### UX-25 · Edge cases judged unreachable under the one-account setup (D35)

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#ux-25)

**Why it happens.** Each path assumes the one-account setup (D35): one person is both reviewer and asker, every team is in scope, and no data predates R-13. The notice kind is also an untyped string.

**Recommended.** Fix items 1 and 5 now: the empty-state buttons become secondary, and tsc rejects an unlisted notice kind (type the map as Record`<NoticeKind, Role[]>` with an explicit key union; 'as const satisfies' breaks hiddenNoticeKinds). Record items 2 and 4, which matter little even with one-role accounts. Item 3 needs a schema change and is decided together with UX-08.

**Steps:**

1. `src/pages/HomePage.tsx:217` and `src/pages/InterventionsPage.tsx:126`: add variant="secondary".
2. Only if you choose all four (item 2): `server/routes/read.ts:89`: change it to 'if (!ask) return !(n.kind === "review" && user.roles.length &gt; 1 && n.link === "/ask")'.
3. Only if you choose all four (item 4): `server/routes/review.ts:80-103`: if the note names a team (teamsNamed) outside the asker's scope (s.scope of the asking user), return 400 'The note names a team the asker cannot see. Remove it and save again.'
4. `server/services/index.ts`: type NOTICE_ROLES as Record`<NoticeKind, Role[]>` over an explicit, exported NoticeKind union ('as const satisfies' breaks hiddenNoticeKinds; see the checker's notes). Type notify and notifyEveryone's kind as NoticeKind, and use the type at `server/agent/metered.ts:71`.
5. Tests: add a runtime check of the map to `tests/unit/notices.test.ts` (today it tests only noticeTarget and never reads NOTICE_ROLES); only with items 2 and 4: in `tests/integration/review.test.ts`, a note naming an out-of-scope team gets 400 (APP_ENV=test one-role accounts); a legacy /ask review notice is hidden for the all-roles account.

**Options considered:**

- **1. Close all five now** · effort M. (1) variant 'secondary' on both empty-state buttons; (2) for accounts holding several roles, hide review notices without ?c= (fail closed); (3) a precise undo token: the record route returns a token stored on the check-in (new nullable column), and undo must send it; (4) refuse a note that names a team outside the asker's current scope (teamsNamed from `server/agent/check.ts`); (5) type notice kinds as a union of NOTICE_ROLES keys so tsc rejects an unlisted kind. *Risk:* Low; (3) needs a migration. *Trade-offs:* Ready for one-role accounts.
- **2. Close the cheap four, defer (3)** · effort S. Everything except the check-in token, which waits until one-role accounts return. *Risk:* Low. *Trade-offs:* (3) stays unreachable under D35.
- **3. Defer all** · effort XS. Keep them recorded until PRD Section 4 accounts return. *Risk:* They come back the day one-role accounts do. *Trade-offs:* No work now.

**Checker's notes.** Step 4's `as const satisfies Record<string, Role[]>` breaks hiddenNoticeKinds (`server/services/index.ts:30`). The repo's tsc 7.0.2 with --strict on a copy gives TS7053 (string index). With the keys cast to NoticeKind it still gives TS2345 (Role passed to .includes on the tuple union). A plain `Record<NoticeKind, Role[]>` with an explicit key union and a keys cast compiles (probes in `scratchpad/verify/tsprobe/a.ts`, `c.ts`, `e.ts`). Step 3 checks team names only, but the item also names numbers; checkExplanation with allowedNumbers, already used at `review.ts:92`, could cover them. Under D35, loading the asker without a role gives the base HR business partner scope of all 48 teams (`server/auth.ts:109`), so the check refuses nothing for the all-roles account. The rationale 'prepare the code for the PRD's one-role accounts' fits (1) and (5) only; fix (2) is gated on user.roles.length &gt; 1.

**Tests and parity.** Parity: none. Empty states and these notices do not occur in the parity data, and the button variant is only a class change. Unit and integration: as listed. New error text must avoid causal words. No PRD wording or privacy-minimum change; the note check narrows what reaches the asker.

**Depends on.** UX-08 (item 3); ENG-18 (notice-map test gap)

**Cost.** None

**Your decision.** Do items 1 and 5 now and record 2 and 4 (recommended), do all four now, or leave them recorded until PRD Section 4 accounts return? Item 3 is decided together with UX-08.

### Content and visual design (CNT)

<a id="cnt-01"></a>

#### CNT-01 · Playbook shows the same verdict counts three times and names the function three times

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#cnt-01)

**Why it happens.** Each type row draws its own stacked bar plus a text caption, while the side chart (the FR-09 playbook chart) plots the same counts again; the card label and chart title also append the function the active tab already names.

**Recommended (1. Drop the per-row bar and trim the labels).** It can ship in two parts: the bar removal now (parity-neutral), and the two label trims with a deliberate re-baseline of the 6 playbook ARIA files. The side chart stays: it carries the screen-reader table that the e2e table checks use.

**Steps:**

1. `src/pages/PlaybookPage.tsx:223-228`: delete the comment and the aria-hidden bar div; keep the caption at :229 (tighten mt-1.5 to mt-1 if the gap looks loose).
2. `src/pages/PlaybookPage.tsx:13-19`: delete SWATCH; :3 drop `type VerdictLabel`; :7 drop `cx` (both now unused).
3. `src/pages/PlaybookPage.tsx:91`: eyebrow="In menu order"; :142: visible title 'Verdict counts by type'; leave :145 label `Verdict counts by type · ${fn}` unchanged.
4. Check: npm run build, npm run lint:content, then npm run test:parity; the only diffs should be the paragraph 'In menu order · Customer service' and the heading 'Verdict counts by type · Customer service' in the 6 playbook ARIA files.
5. Re-baseline in its own commit: PowerShell `$env:PARITY_UPDATE='1'; npx playwright test -c tests/parity/playwright.config.ts --project=desktop --project=phone --grep "hrbp-playbook|manager-playbook|reviewer-playbook"; Remove-Item Env:PARITY_UPDATE` (`support.ts:14-15`, :205-213), then review `git diff -- tests/parity/baseline` and commit only those files.
6. Run `tests/e2e/accessibility.spec.ts` (table names unchanged), the verify skill on a scratch DB (`$env:DATABASE_URL='file:./db/verify-scratch.db'`; npm test), and npm run design:shoot -- after playbook.

**Options considered:**

- **1. Drop the per-row bar and trim the labels** **(recommended)** · effort S. Delete the aria-hidden bar (keep each row's text counts and the side chart with its screen-reader table). Card label 'In menu order'; visible chart title 'Verdict counts by type'; keep the VerdictBars label with '· {fn}' for the table caption. *Risk:* Low. The bar is aria-hidden, so its removal is parity-neutral; the two label edits change 6 ARIA files. *Trade-offs:* Rows lose a small graphic; the side chart, its screen-reader table and the e2e table names stay.
- **2. Drop the side chart instead** · effort S. Remove the right-hand VerdictBars card and keep the per-row bars. *Risk:* High: FR-09 asks for a playbook counts chart, the per-row bars have no screen-reader table, and `tests/e2e/accessibility.spec.ts:88`/:95 would fail. *Trade-offs:* Rows keep their bars, but the page loses its only accessible chart.
- **3. Bar only, no wording change** · effort XS. Delete the per-row bar now and leave both labels. *Risk:* None: parity-neutral (aria-hidden). *Trade-offs:* The function is still named three times.

**Checker's notes.** Minor: the step 5 re-record has no --no-deps. Playwright does not apply --grep to dependency projects (createRootSuite in `node_modules/playwright/lib/runner/index.js` builds them from the unfiltered suite), so the notice project also re-records the 12 login and welcome files. No diff is expected there, but the commit should confirm it.

**Tests and parity.** ARIA snapshots: 6 files (hrbp-, manager-, reviewer-playbook at desktop and phone), 2 lines each; the table caption is unchanged. Inventory and axe unchanged. e2e `accessibility.spec.ts:88`/:95 and unit `chart-tables.test.ts` unchanged. PRD: the side chart and the FR-11 counts are kept. Privacy minimum: unaffected (suppressed cells stay out of the chart; no totals).

**Depends on.** ENG-03 (a deliberate parity re-baseline) for the label trim only; the bar removal needs none. Same file as UX-16, so coordinate edits.

**Cost.** None

**Your decision.** Which duplicate goes on the Playbook? (a) the per-row bar, keeping each row's text counts and the side chart [recommended: the side chart carries the screen-reader table the e2e checks use]; (b) the side chart; (c) only the bar now, labels unchanged. And should '· `<function>`' leave the visible card label and chart title (kept in the screen-reader caption)? Recommended: yes.

<a id="cnt-02"></a>

#### CNT-02 · Search box is 4 px taller than the selects beside it on desktop (a polish regression)

**P2** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-02)

**Why it happens.** The final polish (1602497) gave Select the 'h-11 sm:h-10' pair but gave SearchField only h-11, and the page-local fields still use h-10: InterventionDetailPage's inputClass holds it, the INPUT constants get it at each use, and Menu's :527 is a separate inline select (Menu's control already uses h-11 sm:h-10).

**Recommended (1. Finish the height pair).** Add `sm:h-10` to SearchField and switch the five page-local h-10 inputs to `h-11 sm:h-10`. Every field is then 44 px on phones and 40 px from 640 px, as the review intended.

**Steps:**

1. `src/components/ui/primitives.tsx:296`: add `sm:h-10` after `h-11`.
2. `src/pages/InterventionDetailPage.tsx:22`: `h-10` -&gt; `h-11 sm:h-10` in inputClass.
3. `src/pages/ReviewQueuePage.tsx:274`: 'mt-1.5 h-10 w-full' -&gt; 'mt-1.5 h-11 w-full sm:h-10'; :542 and :695: 'h-10' -&gt; 'h-11 sm:h-10'.
4. `src/pages/LibraryPage.tsx:189`: 'h-10' -&gt; 'h-11 sm:h-10'. Leave `MenuPage.tsx:527`.
5. Check: npm run build; npm run test:parity must pass with no baseline change; npm run design:shoot -- after interventions and teams (at 1440 the select, search and tab rules sit on one line; at 390 fields are 44 px); open the Correct form on IL-1042 and the Review queue withdraw form at 390; verify skill on a scratch DB.

**Options considered:**

- **1. Finish the height pair** **(recommended)** · effort XS. Add sm:h-10 to SearchField; use 'h-11 sm:h-10' for the page-local inputs at `InterventionDetailPage.tsx:22`, `ReviewQueuePage.tsx:274`/:542/:695 and `LibraryPage.tsx:189`; leave `MenuPage.tsx:527`, which matches its h-10 button. *Risk:* Low: classes only, parity-neutral. *Trade-offs:* Five local class strings remain, so drift can recur.
- **2. One shared field class** · effort S. Export a field-control class from `primitives.tsx` and replace the local INPUT/control/inputClass strings. *Risk:* Low to medium: more lines touched; the local strings differ slightly (margins, widths). *Trade-offs:* Prevents future drift, but is a refactor beyond the bug.
- **3. SearchField only** · effort XS. Add sm:h-10 to `primitives.tsx:296` and nothing else. *Risk:* None. *Trade-offs:* Fixes the desktop regression, but phone forms still mix 40 and 44 px fields.

**Checker's notes.** Minor: 'Every field is then 44 px on phones and 40 px from 640 px' overstates the result. The flag-reason input (`verdict.tsx:231`, h-8), Menu's categorize select (`MenuPage.tsx:527`, h-10) and the sign-in fields (`LoginPage.tsx:56`, :68, h-11 at every width) keep their sizes.

**Tests and parity.** None to ARIA snapshots, inventories or axe (classes only; taller phone targets can only help target size). No e2e or unit change. No PRD wording or privacy effect.

**Depends on.** None

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="cnt-03"></a>

#### CNT-03 · Copy fixes held back by the PRD-wording rule

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#cnt-03)

**Why it happens.** The redesign froze visible text and accessible names (only typo and capitalization fixes allowed), so the guideline review's copy findings were listed but not applied; several are PRD wording or names that tests select by.

**Recommended (1. Typography plus one label).** Treat apostrophes, the ellipsis and the two 'Try again.' endings as typo-level fixes listed in the commit message; rename the not-found and not-available link to 'Go to your home screen'; record in `EXECUTION_PLAN.md` that number words, 'Correct', 'Switch', the placeholders, the US$ line and 'This could not be loaded' stay on purpose.

**Steps:**

1. Parity-neutral edits: `LeadershipSummaryPage.tsx:92` and :150 quarter’s; `LibraryPage.tsx:131` ImpactLoop’s; `AdminPage.tsx:220` `${account.name}’s`; `index.html:8` team’s and bank’s; `AskPage.tsx:277` 'Checking the data…'; `verdict.tsx:193` 'The rating could not be saved. Try again.' and :203 'The flag could not be saved. Try again.'.
2. Re-baselined edits: `CheckInsPage.tsx:359` intervention’s; `NotFoundPage.tsx:14` and `RoleGate.tsx:18` 'Go to your home screen'; `tests/e2e/review.spec.ts:71` selector to the new name.
3. Record the kept wording (PRD number words, Correct, Switch, placeholders, US$ line, error heading) as a decision line in `EXECUTION_PLAN.md` after D60.
4. Out of scope here: server strings with straight apostrophes (`server/analysis/engine.ts:624` "${team}'s results", spending notices) would touch the answer check and stored Ask fixtures.
5. Check: npm run build, npm run lint:content, npm run test:parity (expect diffs only in hrbp/manager-check-ins and hrbp-not-found/hrbp-not-available at both sizes), re-baseline those screens in their own commit (`PARITY_UPDATE=1` with --grep, as in CNT-01), run `tests/e2e/review.spec.ts`, then the verify skill on a scratch DB.

**Options considered:**

- **1. Typography plus one label** **(recommended)** · effort S. Curly apostrophes at the six places, '…' in 'Checking the data…', ' Try again.' on the two toasts, and 'Go to your home screen' in both components. Keep, and record why: number words (PRD text), 'Correct' (PRD verb, D45), 'Switch' (D50, five test selectors), placeholders (every field has a label), the US$ line (matches server notices) and the error heading. *Risk:* Low: 12 baseline files and one e2e selector. *Trade-offs:* Fixes the real typography and the mixed voice; leaves the guideline items that conflict with PRD wording.
- **2. Parity-neutral typography only** · effort XS. Same typography fixes except `CheckInsPage.tsx:359`; no link rename. *Risk:* None: none of these strings is in the baseline. *Trade-offs:* One straight apostrophe stays on a recorded screen; 'my home screen' stays.
- **3. Full guideline pass** · effort M. Also numerals, 'Switch role', 'Correct details', new placeholders, an active error heading and matching decimals. *Risk:* Medium: departs from PRD wording (hard rule 5), changes five test selectors including the parity flows, and about 30 baseline files. *Trade-offs:* Guideline-complete, but against the PRD's own wording.

**Checker's notes.** Minor: the re-baseline with --grep (as in CNT-01) also re-records the login and welcome files through the notice dependency unless --no-deps is used. No diff is expected there.

**Tests and parity.** ARIA: 4 check-ins files (apostrophe) and 4 not-found/not-available files; inventory: the same 4 not-found/not-available files (link name). e2e: `review.spec.ts:71`. Unit and integration: none. PRD wording rule: the recommended option keeps every PRD phrase (number words, 'Correct', 'three working days'). Privacy minimum: untouched.

**Depends on.** ENG-03 for `CheckInsPage.tsx:359` and the link rename; the other edits need nothing.

**Cost.** None

**Your decision.** Approve (a) the typography fixes plus 'Go to your home screen' [recommended], (b) typography only with no re-baseline, or (c) the full guideline pass (numerals, 'Switch role', 'Correct details', new placeholders), which departs from PRD wording? Please also confirm keeping the PRD's spelled-out numbers and 'Correct'.

<a id="cnt-04"></a>

#### CNT-04 · Repeated facts and labels on the summary header, intervention pages and chart legend

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#cnt-04)

**Why it happens.** Each repeat comes from a separate source stating its own fact: a status chip next to the FR-12 approval line, a sheet tag meant for print and download under the app's utility tag, a legend label with its own parenthetical, and PRD state labels and rules-engine sentences reused by the verdict card, the privacy panel and the list row.

**Recommended (1. Minimal trim).** It removes the visible duplicates on the summary header and the legend for one small re-baseline, and leaves rules-engine and PRD labels alone.

**Steps:**

1. `src/components/charts/charts.tsx:92`: default comparisonLabel -&gt; 'Similar teams, combined average'; leave `src/lib/chartTables.ts:29` as is.
2. `src/pages/LeadershipSummaryPage.tsx:361-363`: chip text 'Frozen'; :352 add `hidden print:inline-block` to the tag span (the `print:` variant is already used at :378).
3. `server/routes/summaries.ts:338`: chip 'Frozen' (keep 'Approved … by …'); leave the download tag at :360.
4. `tests/unit/summary.test.ts:295` and `tests/integration/summaries.test.ts:473`: expect 'Frozen'.
5. Record in `EXECUTION_PLAN.md` (D46/D60) that the on-screen sheet tag is print-only and the intervention-page repeats are kept on purpose.
6. Check: build; npx vitest run --project unit `tests/unit/summary.test.ts` and the integration summaries test on a scratch DB; npm run test:parity (expect diffs only in hrbp-summary and leader-summary at both sizes); re-baseline those 4 in their own commit; print preview /summary to confirm the tag prints (UX-05); IL-1042 legend screenshot at 390; verify skill.

**Options considered:**

- **1. Minimal trim** **(recommended)** · effort S. Legend 'Similar teams, combined average (dashed)' (aria-hidden, parity-neutral); chip 'Frozen' on screen and in the download, keeping 'Approved {date} by {name}'; sheet tag print-only on screen (`hidden print:inline-block`), with the download keeping its own tag; keep the IL-1051, IL-1077 and IL-1050 repeats (PRD labels and rules text). *Risk:* Low: 4 summary ARIA files and 2 test expectations. *Trade-offs:* FR-26 stays met by the utility bar on screen, the sheet tag in print and the download's tag; the intervention-page repeats remain.
- **2. Legend only** · effort XS. Change `charts.tsx:92` only. *Risk:* None (aria-hidden). *Trade-offs:* The doubled 'Approved' and the two tags stay.
- **3. Trim plus intervention dedupe** · effort M. Option 1, plus: VerdictCard and `AskPage.tsx:653` skip the bold 'Earliest verdict date' when the explanation already contains the formatted date; a SuppressedPanel title prop so IL-1051's panel reads 'Below the privacy minimum'; 'Unknown' in the list's 'Carried out?' cell. *Risk:* Medium: edits PRD state vocabulary and FR-18's date placement; more baseline files (IL-1051, IL-1077, both interventions lists, Ask). *Trade-offs:* Fewer repeats against PRD-wording risk; the privacy repeat on IL-1051 is arguably useful.

**Checker's notes.** Recommended option: no problem found. 'Approved · frozen' is expected only by `tests/unit/summary.test.ts:295`, `tests/integration/summaries.test.ts:473` and the 4 summary ARIA files. The e2e database has no summary (APP_ENV=test, `server/services/seed.ts:178`), and `screens.spec.ts:32` uses .first(). Option 3: a SuppressedPanel title prop does not touch the rules-engine next-step reason (`engine.ts:437`), so IL-1051 would still say 'not reportable' three times.

**Tests and parity.** ARIA: 4 files (hrbp-summary, leader-summary at desktop and phone): the 'Synthetic data' text line goes and the chip line reads 'Frozen Approved October 26, 2026 by Jordan Ellery'. Legend: none (aria-hidden). Unit `summary.test.ts:295` and integration `summaries.test.ts:473` change. e2e: none (`screens.spec.ts:32` uses .first(); :85 runs on a DB with no summary, `server/services/seed.ts:175`). PRD: FR-12 approver-and-date line kept; FR-26 synthetic labeling kept. Privacy: unchanged.

**Depends on.** ENG-03 for the summary changes; UX-05 (print check) for the print-only tag.

**Cost.** None

**Your decision.** Trim (a) the legend, a 'Frozen' chip and a print-only sheet tag [recommended], (b) the legend only, or (c) also the IL-1051/IL-1077/IL-1050 repeats, which edits PRD labels and rules text? Also confirm the screen may rely on the utility bar's 'Synthetic data' label for FR-26.

<a id="cnt-05"></a>

#### CNT-05 · Home kicker carries the user's whole scope

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#cnt-05)

**Why it happens.** The kicker template appends the server's full scope string to the screen name, and for HR business partners that string is four unit names plus a team count.

**Recommended (1. Kicker 'Home', scope as a quiet line under the lede).** For the HR business partner and manager Home; leave the leader's kicker as it is.

**Steps:**

1. `src/pages/HomePage.tsx:53`: eyebrow="Home".
2. `src/pages/HomePage.tsx:55`: description={&lt;&gt;Verdicts and follow-through as of the {d.latestQuarter} results.`<span className="mt-1 block text-sm font-normal text-muted">`{user.scope}`</span>``</>`}.
3. Check: build; npm run test:parity (expect diffs only in the 8 Home-based files: the kicker paragraph and the lede paragraph); re-baseline with --grep "hrbp-home|hrbp-notices-open|hrbp-user-menu-open|manager-home" in its own commit; design:shoot -- after home (one-line kicker at 1440, no wrap at 390); verify skill.

**Options considered:**

- **1. Kicker 'Home', scope as a quiet line under the lede** **(recommended)** · effort S. eyebrow 'Home'; description = the lede plus `<span className="mt-1 block text-sm font-normal text-muted">{user.scope}</span>`. *Risk:* Low: 8 ARIA files. *Trade-offs:* Keeps the scope on Home without green capitals; one extra short line.
- **2. Kicker 'Home', scope inside the lede sentence** · effort XS. 'Verdicts and follow-through for {scope}, as of the {quarter} results.' *Risk:* Low: same 8 files. *Trade-offs:* The '· 48 teams' part reads awkwardly mid-sentence.
- **3. Kicker 'Home' only** · effort XS. Drop the scope from the page; it stays in the user menu. *Risk:* Low: same 8 files. *Trade-offs:* Home no longer says which units or teams it covers.

**Tests and parity.** ARIA: 8 files (hrbp-home, hrbp-notices-open, hrbp-user-menu-open, manager-home at desktop and phone). Inventory and axe unchanged. No e2e or unit test reads this text. No PRD wording or privacy effect.

**Depends on.** ENG-03 (deliberate re-baseline).

**Cost.** None

**Your decision.** Once the kicker is 'Home', where should the scope go? (a) a quiet line under the lede [recommended], (b) inside the lede sentence, (c) nowhere on Home (user menu only).

<a id="cnt-06"></a>

#### CNT-06 · Gallup copyright notice appears twice on the Library Q12 tab and on Team results

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-06)

**Why it happens.** Attribution is placed twice on purpose: globally in the footer, for screens that show Gallup item names or review questions without a footnote, and beside the Gallup content itself for FR-14 and FR-20.

**Recommended (1. Keep both and record the choice).** Gallup sponsors the competition and FR-14/FR-20 require attributed content; the duplicate is two muted lines, and the footer copy must stay for Check-ins and other screens without a footnote.

**Steps:**

1. `EXECUTION_PLAN.md` (after D60) and the `DESIGN.md` Footer row: note that Gallup's notice shows in the footer of every signed-in screen and again beside Gallup content (Library Q12 list, Team results item table, discussion questions), by design (FR-14, FR-20).
2. No code and no tests for option 1.
3. If option 2 is chosen: edit `LibraryPage.tsx:94` and `TeamResultsPage.tsx:242`, keep `verdict.tsx:175`, run test:parity and re-baseline the 14 library and team files in their own commit.

**Options considered:**

- **1. Keep both and record the choice** **(recommended)** · effort XS. No code; add a decision line that the notice appears in the footer and beside Gallup content by design. *Risk:* None. *Trade-offs:* Two short muted repeats remain on two screens.
- **2. Source-only lines in the cards** · effort S. `LibraryPage.tsx:94` keeps `d.gallupSource` and drops the notice; `TeamResultsPage.tsx:242` keeps 'Item names abbreviate Gallup's Q12 items.' and drops the notice; the footer keeps the full notice. *Risk:* Medium-low: the copyright line sits farther from the content (far below on Team results); 14 ARIA files. *Trade-offs:* Less repetition against weaker adjacency of attribution.
- **3. Footer omits the notice where content carries it** · effort S. Route- and tab-aware footer logic. *Risk:* Medium: the Library tab is local state and Team K has no item table, so a screen can end up unattributed. *Trade-offs:* Most decluttered, most fragile.

**Tests and parity.** Option 1: none. Option 2: ARIA 14 files (all five \*-library screens and hrbp-team-C/manager-team-G at both sizes), no inventory change, and it touches the FR-14/FR-20 attribution requirement.

**Depends on.** None (option 2 needs ENG-03)

**Cost.** None

**Your decision.** Keep Gallup's notice both in the footer and beside the Q12 content [recommended], or shorten the in-card lines to the source only?

<a id="cnt-07"></a>

#### CNT-07 · Team results key numbers don't share a right edge

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#cnt-07)

**Why it happens.** The value and its 'company …' suffix share one right-aligned inline run, so each suffix's width shifts its value; any fixed-width suffix box is non-inline and adds one space to the frozen ARIA text.

**Recommended (1. Fixed suffix column).** Accepting the one-space ARIA change in the 4 team files.

**Steps:**

1. `src/pages/TeamResultsPage.tsx:148`: `<span className="ml-1.5 inline-block w-24 whitespace-nowrap text-left text-xs text-muted">{company !== null && `company ${company}`}</span>` (render the span even when company is null).
2. Check: build; npm run test:parity (expect only 'X.XXcompany Y' -&gt; 'X.XX company Y' lines in the 4 team files); re-baseline with --grep "hrbp-team-C|manager-team-G" in its own commit; design:shoot -- after team (right edges align at 1440; rows fit at 390); verify skill.

**Options considered:**

- **1. Fixed suffix column** **(recommended)** · effort S. Company span `ml-1.5 inline-block w-24 whitespace-nowrap text-left text-xs text-muted`, always rendered (empty when company is null) so every value keeps the same right edge. *Risk:* Low: the widest suffix is about 85 px, under 96 px; 4 ARIA files gain a space. *Trade-offs:* '4.60 company 4.50' is also clearer for screen readers; one-line rows kept.
- **2. Suffix on its own line** · effort S. Company span `block` under the value. *Risk:* Low: same 4-file ARIA change. *Trade-offs:* Aligns values but makes the six rows about 18 px taller each.
- **3. Leave it** · effort XS. No change. *Risk:* None. *Trade-offs:* Right edges stay up to 9 px apart.

**Tests and parity.** ARIA: 4 files (hrbp-team-C, manager-team-G at desktop and phone), 6 lines each. Inventory and axe unchanged. No e2e or unit change. Numbers are unchanged, so hard rule 3 and the privacy minimum are untouched.

**Depends on.** ENG-03 (deliberate re-baseline).

**Cost.** None

**Your decision.** Accept the one-space ARIA change ('4.60 company 4.50') to align the key numbers [recommended], or leave the column ragged?

<a id="cnt-08"></a>

#### CNT-08 · Three consistency gaps the polish left

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-08)

**Why it happens.** The polish commit (1602497) changed the shared quiet panel, Menu's tag and Home's step numbers, but these three copies live in other components and were not swept.

**Recommended (1. Align all three).** Drop the gray rule; make the tag icon text-muted; give DiscussionQuestions numbers Home's classes.

**Steps:**

1. `src/pages/HomePage.tsx:457`: `mt-6 flex items-start gap-3 bg-surface p-4`.
2. `src/pages/HomePage.tsx:153`: `text-info` -&gt; `text-muted`.
3. `src/components/ui/verdict.tsx:164`: `font-serif text-lg font-semibold leading-6 text-ink-soft`.
4. `EXECUTION_PLAN.md:63` (D57): say the sequence numbers are ink-soft, as built.
5. Check: build; npm run test:parity green with no baseline change; design:shoot -- after home (hrbp and leader) and IL-1042 with Discussion questions opened; verify skill.

**Options considered:**

- **1. Align all three** **(recommended)** · effort XS. Drop the gray rule; make the tag icon text-muted; give DiscussionQuestions numbers Home's classes. *Risk:* None: classes and an aria-hidden icon's color. *Trade-offs:* None of note.
- **2. Align (1) and (3) only** · effort XS. Keep the purple tag so uncategorized 'Other' entries stand apart from caution items. *Risk:* None. *Trade-offs:* Keeps a second accent on Home.

**Checker's notes.** The planned design:shoot check cannot show (1), and shows (2) only after a click. No demo unit is below 4 teams (`leader-home-desktop.yml:29-72` has figures for all four units). Uncategorized notices sort last (`HomePage.tsx:142`), behind 'Show 8 more' (`hrbp-home-desktop.yml:146`).

**Tests and parity.** None (classes only; the icon is aria-hidden). No PRD wording or privacy effect.

**Depends on.** None

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="cnt-09"></a>

#### CNT-09 · Administration team lists break inside team names

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-09)

**Why it happens.** Each list is one text node with ordinary spaces, so the browser may break inside 'Team G' or right before '·'.

**Recommended (1. Inline nowrap spans).** Wrap each team name, and the ' · 48 teams' tail, in `<span className="whitespace-nowrap">`.

**Steps:**

1. `src/pages/AdminPage.tsx:199`: `{teams.length ? teams.map((t, i) => <Fragment key={t}>{i > 0 && ', '}<span className="whitespace-nowrap">{t}</span></Fragment>) : 'No teams yet'}` (Fragment is already imported for :136).
2. `src/pages/AdminPage.tsx:93`: return `<>{andList(names)}<span className="whitespace-nowrap"> · {plural(teams, 'team')}</span>{managed}</>` when names exist.
3. Check: build; npm run test:parity must pass with no baseline change for admin-admin at both sizes; design:shoot -- after admin (no 'Team'/'G' splits, no line starting with '·'); verify skill.

**Options considered:**

- **1. Inline nowrap spans** **(recommended)** · effort XS. Wrap each team name, and the ' · 48 teams' tail, in `<span className="whitespace-nowrap">`. *Risk:* Low: spans stay display:inline, so Playwright's snapshot text and names, and axe's names, are unchanged; expected parity-neutral, confirmed by test:parity. *Trade-offs:* Slightly more markup.
- **2. Non-breaking spaces** · effort XS. U+00A0 inside 'Team X' and before '·'. *Risk:* Medium: Playwright keeps U+00A0 in accessible names (asFlatString), so the 'Linked to' cell and row names would differ from the baseline; re-recording admin-admin would also overwrite its hand-made 'Last sign-in' pattern (`design-review/BASELINE.md:46`). *Trade-offs:* Shorter code, parity churn.

**Checker's notes.** Step 2 puts only ' · 48 teams' in the nowrap span, which glues it to 'Center'. At 1440 the cell's first line already ends at 'and Dunmore Center' with no room for the tail (`design-review/after/admin-admin-desktop.png`). So the break would likely move inside 'Dunmore Center'. Put the last unit name inside the nowrap span too, or wrap each unit name. Option 2's risk note looks overstated: in Playwright 1.64.1, toAriaNode and mergeStringChildren pass names and text through normalizeWhiteSpace, which turns any whitespace run, U+00A0 included, into one space (`coreBundle.js:20944`). Non-breaking spaces would most likely leave the ARIA records unchanged too (not run).

**Tests and parity.** None expected (identical text). If parity shows any diff, stop and investigate: do not re-record admin-admin without restoring its 'Last sign-in' regex at `admin-admin-desktop.yml:39-40` and the phone file (`design-review/BASELINE.md:46`).

**Depends on.** None

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="cnt-10"></a>

#### CNT-10 · Fonts are free stand-ins for Gallup's licensed fonts

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-10)

**Why it happens.** Gallup's Aktiv Grotesk and Sherborne are licensed through Adobe Fonts, so the redesign used the closest free OFL faces.

**Recommended (1. Keep the stand-ins).** With an optional one-line request to the organizers; revisit only if they supply licensed files.

**Steps:**

1. `EXECUTION_PLAN.md:61` (D55): add the owner's confirmation that the free stand-ins are final.
2. No code for option 1.
3. If option 2 or 3 is chosen later: swap the font tokens and SUMMARY_FONTS together, rerun design:shoot and the e2e phone overflow checks (`tests/e2e/screens.spec.ts:51-57`), and point ENG-21's preload at the new files.

**Options considered:**

- **1. Keep the stand-ins** **(recommended)** · effort XS. Record the owner's sign-off in D55. *Risk:* None. *Trade-offs:* Archivo still sets the measured line about 12% wider than Gallup's.
- **2. Organizer-supplied files** · effort S. Only with written permission for web use: woff2 files in src/assets/fonts, @font-face in `global.css`, new theme tokens, SUMMARY_FONTS and its pin test, `DESIGN.md`. *Risk:* Licensing: Adobe Fonts terms do not allow self-hosting their files, so the permission must come from the rights holder. *Trade-offs:* Exact look if allowed.
- **3. Adobe Fonts web project** · effort S. Load the kit's CSS from use.typekit.net (fits helmet's default style-src and font-src https:). *Risk:* Runtime dependency on Adobe's servers (an offline demo falls back) and an account to maintain. *Trade-offs:* Exact look, recurring cost.

**Checker's notes.** Option 3 assumes both faces come with a public Adobe Fonts plan. The repo only shows them served by Typekit ('tk-aktiv-grotesk-n4', 'tk-sherborne-variable-n4' in `design-review/gallup-ref/computed-styles.json`), which does not show that Sherborne can be licensed that way. Option 3 also cannot reach the download (CNT-11). This item's option-2 note says Adobe files cannot be self-hosted, and D46 bars outside files.

**Tests and parity.** Option 1: none. Options 2-3: no ARIA or inventory change, but text widths shift, so screenshots, e2e phone-width checks and the summary pin test need attention.

**Depends on.** None (ENG-21 font preloading follows this choice)

**Cost.** None for the recommendation; option 3 needs a paid Adobe Creative Cloud subscription

**Your decision.** Keep the free stand-ins (Archivo, Source Serif 4) [recommended], ask the organizers for licensed files, or buy an Adobe Fonts web licence?

<a id="cnt-11"></a>

#### CNT-11 · The downloaded leadership summary names the app's fonts but doesn't embed them

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#cnt-11)

**Why it happens.** The download is one self-contained HTML file (D46: no script or outside file), and the fonts were named but never inlined.

**Recommended (1. Inline the two latin faces).** Base64 @font-face for Archivo (wght) and Source Serif 4 (opsz, the cut the screen uses), read once at module load.

**Steps:**

1. `server/routes/summaries.ts`: import readFileSync (node:fs) and createRequire (node:module); `const req = createRequire(import.meta.url)`; `const woff2 = (spec: string) => readFileSync(req.resolve(spec)).toString('base64')`.
2. Build FONT_FACES once: `@font-face{font-family:'Archivo Variable';font-style:normal;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,…) format('woff2-variations')}` and the same for 'Source Serif 4 Variable' (weight 200 900, opsz file); prepend it to CSS at :211. Keep SUMMARY_FONTS unchanged.
3. `tests/unit/summary.test.ts`: add a case that the HTML holds two @font-face rules naming both families with data:font/woff2;base64 and stays under about 400 KB.
4. `EXECUTION_PLAN.md:52` (D46): 'embeds the theme's latin fonts'.
5. Check: unit and integration summaries tests on a scratch DB; download the leader summary, open it where the fonts are not installed, and print to PDF (with UX-05); verify skill.

**Options considered:**

- **1. Inline the two latin faces** **(recommended)** · effort S. Base64 @font-face for Archivo (wght) and Source Serif 4 (opsz, the cut the screen uses), read once at module load. *Risk:* Low: about 157 KB raw, about 210 KB added; OFL allows embedding the unmodified files the app already serves. *Trade-offs:* Bigger file, same look on any machine.
- **2. Lighter serif** · effort S. Same, with the Source Serif 4 wght file. *Risk:* Low: about 115 KB added. *Trade-offs:* Headings lose the display optical size.
- **3. Keep fallbacks, fix the record** · effort XS. Reword D46: the file names the fonts and falls back to Segoe UI/Arial and Charter/Cambria. *Risk:* None. *Trade-offs:* The file looks different off this PC.

**Checker's notes.** The depends_on note 'embed whichever fonts are chosen' works only for the OFL faces, or for organizer files with permission. An Adobe Fonts kit (CNT-10 option 3) cannot be embedded, and D46 forbids loading it, so the download would keep the fallbacks.

**Tests and parity.** Unit: one new assertion; integration download tests (`tests/integration/summaries.test.ts:458-476`) unchanged. No parity, ARIA or e2e change. FR-12 content and the privacy minimum are untouched.

**Depends on.** CNT-10 (embed whichever fonts are chosen); UX-05 for the print check.

**Cost.** None

**Your decision.** Embed the fonts in the download (+~210 KB, matches the screen) [recommended], embed the lighter serif (+~115 KB), or keep system fallbacks and reword D46?

<a id="cnt-12"></a>

#### CNT-12 · Pixel one-offs remain: side-rail widths differ by page, inline bar heights, missing tabular figures

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-12)

**Why it happens.** The token sweep converted table minimum widths and insets but left layout tracks, one inline style and three date runs, and `DESIGN.md` bans one-off sizes without defining rail tokens.

**Recommended (1. Code leftovers only).** Now; option 2 only if the team wants the rails to share widths.

**Steps:**

1. `src/components/ui/verdict.tsx:36`: `const BAR_HEIGHTS = ['h-2.5', 'h-3.5', 'h-4.5']`; className `cx('w-1.25', BAR_HEIGHTS[i - 1], i <= n ? 'bg-ink' : 'bg-line-strong')`; drop the style prop.
2. `src/pages/InterventionDetailPage.tsx:294`: add `tabular`; `src/pages/HomePage.tsx:252` and :254: add `tabular`.
3. Option 2 only: add the two tokens to `theme.css`, edit the ten grid tracks, convert `verdict.tsx:260` and `LibraryPage.tsx:68` to spacing-scale values, confirm the built CSS defines the new variables, and list the rails in `DESIGN.md`.
4. Check: build; npm run test:parity with no baseline change; design:shoot -- after (plus a 1024 px check for option 2); verify skill.

**Options considered:**

- **1. Code leftovers only** **(recommended)** · effort XS. ConfidenceMeter heights as classes h-2.5/h-3.5/h-4.5; add `tabular` to the three date runs. *Risk:* None: parity-neutral (meter bars are aria-hidden). *Trade-offs:* Rail widths stay page-specific.
- **2. Two shared rail tokens** · effort S. `theme.css` `--container-rail: 20rem` (320) and `--container-rail-wide: 24rem` (384); tracks use `var(...)` (Ask 300-&gt;320; Admin, Check-ins, Menu 320 at lg and 384 at xl; Intervention detail, Review queue 360-&gt;384; Library, Log, Team results 380-&gt;384; Playbook 420-&gt;384); 200px and 40/48px move to spacing-scale values; keep align-[-3px] as a documented optical exception. *Risk:* Low (visual only), but the Playbook chart and All cells table at 384 and the lg layouts at 1024 must be checked. *Trade-offs:* Consistent rails; needs screenshots at 1024 as well as 1440.
- **3. Tokens with today's widths** · effort S. Six tokens equal to current values. *Risk:* None. *Trade-offs:* Meets the letter of the rule only.

**Tests and parity.** None to ARIA, inventory or axe (classes and tokens only). No e2e, unit, PRD wording or privacy effect.

**Depends on.** None

**Cost.** None

**Your decision.** Should side rails share widths? (a) keep page-specific widths and only fix the code leftovers [recommended now], (b) two shared rail tokens (320/384 px), (c) tokens with today's six widths.

<a id="cnt-13"></a>

#### CNT-13 · Two frames were removed without the team confirmation the reviews asked for

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-13)

**Why it happens.** Both frames went as 'one removal per screen' picks in the polish; the reviews asked for team confirmation that never happened, and the code comment still describes an approved framed card.

**Recommended (1. Keep both frameless and record it).** Fix the stale comment; add the details card to D60 with the team's confirmation.

**Steps:**

1. `src/pages/InterventionDetailPage.tsx:157`: comment -&gt; 'The side column's details: what was logged (FR-02), the completion the rules found, and the status.'
2. `EXECUTION_PLAN.md:66` (D60): add 'and the Intervention details card's frame', with the team's confirmation date.
3. If option 2: `LeadershipSummaryPage.tsx:141` and :327 pass the flag through SummaryView to Sheet; :348 add the classes when set; print-preview the summary.
4. Check: npm run test:parity unchanged (classes and a comment); design:shoot only if a frame comes back.

**Options considered:**

- **1. Keep both frameless and record it** **(recommended)** · effort XS. Fix the stale comment; add the details card to D60 with the team's confirmation. *Risk:* None. *Trade-offs:* HR business partners lose a visual cue for the document they approve.
- **2. Frame the sheet for HR business partners** · effort XS. Pass `framed={isHrbp}` to Sheet and add `sm:border sm:border-line sm:px-10 sm:py-12 lg:px-14` when true. *Risk:* Low: classes only; print still strips it. *Trade-offs:* One sheet with two looks.
- **3. Restore both frames** · effort XS. Revert the two classes to their pre-1602497 values. *Risk:* None. *Trade-offs:* Brings back the stacked container styles the review removed.

**Checker's notes.** Option 2 needs no change at :141. SummaryView already receives canManage={isHrbp} (`LeadershipSummaryPage.tsx:141`, :178), so passing it to Sheet at :327 is enough.

**Tests and parity.** None (classes and a comment). No PRD wording or privacy effect.

**Depends on.** None (can be signed off together with ENG-10 and UX-09)

**Cost.** None

**Your decision.** Team confirmation: keep the Intervention details card and the summary sheet frameless [recommended], frame the sheet for HR business partners only, or restore both frames?

<a id="cnt-14"></a>

#### CNT-14 · Skipped declutter pick: the Show/Hide chevron

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-14)

**Why it happens.** The final review's one removal for manager Check-ins was not applied, and Home's dashboard toggle uses the same word-plus-chevron pattern.

**Recommended (1. Remove both chevrons).** On both screens.

**Steps:**

1. `src/pages/CheckInsPage.tsx:191`: delete the ChevronDown; :3 drop ChevronDown from the lucide import.
2. `src/pages/HomePage.tsx:329`: delete the ChevronDown (keep the import used at :199).
3. Check: build; npm run test:parity unchanged; design:shoot -- after check-ins and home; e2e `helpers.ts:23-27` still opens the dashboard by its summary; verify skill.

**Options considered:**

- **1. Remove both chevrons** **(recommended)** · effort XS. Delete the two aria-hidden ChevronDown icons; keep the Show/Hide words. *Risk:* None: decorative aria-hidden SVGs; parity-neutral. *Trade-offs:* These toggles then rely on the words, unlike the chevron-only disclosures at `TeamResultsPage.tsx:108` and `InterventionDetailPage.tsx:190`.
- **2. Keep both and record** · effort XS. Note the choice in D60. *Risk:* None. *Trade-offs:* Leaves the redundant glyph the review flagged.

**Tests and parity.** None (aria-hidden SVGs; no ARIA, inventory or axe change). No PRD wording or privacy effect.

**Depends on.** None

**Cost.** None

**Your decision.** Remove the chevron beside Show/Hide on both Check-ins and Home [recommended], or keep both?

<a id="cnt-15"></a>

#### CNT-15 · Chart titles don't state the finding, and charts have no source note

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-15)

**Why it happens.** Applying the prompt's chart rules would add or rewrite visible text, which the looks-only phase forbade, and the final report did not list them as skipped.

**Recommended (1. Keep plain titles and method captions, record it).** `DESIGN.md` and `EXECUTION_PLAN.md` state that FR-09's fixed, plain labels and the existing method captions replace prompt §5.2.

**Steps:**

1. `DESIGN.md` Charts section: 'Titles name the measure (FR-09); the verdict card states the finding. A method caption under a chart replaces a Source line; the synthetic label is global (FR-26).'
2. `EXECUTION_PLAN.md`: a decision line that this supersedes the redesign prompt's §5.2 title and source rules.
3. No code; no tests.

**Options considered:**

- **1. Keep plain titles and method captions, record it** **(recommended)** · effort XS. `DESIGN.md` and `EXECUTION_PLAN.md` state that FR-09's fixed, plain labels and the existing method captions replace prompt §5.2. *Risk:* None. *Trade-offs:* Charts do not carry Gallup News-style 'Source:' lines.
- **2. Add a source line where a chart has no caption** · effort S. A muted 'Source: ImpactLoop rules on synthetic survey and outcome data.' under the Playbook chart and Ask answer charts. *Risk:* Low: new text in about 8 ARIA files. *Trade-offs:* Closer to the Gallup News look; repeats the global synthetic label.
- **3. Finding-stating titles** · effort M. Titles built by the rules engine (for example '3 of 5 verdicts showed a meaningful improvement'). *Risk:* Medium-high: text must come from the engine (rule 3), pass the causal-word check (rule 5), and changes chart table names used by `tests/e2e/accessibility.spec.ts:88`/:95. *Trade-offs:* Stronger headlines; duplicates what verdict cards already state.

**Tests and parity.** Option 1: none. Options 2-3 change ARIA snapshots (option 3 also the chart table captions and e2e names) and need ENG-03; option 3 touches hard rules 3 and 5 and the answer check.

**Depends on.** None (options b and c need ENG-03)

**Cost.** None

**Your decision.** Chart titles and source notes: (a) keep plain titles and method captions, recording that FR-09 overrides the prompt [recommended]; (b) add a muted source line under charts that have no caption; (c) finding-stating titles from the rules engine.

<a id="cnt-16"></a>

#### CNT-16 · Older visual nits on Check-ins and the intervention page on phones

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#cnt-16)

**Why it happens.** Dates are plain strings with ordinary spaces, so balanced lines can split 'Nov 12,' from '2026'; the ghost Undo keeps its 12 px side padding, so when it wraps to its own line its label starts about 13 px in from the row text.

**Recommended (1. Local nowrap spans and an optical offset).** After a re-check: the after-shots at HEAD show no split dates at 390 or 1440 px, so look at 390 px and narrower first and add the nowrap spans only where a date still splits. Skip the -ml-3 Undo offset unless Undo always ends its row; on a shared line it cancels the 12 px gap.

**Steps:**

1. If a date still splits at 390 px or narrower, `src/pages/CheckInsPage.tsx:341-342`: `Due <span className="whitespace-nowrap">{formatShortDate(h.dueDate)}</span>{h.recordedDate && <> · recorded <span className="whitespace-nowrap">{formatShortDate(h.recordedDate)}</span></>}`.
2. `src/pages/InterventionDetailPage.tsx:257-264`: return a fragment with the next-due date in a nowrap span (Disclosure's title already takes a ReactNode).
3. Only if Undo always ends its row: `src/pages/CheckInsPage.tsx:292`: add `className="max-md:-ml-3"` to the Undo Button.
4. Check: build; npm run test:parity with no baseline change (check-ins and intervention screens at both sizes; `flows.spec.ts:119` covers record and Undo); at 390 record a check-in and confirm Undo lines up (webapp-testing skill); design:shoot -- after check-ins and IL-1042; verify skill.

**Options considered:**

- **1. Local nowrap spans and an optical offset** **(recommended)** · effort XS. Wrap each date in `<span className="whitespace-nowrap">`; checkInSummary returns a ReactNode; Undo gets `max-md:-ml-3` (the Library Edit button uses the same kind of offset, `LibraryPage.tsx:214`). *Risk:* Low: inline spans keep the same text and names, so parity is expected unchanged. *Trade-offs:* Two call sites to remember for future date runs.
- **2. Non-breaking spaces in formatShortDate** · effort XS. U+00A0 in `shared/dates.ts:22`. *Risk:* Medium: shared with the server (explanations, notices, download), and Playwright's ARIA snapshot collapses whitespace with /\\s+/, which matches U+00A0. axe's sanitize() turns U+00A0 into a space in inventory names. The Undo aria-label uses formatDate, not formatShortDate. The real churn is server text: `server/analysis/reports.ts` uses formatShortDate. *Trade-offs:* Fixes every date at once, with parity and server churn.

**Checker's notes.** Step 3's max-md:-ml-3 also applies when Undo sits on the same line as 'Recorded: …'. In that flex-wrap row with gap-x-3 (`CheckInsPage.tsx:282`), the offset cancels the 12 px gap and puts the ghost button's hover tint against the text or the Late chip. The Library Edit offset (`LibraryPage.tsx:214`) works only because that button always ends its row. The date splits no longer show at the reviewed sizes, so re-check at 390 px and narrower first. The nowrap spans are harmless insurance either way.

**Tests and parity.** None expected (same text and accessible names). No PRD wording or privacy effect.

**Depends on.** None (if UX-15 changes date formats, keep these wrappers)

**Cost.** None

**Your decision.** None beyond approving the fix.

### Engineering, process and environment (ENG)

<a id="eng-01"></a>

#### ENG-01 · The repo sits in a Google Drive-synced Desktop folder, including .env, the live databases and .git

**P1** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-01)

**Why it happens.** The repo lives inside C:/Users/yusuf/Desktop, which Google Drive for desktop backs up. Drive copies the whole tree to the cloud while it changes: the key in .env, SQLite files that every test run rewrites, and .git.

**Recommended (A. Move the repo out of Drive's backed-up folders).** Right after the ENG-02 backup. Move the repo to C:/dev/impactloop and carry the Claude Code memory over. Then purge the Desktop/Gallup copy, including .env, from Drive and from Drive's bin. Ask the group's sandbox admin about rotating the Azure key, and rotate it if the Drive account is shared or the cloud copy can't be purged.

**Steps:**

1. In Drive for desktop &gt; Settings &gt; My Computer, confirm that Desktop is backed up. The 2.2 GB .tmp.driveupload staging folder suggests it is.
2. Do ENG-02 first (git bundle plus artifacts zip).
3. Stop node processes: the dev server is already stopped, but the VS Code Playwright test server is still running. End Claude Code sessions in this folder and close VS Code. git status should show only the ENG-16 file.
4. PowerShell: New-Item -ItemType Directory -Force C:/dev; Move-Item C:/Users/yusuf/Desktop/Gallup C:/dev/impactloop
5. Start one Claude Code session in C:/dev/impactloop. Then copy C:/Users/yusuf/.claude/projects/C--Users-yusuf-Desktop-Gallup/memory into the project folder Claude Code created for the new path. Scratchpad scripts with file:/// imports to the old path need the new path.
6. Test plan: in C:/dev/impactloop, run git status, git log -1 and npm run typecheck. Then run npm run dev and open http://localhost:3000/login. node_modules and generated/ use relative paths, so nothing needs reinstalling.
7. On drive.google.com &gt; Computers &gt; this PC &gt; Desktop, delete Gallup, then delete it forever from Bin. Leave .tmp.driveupload alone until Drive settles.
8. Decide on key rotation with the sandbox admin. A new key goes only into .env.

**Options considered:**

- **A. Move the repo out of Drive's backed-up folders** **(recommended)** · effort S. Back up first (ENG-02). Stop node processes and Claude Code sessions in the folder and close VS Code. Run Move-Item C:/Users/yusuf/Desktop/Gallup C:/dev/impactloop; on the same drive this is a fast rename. Copy the Claude Code memory folder to the new project key, then delete Desktop/Gallup from Drive's cloud copy and from Drive's bin. *Risk:* Low. Claude Code memory and the VS Code workspace are keyed to the old path, so they must be carried over by hand. Drive keeps deleted items in its bin until purged. *Trade-offs:* Takes the key and the constantly rewritten files out of Drive for good. The repo then has no cloud copy, which ENG-02 covers.
- **B. Stop Drive backing up the Desktop** · effort XS. In Drive for desktop &gt; Settings &gt; My Computer, remove Desktop from the backed-up folders, then purge the cloud copy as in A. *Risk:* Every other file on the Desktop loses its backup. *Trade-offs:* The repo stays where it is, but backups change for unrelated files.
- **C. Leave it** · effort XS. Rely on .gitignore and Drive. *Risk:* The key stays in cloud storage, and Drive can hold partial copies of SQLite files and .git. *Trade-offs:* No work, and the risk stays.

**Tests and parity.** None. No repo file changes, and no parity, e2e, unit or integration change. Doesn't touch PRD wording or the privacy minimum.

**Depends on.** ENG-02 (back up before moving); ENG-16 (a clean tree, optional)

**Cost.** None

**Your decision.** Where should the repo live? (a) C:/dev/impactloop, outside Drive's backed-up folders [recommended]; (b) on the Desktop, with Drive no longer backing up the Desktop; (c) leave it as is. Separately: should the Azure key be rotated once the cloud copy is purged? Recommendation: ask the sandbox admin, and rotate if the Drive account is shared.

<a id="eng-02"></a>

#### ENG-02 · No off-machine backup: no git remote, so all history lives only on this PC

**P1** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-02)

**Why it happens.** The repo was started with git init and never given a remote (D30, `EXECUTION_PLAN.md:36`). History and the ignored artifacts exist only on this PC and in Drive's live copy of the folder, which isn't a safe git backup (ENG-01).

**Recommended (A. Git bundle plus artifacts zip, stored off the PC).** Now: one command plus a zip, with no third party involved. Repeat it after each milestone (merge, release). Add B only if teammates need the code, and only after the ENG-12 secrets scan.

**Steps:**

1. git bundle create C:/Users/yusuf/impactloop-backup/impactloop-2026-11-01.bundle --all (outside the repo and outside the Desktop).
2. Test plan: run git bundle verify on the bundle, then git clone `<bundle>` C:/temp/restore-check and git -C C:/temp/restore-check branch -a. All 4 branches should be listed, and the 2 tags should show with git tag.
3. Compress-Archive -Path design-review/gallup-ref, design-review/before, design-review/after, reports, `db/impactloop.db` -DestinationPath C:/Users/yusuf/impactloop-backup/artifacts-2026-11-01.zip (with the dev server stopped).
4. Copy both files off the PC (a manual upload of these two files to Drive is fine, or a USB drive).
5. Update `design-review/ROLLBACK.md:5` to say where the backups are kept.

**Options considered:**

- **A. Git bundle plus artifacts zip, stored off the PC** **(recommended)** · effort XS. Run git bundle create `<backup folder>`/impactloop-2026-11-01.bundle --all and check it with git bundle verify. Zip design-review/gallup-ref, before, after, reports and `db/impactloop.db` (no .env), then upload both files by hand to cloud storage or copy them to a USB drive. *Risk:* Manual: it goes stale unless repeated after milestones. *Trade-offs:* No third party sees the code. A bundle is one static file, so it is safe to upload or sync.
- **B. Private GitHub remote** · effort S. Run gh repo create `<owner>`/impactloop --private --source . --remote origin, then git push origin --all and git push origin --tags. *Risk:* Code, the committed demo password (ENG-17) and the Gallup case files (`docs/PRD.pdf`, the sandbox access guide docx) go to GitHub. It needs the ENG-12 secrets scan first, and a check that the competition allows it. *Trade-offs:* An automatic off-site history that teammates and CI could use. The ignored artifacts still need A.
- **C. Both** · effort S. A now, then B once the secrets scan is clean and the owner agrees. *Risk:* As A and B. *Trade-offs:* The most complete option, and the most work.

**Checker's notes.** Step 1 fails as written. git bundle create does not create the missing folder C:/Users/yusuf/impactloop-backup and stops with "Unable to create '…bundle.lock': No such file or directory" (reproduced against a missing folder in the scratchpad). Run New-Item -ItemType Directory -Force C:/Users/yusuf/impactloop-backup first.

**Tests and parity.** None. No code, parity, e2e, unit or integration change.

**Depends on.** Do this before ENG-01's move. ENG-12's secrets scan is needed only for option B.

**Cost.** None

**Your decision.** Off-machine backup: (a) git bundle plus artifacts zip, copied off the PC by hand [recommended now]; (b) a private GitHub repo, after the secrets scan; (c) both.

<a id="eng-03"></a>

#### ENG-03 · The parity baseline can never be re-recorded, which blocks most accessibility and behavior fixes

**P1** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-03)

**Why it happens.** The parity suite was built to keep a looks-only redesign honest. It treats every record difference as a regression and offers only a blanket `PARITY_UPDATE=1` rewrite of all 90 records, so an intended, reviewed behavior or accessibility change has no sanctioned path.

**Recommended (B. Deliberate, per-change re-record with guard rails).** Rewrite the rule so an approved change re-records only its own screens, in a separate, reviewed commit, with axe counts allowed only to go down. Add the small guard rails: a filtered re-record wrapper, a golden database rebuilt for every re-record (simpler than the staleness check, which would miss seed inputs such as data/reference/\*.json; a rebuild takes seconds), and the admin-date guard. Expect the first re-records to also pick up axe differences that already exist: the target-size entries on hrbp-menu and manager-home-desktop go, and hrbp-ask-decline's target moves from .py-1 to .pl-1. The owner signs off PRD wording changes, either one by one or as a pre-approved list such as CNT-03.

**Steps:**

1. The owner answers the policy and wording sign-off questions.
2. Docs: reword D58 (`EXECUTION_PLAN.md:64`), `DESIGN.md:182-184`, gallup-design-system `SKILL.md:27` and its verify block (:20-25), `design-review/BASELINE.md:53`, and the header of `tests/parity/support.ts` (:1-4, :14).
3. Add `tests/parity/rerecord.ts` and the `package.json` script 'parity:rerecord'. It refuses an empty key list, builds the -g pattern from the keys (Playwright matches 'project file title', so anchor each key at the end), runs with --no-deps, and prints the baseline diff stat.
4. `tests/parity/prepare-db.ts:39`: rebuild `db/parity-golden.db` on every run, or at least on every re-record (`PARITY_UPDATE=1`). A rebuild takes seconds, and an mtime check would miss seed inputs such as data/reference/\*.json.
5. `tests/parity/support.ts`: after recording, fail if an aria file contains a literal 'Last sign-in' date. Re-apply the pattern by hand as `BASELINE.md:46` describes, or remove the need with UX-04 (a synthetic date).
6. Per fix: commit 1 holds the code and tests. Commit 2 is 'test(parity): re-record `<keys>` for `<ID>`', with the changed nodes and names summarized in the message. npm run test:parity must be green on the result.
7. Test plan: re-record hrbp-home with no code change (the diff must be empty). Then rename one nav item locally, re-record, see a small, readable diff, and revert both.

**Options considered:**

- **A. Keep the freeze** · effort XS. No change. *Risk:* A11Y-01 to A11Y-12 and the behavior or wording items in UX and CNT stay blocked. *Trade-offs:* No parity risk, and no fixes.
- **B. Deliberate, per-change re-record with guard rails** **(recommended)** · effort S. Policy: an approved behavior or accessibility change may re-record only the screens it touches. The re-record goes in its own commit after the code commit, the message lists every changed record, axe counts may only go down, and PRD wording changes need the owner's sign-off. Tooling: (1) a `tests/parity/rerecord.ts` wrapper (npm run parity:rerecord -- `<screen keys>`). It refuses an empty list, sets `PARITY_UPDATE=1`, runs Playwright with --project=desktop --project=phone --no-deps and -g anchored to the keys (adding --project=notice only for login and welcome), then prints git diff --stat tests/parity/baseline. (2) `prepare-db.ts` rebuilds the golden copy when `PARITY_UPDATE=1`, or when db/migrations, data/csv, `server/services/seed.ts`, `server/services/accounts.ts` or the fixtures file is newer than it. (3) A check that fails if any aria record holds a literal 'Last sign-in `<date>`' instead of the pattern. *Risk:* A careless review could accept an unintended change. The rule and the commit message format reduce that. *Trade-offs:* Unblocks the fixes, with one reviewable diff per change.
- **C. One bulk re-record after all fixes** · effort XS. Make all fixes, then run `PARITY_UPDATE=1` npm run test:parity once. *Risk:* Unintended changes hide in a 90-file diff. The admin date pattern turns into a literal date that fails the next day. *Trade-offs:* Fast, but hard to review.

**Checker's notes.** (1) The proposed mtime list for `prepare-db.ts` misses inputs the seed reads: `data/reference/gallup.json`, `library.json`, `risks.json` and `menu.json` (`server/services/seed.ts:101-125`). It also misses code the seed imports (server/data/generator, `server/routes/summaries.ts` for the example summary's wording), so the golden copy could still go stale. Always rebuilding it is simpler and cannot go stale. reset-db took 6 to 8 s in the transcript's verify runs, inside a run that already rebuilds the app. (2) A first per-screen re-record also picks up axe differences that already exist. hrbp-menu (both sizes) and manager-home-desktop lose their target-size entries. hrbp-ask-decline (both sizes) changes its target from '.py-1' to '.pl-1'. Source: `scratchpad/axe-now.json` against tests/parity/baseline/axe, where 84 of 89 captured records match exactly. The commit-message rule should expect these. hrbp-home, the proposed no-change test, is one of the matching records, so that test plan holds for axe.

**Tests and parity.** Changes `tests/parity/support.ts` and `prepare-db.ts`, adds the rerecord script and edits the docs. It changes no records itself; every later fix re-records its own screens deliberately, in its own commit. It touches `CLAUDE.md` rule 5 (PRD wording) only through the sign-off rule. No privacy-minimum change.

**Depends on.** None

**Cost.** None (parity uses stored answers and a dummy key)

**Your decision.** May parity records be re-recorded for deliberate behavior and accessibility changes? (a) No, keep the freeze, which blocks most A11Y items and the behavior or wording items in UX and CNT; (b) yes, per change, re-recording only the affected screens in a separate reviewed commit, with axe counts only going down [recommended]; (c) yes, once in bulk at the end. Also: who signs off PRD wording changes, the owner per change or a pre-approved list (CNT-03)?

<a id="eng-04"></a>

#### ENG-04 · The FR-25 evaluation fails: acceptance scenario 4 missed in 3 of the last 4 runs

**P1** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-04)

**Why it happens.** The clarify rule ('the question could mean more than one team or intervention in scope ... Do not guess') also matches a question that names two teams on purpose. So the live model sometimes asks which 'action plans' are meant, and a clarify answer shows no result cards.

**Recommended (A. Narrow the clarify rule in the prompt).** Reword the clarify and decline lines, bump PROMPT_VERSION to agent-v6, then measure with a 10-question probe and two eval runs. Have the probe also print the vague question's answer type, or add an assertion: agent.spec passes on either a clarifying or a result answer, so nothing automated would notice if the narrowed rule stopped clarifications altogether.

**Steps:**

1. `server/agent/prompt.ts:27`: replace the clarify line as in option A. :26: add the out-of-scope decline sentence. :6: set PROMPT_VERSION = 'agent-v6' so stored v5 answers aren't reused.
2. Probe (paid): ask scenario 4 ten times on a scratch copy of `db/test-template.db`. Reuse `scratchpad/probe/acc4.mts`, fixing its file:/// imports if the repo has moved (ENG-01). Expect result cards 10 of 10.
3. Check that the vague question still gets a clarifying question: npx playwright test `tests/e2e/agent.spec.ts` --project=chromium (after npx tsx `scripts/e2e-prep.ts`).
4. Run the eval twice in a row inside ENG-05 and expect 11/11 both times. The decline set should log 'decline' for 'Did anything work on Team CC?'.
5. Record a new decision line (D61) in `EXECUTION_PLAN.md` and close the open item at `docs/ux-audit/ux-audit-2026-10-27.md:931-932`.

**Options considered:**

- **A. Narrow the clarify rule in the prompt** **(recommended)** · effort S. `prompt.ts:27`: clarify only when the question names no team and no intervention and more than one in-scope intervention could fit. When the question names teams ('Teams K and M', 'their action plans'), call compute_impact for each in-scope intervention on those teams and answer with all of them. Add to the decline line (:26): a question about a team outside the user's scope is a decline, even when vague. Bump PROMPT_VERSION to agent-v6. *Risk:* The live model can still vary, and it may clarify less in borderline cases. *Trade-offs:* The smallest change, and the model keeps its routing role.
- **B. Code fallback in the agent** · effort M. In `agent.ts`, when the model returns clarify but the question names in-scope teams whose interventions the tools already assessed, return those assessments as a verdict answer. *Risk:* Overrides the model's routing, and the new path needs FakeLlm integration tests. *Trade-offs:* Deterministic for this pattern only.
- **C. Accept as variance** · effort XS. Retry the acceptance scenarios once in `scripts/eval.ts`. *Risk:* Hides a user-facing behavior: an HR business partner asking this gets a clarifying question about half the time. *Trade-offs:* No behavior change. The two-green-runs goal stays down to luck.

**Checker's notes.** Step 3 cannot show that 'the vague question still gets a clarifying question'. `agent.spec.ts:7-17` passes on either a clarify or verdict/completion answers for both Teams C and G. So test_impact's 'agent.spec's vague question must still clarify' is not what the test checks. Nothing automated would catch the narrowed rule ending clarifications: the eval accepts clarify but never requires it (`eval.ts:122`, with no 'clarify' expectations). Have the probe print the vague question's answerType, or add an assertion.

**Tests and parity.** No parity change: the Ask screens replay stored turns, and `flows.spec.ts` fulfills /api/ask in the browser, so PROMPT_VERSION isn't involved. No unit or integration change: FakeLlm ignores the prompt, and no test pins 'agent-v5' (grep checked). In e2e, agent.spec's vague question must still clarify; the live tests and the eval are the real check. FR-04's 'one clarifying question' stays. No UI wording or privacy-minimum change.

**Depends on.** None (its eval runs are part of ENG-05)

**Cost.** About US$0.15 for the 10-question probe and about US$0.06 for agent.spec's 4 live questions, by the app's meter. The two eval runs, about US$3 each, are counted in ENG-05.

**Your decision.** Should 'How are Teams K and M doing since their action plans?' always get result cards instead of a clarifying question? (a) Yes, by narrowing the clarify rule in the prompt [recommended]; (b) yes, by forcing it in code; (c) no, accept the variance and retry in the eval. Also approve about 14 live questions (about US$0.2 by the app's meter) for the probe and the agent.spec run; the two evals are counted in ENG-05.

<a id="eng-05"></a>

#### ENG-05 · verify:full hasn't run on the redesigned UI

**P1** · effort **M** · open · [register entry](open-issues-2026-11-01.md#eng-05)

**Why it happens.** The redesign was checked only with the fast check and parity. A full run needs paid model calls and long, memory-heavy browser runs, so it was never done after the last fix.

**Recommended (A. Two consecutive full runs, as the Definition of Done asks).** After ENG-04, ENG-07 and the ENG-06 memory checklist. If the budget is tight, do C first.

**Steps:**

1. Prerequisites: ENG-07 in place (or prefix `DATABASE_URL=file:./db/verify-scratch.db`), ENG-04 landed, at least 5 GB free (close Chrome and Edge, stop the VS Code Playwright test server), and nothing on ports 3100 or 3101.
2. Run npm run verify:full from a plain PowerShell window. On any FAIL, fix it at the root and restart the count.
3. Run it again right away for the second consecutive green run.
4. Run npm run test:parity; it isn't part of verify yet (ENG-13).
5. Record the results: write the counts and eval report ids into `design-review/BASELINE.md` (ENG-24). Tick `EXECUTION_PLAN.md:194` only together with ENG-12's clean install.

**Options considered:**

- **A. Two consecutive full runs, as the Definition of Done asks** **(recommended)** · effort M. After ENG-04 and ENG-07, with heavy apps closed, run npm run verify:full twice, then npm run test:parity. *Risk:* Memory stops (ENG-06) and model variance can force reruns. *Trade-offs:* Closes the Definition of Done box and covers Firefox, the 18 other live tests and the eval.
- **B. One run now, the second after the merge** · effort M. Same as A, split around ENG-09. *Risk:* As A. *Trade-offs:* Same cost, spread out over time.
- **C. Firefox e2e only** · effort S. npx tsx `scripts/e2e-prep.ts`, then npx playwright test --project=firefox. *Risk:* The eval and the 18 other live tests stay unrun. *Trade-offs:* A cheap check that the new UI works in Firefox (about 10 paid questions).

**Checker's notes.** Step 1's fallback, the '`DATABASE_URL=file:./db/verify-scratch.db'` prefix, is bash syntax. In the plain PowerShell window that step 2 asks for, use `$env:DATABASE_URL='file:./db/verify-scratch.db'` and clear it afterwards. With that set, the eval's report and spend go to the scratch DB instead of the Data guide's database (`scripts/eval.ts:239-243`). This item's 5 GB free-memory prerequisite also differs from ENG-06's 4 GB warning threshold.

**Tests and parity.** No code change. Runs Chromium and Firefox e2e (65 each), the 20 live tests and the eval. No parity re-baseline.

**Depends on.** ENG-04, ENG-07, ENG-06

**Cost.** About US$3.6 per full run by the app's meter: the eval's 198 questions about US$3, plus about 40 live questions. So about US$7 to US$8 for two. These are meter estimates at the default token prices, not bills.

**Your decision.** Approve about US$7 to US$8 by the app's meter for two full runs, plus about US$3.6 per rerun? (a) Two runs as the Definition of Done says, after ENG-04 and ENG-07 [recommended]; (b) one now and one after the merge; (c) Firefox e2e only for now (about US$0.2).

<a id="eng-06"></a>

#### ENG-06 · Low free memory stops long test runs and Playwright workers; the dev server is stopped

**P1** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-06)

**Why it happens.** Each e2e or parity run builds the app and starts one or two Node servers plus a browser, while other apps hold about 12 GB. Free memory then drops below what Playwright workers need.

**Recommended (A. Run checklist plus a memory warning).** Keep the dev server stopped until the user wants the app, then start it with npm run dev.

**Steps:**

1. `scripts/verify.ts`: import { freemem } from 'node:os'. At startup, if freemem() is under 4 GB, print the checklist as a warning (don't fail).
2. `.claude/skills/verify/SKILL.md`: add 'Before long runs: close browsers, stop the VS Code Playwright test server and check free memory: (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB'.
3. Never run parity, e2e and the eval at the same time. `verify.ts` already runs its steps one after another.
4. Restart the dev server only on the user's request: npm run dev, then open http://localhost:3000.
5. Test plan: the next npm test prints the warning when free memory is under 4 GB and passes as before.

**Options considered:**

- **A. Run checklist plus a memory warning** **(recommended)** · effort XS. Before long runs, close Chrome and Edge, stop the VS Code Playwright test server and use a plain PowerShell window. Add a non-failing preflight warning to `scripts/verify.ts` (os.freemem() under 4 GB) and a line to the verify skill. *Risk:* Relies on habit. *Trade-offs:* No test changes. It frees about 4.5 GB now.
- **B. Lighter fast e2e** · effort S. Move `tests/e2e/model-unavailable.spec.ts` into the full run so the fast check starts only the 3100 server. *Risk:* Changes the webServer setup, and the fast check loses the AI-outage check. *Trade-offs:* Saves one Node server (a few hundred MB).
- **C. Run heavy checks on another machine** · effort S. A teammate's PC, or CI once a remote exists (ENG-02). *Risk:* The key has to be shared to that machine or to CI secrets. *Trade-offs:* Frees this PC, but adds setup.

**Tests and parity.** None for parity, e2e, unit or integration. Tooling and docs only.

**Depends on.** None

**Cost.** None

**Your decision.** Close Chrome and Edge and stop the VS Code Playwright test server before test runs? Restart the dev server now, or keep it stopped? Recommendation: close them for runs, and start the dev server only when you want to use the app.

<a id="eng-07"></a>

#### ENG-07 · npm test (the verify skill) wipes the local dev database

**P1** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-07)

**Why it happens.** The verify script resets whatever database .env names, and .env names the developer's own database, so following `CLAUDE.md` rule 6 to the letter wipes local data.

**Recommended (A. Reset a scratch database in step 1).** Keep the eval step writing to the .env database, so its report still reaches the Data guide. That write only adds rows.

**Steps:**

1. `scripts/verify.ts`: change the step tuple to [label, cmd, env?] and call spawnSync(cmd, { shell: true, stdio: 'inherit', env: { ...process.env, ...env } }). Step 1 becomes ['Reset a scratch database (`db/verify-scratch.db`)', 'npm run reset-db', { DATABASE_URL: process.env.VERIFY_DATABASE_URL ?? 'file:./db/verify-scratch.db' }].
2. `README.md:30` and `.claude/skills/verify/SKILL.md:3`, :24: say that step 1 resets `db/verify-scratch.db` and never `db/impactloop.db`.
3. `.claude/skills/gallup-design-system/SKILL.md:23`: drop the bash-only DATABASE_URL prefix and use plain npm test.
4. Tell the owner that the memory note `impactloop-scratch-db-testing.md` can drop its warning.
5. Test plan: note `db/impactloop.db` row counts with a read-only query, run npm test once, then confirm the counts are unchanged and `db/verify-scratch.db` exists.

**Options considered:**

- **A. Reset a scratch database in step 1** **(recommended)** · effort XS. Give step 1 its own env: DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'file:./db/verify-scratch.db'. The other steps are unchanged. *Risk:* None found: no later step reads that database. *Trade-offs:* Keeps the development-mode seed check, including the example summary that test-mode seeding skips.
- **B. Drop step 1** · effort XS. Remove the reset step. *Risk:* Loses the only check that development seeding (seedExampleSummary) still works. *Trade-offs:* A slightly shorter run.
- **C. Keep wiping, but warn** · effort XS. Say in README and `CLAUDE.md` that npm test wipes `db/impactloop.db`. *Risk:* The data-loss risk stays. *Trade-offs:* No code change.

**Tests and parity.** Tooling only. No parity, e2e, unit or integration change. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** About US$0.15 by the app's meter for the one npm test that checks it.

**Your decision.** Approve resetting `db/verify-scratch.db` instead of `db/impactloop.db` in npm test? Recommend yes. Keep the eval adding its report to `db/impactloop.db`? Recommend yes.

<a id="eng-08"></a>

#### ENG-08 · Every npm test makes paid, nondeterministic model calls with no retries, and real AI spend isn't tracked

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-08)

**Why it happens.** The fast check reuses the full e2e suite, whose Ask tests call the live model with no retries. Spend is metered inside each database, and most of them are throwaway test databases, so no single place totals real sandbox spend.

**Recommended (A. Tag live-model e2e tests and keep them out of the fast check).** For the tests, but split the Ask steps out instead of tagging whole tests: tagging all of accounts.spec's role test or review.spec's first test would also drop their non-AI checks from npm test. Give the @live group one retry for service errors only; a retry can't fix a clarifying answer, since it gets the stored answer from the cache. For spend, the Azure cost view if the group can see it, otherwise the local ledger (2), written only for the real Azure client so test runs add no fake spend.

**Steps:**

1. Tag the 4 tests in `agent.spec.ts` with { tag: '@live' }. Split the Ask step out of `accounts.spec.ts`'s QQ test (:33-39) and out of `review.spec.ts`'s first test into @live tests, so their role, isolation and review-flow checks stay in npm test. Split `planted.spec.ts:15-33` into a screen-only test and an @live Ask test per decision.
2. `package.json:30`: test:e2e becomes 'tsx `scripts/e2e-prep.ts` && playwright test --project=chromium --grep-invert @live'. Leave :31 (full) unchanged.
3. Group the @live tests in each file inside test.describe('live model', { tag: '@live' }, ...) with test.describe.configure({ retries: 1 }), for service errors only (a retried question gets its stored answer from the cache).
4. `scripts/verify.ts:13`: label the step 'End-to-end, Chromium (no live-model questions)'. `README.md:30` and the verify skill: say that the fast check sends the model 2 questions and the full check about 40, plus the eval.
5. If ledger (2) is chosen: edit `server/agent/metered.ts` and add `scripts/ai-spend.ts`, with a unit test that writes to a temporary folder. Write only for the real Azure client (or skip when APP_ENV is test), so the fake model adds no spend, and pass the model name from chat().
6. Test plan: npx playwright test --project=chromium --grep-invert @live --list shows no Ask tests; one full e2e run still lists every test.

**Options considered:**

- **A. Tag live-model e2e tests and keep them out of the fast check** **(recommended)** · effort S. Use Playwright tags ({ tag: '@live' }). Split each planted.spec test into a screen test and an @live Ask test. test:e2e adds --grep-invert @live. The @live groups get test.describe.configure({ retries: 1 }) for full runs. *Risk:* The pre-commit check no longer sends Ask through the browser to the real model; the 2 live vitest tests still call it from the server. *Trade-offs:* A deterministic, cheaper pre-commit check that keeps the full coverage in verify:full.
- **B. A fake model server for e2e** · effort M. A `tests/e2e/fake-server.ts` wrapper that starts createApp with `tests/helpers/fake-llm.ts`, scripted per question. *Risk:* The scripts drift from real model behavior. *Trade-offs:* Covers the full UI path with no spend.
- **C. Keep the suite, add retries** · effort XS. Set retries: 1 for all e2e tests. *Risk:* Still paid on every commit, and retries hide real failures. *Trade-offs:* The least work.
- **4. Spend tracking (separate choice)** · effort S. (1) Use the Azure sandbox's cost view, if the group has access (no code). (2) Or have MeteredLlm.record() also append { date, usd, model, database } to a gitignored `reports/ai-spend.jsonl`, plus a `scripts/ai-spend.ts` that totals it by month. *Risk:* (2) adds a file write to the metering path, so wrap it in try/catch. *Trade-offs:* (1) needs portal access. (2) counts every database on this PC.

**Checker's notes.** (1) retries: 1 won't absorb a clarifying or misrouted answer. The retry asks the same question in a new conversation with the same cache key, and `agent.ts:93` returns the stored answer. Every non-withheld answer is stored (`agent.ts:207-219`), so the retry fails the same way. Retries help only when the call itself fails, since a 503 is not stored (`agent.ts:143-149`). (2) Tagging the whole accounts.spec QQ test @live (`accounts.spec.ts:23-69`) takes every role switch, the Leader, Reviewer and Admin views, and the 403 isolation checks out of npm test, not just the Ask. Better to split out the Ask (:33-39) the way planted.spec is split. Tagging review.spec test 1 likewise drops the flag-to-notice-to-review-queue flow from the fast check. So test_impact's 'no assertion removed' holds for the suite, not for the pre-commit check. (3) Ledger option (2): createApp wraps every client, FakeLlm included, in MeteredLlm (`server/app.ts:58`), and `tests/integration/spending.test.ts:9-10` reports 20,000/2,000 tokens per scripted call. Each npm test would therefore append fake spend unless the ledger write is limited to AzureLlm or skipped when appEnv is test. Also, record(cost) doesn't receive the model name; chat() has to pass res.model.

**Tests and parity.** e2e: tags change and planted.spec becomes 8 tests, with no assertion removed. No parity record change. A unit test only if the ledger is added. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** None beyond the usual pre-commit `npm test` (see ENG-08).

**Your decision.** (1) Move the 10 live-model e2e questions from npm test to verify:full, split out of their tests so the non-AI checks stay in npm test, with one retry there for service errors? Recommend yes. (2) How should real AI spend be tracked: (a) the Azure sandbox's cost view, or (b) a local append-only ledger? Recommend (a) if the group has access, otherwise (b).

<a id="eng-09"></a>

#### ENG-09 · The UX-audit and redesign branches are not merged into main

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-09)

**Why it happens.** Both phases ran under a 'never merge or push' rule, so the work is waiting for the owner's approval, and the redesign hasn't had its full run yet (ENG-05).

**Recommended (A. Two --no-ff merges into main).** Once ENG-05 is green and ENG-16 is decided. If wanted, the audit branch alone can be merged sooner: its last full run passed except for the scenario 4 variance.

**Steps:**

1. Decide ENG-16, then commit or ignore `.impeccable/config.json` so the tree is clean.
2. git switch main; git merge --no-ff ux-audit-implementation -m 'Merge UX audit implementation (R-01 to R-17)'; git merge --no-ff gallup-ui-redesign -m 'Merge Gallup UI redesign'.
3. Test plan: on main, run npm test (safe after ENG-07) and npm run test:parity.
4. Update `design-review/ROLLBACK.md`: undo the whole redesign with git revert -m 1 `<redesign merge>`, or one file's polish with git restore --source 1602497^ -- `<file>`. Remove 'git revert HEAD'.
5. Make a fresh ENG-02 bundle. Delete backup/pre-gallup-ui only after that; the tag stays.

**Options considered:**

- **A. Two --no-ff merges into main** **(recommended)** · effort S. git switch main; git merge --no-ff ux-audit-implementation; git merge --no-ff gallup-ui-redesign. *Risk:* Low: main has no commits of its own, so no conflicts are possible. *Trade-offs:* Each phase stays one merge commit that git revert -m 1 can undo.
- **B. Fast-forward main** · effort XS. git switch main; git merge --ff-only gallup-ui-redesign. *Risk:* Low. *Trade-offs:* Linear history, but undoing the redesign later needs a range revert.
- **C. Squash merges** · effort XS. git merge --squash for each branch. *Risk:* Loses the per-recommendation and per-screen history. *Trade-offs:* Not recommended.

**Tests and parity.** The merge itself changes no files. Run npm test and parity on main afterwards. No parity re-baseline.

**Depends on.** ENG-05, ENG-16; ENG-02 again after merging

**Cost.** About US$0.15 by the app's meter for npm test on main.

**Your decision.** Merge style and timing: (a) two --no-ff merges into main, audit first and then the redesign, after a green verify:full [recommended]; (b) fast-forward main; (c) merge the audit branch now and the redesign after its full run. Also: delete the duplicate backup/pre-gallup-ui branch once a bundle exists? Recommend yes; the tag stays.

<a id="eng-10"></a>

#### ENG-10 · `CLAUDE.md` hard rule 4 was rewritten and D17 superseded without explicit owner sign-off

**P2** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-10)

**Why it happens.** The redesign prompt asked for a Gallup look, so the agent edited the hard rule in its docs commit without a separate sign-off. The new text still opens with 'keep the approved palette, fonts', while D54 says both changed.

**Recommended (A. Approve and reword).** With the rule's last clause matching the ENG-03 re-record policy.

**Steps:**

1. The owner approves the wording.
2. Edit `CLAUDE.md:31`.
3. `EXECUTION_PLAN.md:60`: add the sign-off to D54. :191: fix the Definition of Done line (ENG-15a).
4. Commit as docs-only.

**Options considered:**

- **A. Approve and reword** **(recommended)** · effort XS. `CLAUDE.md:31` becomes something like: '4. Gallup's design language is the approved design (`DESIGN.md`, gallup-design-system skill): theme tokens only; keep components, navigation and page structure; visual changes must leave npm run test:parity green, and deliberate behavior changes follow D58.' Add 'approved by the owner on `<date>`' to D54. *Risk:* None. *Trade-offs:* Removes the contradiction and records the sign-off.
- **B. Approve as is** · effort XS. Add only the sign-off to D54. *Risk:* The rule keeps contradicting D54. *Trade-offs:* No wording work.
- **C. Restore the old rule** · effort XS. Revert line 31. *Risk:* Conflicts with the shipped redesign, which would then need reverting. *Trade-offs:* Not practical.

**Tests and parity.** None (docs). The rule text depends on the ENG-03 policy.

**Depends on.** ENG-03

**Cost.** None

**Your decision.** Approve the new rule 4? (a) Approve and reword it so it no longer says 'keep the approved palette, fonts' [recommended]; (b) approve as written; (c) restore the old rule, which conflicts with the redesign.

<a id="eng-11"></a>

#### ENG-11 · The local demo database has no approved leadership summary and no test reports

**P2** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-11)

**Why it happens.** R-08 seeds the example summary only when a database is seeded from empty. The owner's database predates R-08 and already holds a draft, so the seeding never ran there, and eval reports went to scratch databases.

**Recommended (A. Administrator Reset in the app).** Then let the next eval (ENG-05) add its test report to `db/impactloop.db`, keeping that additive write as in ENG-07.

**Steps:**

1. Start the app with npm run dev and switch the Demo role to Administrator. Go to Administration &gt; Reset and confirm.
2. Test plan: switch to Leader &gt; Leadership summary; the approved Q3 2026 summary should show, and Home's F-29 gap should be gone.
3. After ENG-05: as Reviewer, Data guide &gt; Test reports lists the eval run.
4. Read-only check: LeadershipSummary has 1 Approved row.

**Options considered:**

- **A. Administrator Reset in the app** **(recommended)** · effort XS. Demo role &gt; Administrator &gt; Administration &gt; Reset, then confirm. *Risk:* Drops only the Draft summary (no in-app data exists, checked) and adds a 'reset' notice. *Trade-offs:* Keeps the 8 Ask turns, the review item and the audit rows, and seeds the approved Q3 2026 summary on the synthetic date.
- **B. npm run reset-db** · effort XS. Wipe and reseed. *Risk:* Deletes the Ask history, the review item, the audit rows and the Draft. *Trade-offs:* A completely fresh database.
- **C. Approve the Draft** · effort XS. As HR business partner, approve the existing draft. *Risk:* The approval is dated on the real clock (UX-04) and covers whatever scope the draft was requested for. *Trade-offs:* Keeps everything.

**Tests and parity.** None (local data only). No parity, e2e, unit or integration change.

**Depends on.** ENG-07 (so later npm test runs leave this database alone)

**Cost.** None

**Your decision.** How should the approved example summary get into `db/impactloop.db`? (a) Administrator Reset in the app, which drops only the Draft [recommended]; (b) npm run reset-db, which wipes all local data; (c) approve the Draft, which is dated on the real clock.

<a id="eng-12"></a>

#### ENG-12 · Release checklist boxes in `EXECUTION_PLAN.md` are still open, and the recorded test counts are stale

**P1** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-12)

**Why it happens.** The clean-clone install was stopped for low memory, and the final secrets scan and full runs were never redone after the UX audit and the redesign.

**Recommended (A. Scan now, install check and Definition of Done later).** Keep 7.11 as the historical Phase 7 record, and write the new counts beside the Definition of Done line when the two new runs pass.

**Steps:**

1. Secrets scan without printing the key (PowerShell, at the repo root): $k = (Select-String -Path .env -Pattern '^GW_AZURE_OPENAI_KEY=(.+)$').Matches[0].Groups[1].Value.Substring(0,12); git grep -c -F -I -e $k $(git rev-list --all); 'git grep exit code: ' + $LASTEXITCODE; Select-String -Path dist/assets/\*.js -Pattern $k -SimpleMatch -Quiet; Remove-Variable k. Stop if the key is missing. Expect exit code 1 and False.
2. 7.8 on Node 24 LTS (ENG-23), outside Drive (ENG-01): git clone `<repo>` C:/dev/impactloop-clean, npm run setup, copy the key into .env without printing it, then npm run llm:smoke, npm start (open /login) and npm test. Save the transcript.
3. Tick 7.8, 8.3 and :194 only after their checks pass. Then Select-String -Path `EXECUTION_PLAN.md` -Pattern '- \\[ \\]' should return nothing.
4. Leave the counts in 7.11 as they are, and add the new counts with the two green runs.

**Options considered:**

- **A. Scan now, install check and Definition of Done later** **(recommended)** · effort S. Run the 8.3 scan today. Do 7.8 on Node 24 LTS after ENG-23, and the Definition of Done after ENG-05. *Risk:* Low. *Trade-offs:* Gets the security check done before any remote (ENG-02 B).
- **B. Everything in one session** · effort M. Scan, clean clone and two full runs together. *Risk:* Memory stops (ENG-06). *Trade-offs:* One sitting.
- **C. Drop 7.8 from the plan** · effort XS. Edit the plan. *Risk:* The README install stays untested on a supported Node. *Trade-offs:* Not recommended.

**Tests and parity.** None (checks and docs only).

**Depends on.** ENG-05, ENG-23, ENG-06; ENG-01 decides where the clean clone goes

**Cost.** About US$0.15 by the app's meter for npm test in the clean clone, plus one smoke call.

**Your decision.** Run the secrets scan now? It reads the key inside a script and prints only match counts. Recommend yes; 7.8 and the Definition of Done follow ENG-05 and ENG-23.

<a id="eng-13"></a>

#### ENG-13 · The parity suite isn't part of npm test or verify:full

**P2** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-13)

**Why it happens.** Parity was added for the redesign as a separate command and was never wired into `verify.ts`.

**Recommended (B. Full check, plus the fast check when UI files changed).** With a wider trigger: compare against the merge base (git diff --name-only main...HEAD plus the working tree) instead of git status, which sees only uncommitted changes. Include `package.json`, `package-lock.json`, server/, data/ and db/migrations as well, since server text and seeded data also appear in the parity records.

**Steps:**

1. `scripts/verify.ts`: compute uiChanged from git diff --name-only main...HEAD plus the working tree's changes, over the paths in the recommendation, and push the parity step when full or uiChanged.
2. Add the content check and parity rows to the verify skill table, and mention them in README.
3. Test plan: edit a src file (a touch alone changes nothing git sees) and npm test runs parity; with a docs-only change it doesn't.

**Options considered:**

- **A. Full check only** · effort XS. Push ['Parity', 'npm run test:parity'] when full. *Risk:* UI commits can still skip it. *Trade-offs:* The pre-commit check stays short.
- **B. Full check, plus the fast check when UI files changed** **(recommended)** · effort XS. In `verify.ts`, run git status --porcelain -- src shared `index.html` `vite.config.ts` public tests/parity and add the parity step when it prints anything. *Risk:* A missed path could skip it. *Trade-offs:* Enforces rule 4 automatically without slowing commits that don't touch the UI.
- **C. Always** · effort XS. Add parity to every npm test. *Risk:* Adds about 3 minutes and a second build to every commit on a low-memory PC. *Trade-offs:* The simplest rule.

**Checker's notes.** Option B misses paths that can change parity results. `package.json` and `package-lock.json` are left out, so a Recharts or font-package upgrade, which ENG-14 says can break parity, would skip it. server/, data/ and db/migrations are also left out, and server text and seeded data appear in the frozen ARIA snapshots. git status --porcelain also sees only uncommitted changes, so commit-then-verify, or npm test after a merge (ENG-09), skips parity. The test plan's 'touch a src file' won't trigger it either: an mtime-only change prints nothing in git status --porcelain, so the plan needs a real edit. A cheaper variant is to diff against the merge base (git diff --name-only main...HEAD plus the working tree) and add package\*.json and server/ to the list.

**Tests and parity.** Tooling only; parity records are unchanged.

**Depends on.** ENG-06 (memory)

**Cost.** None (parity uses a dummy key)

**Your decision.** Where should parity run: (a) only in the full check; (b) in the full check, and in the fast check when files that can change the screens differ from main (src, shared, server, data, db/migrations, `index.html`, `vite.config.ts`, public, package files or tests/parity) [recommended]; (c) always.

<a id="eng-14"></a>

#### ENG-14 · Chart label workaround: the Recharts measuring issue is unfixed, and Safari/WebKit and print are unchecked

**P2** · effort **S** · partly-open · [register entry](open-issues-2026-11-01.md#eng-14)

**Why it happens.** Recharts measures label text with a style it reads before the web fonts and theme sizes settle. The redesign therefore drew wrapped labels as HTML in fixed-size foreignObject boxes, and that path was only checked in Chromium and once in Firefox.

**Recommended (A. Pin, then a one-off WebKit and print check).** Consider B only if WebKit shows problems.

**Steps:**

1. `package.json:54`: 'recharts': '3.10.1' (save it exact so `package-lock.json`'s root entry matches).
2. npx playwright install webkit (free).
3. `design-review/shoot.ts`: choose webkit or chromium from process.env.BROWSER. When MEDIA=print, call page.emulateMedia({ media: 'print' }). Write the shots to a gitignored folder (add design-review/after-webkit/ to .gitignore).
4. Shoot the five screens listed in option A at 1440 and 390, and print-media shots of hrbp-summary. Log a 60-character 'Other' or menu name on a scratch database and look at the Playbook rows.
5. Test plan: compare the shots with design-review/after by eye. If a fix is needed, keep it looks-only and confirm that npm run test:parity stays green.

**Options considered:**

- **A. Pin, then a one-off WebKit and print check** **(recommended)** · effort S. Pin recharts to exactly 3.10.1. Run npx playwright install webkit. Add BROWSER=webkit and MEDIA=print switches to `design-review/shoot.ts`. Shoot Playbook, the Leadership summary, IL-1042, the Ask verdict and Team C at 1440 and 390, plus a print-media shot of the summary, and look at a 60-character menu name. Fix only what breaks. *Risk:* Low. *Trade-offs:* Answers the open question cheaply and blocks surprise upgrades.
- **B. Add WebKit as a third e2e project** · effort M. A webkit project in `playwright.config.ts`. *Risk:* Adds roughly 3-5 minutes per full run (one more 65-test project) and more memory. *Trade-offs:* Lasting coverage.
- **C. Replace the foreignObject labels** · effort M. SVG text, wrapped after document.fonts.ready. *Risk:* Touches every chart and needs a screenshot review. *Trade-offs:* Fixes the root, at a higher cost.

**Checker's notes.** (1) An 'Other' entry never gets its own Playbook bar: `server/analysis/reports.ts:295` files it under its playbookCategory. Only a 60-character menu option name (`write.ts:363`) tests the label overlap, so drop the 'Other' half of step 4. (2) `design-review/shoot.ts:12-16` accepts only before or after as the folder, so writing to design-review/after-webkit/ needs that check changed as well. (3) Playwright's WebKit on this Windows PC is a WebKit port, not Safari. emulateMedia('print') plus a screenshot checks print CSS but not print pagination, so treat a clean result as a proxy. (4) The tracked `package-lock.json` already locks recharts 3.10.1, and setup runs npm install against it (`setup.mjs:17`). Pinning only guards against npm update or a regenerated lockfile, which is still cheap.

**Tests and parity.** Pinning changes `package.json` and `package-lock.json` only. The `shoot.ts` switches are design-review tooling. No parity, e2e, unit or integration change unless a fix is needed, and any fix stays looks-only.

**Depends on.** ENG-06 (memory for the shots)

**Cost.** None

**Your decision.** Approve pinning recharts to 3.10.1 and a one-off WebKit and print check (a free Playwright WebKit download)? Recommend yes, adding WebKit to e2e only if the shots show problems.

<a id="eng-15"></a>

#### ENG-15 · Docs drift after the UX audit and the redesign

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-15)

**Why it happens.** Phase 1 updated only the audit .md, and the looks-only redesign didn't reconcile the older docs.

**Recommended (A. One docs-only commit).** Written after ENG-07, ENG-08, ENG-10 and ENG-13 settle, so the README and skill text describe the final behavior.

**Steps:**

1. (a) `EXECUTION_PLAN.md:191`: 'Pages decluttered; navigation and page structure unchanged; palette and fonts as approved in `DESIGN.md` (D54, D55)'.
2. (b) Mark `ux-audit-2026-10-27.md:936` as resolved by D55. Add 'The PDF is the Oct 27 deliverable; this file adds the implementation log (D36)' under both titles. One-pager .md:37: add '(at audit time; implemented later, D36)'. Add a short R-11 to R-17 list that points to D47-D53.
3. (c) README: say 'Demo account' at :36; add npm run test:parity, npm run design:shoot and npm run eval to Test; fix :30 to describe the final fast check.
4. (d) `CLAUDE.md:20`: add pm-ux-audit.
5. (e) `DESIGN.md` token table: add rows for on-dark (#ffffff) and on-dark-muted (#c9c9c9). Delete the unused --color-brand-night from `src/styles/theme.css:64`.
6. (f) Verify skill: add rows for the content check (npm run lint:content) and parity. gallup-design-system `SKILL.md:23`: use plain npm test (after ENG-07).
7. `design-review/ROLLBACK.md`: update as in ENG-09.
8. Test plan: if `theme.css` changes, npm run build and npm run test:parity; no visual change is expected, since the token has 0 uses.

**Options considered:**

- **A. One docs-only commit** **(recommended)** · effort S. Fix (a) to (f) and `ROLLBACK.md`. Keep the PDFs as the Oct 27 deliverable, with a one-line note in each .md. *Risk:* None. *Trade-offs:* The PDFs stay a historical snapshot.
- **B. A plus regenerated PDFs** · effort M. Rebuild both PDFs with pandoc and the repo's Playwright Chromium (local toolchain note). *Risk:* Variable fonts render as Type3 and memory is low. *Trade-offs:* PDFs match the .md.
- **C. README and `CLAUDE.md` only** · effort XS. Fix (c) and (d). *Risk:* The rest stays stale. *Trade-offs:* The least work.

**Checker's notes.** Step (b) puts 'this file adds the implementation log (D36)' under both titles. The one-pager .md has no implementation log (0 matches; last commit 2e81f04; f7c74b3 changed only the full report and `EXECUTION_PLAN.md`), so its note should point to the full report's log (`ux-audit-2026-10-27.md:877`).

**Tests and parity.** Docs only, apart from deleting one unused token (no visual, parity or unit change; no test references it, grep checked). No PRD wording or privacy-minimum change.

**Depends on.** ENG-07, ENG-08, ENG-10, ENG-13; ENG-09 for `ROLLBACK.md`

**Cost.** None

**Your decision.** Keep the two audit PDFs as the Oct 27 deliverable with a note [recommended], or regenerate them? Delete the unused brand-night token [recommended], or document it as reserved?

<a id="eng-16"></a>

#### ENG-16 · Design-hook suppressions in `.impeccable/config.json` await a decision, and the file is untracked but not ignored

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-16)

**Why it happens.** The tool can't target a value for this rule, so the agent switched the rule off file by file in the shared config, as the tool itself suggests (transcript line 11249). It then wrongly reported that file as gitignored and left it uncommitted. Correction to the item: the tool's guidance allows this narrow ignore without asking first, but it should be disclosed accurately.

**Recommended (A. Approve and commit it as shared config).** Git add `.impeccable/config.json` in its own commit, and add a note to `DESIGN.md:128` (the Form field row).

**Steps:**

1. The owner approves.
2. git add `.impeccable/config.json`; commit 'chore(design-hook): turn border-accent-on-rounded off for the filled field (Gallup Field recipe)'.
3. `DESIGN.md:128`: note that the hook rule is off in those files.
4. Test plan: the impeccable hooks status output lists the two entries.

**Options considered:**

- **A. Approve and commit it as shared config** **(recommended)** · effort XS. git add `.impeccable/config.json` in its own commit, and add a note to `DESIGN.md:128` (the Form field row). *Risk:* The rule stays off in 11 files, so a future accent stripe on a rounded card there needs a check by eye. *Trade-offs:* The decision is recorded in git and the hook behaves the same for everyone.
- **B. Keep it private** · effort XS. Re-add the entries with impeccable hooks ignore-value border-accent-on-rounded '\*' --local --file `<each file>`, then delete the untracked `config.json`. Avoid hooks reset, which also strips the hook from provider manifests. *Risk:* Deleting the shared file by hand, since the tool has no remove command. *Trade-offs:* Nothing to commit; only this PC has the exception.
- **C. Delete the entries** · effort XS. Delete `config.json` and accept the findings. *Risk:* 16 findings come back on every Stop hook (the fixed Demo role select now uses the same rounded-t-sm border-0 border-b-2 recipe, which the second entry covers). *Trade-offs:* No suppression at all.
- **D. Remove the trigger** · effort M. Draw the field's bottom rule with an inset-shadow token instead of border-b-2, in 16 places. *Risk:* A looks change that needs a screenshot review (parity unaffected). *Trade-offs:* No suppression is needed.

**Checker's notes.** Option B says 'the tool has no remove command', but `hooks.md:15` documents an `impeccable ignores ...` command for 'direct CLI CRUD on the same detector ignores'. Unverified, since it wasn't run. Also, `hooks.md:35-36` don't show --local and "\*" --file as one combined form. Check both with the CLI before choosing B.

**Tests and parity.** None.

**Depends on.** None

**Cost.** None

**Your decision.** What should happen to the two file-scoped suppressions? (a) Approve and commit them as shared config [recommended]; (b) keep them private in `config.local.json`; (c) delete them and live with 16 findings; (d) restyle the field so the rule no longer fires.

<a id="eng-17"></a>

#### ENG-17 · The demo password is committed in plaintext and appeared in session tool output

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-17)

**Why it happens.** Evaluators are meant to sign in from `ACCOUNTS.md` (D35, D44), so the credential is committed on purpose. The transcript copies come from earlier tool output.

**Recommended (A. Keep it for a private repo and a local demo).** While the repo stays private and the demo is local. Switch to C if the repo goes public or a shared instance is hosted (ENG-26). Deleting old local transcripts is the owner's choice.

**Steps:**

1. Option A: no steps.
2. Option C: `server/services/accounts.ts` reads process.env.DEMO_PASSWORD. `setup.mjs` writes it into .env. `ACCOUNTS.md` says where to get it. The tests read it from the environment. Test plan: npm test and npm run test:parity.

**Options considered:**

- **A. Keep it for a private repo and a local demo** **(recommended)** · effort XS. No change. *Risk:* Anyone with the repo can sign in to any non-production instance. *Trade-offs:* Evaluators keep a documented sign-in.
- **B. Rotate** · effort XS. Change the value in `server/services/accounts.ts:22` and `ACCOUNTS.md`, then run npm run reset-db or a one-off hash update. *Risk:* reset-db wipes local data. *Trade-offs:* Tests pick up the new value automatically.
- **C. Keep the password out of the repo** · effort S. Read DEMO_PASSWORD from .env, and have `ACCOUNTS.md` point to a separate channel. *Risk:* Tests and parity need the variable set. *Trade-offs:* Right for a public repo or a hosted demo.

**Tests and parity.** A: none. B: none, since tests read DEMO_ACCOUNTS. C: the e2e and parity sign-in read the variable, and the integration helper sets it. No PRD wording or privacy-minimum change.

**Depends on.** ENG-02 (decide before any remote), ENG-26

**Cost.** None

**Your decision.** Keep the committed demo password [recommended for a private repo and a local demo], rotate it, or move it out of the repo [recommended if public or hosted]?

<a id="eng-18"></a>

#### ENG-18 · Test gaps: a concurrency test that can't fail, a Windows-only key step, and an untested fail-open notice map

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-18)

**Why it happens.** (1) The two requests don't overlap in practice: the second's first read already sees the first's write, so the conditional write is never exercised. (2) The step assumes Windows or Linux native select keys. (3) The role map is a plain string record, so a new kind still compiles without an entry.

**Recommended (A. Fix all three in tests and types).** If time is short, B; the type guard in (3) gives the most value for the effort.

**Steps:**

1. (3) Type change in `server/services/index.ts` and `server/agent/metered.ts`; npm run typecheck must pass.
2. (2) Edit `accounts.spec.ts:105-107`.
3. (1) Add a wrapDb option to `tests/helpers/app.ts`, and rewrite the `menu.test.ts:272` case with the barrier.
4. Test plan: npx vitest run --project integration `tests/integration/menu.test.ts`. Then do a mutation check: remove the condition at `write.ts:286` locally, see the test fail, and revert. Run the e2e accounts spec once in Chromium.

**Options considered:**

- **A. Fix all three in tests and types** **(recommended)** · effort S. (1) Hold both undo requests after their first read with a test-only Prisma $extends hook on interventionChange.findFirst (a two-arrival barrier), passed in through `tests/helpers/app.ts`. Expect [200, 409], and confirm the test fails when 'playbookCategory: current' is removed. (2) Wrap the ArrowDown presses in if (process.platform !== 'darwin'). (3) Declare NOTICE_ROLES as const satisfies Record`<string, readonly Role[]>`, add export type NoticeKind = keyof typeof NOTICE_ROLES, and type notify() (`server/services/index.ts:46`), notifyEveryone() (:67) and the literal in `server/agent/metered.ts:71` with it. *Risk:* Low (test seam only). *Trade-offs:* All three gaps closed.
- **B. Only (2) and (3)** · effort XS. Rename (1) to describe a sequential double submit. *Risk:* The race guard stays untested. *Trade-offs:* Quick.
- **C. Leave** · effort XS. No change. *Risk:* Latent gaps stay. *Trade-offs:* No work.

**Checker's notes.** (3) As written, `as const satisfies Record<string, readonly Role[]>` breaks hiddenNoticeKinds at `server/services/index.ts:30`. A scratch check with the repo's tsc 7.0.2 reports TS7053 (NOTICE_ROLES indexed by a string). Once the keys are cast to NoticeKind, it reports TS2345 (includes(role) on a union of readonly tuples). The steps must also rewrite :30, for example (Object.keys(NOTICE_ROLES) as NoticeKind[]).filter((k) =&gt; !(NOTICE_ROLES[k] as readonly Role[]).includes(role)). (1) `menu.test.ts` starts one app for the whole file (:30-31), so the two-arrival barrier must be armed only inside the :272 test. If it is armed for the whole file, the single undos that reach findFirst (:265, :281 and the first undo test) wait forever. startApp accepts only { llm } (`tests/helpers/app.ts:16`), and Db is PrismaClient (`server/db.ts:6`), so the $extends client needs a cast. The SQLite adapter serializes transactions with a mutex (`node_modules/@prisma/adapter-better-sqlite3/dist/index.mjs:585`, :597-610). With the barrier, the second undo meets the guard and gets 409; without the guard it gets 200. So the mutation check should work. (2) Running the whole accounts spec also asks one live Ask question (`tests/e2e/accounts.spec.ts:33`, real key on port 3100), which is a few paid model calls. Run it with -g on the role-switch test to keep it free.

**Tests and parity.** Test-only changes to the integration test (`menu.test.ts`) and e2e (`accounts.spec.ts`), plus a type-only change in two server files. No parity change. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="eng-19"></a>

#### ENG-19 · The axe baseline doesn't ratchet, so fixed target sizes can regress unnoticed

**P2** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-19)

**Why it happens.** The check was written to stop new problems during a looks-only change, so it never asks for the records to follow improvements.

**Recommended (A. Lower the records now and ratchet).** Under the ENG-03 policy (tightening only).

**Steps:**

1. Remove the target-size objects from the 3 axe JSON files.
2. `tests/parity/support.ts`: add fixedViolations = (now, before) =&gt; before.filter((b) =&gt; (now.find((v) =&gt; v.id === b.id)?.nodes ?? 0) &lt; b.nodes), and in checkScreen call expect.soft(fixedViolations(...), name + ': axe improved, lower its record').toEqual([]).
3. Test plan: npm run test:parity shows 100/100. Mutation check: shrink one Menu icon button's hit area locally and confirm hrbp-menu fails on target-size, then revert.

**Options considered:**

- **A. Lower the records now and ratchet** **(recommended)** · effort XS. Delete the three target-size entries in a tightening-only commit. Add an 'improved' soft check in checkScreen that fails when a rule has fewer elements than its record, telling the author to lower the record. *Risk:* An unstable axe count could fail. Counts matched on a second run (`BASELINE.md:45`). *Trade-offs:* Gains stay locked in.
- **B. Lower the records only** · effort XS. Edit the 3 files. *Risk:* Future improvements can still slip back. *Trade-offs:* Smaller.
- **C. Leave** · effort XS. No change. *Risk:* Small targets can return while parity stays green. *Trade-offs:* No work.

**Tests and parity.** Changes 3 axe records (tightening only) and `support.ts`, in a dedicated commit. ARIA and inventory records are unchanged. Later fixes to A11Y-03 (86 findings) and A11Y-04 (4) must lower their axe records in the same change.

**Depends on.** ENG-03

**Cost.** None

**Your decision.** Under the ENG-03 policy, allow tightening-only edits to axe records, so counts may only go down? Recommend yes.

<a id="eng-20"></a>

#### ENG-20 · Linting is thin: no ESLint, and lint:content checks only markers

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-20)

**Why it happens.** Linting was never set up beyond a content gate, and TypeScript 7 makes the usual ESLint stack harder to add.

**Recommended (A. Extend lint:content).** Now. Option B later, if the owner accepts one new dev dependency.

**Steps:**

1. `scripts/lint-content.ts`: add HACK to MARKERS; add files('scripts') and files('tests'), skipping `lint-content.ts`; import { BANNED_PHRASES } from '../shared/domain' and flag word-bounded hits in src.
2. If B isn't adopted, remove the eslint-disable comments at `server/auth.ts:34`, :36. If it is, keep them, since oxlint honors them.
3. Test plan: npm run lint:content passes. Then do a mutation check: put one banned phrase from `shared/domain.ts:123` into a src string locally, see the lint fail, and revert.

**Options considered:**

- **A. Extend lint:content** **(recommended)** · effort XS. Add HACK. Scan scripts and tests for markers, skipping the script's own pattern line. Fail on BANNED_PHRASES (`shared/domain.ts:123`) in src. *Risk:* A future non-causal use of a banned phrase (for example a sentence about a due date) would need an allowlist entry. *Trade-offs:* No new dependency, and it guards `CLAUDE.md` rule 5.
- **B. A plus one fast linter** · effort M. oxlint or Biome as a single devDependency, limited to correctness, React hooks and jsx-a11y rules, run after the type check in verify. Check its rule coverage first. *Risk:* Findings to triage, and a new dependency. *Trade-offs:* Catches hook-dependency bugs that types miss, and works without the TypeScript JS API.
- **C. ESLint with typescript-eslint, react-hooks and jsx-a11y** · effort M. The usual stack, plus a second TypeScript 5 package for the parser. *Risk:* Several dependencies and two TypeScript versions. *Trade-offs:* The heaviest option.

**Tests and parity.** Tooling only. No parity, e2e, unit or integration change. Supports `CLAUDE.md` rule 5 without changing any copy.

**Depends on.** None

**Cost.** None

**Your decision.** (a) Extend lint:content only, with no new dependency [recommended now]; (b) also add oxlint or Biome as one dev dependency; (c) ESLint with typescript-eslint, which needs a second TypeScript 5.

<a id="eng-21"></a>

#### ENG-21 · Fonts aren't preloaded, so text visibly swaps on first load

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-21)

**Why it happens.** The browser only finds the font files after the 930 kB script runs and renders text, and their hashed names can't be written into `index.html` by hand.

**Recommended.** Simpler than option A: two lines in `index.html`, `<link rel="preload" as="font" type="font/woff2" crossorigin href="/node_modules/@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2">` and the same for /node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2. Vite rewrites them to the same hashed URLs the CSS uses, so no build plugin is needed. Confirm with one build that the hrefs in `dist/index.html` match the CSS url() values.

**Steps:**

1. Add the two preload links to `index.html`, as above (no plugin).
2. npm run build; `dist/index.html` should hold 2 preload links.
3. Test plan: in the browser's network panel (or a Playwright network log), the fonts start with the HTML, before index-\*.js finishes. Then run npm run test:parity and npm test.

**Options considered:**

- **A. Build plugin** · effort S. An inline Vite plugin in `vite.config.ts` (build only, transformIndexHtml with order 'post'). It finds those two .woff2 names in ctx.bundle and injects link rel=preload as=font type=font/woff2 crossorigin tags. *Risk:* Preloading files that aren't used wastes bytes, so only the two latin normal files are preloaded. *Trade-offs:* No dependency and no looks change.
- **B. Inline the fonts as base64 in CSS** · effort S. Embed both woff2 files. *Risk:* About 210 kB more CSS, which blocks first paint. *Trade-offs:* No extra requests.
- **C. font-display: optional** · effort XS. Override the fontsource CSS. *Risk:* A first visit may stay in fallback fonts (a looks change). *Trade-offs:* No swap.

**Checker's notes.** A plugin is likely unnecessary. Vite 8.3.4 treats `<link href>` in `index.html` as an asset source (`node_modules/vite/dist/node/chunks/node.js:5930-5933`). It rewrites a non-CSS link href to the built URL (:31878-31892) and resolves a leading-slash path from the project root (:32706-32709). It also caches each file per id, so the emitted file is shared (:32652). Two lines in `index.html` should therefore build to the same hashed URLs the CSS already uses (archivo-latin-wght-normal-E0tuGl4L.woff2 and source-serif-4-latin-opsz-normal-BpEBLj1O.woff2): `<link rel="preload" as="font" type="font/woff2" crossorigin href="/node_modules/@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2">`, and the same for /node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2. That is XS effort with no build code. Confirm with one build that the hrefs in `dist/index.html` equal the CSS url() values. Separately, the test plan's npm test first deletes and reseeds the database at DATABASE_URL (`scripts/verify.ts:6`; `scripts/reset-db.ts:10-12`). Run it against a scratch database, as `design-review/BASELINE.md:12` did, until ENG-07 lands.

**Tests and parity.** Head-only change. No ARIA or inventory change, since link elements aren't in the inventory selector. The e2e console guard fails only on errors, and a notice about an unused preload is a warning. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** About US$0.15 by the app's meter for the npm test run.

**Your decision.** None beyond approving the fix.

<a id="eng-22"></a>

#### ENG-22 · One 930 kB JavaScript bundle with no code splitting

**P3** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-22)

**Why it happens.** Every page is imported eagerly into one entry, so Recharts and the admin and reviewer screens ship with the phone-first screens.

**Recommended (A. Route-level lazy loading).** If phones will load the app over a network during judging; otherwise C.

**Steps:**

1. Measure the build sizes now.
2. `src/App.tsx`: lazy imports plus Suspense with LoadingState.
3. `vite.config.ts`: remove chunkSizeWarningLimit.
4. Build again and compare; Recharts should land in its own chunk.
5. Test plan: npm test and npm run test:parity, then check the network panel on /playbook.

**Options considered:**

- **A. Route-level lazy loading** **(recommended)** · effort S. Use React.lazy for the chart pages and the role-specific pages, with one Suspense in the route tree and the existing LoadingState (`src/components/ui/states.tsx:7`) as fallback. Keep Home, Log, Check-ins, Login and Welcome eager. Restore the default chunk warning. *Risk:* A brief loading state on the first visit to a lazy page. The parity settle step already waits for network idle and for no visible 'Loading' status (`tests/parity/support.ts:113-117`). *Trade-offs:* The biggest saving for phones.
- **B. Lazy-load only the chart component** · effort S. Wrap the charts module in React.lazy where it is used. *Risk:* Charts show a placeholder briefly. *Trade-offs:* A smaller change, and a smaller saving.
- **C. Leave it** · effort XS. No change. *Risk:* Slower first load on phones over a network. *Trade-offs:* Fine for a demo on a local laptop.

**Checker's notes.** The test plan's npm test first deletes and reseeds the database at DATABASE_URL (`scripts/verify.ts:6`; `scripts/reset-db.ts:10-12`). Run it against a scratch database until ENG-07 lands.

**Tests and parity.** No ARIA or inventory change is expected after the screen settles; run parity and e2e to confirm. No PRD wording or privacy-minimum change.

**Depends on.** None

**Cost.** About US$0.15 by the app's meter for the npm test run.

**Your decision.** Split the bundle by route now, or leave it for a local laptop demo? Recommend splitting only if phones will load the app over a network.

<a id="eng-23"></a>

#### ENG-23 · This PC runs Node 25.0.0, a short-lived release line past its end of life

**P2** · effort **S** · open · [register entry](open-issues-2026-11-01.md#eng-23)

**Why it happens.** This PC runs an odd-numbered Node release, which never becomes LTS and whose support ended in mid-2026. Nothing has run on an LTS line.

**Recommended (A. Switch this PC to Node 24 LTS).** Combined with ENG-12's clean clone.

**Steps:**

1. Install Node 24 LTS.
2. In the repo, run npm ci (postinstall runs prisma generate), then npm test.
3. Add .nvmrc containing 24. `README.md:5`: 'Tested on `Node.js` 24 LTS (22.12 or later)'.
4. Run ENG-12's clean-clone step on it.
5. Test plan: npm test and npm run test:parity both pass on Node 24.

**Options considered:**

- **A. Switch this PC to Node 24 LTS** **(recommended)** · effort S. Install Node 24 LTS (the nodejs.org installer or a version manager), then in the repo run npm ci, which rebuilds better-sqlite3 for the new Node, and npm test. *Risk:* Native modules need that rebuild. *Trade-offs:* A supported runtime that matches @types/node ^24.
- **B. Keep 25 and test LTS in the clean clone only** · effort S. Put a portable Node 24 zip on PATH for one session. *Risk:* Daily work stays on an unsupported Node. *Trade-offs:* No machine change.
- **C. Keep 25 and document it** · effort XS. Add a README note. *Risk:* LTS stays untested. *Trade-offs:* No work.

**Checker's notes.** Step 2's npm test deletes and reseeds `db/impactloop.db`, which holds the owner's dev data: `scripts/verify.ts:6` runs reset-db, and reset-db removes the DATABASE_URL file (`scripts/reset-db.ts:10-12`). Point DATABASE_URL at a scratch file, or do ENG-07 first. The steps also run npm test twice, once in the repo and once in ENG-12's clean clone. This item's cost covers one run, and ENG-12 states the other.

**Tests and parity.** No code change. Run npm test and parity once on the new Node.

**Depends on.** ENG-12 (clean clone on LTS), ENG-06

**Cost.** About US$0.15 by the app's meter for npm test.

**Your decision.** Switch this PC to Node 24 LTS [recommended], or keep 25 and test only the clean clone on 24?

<a id="eng-24"></a>

#### ENG-24 · The redesign's after results are recorded only in the chat

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-24)

**Why it happens.** The redesign prompt asked for a report in chat, so no file records the results.

**Recommended (B. A new `design-review/RESULTS.md`).** Adding ENG-05's full-run results when they exist. Option A would also have to reword `BASELINE.md`'s title and line 3, which say every result in it was measured before the redesign.

**Steps:**

1. Create `design-review/RESULTS.md`, 'After the redesign (b576bdd, Nov 1, 2026)', with the test counts, the axe table, the per-screen changes, the wording fix and the skipped items. Mark Firefox e2e, the 18 live tests and the eval as not run.
2. Note where the screenshots live and that they are in the ENG-02 artifacts zip.
3. Test plan: none (docs).

**Options considered:**

- **A. Append an 'After the redesign' section to `design-review/BASELINE.md`** · effort XS. Copy the numbers and lists from the final report, including what wasn't run. *Risk:* None. *Trade-offs:* Before and after in one file.
- **B. A new `design-review/RESULTS.md`** **(recommended)** · effort XS. The same content in a separate file. *Risk:* None. *Trade-offs:* Keeps `BASELINE.md` as a pure 'before' record.

**Checker's notes.** Option A appends after-results to a file whose title and line 3 say that every result in it was measured on c2f70f9 before the redesign (`design-review/BASELINE.md:1`, :3). So A must also reword those lines; option B (`RESULTS.md`) avoids that edit. The wording fix can cite D60 instead of repeating it.

**Tests and parity.** None (docs).

**Depends on.** ENG-05 (for the full-run results), ENG-02

**Cost.** None

**Your decision.** None beyond approving the fix.

<a id="eng-25"></a>

#### ENG-25 · Impeccable wasn't run as the redesign prompt asked, and its full detector never ran

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-25)

**Why it happens.** The session replaced Impeccable's per-screen flow with its own review agents. The page-level detector needs a signed-in, running app, and low memory discouraged running one.

**Recommended (A. Accept the custom reviews and record that).** Now, and B at the start of the next visual phase, when a server is running anyway.

**Steps:**

1. Add the note to `DESIGN.md`.
2. For B: run the detector on the six screens, list the findings, and fix any as looks-only changes that keep parity green.
3. Test plan: none for A. For B, npm run test:parity after any fix.

**Options considered:**

- **A. Accept the custom reviews and record that** **(recommended)** · effort XS. A short note in `DESIGN.md` on how the design was checked: custom critique and guideline reviews, the regex detector on src, no page-level run, no `PRODUCT.md`. *Risk:* Page-level rules (tiny text, low contrast) stay unchecked by Impeccable. Parity's axe runs cover contrast in part. *Trade-offs:* Honest record, no run needed.
- **B. One page-level run on key screens** · effort S. Start the design-review server (design:shoot's setup on port 3310) and use Impeccable's browser detector (its critique flow injects `detect.js` into a signed-in page; the test browser bypasses CSP). Run it on Home, Ask, Intervention detail, Playbook, the Leadership summary and Log at 1440 and 390, then triage. *Risk:* Memory heavy. *Trade-offs:* Closes the gap the tool itself flags.
- **C. The full Impeccable flow** · effort M. impeccable init (`PRODUCT.md`), then an audit of each screen. *Risk:* Time and memory. *Trade-offs:* Matches the original prompt.

**Checker's notes.** Option B: design:shoot builds, starts and then stops its own server on 3310 (`design-review/shoot.ts:5`, :24-37, :92-97). It reuses a server only if one is already running (:55-56). So the server must be started by hand, with the same environment, before the detector is injected. The bypassCSP and injection details hold (`shoot.ts:49`; the Impeccable plugin's `reference/critique.md:77-80`).

**Tests and parity.** A: docs only. B: none unless findings are fixed (looks-only, parity must stay green).

**Depends on.** ENG-06 (for B)

**Cost.** None

**Your decision.** Accept the custom reviews in place of Impeccable and record that in `DESIGN.md` [recommended], or run Impeccable's page-level detector on the key screens?

<a id="eng-26"></a>

#### ENG-26 · One shared demo account means shared rate limits on demo day

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-26)

**Why it happens.** The limits were sized for one person per account, and D35 later made one account for everyone.

**Recommended (A. No change for a local demo with one presenter).** Unless judges will share one hosted instance; in that case B.

**Steps:**

1. Decide how the demo runs.
2. For B: edit `server/routes/ask.ts:20` and `server/app.ts` (trust proxy), and add a test in tests/integration.
3. Test plan: npx vitest run --project integration.

**Options considered:**

- **A. No change for a local demo with one presenter** **(recommended)** · effort XS. Keep the limits. *Risk:* None in that setup. *Trade-offs:* No work.
- **B. Make a shared hosted instance work** · effort S. Key the Ask limit by session (req.sessionID, as `server/routes/metrics.ts:28` does), so each browser gets 20 a minute while the monthly AI limit still caps spend. Set app.set('trust proxy', 1) only when behind one proxy. Add an integration test for the Ask limit. *Risk:* A wrong trust proxy setting would let clients fake their address. *Trade-offs:* Judges don't block each other.
- **C. Raise the Ask limit through an env variable** · effort XS. ASK_LIMIT_PER_MINUTE. *Risk:* The budget is still shared. *Trade-offs:* Minimal.

**Checker's notes.** The same perUser limiter also guards the Log page's AI fill (POST /api/interventions/parse at `server/routes/ask.ts:90`, called from `src/pages/LogInterventionPage.tsx:221`). So Ask and the AI fill share one budget, and option B's change at `ask.ts:20` re-keys both. The new integration test should cover both routes, or say that it doesn't.

**Tests and parity.** A: none. B: a new integration test for the Ask limit; the sign-in limit tests are unchanged. No parity or e2e change.

**Depends on.** ENG-17 (credential handling if hosted)

**Cost.** None

**Your decision.** Will judges use one shared hosted instance at the same time? If not (a local demo with one presenter), no change [recommended]. If yes, key Ask's limit by session and set trust proxy.

<a id="eng-27"></a>

#### ENG-27 · The web-design-guidelines skill downloads its rules from a moving branch

**P3** · effort **XS** · open · [register entry](open-issues-2026-11-01.md#eng-27)

**Why it happens.** The vendored skill pins its own instructions but not the rules it downloads each time it runs.

**Recommended (A. Vendor the rules).** Read the Nov 1 copy in full, since it is downloaded content. Save it as `.claude/skills/web-design-guidelines/command.md` with its source URL, date and the upstream license notice, and point `SKILL.md` at the local file. Update the hash in `skills-lock.json`, or note the local change.

**Steps:**

1. Check the license of vercel-labs/web-interface-guidelines.
2. Copy the reviewed Nov 1 file into the skill folder, with a source header.
3. Edit `SKILL.md:21-29` to read the local `command.md`.
4. Refresh the `skills-lock.json` hash, or note the change.
5. Test plan: run the skill on one file and confirm it reads the local rules without a network fetch.

**Options considered:**

- **A. Vendor the rules** **(recommended)** · effort XS. Read the Nov 1 copy in full, since it is downloaded content. Save it as `.claude/skills/web-design-guidelines/command.md` with its source URL, date and the upstream license notice, and point `SKILL.md` at the local file. Update the hash in `skills-lock.json`, or note the local change. *Risk:* Check the upstream license before copying. *Trade-offs:* Reviews become reproducible, but later upstream improvements are missed until the file is refreshed on purpose.
- **B. Pin the URL to a commit** · effort XS. Replace main in the URL with a commit SHA. *Risk:* Still a network fetch, and the SHA matching the Nov 1 copy has to be looked up. *Trade-offs:* Smaller edit.
- **C. Keep fetching main** · effort XS. Record the rules' date in each review. *Risk:* Reviews aren't reproducible. *Trade-offs:* No change.

**Checker's notes.** `SKILL.md` also says to fetch at :16 and :34 (the 'How It Works' and 'Usage' steps), so the edit covers :14-38, not only :21-29. `skills-lock.json`'s computedHash (f3bc47f8...) is not the plain SHA-256 of the local `SKILL.md` (f4647ca8...), so it can't be refreshed by hand; noting the local change is the option that works. For an exact replay of the redesign review: one of its three reviewers also applied six rules from the upstream `README.md` that `command.md` shortens (scratchpad `findings/guidelines-2.txt:2`), and no copy of that README was kept.

**Tests and parity.** None.

**Depends on.** None

**Cost.** None

**Your decision.** Vendor the Nov 1 guidelines copy into the skill so reviews are reproducible [recommended], or keep fetching the latest version?
