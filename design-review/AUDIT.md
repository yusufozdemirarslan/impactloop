# Audit: UI/UX quality pass, November 7, 2026

## How the screens were judged

- **Screens:** 50 shots (the landing page, sign-in, the data-use notice, the 44 parity screens of all five roles, and Home loading, Home after a failed request, and an interventions search with no match), each at 1440, 1024, 768 and 390 px wide (`npm run design:shoot -- before "" --widths=1440,1024,768,390`).
- **Impeccable critique**, in its two isolated parts:
  - Assessment A, the design review: four reviewers, each blind to the others and to the detector, over four groups of screens.
    - Entry pages, the shell and Home.
    - Interventions, Log and Check-ins.
    - Teams, Team results, Playbook, the leadership summary and Ask.
    - Library, Menu, Review queue, Data guide and Administration.
  - Assessment B: the detector, file scan plus rendered scans of the key screens at 1440 and 390 through a DevTools port. DESIGN.md had asked for this rendered scan (D69), and it had never run.
- **My own review:** of the key screens at all four widths, which found the hero order and the detail page's balanced subtitle.
- **Questions skipped:** the brief asks for an autonomous run, so Impeccable's closing questions were skipped.
- **Scores** run from 1 to 10 on the brief's eleven dimensions. "Before" is the reviewers' score of the untouched app. "After" is my score of the after shots.
- **Severity:** High means broken or untrustworthy at a glance. Medium means clearly unpolished. Low is fine detail.

## Deliberate design that stays (not issues)

Gallup's design language in the ImpactLoop brand (DESIGN.md) stays as it is:

- one teal kicker above each page title;
- serif titles;
- uppercase tracked button labels;
- 3 px rules, including `border-l-3` callouts;
- square cards;
- navy bands;
- the demo bar;
- the solid teal Log intervention button;
- the Ask launcher.

Impeccable's craft floor bans kickers and thick left rules. DESIGN.md and D162 chose both on purpose, and the brief keeps what is deliberate.

The detector's hits on these were classified as deliberate:

- `kicker-above-heading` and `hero-eyebrow-chip`;
- `border-accent-on-rounded`, the filled field with only its top corners rounded;
- `flat-type-hierarchy` on landing.html, which the static scan cannot compile.

## Issues

| ID | Screen(s) | Width | Sev. | Issue | Fix | Status |
|---|---|---|---|---|---|---|
| S1 | Every app screen (demo bar) | 640–1023 | High | The hide arrow wrapped onto a row of its own at the far left, growing the bar from 36 to 66 px | From 640 px to lg the arrow keeps the first row's end, in room the bar's right padding saves (`sm:max-lg:pr-14`, `max-lg:absolute`). New e2e test at 768 and 900 | Fixed |
| S2 | Shell, user menu | 390 | Low | On phones the menu hung from the avatar near the screen's edge, while Notices spans the header. Sign out sat 8 px under the privacy line | Spans the header as Notices does. A hairline sets Sign out apart | Fixed |
| S3 | Shell, demo role select | 390 | Low | 16 px semibold made it the heaviest text in the phone chrome | `max-sm:font-medium` | Fixed |
| S4 | Every app screen and the landing page (footer) | 1024–1440 | Medium | Footer lines ran to about 141 characters (detector) | `max-w-lg text-pretty` in both footers | Fixed |
| L1 | Landing hero | 390–1279 | High | Below 80rem the hero stacked title, a 400 px screen, then the copy, so Sign in sat at y≈1115 on a 390×844 phone and below the fold at 1024. The reference hero (Attio) puts headline, text and buttons together before the screen | Copy and buttons come before the screen in the markup. From 80rem the grid places both as before. The 52-word lede is split into two sentences, every fact kept | Fixed (structural, D184) |
| L2 | Landing | 1024–1440 | Medium | Prose lines of 92 to 114 characters (detector: five places), plus the AI lists | 18 px prose `max-w-xl`, 16 px `max-w-lg`, 12 px `max-w-sm`, AI lists `max-w-2xl` | Fixed |
| L3 | Landing hero | 1440 | Low | The hero screen ended 8 px short of the page's right edge | `xl:justify-self-end` | Fixed |
| L4 | Landing roles | 1440 | Low | Vertically centered screens left the three panels' tops and captions ragged | Screens at the panel top, captions `mt-auto` at the foot | Fixed |
| L5 | Landing, How it works | 390 | Low | The lede ran 7 centered lines on a phone | Left-aligned on phones, centered from 640 px | Fixed |
| L6 | Landing, evidence row | 390 | Low | Four figures stacked into about 620 px | Kept: two columns at 390 would wrap each label to 5 or 6 lines | Kept |
| H1 | Home (manager; HRBP with the table open) | 390–1023 | Medium | The team table scrolled with no pinned Team column, so rows lost their names | Team column pinned below lg with the edge hairline (DESIGN's table recipe) | Fixed |
| H2 | Leader Home | all, worst 390 | Medium | 12 equal display tiles. At 390 they stacked into about 1,900 px | Three figures a unit side by side at every width (compact tile, 31 px figures on phones), on a subgrid so the figures line up | Fixed |
| H3 | Home loading (every page) | all | Medium | A single gray line 64 px down: it looked unfinished and the page jumped when content came | A still page-header skeleton at its real size, and the loading line as DESIGN's quiet note (gray panel, muted spinner) | Fixed |
| H4 | Home error (every page) | all | Low | The error block ran the full 1232 px for three short lines | `max-w-2xl` | Fixed |
| H5 | Home, Recent interventions | ≥640 | Low | The right column was vertically centered, so nothing shared a baseline | Top-aligned | Fixed |
| H6 | Home, Start here | ≥640 | Low | 40 px after the card where every other Home block is 56 px apart | `mb-14` | Fixed |
| H7 | Home, dashboard summary | all | Low | Show/Hide had no chevron, unlike its sibling "Show 8 more" | The same turning chevron (`aria-hidden`) | Fixed |
| H8 | Home, Needs attention | all | Low | A repeated amber icon per row | Kept: each icon marks the item's kind, and amber is the caution status | Kept |
| H9 | Home bands | all | Low | Only buttons with a trailing chevron | Kept: it marks a link to another screen; removing a glyph was not needed | Kept |
| I1 | Interventions list (all roles) | 640–1023 | High | The 960 px table ran off a 720 px column. Current result, the column readers come for, was off screen with no cue, and rows had 60 to 100 px blank bands | Below lg the result shows under each intervention (the phone layout) and the table fits its box. New e2e test at 768 | Fixed |
| I2 | Check-ins (HRBP, manager) | 1024 | High | The 320 px side column left each overdue row about 150 px beside three buttons, breaking names mid-word | The side column starts at xl (380 px), so 1024 stacks as 768 does | Fixed |
| I3 | Interventions list | 390 | Medium | The Intervention column ended exactly at the box edge, so nothing showed the table scrolls | The next column's edge peeks 2rem into view | Fixed |
| I4 | Intervention detail (all) | all | Medium | `text-balance` split the subtitle into two 430 px lines ("· Intended / outcome…") | `text-pretty` | Fixed |
| I5 | Intervention detail | all | Medium | The borderless details card kept 24 px vertical padding, so the side column's gaps were 52, 50 and 32 px | `px-6 py-0` | Fixed |
| I6 | Log, errors shown | 1440, 390 | Medium | The Teams error's rule shifted the picker 15 px and reflowed it at 390 | The rule hangs in the gutter (`-ml-3.75`), so nothing moves | Fixed |
| I7 | Privacy panels and empty states | 1024–1440 | Low–Med | About 110 characters a line | `max-w-3xl text-pretty` | Fixed |
| I8 | Intervention charts | all | Low | X labels sat 3 px under the lowest Y label | `tickMargin={8}`, as the trend charts already have | Fixed |
| I9 | Intervention detail | all | Low–Med | "· 4 overdue" in the check-in title had no status color | `text-caution` | Fixed |
| I10 | Check-ins | 1440 | Low | The review-questions band was 5 to 30 px off the cards' text edges | Same insets as the cards; from xl the answer list starts with the History card's text | Fixed |
| I11 | Check-ins | all | Low | Two date formats on one screen ("April 27, 2026" and "Oct 12, 2026") | Needs a visible-text change, which the brief does not allow in the app | Deferred |
| I12 | Interventions list | 1440, 1024 | Low | Filters had four widths | All `sm:w-56` | Fixed |
| I13 | Interventions list | 1440, 1024 | Low | The focus cell's second line had a 6 px gap where other cells have none | `mt-0.5` | Fixed |
| I14 | Verdict card | all | Low | Filled footers also had a rule (DESIGN's own don't) | Rule removed | Fixed |
| I15 | Log | 1440, 390 | Low | The describe card's 20 px padding beside 24 px cards | `px-6` | Fixed |
| I16 | Log, Review, Admin, verdict lists, Playbook, summary caveats | all | Low | One-word last lines ("assessed.", "arrive.", "resume.", "users.", "2", "far)") | `text-pretty` | Fixed |
| I17 | Check-ins | 390 | Low | Answer buttons wrap into two-line capitals | Kept: stacking them makes 8 rows about 800 px longer | Kept |
| I18 | Intervention detail | 390 | Low | The title broke inside "one-on-ones" | `text-pretty` on the title | Fixed |
| I19 | Detail disclosures | all | Low | Chevrons lined up with the small pre-title, not the title | `self-center` | Fixed |
| I20 | Check-ins | 1440 | Low | 24 outline buttons dominate the column | Kept: the three answers must look alike (R-02); a quieter control would change structure | Kept |
| D1 | Verdict explanations, Ask greeting and declines, summary text | 1440 | Low | Paragraphs of about 92 to 96 characters (detector) | `max-w-xl text-pretty` (the printed summary keeps its width, D74) | Fixed |
| D2 | Intervention chart note | 1440 | Low | 147 characters of 12 px text | `max-w-xl text-pretty` | Fixed |
| T1 | Teams (Team LL) | all | High | A "Not reportable this quarter" score pushed the response rate down to its second line | Labels and values on a shared subgrid, top-aligned | Fixed |
| T2 | Teams, manager vs HRBP | ≥1024 | Medium | One filter sits beside the lede, three wrap below it | Kept: the page header places its actions by the room they need, as Playbook does | Kept |
| T3 | Teams | 390 | Low | 52 cards ran about 13,600 px | Gaps and padding tighter on phones (`gap-4`, `p-4`) | Fixed |
| T4 | Team results | all | Medium | The trend tiles' top tick touched the title | `mb-2` on the caption | Fixed |
| T5 | Team results (manager, Team G) | all | Medium | The turnover axis ran to 150 % | A share's axis stops at 100 when every value is 100 or less | Fixed |
| T6 | Team results | 1024 | Medium | A 380 px rail squeezed the items table to about 560 px | The shared rail: 320 px at lg, 380 px at xl | Fixed |
| T7 | Team results | 640–1023 | Medium | Metric labels and values sat about 450 px apart | Two columns of metrics below lg | Fixed |
| T8 | Team results | ≥1024 | Low | A tracked kicker used as a card label | Sentence-case pre-title (the recipe) | Fixed |
| T9 | Team results | all | Low | Trend tile titles at 14 px semibold, against the chart-title rule | 16 px bold | Fixed |
| T10 | Team results | ≥1024 | Low | The rail stacked at 24 px while the main column stacks at 32 | `space-y-8` | Fixed |
| T11 | Playbook (all roles) | all | Medium | The chart card's header differed from the card under it | A serif title over a rule, as CardHeader | Fixed |
| T12 | Leadership summary | all | Medium | With one type the verdict bar was about 56 px thick, against about 22 on Playbook | `maxBarSize={24}` | Fixed |
| T13 | Leadership summary | 390 | Medium | A 640 px table made rows about 140 px tall | 800 px on phones, 640 from 640 px (print unchanged) | Fixed |
| T14 | Leadership summary | 390 | Low | Download and Print sat left for one role and right for the other | `ml-auto` | Fixed |
| T15 | Ask, expanded and compact | ≥768 | Medium | The scrollbar gutter sat on one side only, so the column was 5 to 7 px off the bar | `scrollbar-gutter: stable both-edges` | Fixed |
| T16 | Verdict card | all | Medium | "Focus item" and "Intended outcome" are capitals beside sentence-case labels | Kept: each is a list row's category line, which the design system sets in capitals | Kept |
| T17 | Ask decline | 390 | Low | The synthetic chip alone on a third row | Kept: the row's full-basis rule keeps Rate and Flag readable in the narrow chat | Kept |
| T18 | Ask | 390–1440 | Low | The placeholder wraps to two lines | Needs a copy change | Deferred |
| T19 | Team results, summary | 390–768 | Low | Uneven quarter ticks | Kept: the tick rules are tested (DESIGN, Charts), and the latest quarter must show | Kept |
| G1 | Library, Menu, Review, Admin, Team results, Log, detail, Check-ins | 1024, 1440 | Medium | Seven side-column widths, so the column's edge jumped between screens | One shared rail (`RAIL_GRID`: 320 px at lg, 380 px at xl). Playbook keeps 420 for its chart. Check-ins starts at xl (I2) | Fixed |
| G2 | Library vs other screens | 390 | Medium | Library's lists go open on phones while tool screens keep boxed cards | Kept: Library is a reading page with no controls. Opening every phone card would be a redesign. The stray bottom rule is gone | Kept (partly fixed) |
| G3 | Data guide | 1024 | Medium | Team, tier and chip cells wrapped, so row heights jumped | `lg:whitespace-nowrap` on them | Fixed |
| G4 | Data guide | 768 | Medium | 100-character lines in the organization card | Two columns from 768 px | Fixed |
| G5 | Menu (read-only) | 390 | Medium | A pinned column holding only a chip left Definition of done 65 px wide | Pinned only for editors | Fixed |
| G6 | Data guide tables | all | Medium | Number columns left-aligned | Right-aligned, headers too | Fixed |
| G7 | Risk register | 390–1023 | Medium | A 1,080 px table scrolls with no pinned column or fade | A pin would take most of a phone's width beside long descriptions, and the proper scroll region changes ARIA | Deferred |
| G8 | Administration | 390, 768 | Medium | Add next quarter sits about 1,500 px down on a phone | Needs a reorder (structure) | Deferred |
| G9 | Menu | ≥640 | Low | Edit and Retire stacked, making rows about 119 px tall | Side by side from 640 px; pinned and stacked on phones | Fixed |
| G10 | Menu | all | Low | Focus and outcome in one style read as one phrase | Focus in ink, outcome in ink-soft, as the interventions list | Fixed |
| G11 | Menu | 768–1440 | Low | Categorize selects stretched to 538 px | `max-w-sm` | Fixed |
| G12 | Administration | all | Low | A 24 px card title where the other cards use 20 | `text-xl` | Fixed |
| G13 | Administration, load checks | all | Low | Dividers between static check names | Kept: they are rows of a checklist, each with its own result chip | Kept |
| G14 | Library | 390 | Low | A stray card rule above the footer | `max-sm:border-0` | Fixed |
| G15 | PageHeader ledes (every screen) | 1024, 1440 | Low | About 90 characters a line | `max-w-2xl` on the lede | Fixed |
| G16 | Tables | all | Low | Cell padding differs slightly between Menu, Data guide and Admin | Kept: within the 4 px grid, and each table's padding fits its density | Kept |
| G17 | Inline confirmations | all | Low | Padding 20/16 on Administration, 16/12 elsewhere | Kept: Administration's is the base recipe (D171) | Kept |
| A1 | Not available, sign-in | all | Low | Kicker on one standalone page and not its sibling | Needs a copy change | Deferred |
| A2 | Leader Home | all | Low | Kicker "Home · Dashboard by unit" where others say "Home" | Needs a copy change | Deferred |
| A3 | Sign-in to notice | all | Low | The column widens 64 px between the two entry pages | Kept: sign-in's narrower form reads better, and the notice needs its width | Kept |

High and Medium issues left open: none fixable within the brief. The deferred Medium items G7 and G8 need structure or ARIA changes; the reasons are above and in REPORT.md.

## Scores

Scores run 1 to 10, in this column order:

1. Layout and spacing
2. Alignment and grid
3. Typography and hierarchy
4. Color usage
5. Component consistency
6. States and feedback
7. Charts and tables
8. Responsiveness
9. Accessibility
10. Focus and clutter
11. Overall professional impression

A dash means the dimension does not apply.

Pending: filled in after the after-screenshot review.
