# ImpactLoop design system: Gallup's design language

ImpactLoop is styled to read as a Gallup product. Use this file and the `gallup-design-system` skill for every visual change. The tokens live in one file, `src/styles/theme.css`, and components use them through Tailwind utilities (`text-ink`, `bg-brand`, `text-sm`) or `var(--color-*)` in chart code. **Looks only:** a design change never changes what a screen contains or how it is used. The parity suite (`npm run test:parity`) enforces this.

## Sources

The values below were measured on October 31, 2026 with headless Chromium, using `design-review/gallup-reference.ts`. Its screenshots and `computed-styles.json` are saved to `design-review/gallup-ref/`, which is not committed.

- **gallup.com:** home page and global navigation, at 1440 and 390 wide.
- **Gallup News:** the poll article "The Issues Voters Say Matter Most This Midterm" (news.gallup.com/poll/716333), and its three Datawrapper charts, opened directly.
- **Gallup Access:** gallup.com/access/home.aspx.

Gallup's logo, photos and font files are not used. ImpactLoop keeps its own name and loop mark, drawn in Gallup's style.

## Principles

- **Restraint.** White space, black text, one green accent per view, and the most important number obvious at a glance.
- **Editorial hierarchy.** A heavy serif headline, light reading text, small tracked kickers, and thin rules rather than boxes.
- **Data first.** Charts follow Gallup News: green for the focus series, grays for context, direct labels, light horizontal gridlines only, and no chart junk.
- **Accessible by default.**
  - WCAG 2.2 AA contrast.
  - Visible focus on every control.
  - Targets of at least 24×24 px.
  - Motion only to show a change, and none with reduced motion.

## Tokens

### Color

All values were measured on Gallup's sites unless marked otherwise.

| Token | Value | Use | Source |
|---|---|---|---|
| `ink` | `#000000` | Headings, body text, nav, button text | gallup.com body and headings |
| `ink-soft` | `#404040` | Secondary text, kickers, field underline | gallup.com card links and labels |
| `muted` | `#666666` | Meta text, captions, chart ticks | Gallup gray (News bylines and descriptions) |
| `subtle` | `#929292` | Disabled text, the baseline line in charts | gallup.com borders |
| `line` | `#e0e0e0` | Rules, card borders, gridlines | gallup.com nav and card borders |
| `line-strong` | `#bbbbbb` | Stronger dividers | gallup.com borders |
| `canvas` | `#ffffff` | Page | gallup.com |
| `surface` | `#f1f1f1` | Bands, form fields, quiet panels, row hover | gallup.com bands and inputs |
| `utility` | `#1a1a1a` | Toasts | gallup.com dark bands |
| `on-dark` | `#ffffff` | Text on dark fills: toasts, Home's green band, the avatar's initials, the unread count | existing ImpactLoop token |
| `on-dark-muted` | `#c9c9c9` | Quieter text on a dark fill: the toast's dismiss button at rest | existing ImpactLoop token |
| `brand` | `#009d4e` | Gallup green: primary buttons, active rules, focus ring | gallup.com buttons and rules |
| `brand-strong` | `#00754a` | Green text: links, kickers | gallup.com green text |
| `brand-hover` | `#006030` | Pressed or hovered green text | existing ImpactLoop token |
| `brand-deep` | `#004623` | Dark green band, avatar | existing ImpactLoop token (Gallup's featured band) |
| `brand-tint` | `#f0f8f0` | Green panels and callouts, chart shading | Gallup News chart background |
| `brand-tint-strong` | `#e6f5ed` | Highlight under key numbers, selection | gallup.com |
| `success` / `success-tint` | `#00754a` / `#e6f5ed` | Success messages | Gallup green text |
| `danger` / `danger-tint` | `#c61717` / `#f4e2e2` | Errors, decline | gallup.com red |
| `caution` / `caution-tint` | `#8a4b00` / `#fcead9` | Warnings, overdue | existing ImpactLoop token |
| `info` / `info-tint` | `#652292` / `#ebdcec` | Information | existing ImpactLoop token |

Each status color passes AA as text on white and on its own tint, and none is the brand green. Success uses the darker text green, not the brand fill.

### Charts

The chart colors come from the Gallup News Datawrapper charts. Every mark has at least 3:1 contrast on white.

| Token | Value | Use |
|---|---|---|
| `chart-team` | `#008657` | The focus series (the team) |
| `chart-comparison` | `#404040` | Similar teams, dashed |
| `chart-baseline` | `#929292` | Baseline average, dotted |
| `chart-grid` | `#e0e0e0` | Horizontal gridlines |
| `chart-improve` | `#008657` | Meaningful improvement |
| `chart-neutral` | `#929292` | No meaningful change |
| `chart-mixed` | `#d96931` | Mixed result (Gallup's change-chart orange) |
| `chart-decline` | `#c61717` | Decline |
| `chart-navy`, `chart-teal`, `chart-gray` | `#002169`, `#6a8c89`, `#797b79` | Further categories, in that order |

### Typography

Gallup sets text in **Aktiv Grotesk** and headlines in **Sherborne**, both licensed through Adobe Fonts, so free stand-ins are used:

- **Sans: Archivo** (Google Fonts, OFL), through `@fontsource-variable/archivo`.
  - It has the same closed-aperture grotesk shapes as Aktiv Grotesk.
  - It is the closest of the candidates measured on width. Gallup's first body line is 622 px; Archivo sets it in 698 px, Hanken Grotesk in 700, Public Sans in 727 and Inter in 743.
  - It has true tabular figures for data.
  - Stack: `'Archivo Variable', 'Segoe UI', Arial, Helvetica, sans-serif`.
- **Serif: Source Serif 4** (OFL), with its optical-size axis.
  - At weight 600 its display cut matches the weight and contrast of Gallup's headlines.
  - Stack: `'Source Serif 4 Variable', Charter, 'Bitstream Charter', Cambria, serif`.
- Italic files are loaded for both, so italics are real italics.

| Token | Size / line height | Use |
|---|---|---|
| `text-2xs` | 11 / 1.5 | Kickers, uppercase labels |
| `text-xs` | 12 / 1.5 | Captions, chart ticks, chips |
| `text-sm` | 14 / 1.5 | Small text, nav, tables, buttons |
| `text-base` | 16 / 1.5 | Body |
| `text-lg` | 18 / 1.6 | Reading text and page ledes (light weight) |
| `text-xl` | 20 / 1.5 | Card titles (serif), large ledes |
| `text-2xl` | 24 / 1.2 | Section titles (serif) |
| `text-3xl` | 31 / 1.2 | Page titles on phones, verdict titles |
| `text-4xl` | 39 / 1.05 | Page titles |
| `text-5xl` | 52 / 1.1 | Display numbers |

These rules apply to type throughout:

- Headings `h1` to `h3` are serif at weight 600, with balanced line breaks. Page titles and display figures use `leading-display` (1.1). Reading text of 18 px and up may be light (300), as on Gallup. Interface text is 400 to 600.
- Numbers in tables and lists use the sans with `tabular-nums`. Display numbers are serif, at 600.
- Kickers are `text-2xs`, weight 600, `tracking-kicker` (0.1em), in capitals.
- Keep line length under about 80 characters (`max-w-3xl` for prose).

### Spacing, shape, depth, layout

- **Spacing:** a 4 px base (Tailwind's scale): 4, 8, 12, 16, 24, 32, 48, 64.
- **Radius:** `radius-sm` 2 px for buttons, fields and chips (Gallup). `radius-md` 4 px is for toasts only. Cards and sections are square.
- **Shadow:** `shadow-pop` is `0 3px 6px rgba(0,0,0,0.16)`, from Gallup's sticky nav and menus. Use it only for the sticky header and things that float: menus and the notices panel. Cards have no shadow.
- **Edges:** `shadow-edge-l` and `shadow-edge-r` are inset 1 px `line` hairlines for table columns pinned on phones. A sticky cell's own border stays where the cell started, so the edge is drawn inside the cell.
- **Rules and highlight:** Gallup's 3 px rules are `border-l-3`, `border-t-3` and `border-b-3`. `highlight` is the pale green band (`brand-tint-strong`) under the lower half of a key figure, one solid color, so every PDF viewer prints it as it is.
- **Container:** `max-w-page` 1232 px, as on gallup.com. Side padding is 24 px, and none from 1280 px.
- **Header:** a 36 px utility bar, then a 52 px nav, as on gallup.com. The page's scroll padding clears the sticky header, so a jump to a field or section lands below it; on phones it follows the header's measured height, which takes a second row where the actions wrap (below about 345 px with Log). Its bottom padding (160 px on phones, 120 px from 640 px) keeps a control that takes focus above the toast, which sits fixed at the bottom of the window (WCAG 2.4.11).
- **Motion:** color and background transitions of 150 ms with `ease-standard`. Nothing slides, fades in on load or lifts on hover. `prefers-reduced-motion` turns all transitions and animations off (`global.css`).
- **Press:** touch screens never hover (Tailwind applies `hover:` only on devices that can), so every hover style has an `active:` twin that shows while a finger is down. Most repeat the hover's fill, rule or color; toggles and cards add a gray fill to their hover rule, and a primary button, which turns white on hover, takes the gray fill instead. A unit test holds every class list in `src` to this (`tests/unit/press-states.test.ts`).

## Components

| Component | Gallup treatment |
|---|---|
| Utility bar | White, with a 1 px bottom rule. Items are 11 px tracked capitals separated by thin rules. Help and Demo role sit at the right. |
| Main navigation | White with a 1 px rule and the nav shadow. Items are 14 px regular black; the current item has a 3 px green underline. Where the row scrolls sideways (below lg), a mouse or trackpad gets a thin scrollbar; touch screens hide it. |
| Primary button | Gallup green fill (`brand`) with black text (5.9:1), and 12 px medium tracked capitals. Hover turns it white with a green border. |
| Secondary button | White with a 1 px green border and black text, in the same capitals. Hover adds a gray fill. |
| Inverse button | On a dark band: white with the green border and black text, so a screen keeps one solid green button. |
| Ghost button | Green text in capitals, no border. Hover adds a green tint. Hover never restyles a disabled button, and a press shows as a fill on touch screens. |
| Text link | Green (`brand-strong`), 14 px semibold, followed by a chevron (›), with 2 px of padding so the target is at least 24 px tall. |
| Form field | `surface` fill with a 2 px `ink-soft` bottom rule that turns green on focus, and red when the field is invalid. The label is an 11 px tracked capital kicker. Text is 16 px on phones, so iOS does not zoom, and 14 px from 640 px. Placeholders are `muted`. Only the top corners are rounded (`rounded-t-sm`), and the bottom rule sits on the square edge. The design hook's `border-accent-on-rounded` rule reads that rule as an accent stripe, so it is off in the 11 files that use the field (`.impeccable/config.json`, D69); check any new accent stripe on a rounded card in those files by eye. |
| Tabs | 14 px semibold. The current tab is black with a 3 px green underline; the others are muted. |
| Card | White and square, with a 1 px `line` border and no shadow. Use it only where content really is a card. The title is 20 px serif; a pre-title label is a quiet sentence-case line, not a kicker. |
| Page header | A green kicker, a 39 px serif title (31 px on phones), and an 18 px light lede in black. |
| Key number (stat tile) | A 3 px black top rule, a kicker label, and a 52 px serif number on a pale green highlight. |
| Chip | Square-cornered and 12 px semibold, in a tinted fill with dark text in the matching tone. Words only: verdict and state chips carry no icon, wherever they appear. |
| Callout | The green tint with a 3 px green left rule, as in Gallup's "Trending Insights". |
| Table | Column headers are 12 px semibold sentence case, bottom-aligned over a 1 px black rule. Rows are separated by 1 px `line` rules, and numbers use the sans with tabular figures. On phones a wide table scrolls inside its card, and its identifying column, its row actions or the column its readers came for (the leadership summary's Recommendation) stay pinned, with an edge hairline. A table that can hold nothing to focus scrolls in a `ScrollRegion`, whose box, while it scrolls, is a region named for the table, with a tab stop, so the keyboard can scroll it; a table with links or buttons is scrolled with the arrow keys from them. While a `ScrollRegion` scrolls, its edges fade where columns wait out of view, as the tab rows do; beside a pinned column the fade falls just inside it, and none crosses an editor kept in view (the Menu's option editor). Its focus ring, the global 2 px of `brand` inside its edge, is drawn by a frame above the fade and the pinned columns, so neither fades nor covers it. Two tables only a little wider than a narrow phone, Team results' items and Administration's accounts, pack closer as their card narrows (a container query on the card: 8 px between columns, and in the narrowest card 12 px edges, hyphenated headers and a mark or role that may wrap), so they fit a 320 px phone with the same words and type. The item table of a team whose latest survey is below the privacy minimum, whose "Not reportable" is wider than the column's words, still scrolls there (D137). |
| Quiet note, empty, loading | A plain `surface` panel with one icon in `muted`, and no rule. |
| Error | `danger` text with a 3 px `danger` left rule and one alert icon, on white, with no tint. The spinner stops with reduced motion. |
| Icons | Only where they carry meaning or mark a control: chevrons, the bell, search, alerts, the empty-state glyph, and one leading icon on a page's main actions (Log, Download, Print). No decorative glyphs beside labels, chips or list items, and none repeated down a list or table. |
| Footer | White under a full-width 4 px green rule, with the wordmark and 14 px text, as on gallup.com. The text ends with Gallup's notice on every app screen. Gallup content (the Library's Q12 items, Team results' item table, Discussion questions) repeats the notice beside it, by design (FR-14, FR-20; D67). |
| Wordmark | The loop mark in Gallup green, without a tile, and "ImpactLoop" in the serif at 600 in black. |

## Landing page

The public page at `/` (`landing.html`, D159) follows the structure of Gallup's own product pages, Gallup Access
first (D162), drawn with this same system, so it and the app read as one product:

- **Styles:** `src/landing/landing.css` imports Tailwind for the classes in `landing.html` only, then `theme.css` and
  `base.css`, the base and component layers the app's `global.css` also imports, and the app's two fonts (preloaded).
- **Structure:**
  - The app's sticky header: the wordmark; from 64rem the section links How it works, Privacy and Pricing, below that
    Pricing alone; and the quiet header button, Sign in or Open app.
  - The hero: the page's one kicker and a centered serif title; from 80rem the copy on the left and a real verdict card
    on the right, below that the card between the title and the copy, as Gallup's pages stack on a phone.
  - Two black bands (How It Works, and the AI) between white sections, with a 1 px `line` hairline between white
    sections.
  - The page ends on the gray (`surface`) Pricing band, its title and lede above the price card (as Gallup's closing
    band stacks), and the footer's green rule. There is no closing band.
  - Two columns start only where every picture keeps its real size: the steps go four across, and the tiers sit beside
    Show your work, from 80rem; the role rows go side by side from 64rem.
  - Every account link (header, hero, price card, footer) reads Sign in, or Open app to the role's own first screen.
- **Black bands:** `bg-ink`, with text in `text-on-dark` and each heading `!text-on-dark` (base.css colors headings
  ink). Captions are `text-on-dark-muted`. Green appears only as `brand`, for rules and list markers (5.9:1 on black),
  never as `brand-strong` (3.6:1).
- **Type:**
  - h1: `font-serif text-3xl sm:text-4xl lg:text-5xl leading-display`, Gallup's 52 px on a computer.
  - h2: `font-serif text-3xl lg:text-4xl leading-display`.
  - Statement h3s ("A verdict waits for enough evidence."): `font-serif text-2xl lg:text-3xl`.
  - Step, role and rule titles: `text-lg font-semibold` in the sans.
  - Reading text: `text-lg font-light text-ink`. Rule, tier and price text: `text-base`. Captions and footnotes: `text-xs`.
  - h1 and h2 are in Title Case, as gallup.com writes them; everything below is in sentence case.
- **Recipes:**
  - One solid green button per view: `linkButtonClass('primary', 'md')`, Gallup's compact size, on the hero's and the
    price card's Sign in.
  - The stat row is the stat tile without its kicker, so the page keeps one: a 3 px ink rule, the serif number on the
    highlight, and a label that continues the number.
  - The four steps sit under 3 px green rules with serif numerals, because they are a sequence.
  - The tiers sit under 3 px ink rules and use the app's TierBadge words.
  - The privacy groups have a 3 px green left rule and no fill.
  - The price card is square, with a 1 px `line` border.
  - The text link with its chevron.
  - `tests/unit/landing.test.ts` checks the button, kicker and wordmark copies against the app's components.
- **Pictures:**
  - Real screens on the synthetic data (`npm run landing:shots`). Each crop is found from the screen's own content and
    never includes the app's header.
  - Each screen is taken at the width the page shows it at, so it appears at its real size: 1131 px for the hero's
    verdict card and Show your work, 560 px for the Ask answer (342 px on a phone), and 390 px phone screens for the
    roles.
  - Each crop ends on the card's own edge or rule. `npm run landing:shots` fails if a picture's alt text names a number
    the crop does not show.
  - 1x and 2x density descriptors, plus a phone capture below 48rem.
  - Each picture is captioned as synthetic sample data.
  - Pictures without their own card border get a 1 px `line` drawn as an inset outline
    (`outline-1 -outline-offset-1 outline-line`), which keeps their real width.
  - The role screens sit centered on `surface` panels of one height (a subgrid from 80rem); the panels run to the
    screen's edges on a phone.
- **Honesty:**
  - The page says what this release is: synthetic data, no sign-up, nothing billed.
  - It says "ImpactLoop is not a Gallup product and is not endorsed by Gallup."
  - Its rule numbers are filled in from the code.
- **Phone and scrolling:** below 23rem the header gives Pricing and the account link their own row, as the app's
  header does. The sections the header links to meet its rule when jumped to (a negative `scroll-margin-top`). From
  23rem to 25rem focus clears a header that wraps under wider text spacing. Printed, the black bands keep their black.

## Charts

These follow Gallup News:

- **Focus and context:** the focus series is `chart-team` green; comparison and context are grays, dashed or dotted as their keys say.
- **Gridlines:** light horizontal gridlines only. No vertical gridlines, and no axis lines except the baseline.
- **Labels:** direct labels where possible (values in or beside bars). Legends use square swatches, above the chart and left-aligned. A count shows in its bar segment wherever its digits fit (7 px a digit, plus 2 px a side). A verdict bar chart narrower than 360 px (a phone) gives its category names a 120 px column instead of 160 px, so short segments keep their counts, as long as every name still fits its own row (`src/lib/chartLabels.ts`).
- **Type:** the title is 16 px bold sans. Ticks and labels are 12 px with tabular figures, in `muted`; category labels are 12 px in `ink`.
- **Titles and sources:** a title names the measure in plain words, as FR-09's fixed, plainly labeled charts require; the verdict or answer beside the chart states the finding. There is no "Source:" line: a method caption under the chart, where there is one, does that job, and the synthetic-data label is global (FR-26). FR-09 takes precedence over the redesign prompt's finding-stating titles and source notes (D68).
- **Wrapped labels:** labels that wrap (bar categories, and "After quarters" in the shaded band) are HTML in a `foreignObject`, so the browser wraps them in the real font. Recharts' own word measuring can read a stale 16 px style in Chrome and keeps those widths for the session. A band too narrow for "quarters" lends its label room up to the Start line and the chart's edge; with no quarter after the Start line there is no band, and no label.
- **Layers:** the after-start band is `brand-tint` under the gridlines. Layering uses only Recharts' default z-indexes (the band on the `grid` layer, the gridlines on `barBackground`). Any other z-index adds an SVG group with `tabindex="-1"`, which the parity inventory counts.
- **Print:** Recharts sizes a chart once, on screen, and print layout runs no script. A print rule in `src/styles/global.css` therefore shrinks a chart that is wider than its printed column to fit, keeping its proportions and labels; it never enlarges one. The chart's box then takes the drawing's height, so a shrunk chart leaves no gap under it. The leadership summary prints on two pages, with no section split across them (D74).
- **Recharts version:** pinned to exactly 3.10.1, since the label, layering and print rules rely on its internals (z-index layers, word measuring, the zero-size box inside `ResponsiveContainer`). Upgrade it only with a parity run and a fresh WebKit and print look: `npm run design:shoot -- <folder outside the repo> playbook,summary,IL-1042,ask-verdict,team-C --browser=webkit`, then again with `--media=print`.
- **WebKit and print check (November 1, 2026, ENG-14):**
  - **WebKit:** Playbook, the leadership summary, IL-1042, the Ask verdict and Team C were shot at 1440 and 390 px in Playwright's WebKit 27.2. On Windows this is a WebKit port, not Safari, and it draws text a little darker. Its layout matched Chromium's: the same page heights on desktop, the same X-axis ticks (every quarter on desktop; on phones every other one, where all of them would touch), and every wrapped label inside its box at 12 px (category names on one line, "After quarters" on two on a phone).
  - **Print:** the leader's summary was printed to PDF by Chromium (Letter and A4), and both engines rendered it with print styles. Before the print rule, a chart drawn at 460 px ran past its 364 px printed column: the last bar segment fell off the page, and the turnover chart's last tick ran into the unit table. Now both engines fit it to the column.
  - **Long names:** a 60-character menu name (the most FR-01 allows) wraps to three lines and reaches 4 to 5 px past its 36 px label box. It stays clear of shorter neighbours. Two such names in adjacent rows touch on Playbook (43 px rows) and keep 3 px apart on the summary (47 px rows); their text never overlaps.
  - **Server:** the production build did not load in WebKit over plain HTTP. helmet's default `upgrade-insecure-requests` made it request every script and style sheet over HTTPS, so the page stayed blank. That directive is now sent only when the app is served over HTTPS (`server/app.ts`).
- **Numbers:** rounded; percentages carry `%` on axes and labels.
- **Captions:** a method caption under a chart is 12 px in `muted`.
- **Accessibility:** every chart keeps its text alternative, the screen-reader table (R-17).

## Do and don't

- **Do:**
  - Use tokens only.
  - Use one green accent per view.
  - Put a kicker above the page title and on the category line of a listed item.
  - Separate sections with rules and white space.
- **Don't:**
  - Add new hex values or one-off sizes.
  - Use gradients, glows, frosted glass or decorative shadows.
  - Put a kicker above every heading.
  - Set two colors in one headline.
  - Use number badges such as 01 or 02 on things that aren't a sequence.
  - Use hover lifts, entrance animations, icons in colored circles, decorative icons beside text, or emoji.
  - Box a box: a framed panel inside a card, or a rule on a panel that already has a fill.

## How the design was checked

The redesign was checked with custom reviews instead of the Impeccable skill's own flow (init, then critique, audit and polish for each screen): eight critique reviews of the screens, then six visual reviews and three Web Interface Guidelines reviews of the result, alongside the parity suite and its axe runs. Impeccable's detector ran only in regex mode, through its edit and Stop hooks and once by hand over all of `src`. Its page-level detector, which checks rendered pages for problems such as tiny text and low contrast, never ran, and there is no `PRODUCT.md`. Run that detector on the key screens (Home, Ask, Intervention detail, Playbook, Leadership summary and Log, at 1440 and 390 px) at the start of the next visual phase, and fix what it finds as looks-only changes (D69).

## Looks-only rules

These are enforced by `tests/parity`:

- **Don't change:**
  - features, data, API calls, prompts, routes, auth, form fields or validation;
  - defaults, control order, keyboard behavior, or what a screen contains;
  - IDs, `data-*` attributes, or the meaning of any label.
- **Don't add, remove, merge or reorder** screens, sections or controls.
- **Existing content** may be restyled, but not hidden or reworded. Typo and capitalization fixes are the only wording changes, and each one is listed in the change's report.
- **The records change only with an approved change (D63):**
  - A looks-only change leaves `tests/parity/baseline` (ARIA snapshots, control inventories and axe results) as it is, and a record is never updated to make a test pass. A difference means usage changed, so revert it.
  - A behavior, ARIA or copy change the owner approved item by item (D62) re-records only the screens it touches: `npm run parity:rerecord -- <screen keys>` (a key is a screen at both sizes, or one record such as `hrbp-menu-phone`). It prints which records changed. The records go in their own commit after the code commit, `test(parity): re-record <screens> for <ID>`, whose message lists every changed record, and `npm run test:parity` must pass on the result.
  - Axe counts may only go down, and a record follows every gain: the check fails when a screen has more failing elements for a rule than its record, and also when it has fewer, so an accessibility fix re-records its screens in the same change (ENG-19). A re-record never raises a count: a screen with more failing elements for a rule than its record keeps that record, and the re-record fails.
  - PRD wording changes only as CNT-03's approved list allows.
  - Administration's "Last sign-in" date is matched by a pattern in its records, from when it came from the real clock (`design-review/BASELINE.md`). Since UX-04 it is stamped on the app's clock, so a re-record writes the app's date, which never moves; a record holding any other literal date fails.
