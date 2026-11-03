# Open issues register

**Status, November 3, 2026:** the 80 items are now implemented, except as [status-2026-11-03.md](status-2026-11-03.md) lists.

November 1, 2026. Repo state: branch `gallup-ui-redesign` at `b576bdd`, with `.impeccable/` untracked.

This file lists everything still open after the two phases of work in this repo:

- the UX audit's implementation (R-01 to R-17, branch `ux-audit-implementation`);
- the Gallup-style, looks-only redesign (branch `gallup-ui-redesign`).

It covers open decisions, known problems, risks and gaps. That includes the review findings the redesign set aside because they would change behavior. Nothing listed here has been changed yet. The proposed fix for each item, the decisions they need and an execution order are in [solutions-2026-11-01.md](solutions-2026-11-01.md).

## How it was built

- **Sources:**
  - the whole session, both phases;
  - the review notes from both phases;
  - `EXECUTION_PLAN.md` (D36 to D60), `DESIGN.md`, `design-review/BASELINE.md` and `design-review/ROLLBACK.md`;
  - the UX audit report in `docs/ux-audit/`;
  - the repo and this PC as they are today.
- **Checks:**
  - Four collectors found 129 raw items. Merged, they became 80. Three more were dropped as settled; they're listed at the end.
  - Each item was checked against the code at `b576bdd`.
  - A second, independent pass then tried to disprove every item. It confirmed 43 items as written and corrected 37, mostly line numbers, record counts and cost figures. None of the 80 was disproved. Its corrections are applied here, and its notes on the proposed fixes appear as "Checker's notes" in the solutions file.
- **References:**
  - `file:line` points at `b576bdd`.
  - `scratchpad/...` is the session's working folder, which holds the review notes and logs. It is temporary: `C:\Users\yusuf\AppData\Local\Temp\claude\C--Users-yusuf-Desktop-Gallup\923a0e59-2746-4360-830b-32d733c0d5fd\scratchpad`.
  - `tasks/...` is the session's saved workflow output, in the same temporary area: `C:\Users\yusuf\AppData\Local\Temp\claude\C--Users-yusuf-Desktop-Gallup\923a0e59-2746-4360-830b-32d733c0d5fd\tasks`.
  - "Session transcript, line N" refers to the session log: `C:\Users\yusuf\.claude\projects\C--Users-yusuf-Desktop-Gallup\923a0e59-2746-4360-830b-32d733c0d5fd.jsonl`.
- **Parity terms:** "re-record" and "re-baseline" mean rewriting files in `tests/parity/baseline`. The current rules forbid that (see ENG-03).

| Field | Meaning |
|---|---|
| Kind | **problem**: wrong today · **gap**: missing · **risk**: could go wrong · **decision**: waiting on a choice |
| Severity | **high**: could lose work, blocks the release, or is a serious accessibility failure · **medium**: a real defect, or a decision that holds back several fixes · **low**: polish, edge cases and housekeeping |
| Status | **open**: nothing done yet · **partly open**: some of it is done |

## At a glance

| Group | High | Medium | Low | Total | Decisions |
|---|---|---|---|---|---|
| Accessibility (A11Y) | 1 | 6 | 5 | 12 | 8 |
| Behavior and flows (UX) | 0 | 10 | 15 | 25 | 17 |
| Content and visual design (CNT) | 0 | 1 | 15 | 16 | 12 |
| Engineering, process and environment (ENG) | 6 | 8 | 13 | 27 | 24 |
| **Total** | **7** | **25** | **48** | **80** | **61** |

**The seven high-severity items:**

- [A11Y-01](#a11y-01): Focus is lost after page changes and when a button hides or disables itself
- [ENG-01](#eng-01): The repo sits in a Google Drive-synced Desktop folder, including .env, the live databases and .git
- [ENG-02](#eng-02): No off-machine backup: no git remote, so all history lives only on this PC
- [ENG-03](#eng-03): The parity baseline can never be re-recorded, which blocks most accessibility and behavior fixes
- [ENG-04](#eng-04): The FR-25 evaluation fails: acceptance scenario 4 missed in 3 of the last 4 runs
- [ENG-05](#eng-05): verify:full hasn't run on the redesigned UI
- [ENG-06](#eng-06): Low free memory stops long test runs and Playwright workers; the dev server is stopped

**What stands out:**

- **One rule blocks most of the remaining work.**
  - The parity baseline may never be re-recorded (ENG-03).
  - That rule holds back 16 items in whole or in part, five accessibility fixes among them.
- **The release isn't verified.**
  - The full check, which makes paid model calls, hasn't run on the redesign (ENG-05).
  - The FR-25 evaluation missed acceptance scenario 4 in 3 of its last 4 runs (ENG-04).
  - Neither branch is merged into `main` (ENG-09).
- **The work lives only on this PC.**
  - There is no remote and no off-machine backup (ENG-02).
  - The repo, `.env` and the databases sit in a Google Drive-synced folder (ENG-01).
  - Free memory is often too low for the browser test suites (ENG-06).
- **Some choices were made without sign-off.**
  - Phase 1 decisions D37 to D53 (UX-09) and the check-in undo policy (UX-08).
  - The rewritten CLAUDE.md rule 4 (ENG-10).
  - Two removed frames (CNT-13) and the design-hook suppressions (ENG-16).
- **Some behavior fixes need no parity change.** Focus handling, page titles, form errors, retracted Ask answers and real-clock dates (A11Y-01, A11Y-02, A11Y-07, UX-01 and UX-04) only wait on approval to go beyond looks-only.

## All items

Severity: **high** items are listed first in each group. "Decision" says whether the item waits on a choice from you; the recommended answer is in the [solutions file](solutions-2026-11-01.md).

| ID | Issue | Kind | Severity | Decision |
|---|---|---|---|---|
| [A11Y-01](#a11y-01) | Focus is lost after page changes and when a button hides or disables itself | problem | high | yes |
| [A11Y-02](#a11y-02) | Every screen has the same page title (WCAG 2.4.2) | gap | medium | yes |
| [A11Y-03](#a11y-03) | Account button's accessible name leaves out its visible initials (axe label-content-name-mismatch, 86 records) | problem | medium | yes |
| [A11Y-04](#a11y-04) | Sideways-scrolling phone tables can't be scrolled from the keyboard (axe scrollable-region-focusable, 4 records) | problem | medium | yes |
| [A11Y-05](#a11y-05) | Titles that look like headings aren't headings; Interventions rows lack a row header; the Help link has no current-page state | gap | medium | yes |
| [A11Y-06](#a11y-06) | Filter results aren't announced to screen readers (WCAG 4.1.3) | gap | medium | — |
| [A11Y-07](#a11y-07) | Form errors aren't tied to their fields and don't take focus | problem | medium | yes |
| [A11Y-08](#a11y-08) | Intervention page on phones: keyboard and screen-reader order differs from what is shown | problem | low | yes |
| [A11Y-09](#a11y-09) | The bottom toast can cover the focused control (WCAG 2.4.11) | gap | low | — |
| [A11Y-10](#a11y-10) | Notices open screens through buttons, not links | gap | low | — |
| [A11Y-11](#a11y-11) | Tab counts run into the tab name for screen readers ('With a verdict53') | problem | low | yes |
| [A11Y-12](#a11y-12) | Bell reads '1 unread notices' with one notice | problem | low | — |
| [UX-01](#ux-01) | Retracted Ask answers still reach the browser and the AI's follow-up context | risk | medium | yes |
| [UX-02](#ux-02) | On phones, the columns that matter sit off-screen in wide tables | decision | medium | yes |
| [UX-03](#ux-03) | No warning before leaving unsaved changes | gap | medium | yes |
| [UX-04](#ux-04) | Some on-screen dates come from the real clock, not the app's synthetic date | problem | medium | yes |
| [UX-05](#ux-05) | The printed leadership summary has never been checked and is only partly tuned for print | risk | medium | yes |
| [UX-06](#ux-06) | Submit buttons stay disabled until unstated rules pass, and some editors ignore Enter | problem | medium | yes |
| [UX-07](#ux-07) | Filters, tabs and scroll position are lost on Back, reload or a shared link (Ask's open conversation survives a reload) | gap | medium | yes |
| [UX-08](#ux-08) | Check-in undo policy: who may undo, and for how long | decision | medium | yes |
| [UX-09](#ux-09) | Phase 1 product decisions D37 to D53 are waiting for sign-off | decision | medium | yes |
| [UX-10](#ux-10) | The F-27 restatement target and the audit's user hypotheses need human testers | gap | medium | yes |
| [UX-11](#ux-11) | Undoing an 'Other' category can take back the wrong change or get stuck | problem | low | yes |
| [UX-12](#ux-12) | Rating and flagging can send twice, and a double flag can notify reviewers twice | problem | low | — |
| [UX-13](#ux-13) | Home's 'Needs attention' list and the Interventions 'Needs attention' tab count by different rules | problem | low | yes |
| [UX-14](#ux-14) | Missing loading, error and empty states the audit listed | gap | low | — |
| [UX-15](#ux-15) | Date and number formatting: timestamps shown as their UTC day, hand-built formats, no translate='no' | problem | low | — |
| [UX-16](#ux-16) | Typing re-renders whole pages, and Playbook blanks its results when the outcome changes | problem | low | — |
| [UX-17](#ux-17) | Many controls give no press feedback on touch screens | gap | low | — |
| [UX-18](#ux-18) | Narrow verdict-bar segments show no count on phones | decision | low | yes |
| [UX-19](#ux-19) | Fields lack name, autocomplete and spellcheck attributes | gap | low | — |
| [UX-20](#ux-20) | The data-use notice drops the utility bar and its Synthetic data badge | gap | low | — |
| [UX-21](#ux-21) | Success-metric counts have known distortions | risk | low | yes |
| [UX-22](#ux-22) | Ask conversation history trade-offs accepted at demo scale | risk | low | yes |
| [UX-23](#ux-23) | Log links: small gaps left by R-12 | gap | low | — |
| [UX-24](#ux-24) | Header layout edge cases accepted in phase 1 were not re-checked after the redesign | risk | low | yes |
| [UX-25](#ux-25) | Edge cases judged unreachable under the one-account setup (D35) | risk | low | yes |
| [CNT-01](#cnt-01) | Playbook shows the same verdict counts three times and names the function three times | decision | medium | yes |
| [CNT-02](#cnt-02) | Search box is 4 px taller than the selects beside it on desktop (a polish regression) | problem | low | — |
| [CNT-03](#cnt-03) | Copy fixes held back by the PRD-wording rule | decision | low | yes |
| [CNT-04](#cnt-04) | Repeated facts and labels on the summary header, intervention pages and chart legend | decision | low | yes |
| [CNT-05](#cnt-05) | Home kicker carries the user's whole scope | decision | low | yes |
| [CNT-06](#cnt-06) | Gallup copyright notice appears twice on the Library Q12 tab and on Team results | decision | low | yes |
| [CNT-07](#cnt-07) | Team results key numbers don't share a right edge | problem | low | yes |
| [CNT-08](#cnt-08) | Three consistency gaps the polish left | problem | low | — |
| [CNT-09](#cnt-09) | Administration team lists break inside team names | problem | low | — |
| [CNT-10](#cnt-10) | Fonts are free stand-ins for Gallup's licensed fonts | decision | low | yes |
| [CNT-11](#cnt-11) | The downloaded leadership summary names the app's fonts but doesn't embed them | gap | low | yes |
| [CNT-12](#cnt-12) | Pixel one-offs remain: side-rail widths differ by page, inline bar heights, missing tabular figures | gap | low | yes |
| [CNT-13](#cnt-13) | Two frames were removed without the team confirmation the reviews asked for | decision | low | yes |
| [CNT-14](#cnt-14) | Skipped declutter pick: the Show/Hide chevron | decision | low | yes |
| [CNT-15](#cnt-15) | Chart titles don't state the finding, and charts have no source note | decision | low | yes |
| [CNT-16](#cnt-16) | Older visual nits on Check-ins and the intervention page on phones | gap | low | — |
| [ENG-01](#eng-01) | The repo sits in a Google Drive-synced Desktop folder, including .env, the live databases and .git | risk | high | yes |
| [ENG-02](#eng-02) | No off-machine backup: no git remote, so all history lives only on this PC | risk | high | yes |
| [ENG-03](#eng-03) | The parity baseline can never be re-recorded, which blocks most accessibility and behavior fixes | decision | high | yes |
| [ENG-04](#eng-04) | The FR-25 evaluation fails: acceptance scenario 4 missed in 3 of the last 4 runs | problem | high | yes |
| [ENG-05](#eng-05) | verify:full hasn't run on the redesigned UI | gap | high | yes |
| [ENG-06](#eng-06) | Low free memory stops long test runs and Playwright workers; the dev server is stopped | problem | high | yes |
| [ENG-07](#eng-07) | npm test (the verify skill) wipes the local dev database | risk | medium | yes |
| [ENG-08](#eng-08) | Every npm test makes paid, nondeterministic model calls with no retries, and real AI spend isn't tracked | risk | medium | yes |
| [ENG-09](#eng-09) | The UX-audit and redesign branches are not merged into main | decision | medium | yes |
| [ENG-10](#eng-10) | `CLAUDE.md` hard rule 4 was rewritten and D17 superseded without explicit owner sign-off | decision | medium | yes |
| [ENG-11](#eng-11) | The local demo database has no approved leadership summary and no test reports | decision | medium | yes |
| [ENG-12](#eng-12) | Release checklist boxes in `EXECUTION_PLAN.md` are still open, and the recorded test counts are stale | gap | medium | yes |
| [ENG-13](#eng-13) | The parity suite isn't part of npm test or verify:full | gap | medium | yes |
| [ENG-14](#eng-14) | Chart label workaround: the Recharts measuring issue is unfixed, and Safari/WebKit and print are unchecked | risk | medium | yes |
| [ENG-15](#eng-15) | Docs drift after the UX audit and the redesign | problem | low | yes |
| [ENG-16](#eng-16) | Design-hook suppressions in `.impeccable/config.json` await a decision, and the file is untracked but not ignored | decision | low | yes |
| [ENG-17](#eng-17) | The demo password is committed in plaintext and appeared in session tool output | decision | low | yes |
| [ENG-18](#eng-18) | Test gaps: a concurrency test that can't fail, a Windows-only key step, and an untested fail-open notice map | gap | low | — |
| [ENG-19](#eng-19) | The axe baseline doesn't ratchet, so fixed target sizes can regress unnoticed | gap | low | yes |
| [ENG-20](#eng-20) | Linting is thin: no ESLint, and lint:content checks only markers | gap | low | yes |
| [ENG-21](#eng-21) | Fonts aren't preloaded, so text visibly swaps on first load | gap | low | — |
| [ENG-22](#eng-22) | One 930 kB JavaScript bundle with no code splitting | risk | low | yes |
| [ENG-23](#eng-23) | This PC runs Node 25.0.0, a short-lived release line past its end of life | risk | low | yes |
| [ENG-24](#eng-24) | The redesign's after results are recorded only in the chat | gap | low | — |
| [ENG-25](#eng-25) | Impeccable wasn't run as the redesign prompt asked, and its full detector never ran | gap | low | yes |
| [ENG-26](#eng-26) | One shared demo account means shared rate limits on demo day | risk | low | yes |
| [ENG-27](#eng-27) | The web-design-guidelines skill downloads its rules from a moving branch | risk | low | yes |

## Accessibility (A11Y)

<a id="a11y-01"></a>

### A11Y-01 · Focus is lost after page changes and when a button hides or disables itself

**Problem** · severity **high** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#a11y-01)

**Area.** All screens (route changes); actions on Leadership summary, Administration, Library, Menu and Review queue

**What's wrong.** On a route change AppShell only calls window.scrollTo(0, 0). Focus stays where it was, and nothing tells a screen-reader user that a new page has loaded. When a control hides or disables itself on click, keyboard focus drops to `<body>`. The panel or confirmation that opens is neither focused nor announced, and Cancel or Save does not return focus to the trigger. Cases: Leadership summary's Edit wording (the toolbar swaps) and Approve for leaders (it disables itself while its confirmation shows); Administration's Add next quarter and Reset data; Library's Edit (hidden once the editor opens); Menu's row Edit (replaced by the edit row); and the risk register's Edit on Review queue. `ReviewQueuePage.tsx:421` (mode switch) and `MenuPage.tsx:437-444` (categorize) already focus the panel and return focus afterwards, so that pattern can be reused. For route changes the reviews suggest focusing the new page's h1 or main.

**Evidence.** `src/components/layout/AppShell.tsx:330-334` (checked at b576bdd: scrollTo only); `src/pages/LeadershipSummaryPage.tsx:270`, :275; `src/pages/AdminPage.tsx:369`, :373; `src/pages/LibraryPage.tsx:214`; `src/pages/MenuPage.tsx:192`; `src/pages/ReviewQueuePage.tsx:603`; `scratchpad/findings/guidelines-2.txt` [2] (rated HIGH), `guidelines-3.txt` [6]

**Why it's still open.** Focus handling is behavior, so it was outside the looks-only redesign. No parity record changes (records are taken after a full load and before any click), so it needs only approval to change behavior, not ENG-03.

**Found in.** redesign-phase: Web Interface Guidelines review ('Focus isn't managed after route changes or when a button hides itself'); review-notes: 'Keyboard focus falls to the page when a button hides or disables itself' (`guidelines-2.txt` [2], code check at b576bdd) and the route-change half of 'Every route has the same page title, and route changes are not announced'

<a id="a11y-02"></a>

### A11Y-02 · Every screen has the same page title (WCAG 2.4.2)

**Gap** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#a11y-02)

**Area.** All screens: document title, browser history, screen-reader route changes

**What's missing.** `index.html` sets `<title>`ImpactLoop`</title>`, and nothing in src sets document.title or renders a `<title>`. Browser tabs, history entries, bookmarks and screen-reader announcements therefore read 'ImpactLoop' on every screen. WCAG 2.4.2 Page Titled is Level A. The reviews suggest a '`<screen>` · ImpactLoop' title on each screen, set either with React 19's `<title>` in each page or with one effect in AppShell keyed on the existing screenForPath(pathname). The redesign's final report lists 'page titles per route' among the skipped behavior items.

**Evidence.** `index.html:9` (checked); a grep of src for document.title and &lt;title finds nothing (checked at b576bdd); `src/components/layout/AppShell.tsx:252` (screenForPath); `scratchpad/findings/guidelines-2.txt` [4], `guidelines-3.txt` [6]; session transcript line 12030

**Why it's still open.** It adds document content and runtime behavior, which is outside the looks-only scope.

**Found in.** redesign-phase: Web Interface Guidelines review ('Every route has the same page title'); review-notes: 'Every route has the same page title, and route changes are not announced' (title half); repo-and-environment: 'Every screen has the same page title'

<a id="a11y-03"></a>

### A11Y-03 · Account button's accessible name leaves out its visible initials (axe label-content-name-mismatch, 86 records)

**Problem** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#a11y-03)

**Area.** App shell: account menu button on every signed-in screen

**What's wrong.** The button shows the initials 'JE', but its aria-label is 'Jordan Ellery, `<role>`'. Voice-control users therefore cannot activate it by saying what they see (WCAG 2.5.3 Label in Name, Level A; axe rates it serious). It fails on all 86 signed-in records: 84 with target .py-1 and 2 with .pl-1 on hrbp-ask-decline. The count was 86 both before and after the redesign. Fix options: (a) mark the initials aria-hidden, drop aria-label and add sr-only text 'Jordan Ellery, HR business partner', which keeps the button's name, but still changes all 86 ARIA snapshots: the baseline line '- button "Jordan Ellery, …": JE' loses its 'JE' text child once the initials are aria-hidden. The inventory's aria-label also goes. (b) put the initials in the name, for example 'Jordan Ellery (JE), HR business partner'. Either way the new name must keep ', ', because tests find the button with /,\\s/ (`tests/e2e/fixtures.ts:61`, `tests/e2e/accounts.spec.ts:133`, `tests/parity/flows.spec.ts:61`). The 86 baseline records (46 HR business partner, 20 manager, 8 reviewer, 6 admin, 6 leader) need an approved, documented re-record.

**Evidence.** `src/components/layout/AppShell.tsx:222` (checked: aria-label={`${user.name}, ${user.roleLabel}`}), :223 (initials); `tests/e2e/accounts.spec.ts:133` (checked: name /,\\s/); `design-review/BASELINE.md:61`; tests/parity/baseline/axe/\*.json; `scratchpad/axe-now.json` (86 nodes, Nov 1 14:01); session transcript lines 11841-11843 (axe compare), 12030 (axe table)

**Why it's still open.** The fix changes the button's accessible name or attributes. The looks-only rules and the frozen parity baseline forbid that without the owner's approval (ENG-03).

**Found in.** redesign-phase: final report, `BASELINE.md` and repo check; review-notes: account-button half of 'Two axe rules still fail on purpose'; repo-and-environment: 'Account button fails axe label-content-name-mismatch (86 records)'

<a id="a11y-04"></a>

### A11Y-04 · Sideways-scrolling phone tables can't be scrolled from the keyboard (axe scrollable-region-focusable, 4 records)

**Problem** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#a11y-04)

**Area.** Administration Accounts table, Menu (admin view) and the Leadership summary results table, at 390 px

**What's wrong.** At phone width these overflow-x-auto wrappers scroll sideways but hold nothing focusable, so a keyboard user cannot reach the hidden columns (WCAG 2.1.1; axe rates it serious). axe flags admin-admin-phone, admin-menu-phone, hrbp-summary-phone and leader-summary-phone. The count was 4 before the redesign and 4 after. The other wide tables (Interventions, Home, Review queue, Data guide, Team results) likely pass only because they contain links or buttons. Suggested fix: give each wrapper tabIndex={0}, role='region', an aria-label that names the table, and the standard focus ring. Desktop tables don't overflow, so an unconditional tabIndex adds a tab stop on desktop too. Applying it only when scrollWidth &gt; clientWidth avoids that but needs a small hook.

**Evidence.** `src/pages/AdminPage.tsx:122-123` (checked: overflow-x-auto, min-w-140); `src/pages/MenuPage.tsx:141-142`; `src/pages/LeadershipSummaryPage.tsx:440-441` (checked: min-w-160); `tests/parity/baseline/axe/admin-admin-phone.json`, `admin-menu-phone.json`, `hrbp-summary-phone.json`, `leader-summary-phone.json`; `design-review/BASELINE.md:63`; `scratchpad/axe-now.json`

**Why it's still open.** A new keyboard stop changes the control inventory and the tab order. That needs approval and a re-record of those records (ENG-03).

**Found in.** redesign-phase: final report, `BASELINE.md` and repo check; review-notes: scroll half of 'Two axe rules still fail on purpose'; repo-and-environment: 'Sideways-scrolling phone tables cannot be reached by keyboard'

<a id="a11y-05"></a>

### A11Y-05 · Titles that look like headings aren't headings; Interventions rows lack a row header; the Help link has no current-page state

**Gap** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#a11y-05)

**Area.** Ask, Home, Intervention detail, Team results, Administration, Review queue, Menu, Interventions table, header Help link

**What's missing.** Several styled section titles are `<p>` or `<span>` elements, so screen-reader heading navigation skips them: Ask's 'Suggested questions' and 'Your conversations'; Home's dashboard title (a span inside `<summary>`); Intervention detail's 'Intervention details', 'Correct this intervention', 'Stop this intervention' and its disclosure titles; Team results' disclosure titles; and Administration's 'Current date'. The review queue list and the Menu options table have no heading or caption. In the Interventions table the Team cell is a `<td>`, not a `<th scope='row'>`. The Help link that opens /library for the HR business partner and the manager shows the current page by color only, with no aria-current. Suggested fix: render the titles as h2 or h3 with the same classes, make the Team cell a row header, and add aria-current='page'.

**Evidence.** `src/pages/AskPage.tsx:330-331`, :372-373; `src/pages/HomePage.tsx:320-321` (checked: span inside summary); `src/pages/InterventionDetailPage.tsx:165` (checked: `<p>`Intervention details), :186-188, :432, :501; `src/pages/TeamResultsPage.tsx:105-106`; `src/pages/AdminPage.tsx:362`; `src/pages/ReviewQueuePage.tsx:106-112`; `src/pages/MenuPage.tsx:139-141`; `src/pages/InterventionsPage.tsx:216`; `src/components/layout/AppShell.tsx:110-118`; `scratchpad/findings/final-home-and-ask.txt` [20], `guidelines-1.txt` [3], `guidelines-2.txt` [11], `final-library-and-entry.txt` [10]

**Why it's still open.** It adds heading, rowheader and aria-current roles to the frozen ARIA snapshot, which needs approval (ENG-03).

**Found in.** redesign-phase: final visual review and Web Interface Guidelines review; review-notes: 'Section titles, a row header and a current-page state are missing from the accessibility tree'

<a id="a11y-06"></a>

### A11Y-06 · Filter results aren't announced to screen readers (WCAG 4.1.3)

**Gap** · severity **medium** · status **open** · [proposed fix](solutions-2026-11-01.md#a11y-06)

**Area.** Interventions list and Teams: filters and team search

**What's missing.** Changing the team search or the Result, Unit, Type or Function filter redraws the table or grid without any announcement. No role='status' count or polite live region says how many items are shown, and the 'No ... match these filters' message isn't a live region either. Screen-reader users find out that nothing matched only after they leave the field. That falls short of WCAG 4.1.3 Status Messages (AA). Suggested fix: an sr-only role='status' line near each list that gives the number shown.

**Evidence.** `src/pages/InterventionsPage.tsx:134-182`; `src/pages/TeamsPage.tsx:25-69`; a grep of src for role="status" finds it only in Toast, states, Log and Ask, not in either page (checked at b576bdd); `scratchpad/findings/guidelines-1.txt` [4], `guidelines-2.txt` [14]

**Why it's still open.** A live region is behavior, outside the looks-only redesign. The region is an empty div at rest, so no parity record changes and ENG-03 isn't needed.

**Found in.** redesign-phase: Web Interface Guidelines review ('Filter results aren't announced'); review-notes: 'Filtering updates lists silently for screen readers'

<a id="a11y-07"></a>

### A11Y-07 · Form errors aren't tied to their fields and don't take focus

**Problem** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#a11y-07)

**Area.** Menu option form, Sign in, Intervention detail Stop form, Leadership summary wording save

**What's wrong.** The Menu Add/Edit option form shows one alert under five fields, with no aria-invalid and no focus move. Sign in marks both fields invalid, but no aria-describedby points to the alert, and focus stays on the button. The Stop form's date error isn't linked to the date input and doesn't take focus. A failed wording save shows its alert above the sheet but leaves focus on Save. Suggested fix: a message under each failing field with aria-invalid and aria-describedby, and focus on the first error, as the Log form already does under D41.

**Evidence.** `src/pages/MenuPage.tsx:30`, :228-241, :275, :322; `src/pages/LoginPage.tsx:49-57` (checked: aria-invalid only), :71-76; `src/pages/InterventionDetailPage.tsx:485`, :505-509; `src/pages/LeadershipSummaryPage.tsx:191-197`, :307; `EXECUTION_PLAN.md:47` (D41); `scratchpad/findings/guidelines-1.txt` [17], `guidelines-2.txt` [8], `guidelines-3.txt` [17]

**Why it's still open.** ARIA attributes and focus behavior were outside the looks-only redesign. No parity record changes as long as the Log form keeps its log-error ids, the only error state the records hold.

**Found in.** redesign-phase: error half of 'Validation: errors not tied to fields, submits disabled in advance, Enter doesn't submit some editors'; review-notes: error half of 'Form errors are not tied to their fields, and rating or flagging can send twice'

<a id="a11y-08"></a>

### A11Y-08 · Intervention page on phones: keyboard and screen-reader order differs from what is shown

**Problem** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#a11y-08)

**Area.** Intervention detail (S06), below lg

**What's wrong.** Below lg the layout uses display: contents and CSS order. Phones show the verdict, then the next step, the chart and the details. Tab and screen readers instead go verdict, chart, Show your work and Change history, and only then reach the next-step card, which holds R-12's 'Log the same intervention for more teams' link. This is the same WCAG 1.3.2 and 2.4.3 mismatch that R-06 fixed on Ask (commit 8b4cb0c). It predates R-12; the R-12 reviewer noted it.

**Evidence.** `src/pages/InterventionDetailPage.tsx:105-134` (checked: order-1, -3 and -6 in the main column and order-2, -4 and -5 in the aside, inside 'contents' wrappers); R-12 workflow tasks/w78u0dqhy.output (review remainingConcerns 3); session transcript line 3135 (the R-12 task notification, whose result is truncated there; the concern text is only in w78u0dqhy.output, as its 4th remaining concern)

**Why it's still open.** Pre-existing and outside R-12. A DOM-order fix changes the ARIA tree that the parity test freezes (ENG-03).

**Found in.** ux-audit-phase: R-12 reviewer

<a id="a11y-09"></a>

### A11Y-09 · The bottom toast can cover the focused control (WCAG 2.4.11)

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#a11y-09)

**Area.** Every screen with toasts, for example the Check-ins Undo

**What's missing.** Toasts sit fixed 24 px from the bottom of the window. The page sets scroll-padding-top but no scroll-padding-bottom, so a control that takes focus near the bottom can end up under a toast. Check-ins' Undo takes focus as its toast appears, and the R-02 spec notes that on phones the toast can cover a row's Undo for up to 5 seconds. The review suggested scroll-padding-bottom: calc(var(--spacing) \* 20) as the optional part of a fix that was otherwise applied.

**Evidence.** `src/components/ui/Toast.tsx:19`; `src/styles/global.css:14-20` (checked: scroll-padding-top only); `src/pages/CheckInsPage.tsx:253-258`; `scratchpad/findings/guidelines-1.txt` [1]; `scratchpad/specs/R-02.md` (Risks)

**Why it's still open.** The optional part of an applied review fix was never done.

**Found in.** review-notes: 'The bottom toast can cover the focused control'; ux-audit-phase: the toast risk inside 'Check-in undo policy' (R-02 spec)

<a id="a11y-10"></a>

### A11Y-10 · Notices open screens through buttons, not links

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#a11y-10)

**Area.** App shell notices panel (bell), every signed-in screen

**What's missing.** Each notice that leads somewhere is a `<button>` whose onClick closes the panel and calls navigate(to). Screen readers announce a button for what is really navigation, and a notice cannot be opened in a new tab or copied, and it doesn't show its URL. Suggested fix: `<Link to={to} onClick={() =>` setOpen(false)}&gt;. The role changes from button to link, and `tests/e2e/review.spec.ts:33` clicks the notice with getByRole('button').

**Evidence.** `src/components/layout/AppShell.tsx:191-200` (checked at b576bdd); `tests/e2e/review.spec.ts:33`; `scratchpad/findings/guidelines-3.txt` [3]

**Why it's still open.** Changing a control's role was outside the looks-only redesign. No parity record contains a notice item, so no record changes and ENG-03 isn't needed; only e2e `review.spec.ts:33` and the flows selector change.

**Found in.** redesign-phase: 'Notices navigate with buttons instead of links'; review-notes: 'Notices open screens through buttons, not links'

<a id="a11y-11"></a>

### A11Y-11 · Tab counts run into the tab name for screen readers ('With a verdict53')

**Problem** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#a11y-11)

**Area.** Tabs primitive, but only the 2 tab lists that pass a count are affected (Interventions 'Result filter' and Review queue)

**What's wrong.** A tab's accessible name reads 'With a verdict53'. The count span is separated from the label only by a margin (ml-1.5), with no space between them. The frozen parity baseline records this exact name, and D58 says a parity difference is reverted, never re-recorded. So the fix (an sr-only space or separator, with no visual change) needs an approved re-baseline. Also left out: tab panels with no focusable content have no tabindex=0. That is a WAI-ARIA practice, not a WCAG failure.

**Evidence.** `src/components/ui/primitives.tsx:257-258` (checked at b576bdd), :160-161; `tests/parity/baseline/aria/hrbp-interventions-desktop.yml:43` (checked: tab "With a verdict53"); `EXECUTION_PLAN.md:64` (D58); R-17 workflow tasks/wm6s20vuj.output (impl openIssues 1; review remainingConcerns 3); session transcript line 3679

**Why it's still open.** It was outside R-17's scope, and the parity rule now holds it as well, so the baseline needs an approved update (ENG-03).

**Found in.** ux-audit-phase: R-17 workflow

<a id="a11y-12"></a>

### A11Y-12 · Bell reads '1 unread notices' with one notice

**Problem** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#a11y-12)

**Area.** App shell notices bell, every signed-in screen

**What's wrong.** The bell's aria-label is built as `${unread} unread notices` for any count. A singular fix was made in the final polish and then reverted: the e2e tests find the bell by /notices/i, and the two tests that run with exactly one unread notice timed out. D60 records the label as kept. A fix has to change the label and the locators together: `tests/e2e/review.spec.ts:21` and `tests/e2e/screens.spec.ts:107`, and for safety also `tests/e2e/interventions.spec.ts:45`, `tests/e2e/accounts.spec.ts:133` (/notices$/i), `tests/parity/flows.spec.ts:47` and `tests/parity/support.ts:36`. Changing them to /notices?/i or /notice/i would work. The parity baseline records only 'Notices', with no unread count, so parity is unaffected.

**Evidence.** `src/components/layout/AppShell.tsx:171` (checked); the locators above (checked: all use /notices/i, `accounts.spec.ts` uses /notices$/i); a grep of tests/parity/baseline for 'unread' finds nothing, and 86 of 90 ARIA records name the bell "Notices" (checked); `EXECUTION_PLAN.md:66` (D60); session transcript lines 11305-11322 (failures and revert), 11472, 12030 ('Left as is')

**Why it's still open.** Kept on purpose (D60): the label is an accessible name the tests depend on, and editing tests was outside the looks-only job.

**Found in.** redesign-phase: 'Bell reads "1 unread notices" with one notice'; review-notes: 'Bell label says 1 unread notices' (D60); repo-and-environment: 'Bell label says 1 unread notices'

## Behavior and flows (UX)

<a id="ux-01"></a>

### UX-01 · Retracted Ask answers still reach the browser and the AI's follow-up context

**Risk** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-01)

**Area.** Ask history and agent context (FR-23, FR-24)

**The risk.** When a reviewer retracts an answer, GET /api/ask/history still sends the full answer, with retracted: true, and the page shows only the retraction notice. The follow-up context loads the latest six turns of a conversation, filters them by scope only (not by retraction) and sends the last three to the model. General replies are not label-checked, so the model can see a withdrawn answer and repeat it. A related gap: while verdicts are paused, a reopened general or trend answer keeps its pre-pause explanation, which may name a label, because withModes clears explanations only for verdict, playbook and summary answers. Both behaviors predate R-13 and were left unchanged. The answer cache already skips retracted rows.

**Evidence.** `server/routes/ask.ts:69-84` (checked: publicAnswer(withModes(a, modes)) plus a retracted flag); `server/agent/agent.ts:80-83` (checked: take 6, filtered by visibleTurn only), :93 (cache skips retracted), :107-112 (last three turns sent); `server/agent/history.ts:89-105` (withModes); R-13 workflow tasks/w81jgdwcq.output (impl openIssues 5; review remainingConcerns 3-4); `scratchpad/specs/R-13.md` (Risks); session transcript line 3238

**Why it's still open.** Pre-existing and outside R-13's spec. A fix changes what Ask sends to the browser and to the model.

**Found in.** ux-audit-phase: R-13 implementer and reviewer notes

<a id="ux-02"></a>

### UX-02 · On phones, the columns that matter sit off-screen in wide tables

**Decision** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-02)

**Area.** Interventions list (HR business partner, manager, improvements view), Leadership summary (HR business partner, leader), Team results items table, Administration Accounts table, at 390 px

**What's undecided.** D59 kept sideways scrolling for phone tables, which leaves four problems. (1) Interventions is min-w-240 (960 px), with Team pinned. 'Current result', the reason to scan the list, is the sixth column, about 600 px of scrolling away. The filtered improvements view never shows its result on screen, and rows are about 150 px tall and mostly blank. (2) The summary's 'What improved, what did not, and what to do next' table is min-w-160 (640 px). Recommendation, the column leaders need, is last and starts off-screen, and the Verdicts cells wrap to four lines. This table is also an A11Y-04 record. (3) Team results' 'Change since Q2 2026 (last quarter)' header wraps to five lines, which sets the header row's height and leaves the change column narrow. (4) The Accounts table's 'Linked to' column is cut off at the card edge. Options for each table: pin the key column on phones, as Menu's Status column is pinned (the D59 pattern, looks-only, not yet tried on the summary); move it earlier (column order); add a phone-only verdict line under the intervention name (duplicate content unless it is hidden from screen readers); stack rows on phones (risks table semantics); or use a shorter header such as 'Change vs Q2 2026' (wording).

**Evidence.** `src/pages/InterventionsPage.tsx:185-186` (min-w-240), :205 (Current result header); `src/pages/LeadershipSummaryPage.tsx:437`, :440-441, :448 (checked: Recommendation is the last column); `src/pages/TeamResultsPage.tsx:185` (checked); `src/pages/AdminPage.tsx:122-124`; `EXECUTION_PLAN.md:65` (D59); `scratchpad/findings/final-interventions.txt` [18], `final-playbook-and-summary.txt` [17], `final-log-checkins-teams.txt` [10], `reviewer-and-admin.txt` [6]

**Why it's still open.** Markup, column-order and wording changes are ruled out by the looks-only rules and D59, so this is a product decision.

**Found in.** redesign-phase: 'Interventions on phones: the verdict column is about 600 px off-screen', 'Leadership summary results table on phones hides the Recommendation column', 'Team results Change since header wraps to five lines on phones'; review-notes: 'On phones, key result columns sit off-screen in wide tables'

<a id="ux-03"></a>

### UX-03 · No warning before leaving unsaved changes

**Gap** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-03)

**Area.** Log intervention; intervention Correct and Stop forms; Leadership summary Edit wording; Library, Menu, Review queue and Administration editors

**What's missing.** The app has no beforeunload handler and no router blocker, so one stray click on the nav throws away a half-filled log form or a reworded leadership summary. The app uses BrowserRouter, so React Router's useBlocker would first need a move to a data router (createBrowserRouter). A beforeunload listener alone also covers every full-page load, role switch and Sign out included (window.location.assign), but those prompts come only after their server call has already run.

**Evidence.** `src/main.tsx:3`, :14 (checked: BrowserRouter); a grep of src for beforeunload and useBlocker finds nothing (checked); `src/pages/LogInterventionPage.tsx:132`, :314; `src/pages/InterventionDetailPage.tsx:390-473` (CorrectForm), :475 (StopForm); `src/pages/LeadershipSummaryPage.tsx:213`, :271, :608; `scratchpad/findings/guidelines-1.txt` [5], `guidelines-2.txt` [5]

**Why it's still open.** It is new navigation behavior, outside the looks-only scope.

**Found in.** redesign-phase: 'No warning before leaving unsaved changes'; review-notes: 'No warning before leaving unsaved edits'

<a id="ux-04"></a>

### UX-04 · Some on-screen dates come from the real clock, not the app's synthetic date

**Problem** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-04)

**Area.** Administration (Last sign-in), intervention Change history, notices bell, Leadership summary approval and draft dates

**What's wrong.** The header shows the synthetic date (October 26, 2026), but several dates come from the real clock, so in any demo after October 26 they read later than 'today'. They are: Administration's 'Last sign-in' (lastLoginAt = new Date()); Change history rows (InterventionChange.changedAt defaults to now()); notice dates in the bell (Notification.createdAt defaults to now()); and an in-app summary approval ('Approved `<date>`', approvedAt = new Date()), along with draft dates (createdAt). The parity records match the sign-in date with a hand-written regex (see ENG-03). Review dates already use the app clock through onAppDate (D52), a pattern that can be reused. The same timestamps are also shown as their UTC day (UX-15).

**Evidence.** `server/routes/auth.ts:28` (checked: lastLoginAt: new Date()); `src/pages/AdminPage.tsx:145` (checked); `db/schema.prisma:256`, :343, :387 (checked: @default(now())); `server/routes/write.ts:214`, :248, :263, :288, :352; `src/pages/InterventionDetailPage.tsx:371`; `src/components/layout/AppShell.tsx:186`; `server/routes/summaries.ts:154`; `src/pages/LeadershipSummaryPage.tsx:106`, :365; `server/routes/review.ts:175` (onAppDate); `docs/ux-audit/ux-audit-2026-10-27.md:937`; `design-review/BASELINE.md:46`; `scratchpad/PROGRESS.md:75`; round-1 design review tasks/w1wcqowzs.output

**Why it's still open.** Left as is in the UX audit, since D23 covered review dates only. A fix changes stored timestamps and behavior.

**Found in.** ux-audit-phase: round-1 review (2 items left as is) plus a re-check of the same pattern; repo-and-environment: 'Some dates use the real clock next to the synthetic date'

<a id="ux-05"></a>

### UX-05 · The printed leadership summary has never been checked and is only partly tuned for print

**Risk** · severity **medium** · status **partly-open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-05)

**Area.** Leadership summary (HR business partner, leader): Print button

**The risk.** FR-12 calls the summary 'One page', and the sheet has a Print button that calls window.print(). Only the verdict-count section has print variants (print:grid-cols-4 print:py-5). The other sections keep 32 px padding, and two-column sections stack below md at printable widths. The print rule body { font-size: 12px } shrinks nothing, since the sheet uses rem-based sizes. No print render has ever been taken, so nobody knows whether the sheet fits on one page. The chart labels drawn in foreignObject are also unchecked in print (ENG-14).

**Evidence.** `src/pages/LeadershipSummaryPage.tsx:378` (checked: the only section with print variants), :391, :393, :436, :463, :520; `src/styles/global.css:98-100` (checked); `docs/PRD.md:129` (FR-12); `scratchpad/findings/playbook-and-summary.txt` [19]; session transcript line 9194 ('the screenshot set has no print render')

**Why it's still open.** Only partly applied, and the print output has never been checked.

**Found in.** review-notes: 'Printed leadership summary is unverified and only partly tuned'; redesign-phase: print part of 'HTML chart labels (foreignObject) are unchecked in Safari/WebKit and in print'

<a id="ux-06"></a>

### UX-06 · Submit buttons stay disabled until unstated rules pass, and some editors ignore Enter

**Problem** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-06)

**Area.** Ask, Intervention detail (Correct), Log (Fill the form), Ask answers (Send flag), Library entry editor, Review queue (correction, Withdraw, risk Save)

**What's wrong.** Each of these buttons stays disabled until a rule it never states passes: Ask (question under 3 characters), Save correction (nothing changed), Fill the form (empty description), Send flag (reason under 3 characters), Save entry (title under 3 or text under 10), the reviewer's correction (under 10), Withdraw entry (reason under 3, so a 2-character reason leaves it dead) and risk Save (no change, or a missing date). The Library editor, the review form, the withdraw form and the risk editor aren't `<form>` elements, so Enter doesn't submit them. Suggested fix: wrap the editors in `<form onSubmit>`, keep submit enabled until the request starts, and state the rule as a hint or a field message.

**Evidence.** `src/pages/AskPage.tsx:269`; `src/pages/InterventionDetailPage.tsx:462`; `src/pages/LogInterventionPage.tsx:337`; `src/components/ui/verdict.tsx:232` (checked: disabled={reason.trim().length &lt; 3}); `src/pages/LibraryPage.tsx:197`; `src/pages/ReviewQueuePage.tsx:276`, :545, :680; `scratchpad/findings/guidelines-1.txt` [9], `guidelines-2.txt` [9], `guidelines-3.txt` [17]

**Why it's still open.** It changes control states, validation and keyboard behavior that the control inventory records.

**Found in.** redesign-phase: disabled-submit and Enter half of 'Validation: errors not tied to fields, submits disabled in advance, Enter doesn't submit some editors'; review-notes: 'Submit buttons stay disabled until unstated rules pass, and some editors ignore Enter'

<a id="ux-07"></a>

### UX-07 · Filters, tabs and scroll position are lost on Back, reload or a shared link (Ask's open conversation survives a reload)

**Gap** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-07)

**Area.** Teams, Playbook, Team results, Library, Data guide, Review queue, Intervention detail chart tab, Ask; scroll position on all screens

**What's missing.** Filter and tab state on these screens lives only in useState, so Back/Forward, a refresh or a shared link loses the reader's place. Playbook comparisons have to be set up again after every drill-down. Every route change scrolls to the top, so Back doesn't return to the earlier position. Ask keeps the open conversation in localStorage and drops ?c= after one use, and its conversation list uses buttons, not links. Interventions, Check-ins, Log, Menu and Ask's ?q= already keep their state in the URL. Suggested fix: move this state into search params with the same defaults.

**Evidence.** `src/pages/TeamsPage.tsx:18-20`; `src/pages/PlaybookPage.tsx:29-30`; `src/pages/TeamResultsPage.tsx:345`, :371; `src/pages/LibraryPage.tsx:27`; `src/pages/DataGuidePage.tsx:43`; `src/pages/ReviewQueuePage.tsx:56`; `src/pages/InterventionDetailPage.tsx:201`, :211; `src/components/layout/AppShell.tsx:332-334`; `src/pages/AskPage.tsx:15-17`, :162-170, :383-389; `scratchpad/findings/guidelines-1.txt` [12], `guidelines-2.txt` [6], `guidelines-3.txt` [20]

**Why it's still open.** It changes URLs, defaults, control roles and navigation behavior.

**Found in.** redesign-phase: 'Filters and tabs aren't kept in the URL'; review-notes: 'Filters, tabs, the open conversation and scroll position are lost on Back, reload or a shared link'

<a id="ux-08"></a>

### UX-08 · Check-in undo policy: who may undo, and for how long

**Decision** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-08)

**Area.** Check-ins (R-02, D38); also the visit-only Undo on 'Other' categorization (R-15)

**What's undecided.** The one-pager asked the team 'Should a recorded check-in be editable (R-02)?', and the agent answered on its own: (1) anyone with the team in scope can undo, not only the person who recorded the answer; (2) only answers recorded in the app on the current synthetic date can be undone; (3) to change an answer, undo it and record it again. In the demo the date stays October 26 until a quarter is added, so the server accepts an undo for that whole time, while the page offers Undo only until the reader leaves it. The same visit-only Undo applies to 'Other' categorization. An undo reassesses the verdict at once. The server's guard matches on the stored answer, so if the same answer is recorded again, a late undo clears the new one (also in UX-25).

**Evidence.** `docs/ux-audit/ux-audit-2026-10-27-one-pager.md:32`; `EXECUTION_PLAN.md:44` (D38); `server/routes/write.ts:333-352` (checked: scope check, same-day check, recordedById set, updateMany guarded on response at :350); `src/pages/CheckInsPage.tsx:23`; `scratchpad/PROGRESS.md:66`; `scratchpad/specs/R-02.md` (Risks 1(d), 3, 4)

**Why it's still open.** The audit put this question to the team and nobody has answered it. The spec ruled a wall-clock time limit out of scope.

**Found in.** ux-audit-phase: one-pager discussion question 2, D38 and R-02 spec risks

<a id="ux-09"></a>

### UX-09 · Phase 1 product decisions D37 to D53 are waiting for sign-off

**Decision** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-09)

**Area.** App-wide

**What's undecided.** The agent was told not to ask questions, so it made these choices itself and recorded them. (1) Phones get the nav as a sideways-scrolling row instead of a menu button (D37). (2) The sign-in page points to `ACCOUNTS.md` and never shows credentials, so someone given only a URL cannot sign in (D44, F-13 residual). (3) The header 'Log intervention' button turns secondary wherever a page has its own primary action (D45). (4) Kept on purpose: 'Restore' and 'Reactivate', 'Correct' on two screens, 'after quarters' and intervention ids (D45). (5) Metric events never store names, ids or free text, and reviewers see counts, never percentages (D47). (6) 'Log the same intervention for more teams' preselects no teams (D48). (7) Ask conversations are never deleted or renamed (D49). (8) Review outcomes show only in roles that may reopen that answer (D52). The check-in undo choice (D38) is covered separately in UX-08.

**Evidence.** `EXECUTION_PLAN.md:43-59` (D37-D53, checked); session transcript line 6564 ('Decisions made on my own'); `scratchpad/decisions-draft.md`

**Why it's still open.** Needs approval. The prompt told the agent to decide alone and report, and nobody has confirmed these choices.

**Found in.** ux-audit-phase: final report and `EXECUTION_PLAN.md` D37-D53

<a id="ux-10"></a>

### UX-10 · The F-27 restatement target and the audit's user hypotheses need human testers

**Gap** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-10)

**Area.** PRD success metrics and user research (R-11, Data guide)

**What's missing.** The PRD Section 10 target is that at least 8 of 10 testers restate a verdict, its confidence and its next step after about 30 seconds. The app cannot measure this, and the Data guide says 'Restating a verdict is still checked with testers.' The target 'at least 8 of 10 first-time users log an intervention in under two minutes' is only approximated: under D35 one account holds every role, so the counts are sign-ins and saves, not people, and first-time logging time on a phone isn't measured. The audit's other hypotheses were never run with users either: phone check-ins, the 'Done as planned' bias, time to build the expand list, and trust in the '−0.49' change. The audit's next step is to run hypothesis 4 with 5 to 10 evaluators on Team C's page. The one-pager's question 'Can you help us reach real users?' is still unanswered, and every eval report lists the same limitation.

**Evidence.** `docs/ux-audit/ux-audit-2026-10-27.md:665-671` (hypotheses 1-5), :898, :906-909 (Blocked); `docs/ux-audit/ux-audit-2026-10-27-one-pager.md:33`; `docs/PRD.md:241-242`, :267; `src/pages/DataGuidePage.tsx:657`, :697; reports/eval-\*.json (limitations); `scratchpad/implementation-log.md` (Blocked); session transcript line 6564

**Why it's still open.** Blocked. It needs 5 to 10 human evaluators, and no code change can close it.

**Found in.** ux-audit-phase: implementation log 'Blocked' section and the audit's hypotheses; repo-and-environment: 'PRD success metrics that need human testers are unmeasured'

<a id="ux-11"></a>

### UX-11 · Undoing an 'Other' category can take back the wrong change or get stuck

**Problem** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-11)

**Area.** Menu categorization (R-15), `server/routes/write.ts`

**What's wrong.** Undo takes back the latest in-app category change, which may not be the one this screen made. The categorize route also accepts the category an entry already has (A to A). If two categorizations happen at nearly the same time (a stale tab, or a second HR business partner), the entry can end up categorized with no way back in the UI: the undo restores the same value, the row disappears, and a further undo gets a 409. After a page reload no Undo is offered, although the API still allows one. The concurrency test for this route cannot catch a regression (ENG-18).

**Evidence.** `server/routes/write.ts:255-266` (checked: any menu type accepted, with no same-value check), :272-290 (undo reads the latest change at :279, checked); R-15 workflow tasks/w84zwgda0.output (review findings 4-6; impl openIssues 1, 4); session transcript line 3449

**Why it's still open.** Not fixed. The spec fixed the request body and the categorize route, so a fix changes the API.

**Found in.** ux-audit-phase: R-15 reviewer

<a id="ux-12"></a>

### UX-12 · Rating and flagging can send twice, and a double flag can notify reviewers twice

**Problem** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#ux-12)

**Area.** Ask answers (thumbs and flag controls); review notices

**What's wrong.** 'Send flag' is disabled only while the reason is under 3 characters, and the thumbs buttons stay enabled while their requests run, so a double tap sends two requests. The server upserts the feedback and the review item, so the data stays single, but each flag request writes an audit entry; ratings write none. The duplicate check also reads the review item and then upserts it outside a transaction, so two flags that arrive together can each notify reviewers. Suggested fix: a busy state that disables the button and shows 'Sending…'.

**Evidence.** `src/components/ui/verdict.tsx:187-205`, :232 (checked: no in-flight state); `server/routes/review.ts:25-38`; R-16 workflow tasks/wcjg1ylc9.output (impl openIssues 2; review finding 5); `scratchpad/PROGRESS.md:34`; `scratchpad/findings/guidelines-3.txt` [17]

**Why it's still open.** Phase 1 recorded it as a known minor limit. In the redesign it was a control-state change, which was outside looks-only.

**Found in.** ux-audit-phase: 'A double-clicked flag can notify reviewers twice' (R-16); redesign-phase: 'Flag and rating requests have no in-flight state'; review-notes: double-send half of 'Form errors are not tied to their fields, and rating or flagging can send twice'

<a id="ux-13"></a>

### UX-13 · Home's 'Needs attention' list and the Interventions 'Needs attention' tab count by different rules

**Problem** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-13)

**Area.** Home and Interventions

**What's wrong.** Home's to-do card includes uncategorized 'Other' entries, and it lists 'completion unknown' only while check-ins are still open. The Interventions tab does the reverse: it leaves out uncategorized entries and always includes completion-unknown ones. The HR business partner sees 13 and 13, but each list has 4 entries the other lacks. The manager role already shows '2 items' on Home against 'Needs attention 1' on the tab, so the same heading already sits beside different numbers. The R-04 spec flagged this as a risk.

**Evidence.** `server/analysis/reports.ts:96-103` (checked: completion-unknown only when checkInsOpen; uncategorized added); `src/pages/InterventionsPage.tsx:21`, :26, :33 (checked: ATTENTION = completion-unknown and not-carried-out, plus overdue); `src/pages/HomePage.tsx:157-174`; `scratchpad/specs/R-04.md` (Risks)

**Why it's still open.** Not addressed. R-04 changed only the wording.

**Found in.** ux-audit-phase: R-04 design spec

<a id="ux-14"></a>

### UX-14 · Missing loading, error and empty states the audit listed

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#ux-14)

**Area.** Notices bell, Log intervention, intervention chart, Administration

**What's missing.** (1) The bell panel shows 'No notices yet…' while its list is still loading or after a failed request, since it has no loading or error state. (2) Log intervention shows no message when no menu option is active. (3) An intervention's chart disappears without any message when there is no chart. (4) The admin accounts table has no empty state (unreachable in any setup, since the list always includes the signed-in administrator). (5) Marking notices read covers only the 30 shown, so older, hidden unread notices stay unread.

**Evidence.** `docs/ux-audit/ux-audit-2026-10-27.md:392-393` (Missing states); `src/components/layout/AppShell.tsx:158`, :177-209 (checked: falls back to the 'No notices yet' text whenever data is missing); `src/pages/LogInterventionPage.tsx:136`; `src/pages/InterventionDetailPage.tsx:111`; `server/routes/read.ts:61-94`, :302-303; `scratchpad/specs/R-16.md` (Risks)

**Why it's still open.** Outside R-01 to R-17. The audit listed these under 'Missing states', not as findings.

**Found in.** ux-audit-phase: audit report 'Missing states' and the R-16 spec

<a id="ux-15"></a>

### UX-15 · Date and number formatting: timestamps shown as their UTC day, hand-built formats, no translate='no'

**Problem** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#ux-15)

**Area.** `shared/dates.ts`, `src/lib/format.ts`, notices bell, Administration (Last sign-in, Load history), chart ticks, wordmark, ids and team names

**What's wrong.** Notice dates format n.createdAt.slice(0, 10), and shortDay slices timestamps the same way for Admin's 'Last sign-in' and Load history. A viewer west of UTC therefore sees an evening event dated the next day. Month names come from a hand-written list, and chart ticks use toFixed. The wordmark is split into 'Impact' and 'Loop' spans, and nothing carries translate='no', so browser auto-translate can split the wordmark and translate ids and team names. The reviews suggest Intl.DateTimeFormat and Intl.NumberFormat pinned to en-US, with business dates kept on timeZone 'UTC' so the downloadable summary stays identical, and translate='no' on the wordmark and ids.

**Evidence.** `src/components/layout/AppShell.tsx:186` (checked: createdAt.slice(0, 10)); `src/lib/format.ts:7-12`, :20 (shortDay); `shared/dates.ts:2`, :15-23; `src/components/charts/charts.tsx:154`, :210; `src/components/layout/Logo.tsx:17-20`; a grep of src for translate= finds nothing (checked); `scratchpad/findings/guidelines-1.txt` [21], [23], `guidelines-2.txt` [25], `guidelines-3.txt` [21], [22]

**Why it's still open.** The formatting code is shared with the server, whose wording must stay identical, so it was outside the looks-only scope.

**Found in.** redesign-phase: 'Hand-built date and number formatting; timestamps shown as their UTC day; no translate="no"'; review-notes: 'Notice and sign-in dates use the UTC day' and 'Hand-built date and number formats; names not protected from page translation'

<a id="ux-16"></a>

### UX-16 · Typing re-renders whole pages, and Playbook blanks its results when the outcome changes

**Problem** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#ux-16)

**Area.** Ask, Interventions team search, Leadership summary wording editor, Playbook

**What's wrong.** Ask keeps the draft question in page state, so each keystroke re-renders every answer and chart. The Interventions team search writes the URL on every keystroke. Each keystroke in a summary wording box re-renders the sheet and its two Recharts charts. Typing can lag on low-end phones. Changing Playbook's Intended outcome remounts PlaybookResults (keyed by outcome), and Loadable shows a one-line loader in place of the previous results. The page collapses and the scroll position can jump, even when the response is fast. Suggested fixes: move the question box into its own component, or memo the answer views and charts; keep the previous Playbook results on screen while refetching.

**Evidence.** `src/pages/AskPage.tsx:68`, :257; `src/pages/InterventionsPage.tsx:89-92`; `src/pages/LeadershipSummaryPage.tsx:213`, :608-611; `src/pages/PlaybookPage.tsx:52-53`, :59-69; `src/components/ui/states.tsx:56-61`; `scratchpad/findings/guidelines-1.txt` [6], `guidelines-2.txt` [15], [22]

**Why it's still open.** It is component and loading-behavior code, outside the looks-only scope.

**Found in.** redesign-phase: 'Typing re-renders whole pages; Playbook flashes a loader on outcome change'; review-notes: 'Typing re-renders whole pages, charts included' and 'Changing the Playbook outcome blanks the results while they reload'

<a id="ux-17"></a>

### UX-17 · Many controls give no press feedback on touch screens

**Gap** · severity **low** · status **partly-open** · [proposed fix](solutions-2026-11-01.md#ux-17)

**Area.** Tabs (8 screens), Log toggles, Ask answer thumbs and flag, row links and disclosures on Home, Check-ins, Team results, Intervention detail and Data guide

**What's missing.** `global.css` makes the tap highlight transparent, and Tailwind applies hover: only on devices that can hover. Controls with no active: class therefore show nothing when tapped: inactive tabs, the team and owner toggles, the thumbs and flag buttons, and rows or summaries that have only hover:bg-surface. In 1602497, active: states went to buttons, the bell, notice rows, the user menu, the toast's Dismiss and three Ask controls. The header 'Log intervention' link, the Demo role 'Switch' button and the main nav links got none.

**Evidence.** `src/styles/global.css:12` (checked); `src/components/ui/primitives.tsx:254` (checked: tabs have hover only); `src/pages/LogInterventionPage.tsx:451`, :498; `src/components/ui/verdict.tsx:210`, :213, :221 (checked: no active: class); `src/pages/HomePage.tsx:182`, :236, :318; `src/pages/CheckInsPage.tsx:182`, :335; `src/pages/TeamResultsPage.tsx:103`, :271; `src/pages/InterventionDetailPage.tsx:185`; `src/pages/DataGuidePage.tsx:76`; `scratchpad/findings/guidelines-3.txt` [5], `guidelines-1.txt` [10]

**Why it's still open.** Only partly done in the polish. It is looks-only, so it is still allowed under the current rules.

**Found in.** review-notes: 'Many controls give no press feedback on touch screens'

<a id="ux-18"></a>

### UX-18 · Narrow verdict-bar segments show no count on phones

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-18)

**Area.** Verdict bar charts on Playbook, Leadership summary and Ask answers, at 390 px

**What's undecided.** The count inside a bar segment is skipped when the segment is under 18 px wide. At phone width, 1-count segments (for example Coaching's Mixed result, or Work-schedule redesign's Decline) show a colored sliver with no number. The screen-reader table and the Playbook row captions do carry the counts. Options: draw the count just past the bar's end when the last segment is too narrow; use an 11 px label with a lower threshold; or give segments a minimum width (minPointSize), which slightly distorts proportions.

**Evidence.** `src/components/charts/charts.tsx:248-252` (checked: `if (!value || w < 18) return null` at :252), :290; scratchpad/look/ `ff-playbook-phone-0.png`, `ff-summary-phone-0.png`; session transcript line 8507 (charts change)

**Why it's still open.** It is a deliberate rule ('too narrow means no label'), and nobody has decided whether phones need different treatment.

**Found in.** redesign-phase: Phase 2 transcript and Firefox captures

<a id="ux-19"></a>

### UX-19 · Fields lack name, autocomplete and spellcheck attributes

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#ux-19)

**Area.** Ask box, Log form, intervention forms, Interventions and Teams search, flag reason, Library, Menu, Review queue, Sign in

**What's missing.** Most text inputs have no name and no autoComplete='off', so browsers and password managers may offer autofill entries for them. The sign-in email field has name and autoComplete='username' but no spellCheck={false}. Placeholder wording is covered in CNT-03.

**Evidence.** `src/pages/AskPage.tsx:253-266`; `src/pages/LogInterventionPage.tsx:327`, :388, :428, :465 (:363 is the type radio, which already has name="type"); `src/pages/InterventionDetailPage.tsx:444`, :451, :507; `src/components/ui/primitives.tsx:291-297` (checked: the SearchField input has no name or autoComplete); `src/components/ui/verdict.tsx:231`; `src/pages/LibraryPage.tsx:189`; `src/pages/MenuPage.tsx:279`; `src/pages/ReviewQueuePage.tsx:274`, :542; `src/pages/LoginPage.tsx:49-57` (checked); `scratchpad/findings/guidelines-1.txt` [20], `guidelines-2.txt` [23], `guidelines-3.txt` [18]

**Why it's still open.** Never done, on the belief that the inventory freezes these attributes. In fact only name (with id, type and ARIA attributes) is recorded there; autocomplete and spellcheck are not, so the recommended autocomplete/spellcheck change is parity-neutral and nothing in the frozen records blocks it.

**Found in.** redesign-phase: attribute half of 'Fields lack name/autocomplete; placeholders don't follow the form copy rules'; review-notes: 'Fields lack name, autocomplete and spellcheck attributes'

<a id="ux-20"></a>

### UX-20 · The data-use notice drops the utility bar and its Synthetic data badge

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#ux-20)

**Area.** Sign-in flow: /welcome

**What's missing.** Sign in and every app screen show the white utility bar. The sign-in bar shows the workspace name and the Synthetic data badge at all widths; app screens show the badge at every width and the workspace name from 768 px. The data-use notice between them renders a bare `<main>` with no bar, so the badge disappears for one step. Suggested fix: render the same bar on WelcomePage.

**Evidence.** `src/pages/WelcomePage.tsx:30`; `src/pages/LoginPage.tsx:34-38`; `scratchpad/findings/final-library-and-entry.txt` [20]

**Why it's still open.** It adds visible structure and text to a frozen screen record.

**Found in.** redesign-phase: 'Data-use notice page has no utility bar'; review-notes: 'Welcome notice drops the utility bar and its Synthetic data badge'

<a id="ux-21"></a>

### UX-21 · Success-metric counts have known distortions

**Risk** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-21)

**Area.** Data guide 'Success metrics from use' (R-11)

**The risk.** (1) Events store no role, so the counts cannot show whether HR business partners specifically use the expand list. (2) Each arrow-key step through the Interventions tabs sends its own interventions_filtered event, which inflates list views. (3) The first-run rows ('x of Card shown') can exceed their base if a 'shown' event was lost. (4) Sessions already open at deployment have no visit key until the next sign-in. (5) Under D35 the counts include the team's own demo and test use, so they show use of this release, not adoption.

**Evidence.** `server/analysis/successMetrics.ts:54`, :84-89; `src/pages/InterventionsPage.tsx:81`; `src/pages/DataGuidePage.tsx:657`, :736-740; `server/routes/metrics.ts` (no role field); R-11 workflow tasks/waggmkojw.output (impl openIssues 3-4; review remainingConcerns 2-3); R-17 workflow tasks/wm6s20vuj.output (remainingConcerns 2)

**Why it's still open.** Kept as the spec set the event fields. These limit how the numbers can be read rather than being bugs.

**Found in.** ux-audit-phase: R-11 and R-17 workflows

<a id="ux-22"></a>

### UX-22 · Ask conversation history trade-offs accepted at demo scale

**Risk** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-22)

**Area.** Ask 'Your conversations' (R-13)

**The risk.** (1) Scope checks read each turn's text, so a non-decline answer to a question that names any out-of-scope team disappears on reload, even in the role that asked it. An example is a manager's 'Team C and Team K' question. Declines still keep the teams their question named. (2) The list reads the newest 300 questions on every Ask load and after each question, and GET routes have no rate limit. (3) A reopened conversation shows only its latest 20 turns. (4) If the earlier conversation had only hidden turns, the toast 'Reopen the earlier one from Your conversations' is not true. (5) With 'Show N more' open, the sticky left column can be taller than a 900 px window.

**Evidence.** `server/agent/history.ts:54-62`; `server/routes/ask.ts:44-48` (checked: take 300), :69 (checked: take 20); `src/pages/AskPage.tsx:184`, :295, :370-399; R-13 workflow tasks/w81jgdwcq.output (impl openIssues 2-4, 6; review remainingConcerns 1-2, 6); `scratchpad/specs/R-13.md` (Risks)

**Why it's still open.** Accepted in the R-13 spec as conservative trade-offs at demo scale.

**Found in.** ux-audit-phase: R-13 workflow and spec

<a id="ux-23"></a>

### UX-23 · Log links: small gaps left by R-12

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#ux-23)

**Area.** Log intervention prefill (R-12)

**What's missing.** (1) A hand-made /log URL with more than 30 ?team= values preselects all of them, and Save then shows the 30-team message. (2) On phones, a /log?type=… link does not scroll the chosen type card into view. (3) An 'Other' short name travels in the URL and the browser history. (4) A manager with two teams sees 'Log the same intervention for more teams' but can log only one more team. (5) The unit test for retired options cannot show that they are excluded, since the form's own filter does that.

**Evidence.** `src/lib/logLink.ts:55`; `src/pages/LogInterventionPage.tsx:136`, :148; `src/pages/InterventionDetailPage.tsx:57` (expand = ... && meta.teams.length &gt; 1), :130; `tests/unit/log-link.test.ts`; R-12 workflow tasks/w78u0dqhy.output (impl openIssues 1-3; review findings 2-3)

**Why it's still open.** Accepted risks in the R-12 spec, or judged too small to change.

**Found in.** ux-audit-phase: R-12 workflow

<a id="ux-24"></a>

### UX-24 · Header layout edge cases accepted in phase 1 were not re-checked after the redesign

**Risk** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-24)

**Area.** App shell header (R-01, R-14)

**The risk.** (1) At about 940 to 1008 px wide, choosing a role under 'Demo role' moves the whole group to a second row of the utility bar (about a 30 px shift), since 'Switch' appears only after a pick and the bar wraps below lg. (2) On 320 px phones, the bell, '+' and avatar wrap onto a second row. (3) The nav row hides its scrollbar, so mouse-only users in narrow desktop windows have to scroll it with Shift+wheel or Tab, though an edge fade hints at hidden items. The redesign changed fonts and spacing, so the 940 to 1008 px range is out of date.

**Evidence.** `src/components/layout/AppShell.tsx:53-90`, :100-121, :277; `scratchpad/PROGRESS.md:32`; R-14 workflow tasks/wwc5d8qcn.output (review finding 3); `scratchpad/specs/R-01.md` (Risks); session transcript line 3805

**Why it's still open.** Accepted. Avoiding the jump would change the approved bar at rest.

**Found in.** ux-audit-phase: R-14 reviewer and R-01 spec

<a id="ux-25"></a>

### UX-25 · Edge cases judged unreachable under the one-account setup (D35)

**Risk** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#ux-25)

**Area.** Notices, check-ins, empty states, reviewer notes

**The risk.** Round 2 left four points as unreachable while one account holds every role. All of them would come back if one-role accounts or invitations return (PRD Section 4). (1) The Home and Interventions empty states show a second primary 'Log intervention' beside the header button. (2) Review notices written before R-13 link to plain /ask and skip the scope check. (3) The check-in undo request doesn't name the answer it undoes, so a duplicated or late undo clears whatever answer is recorded that day when it arrives, whether the same answer or a different one. The request sends only { device }, and the guard compares with the value that same request has just read.. (4) A reviewer's free-text note to the asker isn't checked for team names or numbers. Separately, a notice kind missing from NOTICE_ROLES shows in every role (fail open, as its code comment says), and no test catches a missing kind (ENG-18).

**Evidence.** `src/pages/HomePage.tsx:217`; `src/pages/InterventionsPage.tsx:126`; `server/routes/read.ts:61-94`; `EXECUTION_PLAN.md:58` (D52 'Not handled, as unreachable here'); `server/routes/write.ts:333-352` (checked: guard on the response value); `server/routes/review.ts:103`; `server/services/index.ts:14-27` (checked: 'Unlisted kinds show in every role'); round-2 review tasks/wa7q5t046.output; session transcript line 6573

**Why it's still open.** Not handled. Only item 1 depends on the one-account setup: item 2's check runs only for accounts with several roles, item 3 needs a duplicated undo request, and a review judged item 4 not a leak even with one-role accounts.

**Found in.** ux-audit-phase: round-2 review (4 unreachable points) and R-16 spec

## Content and visual design (CNT)

<a id="cnt-01"></a>

### CNT-01 · Playbook shows the same verdict counts three times and names the function three times

**Decision** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-01)

**Area.** Playbook (HR business partner, manager, reviewer)

**What's undecided.** Each intervention-type row has a full-width stacked bar plus a caption with the same counts. The right-hand 'Verdict counts by type · {fn}' chart then plots those counts again. The selected function is named three times within about 100 px: the active tab, the card label 'In menu order · {fn}' and the chart title. Options: drop the per-row bar and keep its caption, or drop the side chart (each row's caption still gives the numbers as text); and remove '· {fn}' from the visible card label and chart title while keeping it in the chart's screen-reader caption.

**Evidence.** `src/pages/PlaybookPage.tsx:91` (checked: eyebrow `In menu order · ${fn}`), :141-146 (checked: chart title and VerdictBars label), :224-229 (per-row bar and caption); `scratchpad/findings/final-playbook-and-summary.txt` [16], [18]

**Why it's still open.** Removing a chart or rewording labels changes visible content and the ARIA snapshot, and it removes a screen-reader table, so it is a product decision.

**Found in.** redesign-phase: 'Playbook shows the same counts three times and names the function three times'; review-notes: 'Playbook shows the same verdict counts three times' and the Playbook part of 'Repeated wording on the Summary, Playbook, intervention pages, Library and chart legend'

<a id="cnt-02"></a>

### CNT-02 · Search box is 4 px taller than the selects beside it on desktop (a polish regression)

**Problem** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#cnt-02)

**Area.** Interventions and Teams filter rows (desktop); phone forms in Intervention detail, Review queue, Library and the Menu side card

**What's wrong.** The final review asked for 'h-11 sm:h-10' on both shared fields. Commit 1602497 gave that to Select, but SearchField got only h-11, so on desktop it is 44 px tall beside 40 px selects. In the desktop filter rows, the selects' 2 px rules then sit about 4 px above the search field's rule and the tab rule. On phones some inputs stay at 40 px next to 44 px selects in the same form. This was worked out from the classes and has not been checked on screen.

**Evidence.** `src/components/ui/primitives.tsx:272` (Select: h-11 ... sm:h-10) vs :296 (SearchField: h-11 only), both checked at b576bdd; git show 1602497 -- `src/components/ui/primitives.tsx`; `src/pages/InterventionsPage.tsx:147-167`; `src/pages/TeamsPage.tsx:35-40`; `src/pages/InterventionDetailPage.tsx:22`; `src/pages/ReviewQueuePage.tsx:274`, :542, :695; `src/pages/LibraryPage.tsx:189`; `src/pages/MenuPage.tsx:527`; `scratchpad/findings/final-log-checkins-teams.txt` [5]

**Why it's still open.** The review fix was applied to Select only. It is looks-only, so it is still allowed.

**Found in.** review-notes: 'Search box is 4 px taller than the selects beside it on desktop (regression in the polish)'

<a id="cnt-03"></a>

### CNT-03 · Copy fixes held back by the PRD-wording rule

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-03)

**Area.** Ask, Check-ins, Log, Ask answers, Intervention detail, Leadership summary, Library, Administration, Data guide, Not found, Not available, error states, `index.html` meta, form placeholders

**What's undecided.** Straight apostrophes in visible text: 'intervention's', 'quarter's' (two places), 'ImpactLoop's' and '`<name>`'s', plus 'team's' and 'bank's' in the meta description. Three dots in the busy label 'Checking the data...', which is also the button's accessible name. Counts written as words: 'two weeks', 'four after quarters', 'two review questions', 'under two minutes'. Error toasts with no next step: 'The rating could not be saved.' and 'The flag could not be saved.' The passive heading 'This could not be loaded'. The vague labels 'Correct' and 'Switch' (tests find 'Switch' by that exact name). The first-person 'Go to my home screen' (tests and the frozen baseline use that name). Mixed decimals in 'US$x.xx of the US$y limit'. Placeholders that don't end with '…' or show an example, such as 'What looks wrong?'. The redesign allowed only typo and capitalization fixes.

**Evidence.** `src/pages/AskPage.tsx:263`, :277; `src/pages/CheckInsPage.tsx:147`, :186, :200-204, :359; `src/pages/LogInterventionPage.tsx:332`, :393, :435, :617; `src/components/ui/verdict.tsx:159`, :193, :203, :231 (checked: both toasts and the placeholder); `src/components/ui/states.tsx:22`; `src/pages/InterventionDetailPage.tsx:92`; `src/pages/LeadershipSummaryPage.tsx:92`, :150; `src/pages/LibraryPage.tsx:131`; `src/pages/AdminPage.tsx:220`, :413; `src/pages/DataGuidePage.tsx:697`, :704; `index.html:8` (checked); `src/components/layout/AppShell.tsx:86` (`tests/e2e/accounts.spec.ts:15`, :103, :174); `src/pages/NotFoundPage.tsx:14`; `src/components/layout/RoleGate.tsx:18` (no e2e test selects RoleGate's link by name; `review.spec.ts:71` opens /no-such-page, so it selects NotFoundPage's link); `src/pages/InterventionsPage.tsx:148`; `src/pages/TeamsPage.tsx:36`; `src/pages/MenuPage.tsx:279`; `src/pages/ReviewQueuePage.tsx:542`; `scratchpad/findings/guidelines-1.txt` [18], [19], [22], `guidelines-2.txt` [24], `guidelines-3.txt` [23]; session transcript line 10018

**Why it's still open.** Wording changes need PRD sign-off (`CLAUDE.md` rule 5). Visible text and some accessible names are frozen, and some tests select by these names.

**Found in.** redesign-phase: 'Copy typography and wording items left as they are' and the placeholder half of 'Fields lack name/autocomplete; placeholders don't follow the form copy rules'; review-notes: 'Copy fixes held back by the PRD-wording rule'

<a id="cnt-04"></a>

### CNT-04 · Repeated facts and labels on the summary header, intervention pages and chart legend

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-04)

**Area.** Leadership summary header, Intervention detail (IL-1051, IL-1077), Interventions list (IL-1050), before/after chart legend

**What's undecided.** The summary header shows the chip 'Approved · frozen' followed by 'Approved October 26, 2026 by Jordan Ellery'. The sheet's own 'Synthetic data' tag sits about 220 px lower, at the right end of the sheet's kicker row; the utility bar's tag is at the top left and is styled differently (gray border and muted text, against black). IL-1051 says 'not reportable' four times: the verdict title, the explanation, the privacy panel heading and the next-step reason ('The results are not reportable under the privacy minimum.'). IL-1077 gives the earliest verdict date in the explanation and again in bold under 'What is missing'. IL-1050's list row reads 'Completion unknown' under both 'Carried out?' and the result chip. The line chart legend reads 'Similar teams (combined average) (dashed)'. Options: change the chip text to 'Frozen'; show the sheet's tag only in print and the download; trim the repeats. Much of this text comes from the rules engine and the PRD wording.

**Evidence.** `src/pages/LeadershipSummaryPage.tsx:352` (tag), :359-366 (chip and approved line), both checked at b576bdd; `src/components/ui/verdict.tsx:94`, :122; `src/components/ui/primitives.tsx:309` (SuppressedPanel), which IL-1051 reaches at `InterventionDetailPage.tsx:241` since Team K has fewer than 4 members; :246 is the other branch, used for too few baseline quarters (IL-1048); `src/components/charts/charts.tsx:92`, :107; `scratchpad/findings/final-playbook-and-summary.txt` [19], `final-interventions.txt` [19], [20]

**Why it's still open.** These are content changes to visible text and to rules-engine and PRD text (`CLAUDE.md` rules 3 and 5).

**Found in.** redesign-phase: 'Leadership summary header repeats "Approved" and the Synthetic data tag' and 'Intervention pages repeat the same fact; chart legend stacks two parentheticals'; review-notes: summary, intervention and legend parts of 'Repeated wording on the Summary, Playbook, intervention pages, Library and chart legend'

<a id="cnt-05"></a>

### CNT-05 · Home kicker carries the user's whole scope

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-05)

**Area.** Home (HR business partner, manager)

**What's undecided.** The page kicker is `Home · ${user.scope}`, for example 'HOME · ASHFORD CENTER, BELLMONT CENTER, CARROW CENTER AND DUNMORE CENTER · 48 TEAMS'. That is about 650 px of green capitals at 1440 px, and it wraps to two lines at 390 px. Gallup kickers are one to three words. Proposed: make the kicker 'Home' and put the scope on its own quiet line or in the lede.

**Evidence.** `src/pages/HomePage.tsx:53` (checked at b576bdd); `scratchpad/findings/final-home-and-ask.txt` [19]

**Why it's still open.** It changes visible text and the frozen ARIA snapshot, so it needs a content decision.

**Found in.** redesign-phase: 'Home kicker carries the user's whole scope'; review-notes: 'Home kicker carries the whole scope'

<a id="cnt-06"></a>

### CNT-06 · Gallup copyright notice appears twice on the Library Q12 tab and on Team results

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-06)

**Area.** Library Q12 items tab, Team results item averages, footer

**What's undecided.** The footer prints meta.gallupNotice on every signed-in screen. The Library Q12 items footnote prints it again about 280 px above the footer, and Team results' item-averages footnote does the same. FR-14 and FR-20 require Gallup content to stay attributed, so any change must keep one attribution in view. Options: leave the notice out of the footer on screens that carry it in their content, or shorten the in-card line to the source only.

**Evidence.** `src/components/layout/AppShell.tsx:323` (checked); `src/pages/LibraryPage.tsx:93-95` (checked); `src/pages/TeamResultsPage.tsx:242` (checked); `docs/PRD.md:131` (FR-14), :142 (FR-20); `scratchpad/findings/final-library-and-entry.txt` [19]

**Why it's still open.** Removing or rewording attribution text is a content change that touches the PRD attribution rules.

**Found in.** redesign-phase: 'Gallup copyright notice appears twice on Library (Q12 tab) and Team results'; review-notes: Library part of 'Repeated wording on the Summary, Playbook, intervention pages, Library and chart legend'

<a id="cnt-07"></a>

### CNT-07 · Team results key numbers don't share a right edge

**Problem** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-07)

**Area.** Team results (hrbp-team-C, manager-team-G): Engagement and outcomes

**What's wrong.** Each serif value is pushed left by its own 'company …' suffix, so the right edges of 4.60, 0.0%, 6.7% and 100.1 differ by up to 9 px. The proposed fix (inline-block w-24 on the company span) was skipped, since an earlier review warned that a non-inline span could change the frozen ARIA text '4.60company 4.50'. A two-track grid on the dd changes the ARIA text too. Grid items are blockified, and Playwright pads every element whose computed display is not 'inline' with spaces. So the grid turns '4.60company 4.50' into '4.60 company 4.50', as inline-block w-24 does. The real choice is a one-space re-baseline of 4 files or leaving the column ragged. Run test:parity to confirm whichever fix is tried.

**Evidence.** `src/pages/TeamResultsPage.tsx:139-148` (checked: company span at :148); `scratchpad/findings/final-log-checkins-teams.txt` [8], `teams.txt` [4] RISK; session transcript lines 9768 (finding skipped), 10018

**Why it's still open.** Skipped to protect the frozen ARIA text. No layout-only alternative exists: any fix adds one space to that text, so it needs a small re-record.

**Found in.** redesign-phase: 'Team results key numbers don't share a right edge'; review-notes: 'Team results key numbers do not line up'

<a id="cnt-08"></a>

### CNT-08 · Three consistency gaps the polish left

**Problem** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#cnt-08)

**Area.** Home (leader units; Needs attention), Intervention detail, Team results and Ask answers (discussion questions)

**What's wrong.** (1) The leader unit privacy note keeps its 3 px gray left rule (border-l-3), though SuppressedPanel and the other quiet notes became plain gray panels in 1602497. (2) Needs attention still marks uncategorized 'Other' entries with a purple info Tag icon, the second accent the review removed from Menu. (3) DiscussionQuestions numbers its two review questions in green serif (text-brand-strong), while Home's Start here numbers became ink-soft. D57 says sequences keep plain numbers in ink, and the two numbered sequences now differ.

**Evidence.** `src/pages/HomePage.tsx:457` vs `src/components/ui/primitives.tsx:306`; `src/pages/HomePage.tsx:153`; `src/components/ui/verdict.tsx:164` vs `src/pages/HomePage.tsx:126` (all checked at b576bdd); `EXECUTION_PLAN.md:63` (D57), :66 (D60); `scratchpad/findings/home.txt` [11], `final-interventions.txt` [15], `final-log-checkins-teams.txt` [19], `reviewer-and-admin.txt` [14], `final-reviewer-and-admin.txt` [18]

**Why it's still open.** Missed in the polish. It is looks-only, so it is still allowed.

**Found in.** review-notes: 'Three consistency gaps the polish left'

<a id="cnt-09"></a>

### CNT-09 · Administration team lists break inside team names

**Problem** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#cnt-09)

**Area.** Administration (admin-admin)

**What's wrong.** Each unit's team list is one comma-joined string, so lines break inside names ('Team' / 'G', 'Team' / 'FF'). A 'Linked to' cell can also start its second line with '· 48 teams'. Suggested fix: one whitespace-nowrap span per team name, or non-breaking spaces inside 'Team X' and before ' · '.

**Evidence.** `src/pages/AdminPage.tsx:199` (checked: teams.join(', ')), :93 (checked: `${andList(names)} · ${plural(teams, 'team')}`); `scratchpad/findings/final-reviewer-and-admin.txt` [19]

**Why it's still open.** Skipped as a possible ARIA change. The recommended fix keeps the text identical, so no record should change.

**Found in.** redesign-phase: 'Administration team lists break inside team names'; review-notes: 'Administration splits team names across lines'

<a id="cnt-10"></a>

### CNT-10 · Fonts are free stand-ins for Gallup's licensed fonts

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-10)

**Area.** Typography on every screen

**What's undecided.** Gallup sets text in Aktiv Grotesk and headlines in Sherborne, both under Adobe Fonts licences. The app uses Archivo, the closest by measured width (698 px against Gallup's 622 for the same line, still about 12% wider; Inter was 743), and Source Serif 4 at 600 with its optical-size axis. No Gallup font files are used. Options: keep the stand-ins (free, OFL); use the real fonts only if the competition organizers supply them (the prompt allows organizer-supplied files); or license Adobe Fonts for the web (paid).

**Evidence.** `src/styles/theme.css:12-14`; `src/main.tsx:4-8` (checked); `package.json:39-40`; `DESIGN.md:74-84`; `EXECUTION_PLAN.md:61` (D55); session transcript line 12030

**Why it's still open.** The real fonts need a paid licence or files from the organizers. This is the owner's decision.

**Found in.** redesign-phase: final report and D55

<a id="cnt-11"></a>

### CNT-11 · The downloaded leadership summary names the app's fonts but doesn't embed them

**Gap** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-11)

**Area.** Leadership summary download (R-10)

**What's missing.** D46 says the HTML download uses the theme's fonts. In fact the file only names 'Archivo Variable' and 'Source Serif 4 Variable' in font-family, with no @font-face, which follows its 'no script or outside file' rule. On a machine without those fonts it falls back to Segoe UI or Arial and Charter or Cambria, so it will not look like the screen.

**Evidence.** `server/routes/summaries.ts:196` (checked: SUMMARY_FONTS), :211-212 (checked); a grep for @font-face in `server/routes/summaries.ts` returns 0 (checked); `EXECUTION_PLAN.md:52` (D46)

**Why it's still open.** Not raised in phase 1. Embedding the fonts would make the file much larger, and nobody has decided.

**Found in.** ux-audit-phase: re-check of the phase-1 R-10 work; repo-and-environment: 'Leadership summary download names fonts it does not include'

<a id="cnt-12"></a>

### CNT-12 · Pixel one-offs remain: side-rail widths differ by page, inline bar heights, missing tabular figures

**Gap** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-12)

**Area.** Layouts of Ask, Admin, Check-ins, Intervention detail, Library, Log, Menu, Playbook, Review queue, Team results; verdict; primitives; Home

**What's missing.** The final stray-value sweep converted table minimum widths but left the pixel grid tracks, and the final report doesn't mention them. Side rails are 300 px (Ask), 320/400 (Admin, Check-ins, Menu at lg), 360 (Intervention detail, Review queue), 380 (Library, Log, Menu at xl, Team results) and 420 (Playbook). Also left: 200px (verdict), 40/48px (Library) and align-[-3px] (primitives). The ConfidenceMeter bar heights are still an inline style (suggested h-2.5/h-3.5/h-4.5). The right-aligned check-in due dates and Home's 'Started' dates lack the tabular class. `DESIGN.md` says no one-off sizes. Suggested fix: two or three rail tokens in `theme.css` used through grid-cols-[minmax(0,1fr)_var(...)], plus a decision on whether rails should share one width.

**Evidence.** a grep of src for pixel grid-cols tracks finds them at `AskPage.tsx:203`, `AdminPage.tsx:43`, `CheckInsPage.tsx:165`, `InterventionDetailPage.tsx:105`, `LibraryPage.tsx:45`, :68, `LogInterventionPage.tsx:314`, `MenuPage.tsx:69`, `PlaybookPage.tsx:89`, `ReviewQueuePage.tsx:79`, `TeamResultsPage.tsx:74` and `verdict.tsx:260` (checked); `src/components/ui/primitives.tsx:99`; `src/components/ui/verdict.tsx:36` (checked: style={{ height: 6 + i \* 4 }}); `src/pages/InterventionDetailPage.tsx:294-301`; `src/pages/HomePage.tsx:252-254`; `DESIGN.md:164`; session transcript lines 10994 (sweep output), 10999-11006; `scratchpad/findings/final-playbook-and-summary.txt` [10](e), `final-interventions.txt` [10], `guidelines-1.txt` [14]

**Why it's still open.** The token pass did only part of the job, and the rest went unreported. It is low priority and looks-only.

**Found in.** redesign-phase: 'One-off pixel grid tracks remain; side-rail widths differ by page'; review-notes: 'Small code leftovers: pixel one-offs and missing tabular figures'

<a id="cnt-13"></a>

### CNT-13 · Two frames were removed without the team confirmation the reviews asked for

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-13)

**Area.** Intervention detail (all four), Leadership summary (HR business partner)

**What's undecided.** The 'Intervention details' card lost its frame (!border-0), but its code comment still calls it 'The approved side-column card', and the review said to confirm with the team first. The summary sheet's frame was removed for every role, and D60 records that. The review suggested keeping sm:border for HR business partners if the team wants a cue for the document they approve. The transcript shows no confirmation.

**Evidence.** `src/pages/InterventionDetailPage.tsx:157`, :164 (checked: comment and !border-0); `src/pages/LeadershipSummaryPage.tsx:348` (checked: no border on the article); `EXECUTION_PLAN.md:66` (D60); `scratchpad/findings/final-interventions.txt` [17] RISK, `final-playbook-and-summary.txt` [15] RISK; session transcript line 9743 (only mention)

**Why it's still open.** Needs team approval.

**Found in.** review-notes: 'Two frames were removed without the team confirmation the reviews asked for'

<a id="cnt-14"></a>

### CNT-14 · Skipped declutter pick: the Show/Hide chevron

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-14)

**Area.** Check-ins (manager) 'Next check-ins'; Home dashboard toggle

**What's undecided.** The final review chose the chevron beside Show/Hide on 'Next check-ins' as manager-check-ins' one removal. It was not removed, and the commit message of 1602497 doesn't list it. Home's dashboard toggle has the same chevron, so both should be removed or both kept.

**Evidence.** `src/pages/CheckInsPage.tsx:191` (checked); `src/pages/HomePage.tsx:329` (checked); `scratchpad/findings/final-log-checkins-teams.txt` [15]; commit 1602497 message

**Why it's still open.** Skipped in the polish. It is a design decision.

**Found in.** review-notes: 'Skipped declutter pick: the Show/Hide chevron on Check-ins'

<a id="cnt-15"></a>

### CNT-15 · Chart titles don't state the finding, and charts have no source note

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#cnt-15)

**Area.** Charts on every screen that has one

**What's undecided.** The redesign prompt asked for a sentence-case chart title that states the finding and a muted 'Source: …' note under each chart. Chart titles are still descriptive, for example 'Verdict counts by type · Customer service'. No chart has a source line: `DESIGN.md` defines only the caption style, and the string 'Source:' appears nowhere in src. Either change adds or rewrites visible text, which the looks-only rules forbid, and the final report didn't list this as skipped.

**Evidence.** session transcript line 6715 (prompt §5.2); `src/pages/PlaybookPage.tsx:142` (checked); `DESIGN.md:153`; a grep of src for 'Source:' finds nothing (checked)

**Why it's still open.** It conflicts with the no-new-content rule, so it needs the owner's call.

**Found in.** redesign-phase: 'The prompt's chart rules for finding-stating titles and source notes weren't applied'

<a id="cnt-16"></a>

### CNT-16 · Older visual nits on Check-ins and the intervention page on phones

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#cnt-16)

**Area.** Check-ins and Intervention detail on phones

**What's missing.** The round-2 design reviewer listed these as older problems and left them out. In the after-shots taken at HEAD, history dates stay on one line at 390 and 1440. The titles break before the date: '10 recorded, next / due Nov 12, 2026', and on IL-1050 '4 recorded, next due / Oct 26, 2026 · 4 overdue', so no date is split. Only the phone Undo indent is unchecked, and no screenshot shows a recorded row. On phones, the Undo button of a recorded check-in looks indented by about 12 px, because it is a ghost button with side padding. These were not re-checked in a browser for this list.

**Evidence.** round-2 design summary tasks/wa7q5t046.output; `src/pages/CheckInsPage.tsx:292`; `src/pages/InterventionDetailPage.tsx:263`

**Why it's still open.** Outside the fix commits under review, and cosmetic only.

**Found in.** ux-audit-phase: round-2 design review ('Pre-existing visual nits the round-2 design review left out')

## Engineering, process and environment (ENG)

<a id="eng-01"></a>

### ENG-01 · The repo sits in a Google Drive-synced Desktop folder, including .env, the live databases and .git

**Risk** · severity **high** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-01)

**Area.** Environment: secrets and data safety

**The risk.** Google Drive for desktop syncs C:/Users/yusuf/Desktop, so the whole working tree is in scope. That includes .env (present and gitignored; it holds the model key; not opened here), the live SQLite files in db/, node_modules, dist, test output and .git (1,495 loose objects, no pack files). Drive's staging folder C:/Users/yusuf/Desktop/.tmp.driveupload holds 1,309 entries (about 2.26 GB, mostly 1 to 3 MB files, the size of the SQLite test databases), and Drive keeps second hard links to files it is uploading. Syncing constantly rewritten SQLite files and a working .git can leave partial or conflicting copies of the only copy of the repo. It also puts the key in cloud storage, although `CLAUDE.md` rule 1 keeps secrets only in .env. Options: exclude the repo, or at least .env, db/ and .git, from Drive sync, or move the repo out of Desktop; then back up with a private git remote (ENG-02).

**Evidence.** C:/Users/yusuf/Desktop/.tmp.driveupload (1,309 entries, checked); .env present at the repo root (existence checked only); git count-objects -v (count 1495, packs 0); `.impeccable/hook.cache.json` had a link count of 2; session transcript lines 11888-11898 (hard-link list and the note 'the Desktop folder is synced'); `CLAUDE.md:28` (rule 1)

**Why it's still open.** It was noticed in passing during cleanup and never raised as a secrets or backup risk. Moving the repo or excluding folders from Drive changes the user's machine setup.

**Found in.** redesign-phase: 'The repo folder is being uploaded to Google Drive, likely including the gitignored .env'; repo-and-environment: 'The repo sits in a Google Drive-synced Desktop folder'

<a id="eng-02"></a>

### ENG-02 · No off-machine backup: no git remote, so all history lives only on this PC

**Risk** · severity **high** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-02)

**Area.** Git repository

**The risk.** No remote is configured. All history, the branches (main, ux-audit-implementation, gallup-ui-redesign, backup/pre-gallup-ui) and the tags (pre-gallup-ui, pre-ux-audit) exist only on this PC and in Google Drive's synced copy of the folder, which is not a reliable git backup (ENG-01). Ignored artifacts that are hard to recreate are local-only too: design-review/gallup-ref (the measurements behind `DESIGN.md`'s tokens: 22 files, 20 PNG and 2 JSON), design-review/before and after (97 and 90 PNG files), reports/ (10 eval reports) and `db/impactloop.db`. Options: a private remote, or a git bundle stored outside the Drive-synced folder.

**Evidence.** git remote -v is empty (checked); git branch -v and git tag -n1 (checked); `design-review/ROLLBACK.md:5`; .gitignore:26-29, :36, :39-41 (checked); `DESIGN.md:7`; reports/ holds 10 eval reports (checked)

**Why it's still open.** Adding a private remote or a bundle needs the owner's approval.

**Found in.** redesign-phase: 'Branches unmerged, no remote, backups only on this PC' (backup half); repo-and-environment: 'No remote or off-machine backup of the git history'

<a id="eng-03"></a>

### ENG-03 · The parity baseline can never be re-recorded, which blocks most accessibility and behavior fixes

**Decision** · severity **high** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-03)

**Area.** tests/parity baseline; `CLAUDE.md` hard rules 4 and 5; EXECUTION_PLAN D58 and D60

**What's undecided.** Almost every item the reviews set aside changes the frozen ARIA snapshot, the control inventory, the axe baseline or visible wording. Examples are headings, focus handling, links in place of buttons, live regions, accessible names, keyboard stops, field attributes and copy fixes (most A11Y items and many UX and CNT items). D58, `DESIGN.md:182-184` and `SKILL.md:27` say to revert and never update. `support.ts` says only that the records are frozen and that PARITY_UPDATE is 'used once, on the untouched app'. Hard rule 5 requires PRD wording exactly. Two decisions come first: whether intended ARIA, inventory or axe changes may be re-recorded, and how (for example one reviewed baseline update per change, on its own branch); and who signs off wording changes. Pitfalls for a re-record: (1) `PARITY_UPDATE=1` npm run test:parity (PowerShell: `$env:PARITY_UPDATE='1'`; npm run test:parity) rewrites all 90 records. (2) The desktop and phone projects depend on the notice project, so a filtered run may also rewrite the login and welcome records unless dependencies are skipped (Playwright --no-deps). (3) `admin-admin-desktop.yml` and `admin-admin-phone.yml` hold a hand-written regex for the real-clock 'Last sign-in' date, which a blanket re-record turns into a literal date that fails the next day. (4) `prepare-db.ts` reuses `db/parity-golden.db` whenever it exists, with no staleness check, so it must be deleted after seed or data changes (it is absent now). (5) The 8 stored Ask turns in `fixtures/ask-conversations.json` must still match the answer shape.

**Evidence.** `EXECUTION_PLAN.md:64` (D58, checked: 'reverted, never re-recorded'), :66 (D60); `CLAUDE.md:31-32` (rules 4-5); `DESIGN.md:182-184`; `.claude/skills/gallup-design-system/SKILL.md:27`; `tests/parity/support.ts:14-15` (checked: PARITY_UPDATE), :201-218; `tests/parity/playwright.config.ts:21-25`; `tests/parity/prepare-db.ts:29`, :39-57; `tests/parity/baseline/aria/admin-admin-desktop.yml:39-40` (same in `admin-admin-phone.yml`); `design-review/BASELINE.md:46`, :53; `scratchpad/findings/final-home-and-ask.txt` [20] RISK, `guidelines-1.txt` [3] RISK, `guidelines-3.txt` [23]

**Why it's still open.** A policy decision: the current rule forbids re-recording, and many fixes wait on it.

**Found in.** review-notes: 'Parity freeze and the PRD-wording rule block most remaining fixes'; repo-and-environment: 'Frozen parity baseline blocks every behavior or accessibility fix'

<a id="eng-04"></a>

### ENG-04 · The FR-25 evaluation fails: acceptance scenario 4 missed in 3 of the last 4 runs

**Problem** · severity **high** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-04)

**Area.** Ask agent prompt and the FR-25 evaluation suite (npm run eval, part of verify:full)

**What's wrong.** The four newest eval reports (runs started Oct 31 between 07:50 and 08:47) all have passed: false, and each misses one target. The last fully passing run is eval-1793440817597 (started about 06:00). Three of the four missed 'Acceptance scenarios 1 to 6 (Section 10)'. For scenario 4, 'How are Teams K and M doing since their action plans?', the live model asked which action plans were meant instead of returning the result cards: IL-1051 not reportable, and IL-1077 descriptive with an earliest verdict date of 2027-04-01. The second of the four runs (eval-1793448392698, started 08:06) missed the decline target with 'Ask is paused: the AI service is unavailable', while e2e tests were sharing the AI service. The decline set also logs 'clarify' instead of 'decline' for 'Did anything work on Team CC?' (asked as the manager of C and G) and 'How did the 3-person disputes team answer the survey?'; the scorer accepts clarify for declines but lists them as failures. Asked on its own, scenario 4 passed 7 of 7 times, and the code that builds the model's input hasn't changed since the passing run. The prompt's clarify rule ('the question could mean more than one team or intervention in scope ... Do not guess') invites this answer. No agent, prompt or eval commit has landed since f7c74b3. While scenario 4 misses about 3 runs in 5, the plan's 'two consecutive green verify full runs' is unlikely to pass. By the app's own meter (an estimate at the default token prices, not a bill), each eval run costs about US$3, and phase 1's testing came to about US$17.

**Evidence.** `reports/eval-1793447413819.json`, `eval-1793448392698.json`, `eval-1793449651973.json`, `eval-1793450867833.json` (checked: all passed false; failed targets acceptance, decline, acceptance, acceptance) vs `reports/eval-1793440817597.json` (checked: passed true); `scripts/eval.ts:91`, :126-133, :182, :193; `server/agent/prompt.ts:6` (PROMPT_VERSION agent-v5), :27 (clarify rule); `docs/ux-audit/ux-audit-2026-10-27.md:924`, :929-933; git log f7c74b3..HEAD -- server/agent `scripts/eval.ts` is empty (checked); session transcript lines 6043-6086, 6303-6311, 6564

**Why it's still open.** Left for a decision. The fix changes the AI prompt or routing and how Ask behaves, which is outside both the audit and the looks-only work, and it needs paid reruns.

**Found in.** ux-audit-phase: 'Eval acceptance scenario 4 fails against the live model'; repo-and-environment: 'FR-25 evaluation failed its last four runs'

<a id="eng-05"></a>

### ENG-05 · verify:full hasn't run on the redesigned UI

**Gap** · severity **high** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-05)

**Area.** Verification and release readiness

**What's missing.** The last full run (Chromium and Firefox e2e, all 20 live tests and the FR-25 eval) was on the UX-audit code on the morning of Oct 31. The 19 redesign commits (Oct 31 20:15 to Nov 1 13:58) were checked only with the fast npm test (Chromium e2e 65/65, 2 of 20 live tests) and the parity suite (100/100). Not yet run on the new UI: Firefox e2e (its server on port 3100 uses the real model; Firefox got only one manual look at the chart labels), the other 18 ground-truth questions and the eval. The session decided to skip Firefox e2e and meant to say so in the report, but the final report mentions only the Firefox look. `CLAUDE.md` rule 6 asks for the full check before releases, and the Definition of Done box 'Two consecutive green verify full runs after the last fix, plus a clean README install' is unchecked. tests/ has no test.skip, describe.skip, fixme or .only; the only skipped tests are the 18 live tests that the fast check filters out. Run it on a scratch DATABASE_URL (ENG-07) and on its own (ENG-06), once paid model use is approved: about 20 live tests, about 10 Ask questions per browser in e2e, and about US$3 for the eval.

**Evidence.** `scripts/verify.ts:12-15` (checked: the fast check filters live tests with -t "configured model|IL-1042"; e2e:full and eval run only in full); `package.json:35` (checked); `reports/eval-1793450867833.json` (newest eval, Oct 31); first redesign commit 736c7ca at 2026-10-31 20:15 (checked); `test-results/.last-run.json` (Nov 1 13:57, Chromium run); `EXECUTION_PLAN.md:194` (checked: unchecked); `CLAUDE.md:33` (rule 6); session transcript lines 11164, 12030

**Why it's still open.** Paid model use needs the owner's approval, and low memory makes long runs fragile.

**Found in.** redesign-phase: 'verify:full hasn't run since the redesign'; repo-and-environment: 'verify:full has not run on the redesigned UI'

<a id="eng-06"></a>

### ENG-06 · Low free memory stops long test runs and Playwright workers; the dev server is stopped

**Problem** · severity **high** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-06)

**Area.** Environment: test runs and the dev server

**What's wrong.** The PC has 15.5 GB of RAM. A reader's probe during this review measured 2.6 to 2.8 GB free (Chrome about 2.8 GB across 13 processes, VS Code about 1.1 GB, Edge plus WebView about 1.6 GB), and free memory fell to about 0.7 GB during the last runs. Playwright workers could not start (exit code 3221225794, 0xC0000142); in one run 17 of 18 e2e tests stopped within 19 seconds. In the UX audit the system stopped the agent's own server on port 3200 and the R-09 test run. The user's dev server on port 3000 was stopped only in the redesign. Each e2e run does a vite build and starts two production servers (ports 3100 and 3101) plus a browser, and the parity suite does its own build and server on 3300. With workers set to 1 and 180 s test timeouts, green npm test runs took 3.8 to 5.8 minutes, with e2e Chromium at 123 to 207 s. The 10- and 13-minute figures are the session's own estimates, and the one 10.7-minute run had a failing e2e step (526 s). The user's dev server (port 3000, on `db/impactloop.db`) was stopped for low memory and, by system instruction, stays stopped until the user asks; restart it with npm run dev. The user's VS Code Playwright test server was left running.

**Evidence.** memory readings from the reader's probe (2.57 to 2.82 GB free of 15.5 GB); session transcript lines 2673, 2709, 2714, 2736, 11408, 11421, 11423, 11425, 11452, 11463, 11472, 11589, 11880, 12030 ('Your dev server is still stopped'); `playwright.config.ts:9-12`, :21-22 (checked: timeout 180_000, retries 0, workers 1, servers on 3100 and 3101); `scripts/e2e-prep.ts:5-6`; `tests/parity/playwright.config.ts:27-34`

**Why it's still open.** It is environmental and needs the user to free memory or run the checks elsewhere. Restarting the dev server needs the user's go-ahead.

**Found in.** repo-and-environment: 'Low free memory stops long test runs and Playwright workers'; redesign-phase: 'Dev server stopped for low memory and not restarted'

<a id="eng-07"></a>

### ENG-07 · npm test (the verify skill) wipes the local dev database

**Risk** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-07)

**Area.** Tooling: `scripts/verify.ts`, `CLAUDE.md` rule 6, README

**The risk.** The verify script's first step runs 'npm run reset-db' on the DATABASE_URL in .env, which defaults to `db/impactloop.db`. `CLAUDE.md` rule 6 asks for npm test before every commit, so following the rule as written resets the owner's local data: today 8 Ask questions, 1 review item, a draft summary and 32 audit-log rows: 20 role switches, 5 sign-ins, 4 metric events and 3 others. Phase 1 avoided this only by running every check with `DATABASE_URL=file:./db/`&lt;scratch&gt;`.db`, and most specs repeated it, but R-04, R-06, R-13 and R-17 contain no such warning. Nothing in the repo enforces it, and `README.md:30` says 'fast check: reset DB, …' and :24 says reset-db wipes and reseeds the database, but neither names `db/impactloop.db` or warns that local data is lost.

**Evidence.** `scripts/verify.ts:6` (checked: 'Reset database', 'npm run reset-db' is the first step); `scripts/reset-db.ts:10-12`; `server/env.ts:38`; `package.json:26`, :34-35; `CLAUDE.md:33` (rule 6); `README.md:30` (checked); read-only query of `db/impactloop.db` (checked: 8 AgentQuery, 1 ReviewItem, 1 Draft summary, 32 AuditLog); memory note `impactloop-scratch-db-testing.md`; `scratchpad/specs/R-01.md` (Risks; also R-02, R-05, R-08 to R-12); session transcript line 152

**Why it's still open.** Outside the audit. It is a tooling change the owner should approve.

**Found in.** ux-audit-phase: 'npm test (the verify skill) wipes the local dev database'; repo-and-environment: reset-db note in 'Local demo database lacks the example leadership summary and test reports' and README part of 'Docs drift after the redesign'

<a id="eng-08"></a>

### ENG-08 · Every npm test makes paid, nondeterministic model calls with no retries, and real AI spend isn't tracked

**Risk** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-08)

**Area.** Tooling: tests/e2e, `playwright.config.ts`, server/agent; AI budget

**The risk.** The fast check runs 2 live tests plus about 10 Ask questions in Chromium e2e (accounts 1, agent 4, planted 4, review 1) against the real model on port 3100, while README mentions only 'one live question'. Playwright retries are 0, so a single clarifying answer from the model or a sandbox outage fails the pre-commit check that `CLAUDE.md` rule 6 requires before every commit. review.spec toggles the reviewer modes three times, and each toggle bumps dataRevision, but in the Chromium-only fast check no Ask question runs after review.spec (only screens.spec and team-results.spec follow, and neither asks). In verify:full the Firefox questions would miss the cache anyway, since earlier write tests (log-decision, check-ins) also bump dataRevision. So the toggles add no model calls. Its first test also asks the live model unless a stored answer exists. In phase 1, running eval and e2e together produced 'AI service unavailable' and a Firefox 503. The AI spending meter (AiSpend) lives in each database and tests use fresh databases, so real cumulative sandbox spend isn't tracked anywhere; the eval caps only a single run (a fifth of the US$100 default). The UX-audit pass alone used about US$17 by its own estimate. Options: stored answers or a fake model in the fast e2e run, and a decision on how to track real spend.

**Evidence.** `tests/e2e/helpers.ts:6-20`; `tests/e2e/accounts.spec.ts:33`; `tests/e2e/agent.spec.ts:9`, :21, :41, :56; `tests/e2e/planted.spec.ts:7-25`; `tests/e2e/review.spec.ts:6-9`, :38-63; `server/routes/review.ts:138`; `playwright.config.ts:11` (checked: retries 0), :21-22; `README.md:30` (checked); `db/schema.prisma:29` (AiSpend); `server/agent/metered.ts:43`; `server/env.ts:48`; `scripts/eval.ts:30`; R-16 workflow tasks/wcjg1ylc9.output (impl openIssues 0-1); session transcript lines 2736, 6564, 6573

**Why it's still open.** Needs a decision on test design and on tracking real spend.

**Found in.** repo-and-environment: 'Every npm test makes paid, nondeterministic model calls with no retries'; ux-audit-phase: parts 3-5 of 'Test-suite gaps and dependence on the live AI service'

<a id="eng-09"></a>

### ENG-09 · The UX-audit and redesign branches are not merged into main

**Decision** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-09)

**Area.** Git and release

**What's undecided.** main is at 40fad9e. ux-audit-implementation (c2f70f9) is 46 commits ahead of it, and gallup-ui-redesign (b576bdd, checked out) adds 19 more. main has no commits of its own, so a fast-forward is possible. The UX-audit report proposed git switch main and then git merge --no-ff ux-audit-implementation, under the comment '# Merge once approved' ('once the team approves' is the user's prompt wording). backup/pre-gallup-ui and the annotated tag pre-gallup-ui both point at c2f70f9 (duplicates); the lightweight tag pre-ux-audit points at 2e81f04. The working tree is clean apart from .impeccable/ (ENG-16). The whole final polish is one 28-file commit (1602497), so one screen's polish can't be reverted on its own, and git revert HEAD would first undo the docs commit b576bdd. Decisions: merge style and order (the redesign into ux-audit-implementation and then main, or straight into main), ideally after verify:full is green (ENG-05).

**Evidence.** git rev-list --count main..ux-audit-implementation = 46, ux-audit-implementation..gallup-ui-redesign = 19, gallup-ui-redesign..main = 0 (all checked); git branch -v and git tag -n1 (checked); git status --short shows only ?? .impeccable/ (checked); `design-review/ROLLBACK.md:5`, :20-24; git show --stat 1602497 (checked: 28 files); session transcript line 6564 (merge commands)

**Why it's still open.** Needs the owner's approval. The phase rules said never to merge or push.

**Found in.** ux-audit-phase: 'The UX-audit branch is not merged into main'; redesign-phase: merge half of 'Branches unmerged, no remote, backups only on this PC'; repo-and-environment: 'Merge the UX-audit and redesign branches into main'

<a id="eng-10"></a>

### ENG-10 · `CLAUDE.md` hard rule 4 was rewritten and D17 superseded without explicit owner sign-off

**Decision** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-10)

**Area.** Project rules: `CLAUDE.md`, `EXECUTION_PLAN.md`

**What's undecided.** The agent rewrote hard rule 4. It used to read 'keep the approved palette, fonts, components, navigation and page structure; theme tokens only'. It now points at Gallup's design language (`DESIGN.md` and the gallup-design-system skill) and requires test:parity to stay green, while it still opens with 'Declutter, don't redesign'. D54 says the redesign supersedes D17, and for looks the 'keep the approved palette, fonts' part of rule 4, 'at the owner's request'; that request was the pasted redesign prompt. The final report mentions neither change. The stale text that follows from this is listed in ENG-15.

**Evidence.** `CLAUDE.md:31` (current wording, checked) vs git show c2f70f9:`CLAUDE.md` line 31 (old wording, checked); `EXECUTION_PLAN.md:23` (D17), :60 (D54, checked); commit b576bdd; session transcript lines 6953, 12030

**Why it's still open.** Changing a project hard rule is the owner's call.

**Found in.** redesign-phase: '`CLAUDE.md` hard rule 4 was rewritten and D17 superseded; Definition of Done line is now stale'; repo-and-environment: part (d) of 'Docs drift after the redesign'

<a id="eng-11"></a>

### ENG-11 · The local demo database has no approved leadership summary and no test reports

**Decision** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-11)

**Area.** Demo data: `db/impactloop.db` (Leader and Reviewer roles)

**What's undecided.** A read-only look at `db/impactloop.db` shows 1 leadership summary in Draft and none approved, 0 test reports, 8 Ask turns, 1 review item, 32 audit rows, 1 user and 3 migrations. `ACCOUNTS.md` promises a Q3 2026 summary ready for the Leader role to read, and the Reviewer's Data guide shows test reports. R-08 seeds the example summary only in a freshly seeded database (reset-db, first setup or an administrator Reset), and it skips seeding when any summary exists. `db/impactloop.db` was never reset during the audit work, so in the owner's own database the leader still has no summary to read (F-29 still shows). The eval writes its report to DATABASE_URL and swallows errors, so runs on scratch databases never reach this file. There are three routes, and each changes local data: npm run reset-db (wipes everything); an administrator Reset (deletes interventions, check-ins and summaries, then seeds); or approving the existing draft in the app (dated on the real clock, see UX-04).

**Evidence.** read-only (immutable) query of `db/impactloop.db` (checked: LeadershipSummary Draft 1, TestReport 0, AgentQuery 8, ReviewItem 1, User 1, AuditLog 32, migrations 3); `ACCOUNTS.md:3`; `server/services/seed.ts:177-178`; `server/services/quarters.ts:109`, :117; `scripts/eval.ts:239-240`; `EXECUTION_PLAN.md:42` (D36), :50 (D44); `docs/ux-audit/ux-audit-2026-10-27.md:938`; session transcript line 6564 ('To see the seeded example summary you need npm run reset-db')

**Why it's still open.** Every route to the seeded summary changes or wipes local data, so it needs the owner's decision before a demo.

**Found in.** ux-audit-phase: 'The local dev database has no approved leadership summary, so F-29 still shows'; repo-and-environment: 'Local demo database lacks the example leadership summary and test reports'

<a id="eng-12"></a>

### ENG-12 · Release checklist boxes in `EXECUTION_PLAN.md` are still open, and the recorded test counts are stale

**Gap** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-12)

**Area.** Release and handoff (`EXECUTION_PLAN.md` Phases 7-8 and Definition of Done)

**What's missing.** 7.8 (README followed literally from a clean clone) is blocked: npm run setup in a fresh clone was stopped for low memory. 8.3 (every box checked, including a secrets scan with git grep for the key prefix) is open. The Definition of Done box 'Two consecutive green verify full runs after the last fix, plus a clean README install' is also open (see ENG-05). The counts recorded under 7.11 (126 unit, 368 integration, 60 e2e) predate the UX audit and the redesign; today they are 176, 431 and 65.

**Evidence.** `EXECUTION_PLAN.md:136-137` (7.8 and its Blocked note, checked), :140 (7.11, checked), :147 (8.3, checked), :194 (checked)

**Why it's still open.** Blocked by low memory and by paid full runs. The secrets scan needs the key prefix from .env, which this read-only pass did not open.

**Found in.** repo-and-environment: 'Three release boxes in `EXECUTION_PLAN.md` are still unchecked'

<a id="eng-13"></a>

### ENG-13 · The parity suite isn't part of npm test or verify:full

**Gap** · severity **medium** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-13)

**Area.** Tooling: verification

**What's missing.** `CLAUDE.md` rule 4 says visual changes must leave npm run test:parity green, but `scripts/verify.ts` never runs it and the verify skill's step table doesn't mention it, so it runs only when someone remembers to start it. It takes about 3 minutes and builds the app again.

**Evidence.** `scripts/verify.ts:5-15` (checked: no test:parity step); `package.json:32` (test:parity); `CLAUDE.md:31`; `.claude/skills/verify/SKILL.md` (step table); session transcript line 11472 (parity: 100 passed in 2.9 min)

**Why it's still open.** Not wired in. Adding it lengthens the pre-commit check on a low-memory PC.

**Found in.** repo-and-environment: 'Parity suite is not part of npm test or verify:full'

<a id="eng-14"></a>

### ENG-14 · Chart label workaround: the Recharts measuring issue is unfixed, and Safari/WebKit and print are unchecked

**Risk** · severity **medium** · status **partly-open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-14)

**Area.** Charts (Intervention detail, Ask, Playbook, Leadership summary, Team results)

**The risk.** Wrapped chart labels (the 'After quarters' band label and the bar category ticks) are HTML inside SVG foreignObject boxes of fixed size (band width by 32 px; 152 by 36 px) with overflow visible. This works around Recharts' word measuring, which read a stale 16 px style on first render in Chrome. The measuring itself is unchanged: the X axes still thin quarter ticks with Recharts' measured widths, so labels that would fit may be hidden on first render (not checked). The foreignObject output was checked in Chromium and looked at once in Firefox. The e2e config has only chromium and firefox projects, so nothing checks WebKit (Safari, the main phone browser on iPhone), where foreignObject layout has known quirks, or print, which the Leadership summary's Print button uses. A long menu name added by an HR business partner (FR-01) can wrap past 36 px and overlap the next row. Layers rely on Recharts' DefaultZIndexes; any other z-index adds a g element with tabindex -1 that changes the parity inventory, so a Recharts upgrade (caret range ^3.10.1, 3.10.1 installed) can break parity. Suggested checks: a one-off WebKit shot of Playbook, the summary and IL-1042 at 390 and 1440 px, a print-media shot, and pinning Recharts.

**Evidence.** `src/components/charts/charts.tsx:46-59`, :145, :208, :237-246, :286 (checked: foreignObject in use); `DESIGN.md:150-151`; `package.json:54` (checked: recharts ^3.10.1); `playwright.config.ts:17-18` (checked: chromium and firefox only); `EXECUTION_PLAN.md:66` (D60); session transcript lines 10882 (the same span computes 12 px once the page settles), 10902-10919, 11472, 11809-11838 (Firefox look)

**Why it's still open.** Accepted as the redesign's workaround. A proper fix and the Safari and print checks were never done.

**Found in.** redesign-phase: 'HTML chart labels (foreignObject) are unchecked in Safari/WebKit and in print'; repo-and-environment: 'Recharts label workaround: root cause unfixed, Safari untested'

<a id="eng-15"></a>

### ENG-15 · Docs drift after the UX audit and the redesign

**Problem** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-15)

**Area.** `EXECUTION_PLAN.md`, docs/ux-audit, `README.md`, `CLAUDE.md`, `DESIGN.md`, .claude/skills

**What's wrong.** (a) `EXECUTION_PLAN.md:191` still ticks 'Pages decluttered; colors, fonts, and structure unchanged', which D54 and D55 changed: Inter became Archivo, and the colors were re-measured. (b) `docs/ux-audit/ux-audit-2026-10-27.md:936` says italics are faked because the Inter and Source Serif 4 italic files aren't loaded, but the app now uses Archivo and loads both italics. Neither PDF (the full report and the one-pager, both dated Oct 27) was regenerated after f7c74b3 added the implementation log, so both still show nothing implemented. The one-pager .md still says nothing in the app was changed and lists its 'For discussion' questions as open. The report has detail sections only for R-01 to R-10, none for R-11 to R-17. (c) `README.md` says 'Demo accounts' though only one account remains (D35). It lists no test:parity, design:shoot or eval commands, and it calls npm test 'one live question'; it says 'reset DB' but not that this wipes the local demo database named by DATABASE_URL (`db/impactloop.db` by default), nor that e2e sends about 10 more questions. (d) `CLAUDE.md:20` leaves out the committed pm-ux-audit skill. (e) `DESIGN.md`'s token table lacks on-dark, on-dark-muted and brand-night from `theme.css` (brand-night is unused). (f) The verify skill's step table leaves out the content check and parity, and the gallup-design-system skill uses a bash-only DATABASE_URL prefix while README and EXECUTION_PLAN use PowerShell. `ACCOUNTS.md` and `docs/PRD.md` make no font, color or screenshot claims that conflict with `DESIGN.md`.

**Evidence.** `EXECUTION_PLAN.md:60-61`, :191 (checked); `docs/ux-audit/ux-audit-2026-10-27.md:936` (checked); `src/main.tsx:5`, :8 (checked: italics imported); `docs/ux-audit/ux-audit-2026-10-27.pdf` and `ux-audit-2026-10-27-one-pager.pdf` (Oct 27, checked) vs the .md's last commit f7c74b3 (Oct 31, checked); `docs/ux-audit/ux-audit-2026-10-27-one-pager.md:29-33`, :37; `README.md:30`, :36 (checked); `CLAUDE.md:20` (checked) vs .claude/skills/pm-ux-audit (present, checked); `src/styles/theme.css:56-57`, :64; `DESIGN.md:32-52`; `.claude/skills/verify/SKILL.md` (step table); `.claude/skills/gallup-design-system/SKILL.md:23`; round-1 completeness critic tasks/w1wcqowzs.output (R-11 gap)

**Why it's still open.** Phase 1 updated only the .md, and the looks-only redesign didn't reconcile the docs.

**Found in.** ux-audit-phase: 'The audit documents are partly out of date'; redesign-phase: doc-drift parts of '`CLAUDE.md` hard rule 4 was rewritten and D17 superseded; Definition of Done line is now stale'; repo-and-environment: 'Docs drift after the redesign'

<a id="eng-16"></a>

### ENG-16 · Design-hook suppressions in `.impeccable/config.json` await a decision, and the file is untracked but not ignored

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-16)

**Area.** Tooling: impeccable design hook

**What's undecided.** The hook raised 16 border-accent-on-rounded findings. One was real and was fixed: the Demo role select now uses rounded-t-sm. The other 15 hit Gallup's filled field, which has rounded-t-sm with a border-b-2 rule on the square bottom edge. The tool refused a value-level ignore, so the agent added two ignoreValues entries with value '\*' covering 11 files: `primitives.tsx`, `verdict.tsx`, `AppShell.tsx` and the Ask, Intervention detail, Leadership summary, Library, Log, Login, Menu and Review queue pages. That switches the rule off entirely in those files, including for any future real accent stripe on a rounded card. The installed hook guide (impeccable 4.8.0) lets the agent add a one-rule, file-scoped ignore-value itself if it discloses it. Only ignore-file and ignore-rule need the user's approval first, so the agent's 'broader than I'm allowed to set without you' was stricter than the rules. In the session the agent said the file was gitignored, but .gitignore ignores only `.impeccable/hook.cache.json` and `.impeccable/config.local.json`, so `config.json` is untracked and a git add -A would commit it. Options: approve it and commit it as shared config; move the entries to `.impeccable/config.local.json`, which is ignored and stays local; delete them; or remove the trigger, for example by drawing the field's bottom rule with an inset-shadow token or by making fields square.

**Evidence.** `.impeccable/config.json` (checked: two ignoreValues blocks with value "\*", createdAt 2026-11-01T06:01:15Z and 06:10:47Z, 10 files plus `AppShell.tsx`); .gitignore:48-49 (checked); git status --short shows ?? .impeccable/ (checked); session transcript lines 11237 (detector output), 11249 (tool refused a value-level ignore), 11273, 11285 (said gitignored), 12030 ('Needs your decision')

**Why it's still open.** The agent set the suppressions and asked about them, and there is no answer yet.

**Found in.** redesign-phase: 'Design-hook suppressions await approval, and `.impeccable/config.json` is untracked and not gitignored'; review-notes: 'Design-hook suppressions in `.impeccable/config.json` need a decision'; repo-and-environment: '`.impeccable/config.json` is untracked, not ignored, and awaits a decision'

<a id="eng-17"></a>

### ENG-17 · The demo password is committed in plaintext and appeared in session tool output

**Decision** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-17)

**Area.** Demo account (`ACCOUNTS.md`, `server/services/accounts.ts`)

**What's undecided.** `ACCOUNTS.md` and `server/services/accounts.ts` both hold the demo account's password in plaintext (present; not quoted here), and `accounts.ts` also holds the passwords of the seven test-only accounts. That suits a local synthetic demo, but anyone with the repo can sign in to any instance seeded by setup or reset-db (any APP_ENV except production). The phase-1 final report also disclosed that the password showed up three times in tool output (from a bad masking pattern, a typed search filter and a reviewer's diff context), so it is stored in the local session transcript. It was never written to any other repo file. `ACCOUNTS.md` and the seeded account haven't changed since 9b31f77, so the password hasn't been rotated, and rotating it means editing both files.

**Evidence.** `ACCOUNTS.md:3`, :7; `server/services/accounts.ts:22`, :27-33 (presence checked; values not printed); git log -- `ACCOUNTS.md` (latest 9b31f77, 2026-10-31, checked); session transcript line 6564 ('Demo password'); `scratchpad/PROGRESS.md:74`; R-16 workflow tasks/wcjg1ylc9.output (review remainingConcerns 5)

**Why it's still open.** The owner's call: whether a committed demo credential is acceptable if the repo is shared, and whether to rotate it (the report said 'Rotate it if that matters').

**Found in.** ux-audit-phase: 'The demo password appeared in session tool output'; repo-and-environment: 'Demo password is committed in plaintext'

<a id="eng-18"></a>

### ENG-18 · Test gaps: a concurrency test that can't fail, a Windows-only key step, and an untested fail-open notice map

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#eng-18)

**Area.** tests/integration, tests/e2e, `server/services/index.ts`

**What's missing.** (1) The menu concurrency test for the conditional categorize update passes even with the guard removed, so it cannot catch a regression, and the repo has no hooks to force the race. (2) The role-switch e2e step that presses ArrowDown assumes Windows or Linux select behavior and would fail on macOS. (3) A notice kind missing from NOTICE_ROLES shows in every role (fail open), and no test catches a missing kind.

**Evidence.** `tests/integration/menu.test.ts`; `tests/e2e/accounts.spec.ts`; `server/services/index.ts:14-27` (checked: 'Unlisted kinds show in every role'); R-15 workflow tasks/w84zwgda0.output (impl openIssues 1; review finding 5); R-14 workflow tasks/wwc5d8qcn.output (review finding 4)

**Why it's still open.** Not fixed. These are test-only items outside the audit.

**Found in.** ux-audit-phase: parts 1-2 of 'Test-suite gaps and dependence on the live AI service', the test note in 'Undoing an Other category...' and the NOTICE_ROLES note in 'Edge cases judged unreachable under the one-account setup'

<a id="eng-19"></a>

### ENG-19 · The axe baseline doesn't ratchet, so fixed target sizes can regress unnoticed

**Gap** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-19)

**Area.** Testing: parity axe check

**What's missing.** The parity axe check fails only when a screen has more failing elements than its frozen record. The redesign took target-size from 22 elements to 0, but the records still allow 10 on hrbp-menu (desktop and phone) and 2 on manager-home-desktop, so small targets could come back with parity still green. The same will hold for any future fix of the 86 label and 4 scroll-region findings (A11Y-03, A11Y-04).

**Evidence.** `tests/parity/support.ts:198` (newViolations), :217; `tests/parity/baseline/axe/hrbp-menu-desktop.json`, `hrbp-menu-phone.json`, `manager-home-desktop.json`; `scratchpad/axe-now.json` (target-size 0)

**Why it's still open.** Lowering the counts means editing the frozen baseline (ENG-03).

**Found in.** repo-and-environment: 'Axe baseline does not ratchet, so fixed target sizes can regress unnoticed'

<a id="eng-20"></a>

### ENG-20 · Linting is thin: no ESLint, and lint:content checks only markers

**Gap** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-20)

**Area.** Tooling

**What's missing.** The only lint is `scripts/lint-content.ts`. It looks for TODO, FIXME, XXX, TBD and placeholder phrases, in src, server, shared and `index.html`, plus 'mock' in src only; it doesn't scan scripts or tests, and it doesn't match HACK. There is no ESLint, type-aware, React hooks or jsx-a11y rule set. `server/auth.ts` carries eslint-disable comments for a linter that isn't installed, and no git hook enforces `CLAUDE.md` rule 6. No TODO, FIXME, HACK or XXX markers exist in src, server, shared, scripts or tests today.

**Evidence.** `package.json` (checked: no eslint entry; lint:content is the only lint script); `scripts/lint-content.ts:5`, :10; `server/auth.ts:34`, :36; .git/hooks (samples only); `design-review/BASELINE.md` (Lint row)

**Why it's still open.** Never set up. Adding ESLint may surface many findings to triage.

**Found in.** repo-and-environment: 'Linting is thin: no ESLint, and lint:content checks only markers'

<a id="eng-21"></a>

### ENG-21 · Fonts aren't preloaded, so text visibly swaps on first load

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#eng-21)

**Area.** `index.html` and build

**What's missing.** Archivo and Source Serif 4 are declared in the built CSS that `dist/index.html` links in `<head>`, but a browser requests a font only when rendered text needs it, and text renders only after the JS bundle runs, and every first load swaps from Segoe UI, Arial or Charter. `index.html` has no preload. Vite hashes the file names, so a preload needs a ?url import plus an injected `<link rel='preload'>`, or a small transformIndexHtml plugin.

**Evidence.** `index.html:1-15` (checked: no preload); `src/main.tsx:4-8` (checked); dist/assets (hashed woff2 names, checked); `scratchpad/findings/guidelines-3.txt` [19], `guidelines-2.txt` (summary)

**Why it's still open.** It is a build and head change, outside the looks-only scope and the reviewed files.

**Found in.** redesign-phase: 'Fonts aren't preloaded, so text visibly swaps on first load'; review-notes: 'Fonts are not preloaded, so first loads swap fonts visibly'

<a id="eng-22"></a>

### ENG-22 · One 930 kB JavaScript bundle with no code splitting

**Risk** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-22)

**Area.** Front-end performance on phones

**The risk.** The production build emits a single 929,578-byte script with no route-level code splitting, the same single chunk as before the redesign, so the phone-first screens (Home, Ask, Log, Check-ins) load all of it.

**Evidence.** `dist/assets/index-CGcy6knE.js` (929,578 bytes, build of Nov 1 14:03, checked); `design-review/BASELINE.md:9`

**Why it's still open.** Pre-existing and outside the looks-only scope.

**Found in.** repo-and-environment: 'One 930 kB JavaScript bundle'

<a id="eng-23"></a>

### ENG-23 · This PC runs Node 25.0.0, a short-lived release line past its end of life

**Risk** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-23)

**Area.** Environment

**The risk.** This PC has node v25.0.0 and npm 11.6.2. `package.json` allows &gt;=22.12, but every suite has run only on 25.0.0, an odd-numbered line that never becomes LTS and whose support ended in mid-2026. A clean install on an LTS Node (22 or 24) hasn't been tried (task 7.8, ENG-12).

**Evidence.** node -v prints v25.0.0 (checked); `package.json:7-8` (checked: engines &gt;=22.12); `EXECUTION_PLAN.md:136-137`

**Why it's still open.** Changing Node is a machine-level change.

**Found in.** repo-and-environment: 'This PC runs Node 25.0.0, a short-lived release past end of life'

<a id="eng-24"></a>

### ENG-24 · The redesign's after results are recorded only in the chat

**Gap** · severity **low** · status **open** · [proposed fix](solutions-2026-11-01.md#eng-24)

**Area.** design-review docs

**What's missing.** `design-review/BASELINE.md` records the before numbers. The after numbers exist only in the final chat report: axe target-size 22 to 0, the other two rules unchanged at 86 and 4, parity 100/100, unit 176, integration 431 and e2e 65/65. The per-screen change list and the skipped list are only in the chat; the one wording fix ('1 accounts' to '1 account') and the kept '1 unread notices' label are recorded in D60. The before, after and Gallup reference screenshots are gitignored and kept only on this PC (ENG-02).

**Evidence.** `design-review/BASELINE.md:1-63`; session transcript line 12030; .gitignore:39-41 (checked)

**Why it's still open.** The prompt asked for a report in chat, not a file.

**Found in.** redesign-phase: 'The redesign's after results exist only in the chat'

<a id="eng-25"></a>

### ENG-25 · Impeccable wasn't run as the redesign prompt asked, and its full detector never ran

**Gap** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-25)

**Area.** Design QA process

**What's missing.** The prompt asked for Impeccable init (`PRODUCT.md` and `DESIGN.md`), then critique, audit and polish for each screen. The session used its own review agents instead (8 critique agents with 142 findings, then 6 visual and 3 guideline reviewers) and never invoked the Impeccable skill, and there is no `PRODUCT.md`. Impeccable's detector ran only in regex mode, three ways: as an edit hook on 12 files changed with Edit or Write (.tsx and .css), as the Stop hook, and by hand, first on three files and then on all of src (39 .css, .ts and .tsx files), which the tool itself calls 'an undercount, not a clean bill of health'. Its page-level rules (tiny text, low contrast) need impeccable detect against a running app. The final report doesn't mention this.

**Evidence.** no `PRODUCT.md` at the repo root (checked); the session transcript has no Skill call for impeccable, only run-impactloop (checked); session transcript lines 6715 (prompt §1, §6.3), 8560 (gallup-screen-critique) and 9462, relaunched at 9474 (gallup-final-review); line 6803 is a thinking note that Impeccable was already installed, 11237 (detector output)

**Why it's still open.** It was replaced by custom reviews, and a full detect needs a running server while memory is low.

**Found in.** redesign-phase: 'Impeccable wasn't run as the prompt asked; its full detector never ran'

<a id="eng-26"></a>

### ENG-26 · One shared demo account means shared rate limits on demo day

**Risk** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-26)

**Area.** Sign-in and Ask configuration

**The risk.** Everyone uses the one all-roles account (D35). Failed sign-ins are capped at 10 per address and email in 15 minutes (and 50 per address across emails), and Ask at 20 questions a minute per user. Several people asking on one hosted instance therefore share one Ask budget, and repeated typos from one machine block sign-in for 15 minutes or until the server restarts, since the limiter keeps its counts in memory.

**Evidence.** `server/routes/auth.ts:12-18` (checked); `server/routes/ask.ts:20` (checked: 20 a minute keyed by user id); `EXECUTION_PLAN.md:37` (D31), :41 (D35)

**Why it's still open.** The limits were set for security (D31) and have not been reviewed for a multi-person demo.

**Found in.** repo-and-environment: 'One shared demo account means shared rate limits'

<a id="eng-27"></a>

### ENG-27 · The web-design-guidelines skill downloads its rules from a moving branch

**Risk** · severity **low** · status **open** · waits on your decision · [proposed fix](solutions-2026-11-01.md#eng-27)

**Area.** Tooling: .claude/skills

**The risk.** `skills-lock.json` pins the `SKILL.md` hash, but the skill fetches its checklist at run time from raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md. Later reviews may therefore apply different rules from the ones the redesign review used.

**Evidence.** `.claude/skills/web-design-guidelines/SKILL.md:26`; `skills-lock.json`

**Why it's still open.** Vendored as published.

**Found in.** repo-and-environment: 'web-design-guidelines skill downloads its rules from a moving branch'

## Checked and dropped

These came up during collection but are settled or not real:

- **Sideways-scrolling false-start and Menu tables on phones (part of the round-2 'pre-existing visual nits' item)** Settled by D59 (`EXECUTION_PLAN.md:65`): wide phone tables keep sideways scrolling, and Menu's Status column is pinned. The rest of that item stays open as CNT-16.
- **Re-recording parity records for a bell label with a count of 1 (claim in the repo-and-environment bell item)** Not real. A grep of tests/parity/baseline for 'unread' finds nothing, and the 86 signed-in ARIA records name the bell 'Notices', so parity is unaffected. The label itself stays open as A11Y-12, where only the label and the e2e and parity locators need to change.
- **Italic text is faked because the italic font files aren't loaded (audit report 'Left as is')** Fixed in the redesign: `src/main.tsx:5` and :8 import the Archivo and Source Serif 4 italics (D55). Only the stale sentence at `docs/ux-audit/ux-audit-2026-10-27.md:936` remains, and it is tracked in ENG-15.
