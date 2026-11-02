# Results after the Gallup UI redesign

`BASELINE.md` records the app before the redesign, on `c2f70f9` (tag `pre-gallup-ui`). This file records the results after it, at two points:

- **After the redesign:** `b576bdd` (tag `pre-open-issues`), November 1, 2026, from the redesign's final report.
- **After the open-issues fixes:** the branch `open-issues` (decisions D61 to D80), measured on November 2, 2026 at `add92a6`, and again at `45f5617`, after ENG-04's prompt fix (D80) had added three unit tests; every other count was the same.

Every run used scratch databases only.

## Tests

| Check | Before (`c2f70f9`) | After the redesign (`b576bdd`) | After the open-issues fixes |
|---|---|---|---|
| Unit | 176 passed | 176 passed | 236 passed (233 at `add92a6`) |
| Integration | 431 passed | 431 passed | 446 passed |
| Live model in the fast check (smoke test and IL-1042) | 2 passed | not in the final report | 2 passed |
| End-to-end, Chromium | 65 passed | 65 passed | 133 passed, without the 10 live-model Ask tests (ENG-08 moved them to the full check) |
| Parity | 100 passed (90 screen records and 10 flows) | 100 passed | 100 passed |
| Production build (`npm run build`) | CSS 47.5 kB, JS 932 kB in one chunk | not in the final report | CSS 58.4 kB, JS 1,014 kB in one chunk |

The fast check (`npm test`) ran the tests, parity included: since ENG-13 it runs parity whenever a file that can change a screen differs from `main`. The production build was run on its own. A clean clone on Node.js 24 LTS passed the same fast check at `59b6c86`, with the counts of `add92a6` (`EXECUTION_PLAN.md`, task 7.8). Firefox, the other 18 live-model tests and the evaluation suite run only in the full check, below.

## Accessibility (axe)

Failing elements per rule, summed over the 90 screen records:

| Rule | Before (records frozen at `94da7b8`) | After the redesign (`b576bdd`) | After the open-issues fixes (records) |
|---|---|---|---|
| `label-content-name-mismatch` (the account button) | 86 | 86 | 0 (A11Y-03) |
| `target-size` | 22 | 0, though three records still allowed them until ENG-19 lowered them | 0 |
| `scrollable-region-focusable` (wide phone tables) | 4 | 4 | 0 (A11Y-04) |
| Records with any violation | 86 of 90 | 86 of 90 | 0 of 90 |

Since ENG-19 each rule's count is held to its record both ways: more failing elements is a regression, and fewer fails until the fix lowers the record, so a gain cannot be lost again unnoticed (D63).

## What the redesign changed, screen by screen

Looks only: the parity records were unchanged at the end of the redesign (100 of 100).

| Screens | Change | Commit |
|---|---|---|
| Every screen: tokens | Archivo in place of Inter, Source Serif 4 at weight 600 with its optical-size axis, and real italics for both; one type scale (11 to 52 px) in place of 24 one-off sizes; black text, Gallup News chart colors, Gallup's band gray and its nav shadow | `8414577` |
| Every screen: shell | White utility bar with tracked capitals; a 52 px white nav with a 3 px green underline on the current screen; Log intervention as Gallup's green button; the footer under a green rule; the loop mark without its tile | `876ac6c` |
| Every screen: components | Gallup buttons; filled fields with a 2 px rule that turns green on focus; square cards; light ledes; key numbers on the pale green highlight; quiet panels and red-rule errors; charts with bold titles, square swatches and counts inside the bars | `57b2237` |
| Every table | Sentence-case 12 px semibold headers over a black rule | `2fee202` |
| Home, every role | One kicker per page; the leader's units as open sections; result rows lead with the verdict; the dashboard table in ink with 24 px link targets | `2cc1c7b` |
| Interventions and intervention pages | An open table under the header rule, its Team column pinned on phones; the disclosures as two ruled lists; evenly spaced chart ticks | `8dadb2e` |
| Ask | The loop mark as the answer's marker; the question as a quiet block; Gallup's field and button; ruled lists for suggested questions and conversations | `0860307` |
| Log intervention and Check-ins | Gallup's field everywhere; callouts with the green rule; the team list across both columns; the answers in the button capitals | `b3974d3` |
| Teams and Team results | The team's figures as key numbers; the items table keeps its four columns on phones; labeled trend axes | `c056c40` |
| Playbook and Leadership summary | List rules in place of the 01–05 numerals; square bars; the summary's actions and panels on the sheet's column; Gallup's field for Edit wording | `b455fb1` |
| Review queue, Data guide, Administration, Menu | Gallup's field everywhere; quiet labels in place of second kickers; 24 px Edit and Retire targets on Menu | `243ec78` |
| Sign in, data-use notice, Page not found, Not available, Library | The white utility bar on Sign in; the notice as a ruled list; matching page headers; Library's Q-ids in the sans | `c90b2b0` |
| Every screen: final polish | Decorative glyphs, doubled rules and two frames removed; quiet notes as gray panels; 16 px field text on phones; 24 px targets; wrapped chart labels as HTML in a `foreignObject`; tabular figures | `1602497` |

**The wording fix** is recorded in D60: Administration's "1 accounts" footnote reads "1 account". The bell's "1 unread notices" label was kept in the redesign, since it is a control's name; A11Y-12 later made it singular (D60).

## Parity re-records for the open-issues fixes

Each approved change re-recorded only the screens it touches, in its own commit after the code commit (D63). `git log -- tests/parity/baseline` lists them; every commit message lists each changed record.

| Commit | For | Files changed | What changed in the records |
|---|---|---|---|
| `d7f725a` | ENG-19 | 3 axe | The `target-size` entries the redesign had fixed, lowered to 0 (hrbp-menu at both sizes, manager-home-desktop) |
| `3837fc1` | A11Y-03 | 258: aria, inventory and axe of 86 records | The account button's name starts with its initials; `label-content-name-mismatch` gone |
| `14e05db` | A11Y-11, UX-13 | 16: 8 aria, 8 inventory | Tab counts set apart from the tab names; Needs attention counted by Home's rule |
| `17058be` | UX-20 | 2 aria | The utility bar and its Synthetic data label on the data-use notice |
| `81cae77` | A11Y-04, UX-02 | 16: 8 aria, 4 inventory, 4 axe | Wide phone tables as named scroll regions; each row's result kept in view on phones |
| `b1e13b8` | A11Y-05, A11Y-08 | 54: 44 aria, 10 inventory | Real headings, a row header and the current page on Help; phone reading order by screen width |
| `9f0cdb9` | CNT-01 | 6 aria | Playbook's per-row bar and repeated function name dropped |
| `22e2a38` | CNT-03 | 12: 8 aria, 4 inventory | A curly apostrophe on Check-ins; "Go to your home screen" |
| `083ba34` | CNT-04 | 4 aria | The "Frozen" chip; the sheet's Synthetic data tag in print only |
| `a2cdd0b` | CNT-05 | 8 aria | Home's kicker reads "Home", with the scope under the lede |
| `124c149` | CNT-07 | 4 aria | Team results' key numbers on one right edge |
| `f35aec4` | UX-07 | 16: 8 aria, 8 inventory | Ask's conversations as links that name the conversation |

## Screenshots

The screenshots are gitignored and kept on this PC:

- `design-review/before/`: the untouched app (`c2f70f9`), every screen at 1440 and 390 wide, October 31, 2026.
- `design-review/after/`: the redesigned app, November 1, 2026; 16 shots were taken again on November 2 during the open-issues fixes.
- `design-review/gallup-ref/`: the gallup.com, Gallup News and Gallup Access references and their computed styles, October 31, 2026.

The November 1 backup zip (`C:\Users\yusuf\impactloop-backup\artifacts-2026-11-01.zip`, `ROLLBACK.md`) holds all three as they were that day. `npm run design:shoot -- after` takes the after shots again.

## Full check (pending ENG-05)

ENG-05 runs two consecutive full checks (`npm run verify:full`) once the open-issues work is done (D64). Their results go here.

| Check | Run 1 | Run 2 |
|---|---|---|
| End-to-end, Firefox, every test | Pending (ENG-05) | Pending (ENG-05) |
| End-to-end, Chromium, with the 10 live-model Ask tests | Pending (ENG-05) | Pending (ENG-05) |
| Live model: the smoke test and 19 ground-truth questions | Pending (ENG-05) | Pending (ENG-05) |
| Parity | Pending (ENG-05) | Pending (ENG-05) |
| Evaluation suite (FR-25): targets met, and the report | Pending (ENG-05) | Pending (ENG-05) |

## Left for later

Everything the redesign set aside is an item in the open-issues register (`docs/open-issues/open-issues-2026-11-01.md`, the items found in the redesign phase), with its fix in `docs/open-issues/solutions-2026-11-01.md`.
