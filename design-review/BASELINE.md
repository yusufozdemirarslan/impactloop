# Baseline before the Gallup UI redesign

The untouched app is commit `c2f70f9` (tag `pre-gallup-ui`). Every result below was measured on that code on October 31, 2026, using scratch databases only.

## Build and checks

| Check | Command | Result |
|---|---|---|
| Production build | `npm run build` (`tsc -b && vite build`) | Pass. CSS 47.5 kB, JS 932 kB (one chunk, as before) |
| Lint | `npm run lint:content` (the repo has no ESLint) | Pass |
| Type check | `npm run typecheck` | Pass |
| Full fast check | `npm test` on `db/verify-scratch.db` | Pass |

`npm test` covered these:

- **Unit:** 176 passed.
- **Integration:** 431 passed.
- **Live model:** smoke test and one question passed. The other 18 live tests run only in `verify:full`.
- **End-to-end, Chromium:** 65 passed.

## Parity suite (`npm run test:parity`)

The suite lives in `tests/parity/` and runs on its own scratch database. That database is a fresh seed plus 8 stored Ask answers, so Ask is checked with no model call. The suite has 100 tests:

- **90 screen records:** 45 screen states at 1440×900 and at 390×844. Each record has three parts:
  - a whole-page ARIA snapshot, matched `deep-equal`;
  - an inventory of every rendered interactive element: role, accessible name, order, identifying attributes, value and options;
  - its axe results for WCAG 2.0, 2.1 and 2.2 A and AA.
- **10 flows:**
  - every main-menu item of every role;
  - Demo role and Switch, and Help;
  - notices, Escape and Sign out;
  - Ask: reopening a stored conversation, a new conversation, and asking with a replayed answer;
  - the Interventions filters;
  - Team results to a verdict, and the chart tooltip;
  - check-in record and Undo;
  - Log, both its problems and a save;
  - the Menu category confirmation and Undo;
  - the summary download;
  - the Data guide tabs, by mouse and by arrow keys;
  - the phone navigation.

Results on the untouched app:

- **Records:** all 90 matched on a second run, so they are stable.
- **One edit before freezing:** Administration's "Last sign-in" shows the real date, so that date alone is matched by a pattern. A re-record writes the day's date literally, and the suite then fails (`tests/parity/records.ts`) until the pattern is restored by hand, as in the committed `admin-admin-desktop.yml` and `admin-admin-phone.yml`.
- **Flows:** all pass.
- **Mutation checks:**
  - Renaming one nav item failed both the ARIA snapshot and the inventory.
  - Renaming "Sign out" failed the screen.
  - A looks-only change to the eyebrow style passed.

The records were frozen for the redesign: a difference means a change in what a screen contains or how it is used, and a looks-only change that makes one is reverted. Records are never updated to make a test pass. Since D63 (November 1, 2026), a behavior, ARIA or copy change the owner approved (D62) re-records the records of only the screens it touches, with `npm run parity:rerecord -- <screen keys>`, in its own commit after the code commit, so `git log -- tests/parity/baseline` lists every re-record with the change it belongs to. Axe counts may only go down.

## Accessibility baseline (axe)

86 of the 90 records have at least one violation, all under three rules:

| Rule | Where | Elements | Fixable looks-only? |
|---|---|---|---|
| `label-content-name-mismatch` (serious) | The account button: visible initials "JE", name "Jordan Ellery, …", on every signed-in screen | 86 | No: it needs a different accessible name |
| `target-size` (serious) | Menu's Edit and Retire icon buttons; two small links on a manager's Home | 22 | Yes: larger hit areas |
| `scrollable-region-focusable` (serious) | Wide tables that scroll sideways on phones (Administration, Menu, Leadership summary) | 4 | No: it needs a new keyboard stop |

The redesign fixed every `target-size` element (22 to 0), but three records still allowed them. Those records (hrbp-menu at both sizes, manager-home-desktop) were lowered on November 1, 2026, and the check now fails when a screen has fewer failing elements for a rule than its record, as well as more, so a fixed rule cannot come back unnoticed (ENG-19).

The account button's accessible name now starts with the initials it shows, then the name and role ("JE, Jordan Ellery, HR business partner"), so `label-content-name-mismatch` went from 86 elements to 0 on November 2, 2026 (A11Y-03). Every signed-in record (86) was re-recorded with the new name and without the rule.

A wide table that scrolls sideways on a phone now takes a tab stop of its own while it scrolls, as a region named for the table ("Accounts", "Menu options", "Results by intervention type"), so the keyboard can scroll it and `scrollable-region-focusable` went from 4 elements to 0 on November 2, 2026 (A11Y-04). Where a table fits, as on a computer, its box is no region and adds no tab stop, so the desktop records did not change.
