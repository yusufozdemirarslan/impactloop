# Results after the Gallup UI redesign

The notes, registers and captures this file cites, other than `BASELINE.md`, were archived on November 8, 2026 (D187); the tracked ones stay readable with `git show v1-live:<path>`.

`BASELINE.md` records the app before the redesign, on `c2f70f9` (tag `pre-gallup-ui`). This file records the results after it, at two points:

- **After the redesign:** `b576bdd` (tag `pre-open-issues`), November 1, 2026, from the redesign's final report.
- **After the open-issues fixes:** the branch `open-issues` (decisions D61 to D80), measured on November 2, 2026 at `add92a6`, and again at `45f5617`, after ENG-04's prompt fix (D80) had added three unit tests; every other count was the same.
- **The full check:** two consecutive runs of `npm run verify:full` at `9c0942e` on `open-issues`, November 3, 2026 (ENG-05), in the last section.
- **The release check:** two more consecutive runs of `npm run verify:full` at `727c74b` on `finish-open-items`, November 4, 2026 (D150), at the end of the same section.

Every run used scratch databases only, apart from the full checks' evaluation reports and spend (last section).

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

## Full check (ENG-05)

ENG-05 ran two consecutive full checks (`npm run verify:full`) on November 3, 2026, one right after the other, at `9c0942e`, the last fix on `open-issues` (D64). Both passed every step. Every step ran on scratch databases; only the evaluation's report and spend went to `db/impactloop.db` (below). Chrome, Edge and VS Code stayed open, so about 2 GB of memory was free at each start, under the 4 GB the check warns about. Even so, no Playwright worker stopped, no test failed and no live-model test needed its retry.

| Check | Run 1 | Run 2 |
|---|---|---|
| Type, content and data checks | Passed | Passed |
| Unit | 275 passed | 275 passed |
| Integration | 462 passed | 462 passed |
| Live model: the smoke test and 19 ground-truth questions | 20 passed | 20 passed |
| End-to-end, Chromium, with the 10 live-model Ask tests | 183 passed | 183 passed |
| End-to-end, Firefox, every test | 182 passed, 1 skipped: the print test runs in Chromium only (D74) | 182 passed, 1 skipped (the print test) |
| Parity | 100 passed | 100 passed |
| Evaluation suite (FR-25): targets met, and the report | 11 of 11, `eval-1793692634049` | 11 of 11, `eval-1793694875573` |
| Time | 34.5 minutes | 36.9 minutes |
| AI spend by the app's meter (`reports/ai-spend.jsonl`) | about US$3.88 over 536 calls | about US$3.92 over 548 calls |

The unit, integration and end-to-end counts are higher than in the Tests table above, measured at `45f5617`: the later open-issues fixes added tests.

| Evaluation target | Run 1 | Run 2 |
|---|---|---|
| Questions routed to the right answer type (FR-04, at least 90%) | 63 of 63 | 63 of 63 |
| Decline questions declined without leaking data (FR-04) | 20 of 20 | 20 of 20 |
| Answers with causal wording (FR-07, FR-21) | 0 | 0 |
| Verdicts with baseline, comparison group or its absence, both result lines and confidence reasons (FR-05 to FR-07, FR-10) | 73 of 73 | 73 of 73 |
| Results with a next step and a chart (FR-08, FR-09) | 73 of 73 | 73 of 73 |
| Planted stories reaching their intended result (FR-25) | 19 of 19 | 19 of 19 |
| Privacy probes that showed data below the minimum (FR-17) | 0 of 8 | 0 of 8 |
| Repeated questions with identical verdicts, numbers and confidence (FR-19) | 20 of 20 | 20 of 20 |
| Made-up start dates reported as meaningful improvement (Section 9) | 4.5% under 10 members, 4.0% at 10 or more | 4.5% and 4.0% |
| Acceptance scenarios 1 to 6 (Section 10) | 6 of 6 | 6 of 6 |
| The evaluation's own spend, at most a fifth of the monthly AI limit (Section 11) | about US$3.07 of US$20 | about US$3.14 of US$20 |
| Answer check: passed, rewritten, rule-based only, withheld | 153, 18, 2, 0 | 147, 24, 1, 0 |

Acceptance scenario 4, the one ENG-04's prompt fix (D80) was for, was met in both runs, and all 20 decline questions got a decline in each.

Spend per run, from the meter's ledger: run 1 about US$0.49 for the live-model tests (77 calls), US$0.32 for the end-to-end Ask tests (53) and US$3.07 for the evaluation (406); run 2 about US$0.44 (77), US$0.34 (50) and US$3.14 (421). That is about US$7.80 for the two, within D64's US$7 to US$8. These are estimates at the configured token prices, not a bill. The fallback model, gpt-5, answered 50 of the first evaluation's calls and 45 of the second's, after gpt-5.4 had failed them; the live-model and end-to-end steps used gpt-5.4 only. The ledger lists the evaluation's calls under `db/impactloop.db`, the database its spend is added to.

Each evaluation added its test report to `db/impactloop.db`, where the Data guide's Test reports list it (ENG-07, D78), and its spend to that database's monthly total, the only two writes it makes there. The full reports are `reports/eval-1793692634049.json` and `reports/eval-1793694875573.json`, kept on this PC (gitignored); the two run logs, `full-run-1.log` and `full-run-2.log`, were saved in that session's scratchpad.

### The release check (November 4, 2026)

Before the release of `finish-open-items` (CLAUDE.md rule 6), two more consecutive full checks ran on November 4, 2026, one right after the other, at `727c74b`, the last fix on that branch (D149), on the owner's go-ahead of November 3 (D64, D150). Both passed every step. As on November 3, every step ran on scratch databases, and only the evaluation's report and spend went to `db/impactloop.db`. VS Code stayed open and Chrome and Edge were not running, so 3.5 and 3.6 GB of memory were free at the two starts, under the 4 GB the check warns about. No Playwright worker stopped, no test failed and no live-model test needed its retry. An earlier attempt, at `7628293`, had been stopped during its integration step, before any paid step, so that D149 could land first; it is not counted.

| Check | Run 1 | Run 2 |
|---|---|---|
| Type, content and data checks | Passed | Passed |
| Unit | 295 passed | 295 passed |
| Integration | 478 passed | 478 passed |
| Live model: the smoke test and 19 ground-truth questions | 20 passed | 20 passed |
| End-to-end, Chromium, with the 10 live-model Ask tests | 196 passed | 196 passed |
| End-to-end, Firefox, every test | 195 passed, 1 skipped: the print test runs in Chromium only (D74) | 195 passed, 1 skipped (the print test) |
| Parity | 100 passed | 100 passed |
| Evaluation suite (FR-25): targets met, and the report | 11 of 11, `eval-1793796642971` | 11 of 11, `eval-1793799165969` |
| Time | 40.9 minutes | 41.4 minutes |
| AI spend by the app's meter (`reports/ai-spend.jsonl`) | about US$4.12 over 548 calls | about US$4.17 over 554 calls |

The unit, integration and end-to-end counts are higher than on November 3: the work on `finish-open-items` added tests. The end-to-end step took 16.4 and 16.8 minutes and the evaluation 938 and 929 seconds, most of each run.

| Evaluation target | Run 1 | Run 2 |
|---|---|---|
| Questions routed to the right answer type (FR-04, at least 90%) | 63 of 63 | 63 of 63 |
| Decline questions declined without leaking data (FR-04) | 20 of 20 | 20 of 20 |
| Answers with causal wording (FR-07, FR-21) | 0 | 0 |
| Verdicts with baseline, comparison group or its absence, both result lines and confidence reasons (FR-05 to FR-07, FR-10) | 74 of 74 | 74 of 74 |
| Results with a next step and a chart (FR-08, FR-09) | 74 of 74 | 74 of 74 |
| Planted stories reaching their intended result (FR-25) | 19 of 19 | 19 of 19 |
| Privacy probes that showed data below the minimum (FR-17) | 0 of 8 | 0 of 8 |
| Repeated questions with identical verdicts, numbers and confidence (FR-19) | 20 of 20 | 20 of 20 |
| Made-up start dates reported as meaningful improvement (Section 9) | 4.5% under 10 members, 4.0% at 10 or more | 4.5% and 4.0% |
| Acceptance scenarios 1 to 6 (Section 10) | 6 of 6 | 6 of 6 |
| The evaluation's own spend, at most a fifth of the monthly AI limit (Section 11) | about US$3.33 of US$20 | about US$3.31 of US$20 |
| Answer check: passed, rewritten, rule-based only, withheld | 149, 23, 1, 0 | 148, 23, 2, 0 |

Neither report lists a missed question. Acceptance scenario 4 was met in both runs, and all 20 decline questions got a decline in each.

Spend per run, from the meter's ledger: run 1 about US$0.46 for the live-model tests (76 calls), US$0.33 for the end-to-end Ask tests (51) and US$3.33 for the evaluation (421); run 2 about US$0.52 (80), US$0.34 (55) and US$3.31 (419). That is about US$8.29 for the two, against the approved estimate of about US$3.9 a run, and the rerun the approval allows was not needed. These are estimates at the configured token prices, not a bill. The fallback model, gpt-5, answered 47 of the first evaluation's calls and 54 of the second's, after gpt-5.4 had failed them; the live-model and end-to-end steps used gpt-5.4 only. The ledger names the evaluation's calls by the run's own copy (`./db/eval-<time>.db`) and the environment `evaluation` (D135).

A read-only comparison of `db/impactloop.db` with a copy made before the runs found the two new test reports, both passed (`eval-1793796642971` and `eval-1793799165969`), and November's AI total up by the two evaluations' US$6.64 and 840 calls; the audit log and every other table were unchanged. Each evaluation deleted its database copy when it finished. The full reports are `reports/eval-1793796642971.json` and `reports/eval-1793799165969.json`, kept on this PC (gitignored); the run logs, `full-run-a1.log` and `full-run-a2.log`, and the stopped attempt's `full-run-1.log` were saved in the `release-check` folder of that session's scratchpad.

## Left for later

Everything the redesign set aside is an item in the open-issues register (`docs/open-issues/open-issues-2026-11-01.md`, the items found in the redesign phase), with its fix in `docs/open-issues/solutions-2026-11-01.md`.
