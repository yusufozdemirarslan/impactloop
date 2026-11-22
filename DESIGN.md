# ImpactLoop design system: Gallup's design language, in the ImpactLoop brand

The design-review notes, scripts and captures cited below, other than `shoot.ts`, `BASELINE.md` and `RESULTS.md`, were archived on November 8, 2026 (D187); the tracked ones stay readable with `git show v1-live:<path>`.

ImpactLoop keeps Gallup's design language (type, sizes, spacing, components, page structure) in the colors, logo and icons of its own brand package (D163). Use this file and the `gallup-design-system` skill for every visual change. Every color value is written once, in the brand package's tokens (`src/styles/impactloop.css`, the `--il-*` variables, with `shared/impactloop.tokens.ts` as their TypeScript twin for the server); `src/styles/theme.css` names them for the app, and holds every other token. Components use them through Tailwind utilities (`text-ink`, `bg-brand`, `text-sm`) or `var(--color-*)` in chart code. **Looks only:** a design change never changes what a screen contains or how it is used. The parity suite (`npm run test:parity`) enforces this.

## Sources

The values below were measured on October 31, 2026 with headless Chromium, using `design-review/gallup-reference.ts`. Its screenshots and `computed-styles.json` are saved to `design-review/gallup-ref/`, which is not committed.

- **gallup.com:** home page and global navigation, at 1440 and 390 wide.
- **Gallup News:** the poll article "The Issues Voters Say Matter Most This Midterm" (news.gallup.com/poll/716333), and its three Datawrapper charts, opened directly.
- **Gallup Access:** gallup.com/access/home.aspx.

Gallup's logo, photos and font files are not used. ImpactLoop's logo, icons, social card and colors are its brand package's (see Brand).

## Principles

- **Restraint.** White space, navy-toned text, one teal accent per view (beside the header's Log intervention, solid teal on every screen, D166), and the most important number obvious at a glance.
- **Editorial hierarchy.** A heavy serif headline, light reading text, small tracked kickers, and thin rules rather than boxes.
- **Data first.** Charts follow Gallup News: teal for the focus series, slate grays for context, direct labels, light horizontal gridlines only, and no chart junk.
- **Accessible by default.**
  - WCAG 2.2 AA contrast.
  - Visible focus on every control.
  - Targets of at least 24×24 px.
  - Motion only to show a change, where something came from or that the screen changed, brief and quiet (D199); with reduced motion, none but the loaders' slow spin.

## Tokens

### Color

The ImpactLoop brand package v1.0.0 (D163) gives every value: `src/styles/impactloop.css` is its `tokens/impactloop.css`, unmodified, and `theme.css` names each token for Tailwind. The app is light only, so the package's dark block never applies. The page and cards stay white (`surface`, not the package's `bg`), as Gallup's pages are. Ratios are WCAG contrast; `tests/unit/brand.test.ts` holds each pair.

| Token | Brand token | Value | Use |
|---|---|---|---|
| `ink` | `--il-text` | `#0B2235` | Headings, body text, nav, the 3 px rules, table header rules |
| `ink-soft` | `--il-text-secondary` | `#405A6D` | Secondary text, kickers, the hover edge of toggles |
| `muted` | `--il-text-muted` | `#526B7A` | Meta text, captions, placeholders, chart ticks (5.0:1 on gray) |
| `subtle`, `line-strong` | `--il-border-control` | `#738998` | Control boundaries: every field's underline (3.3:1 on the field, 3.6:1 on the white below it), unselected toggles, the switch track, the meter track, the outline chip, scrollbars |
| `line` | `--il-border` | `#D7E2E8` | Decorative separators only: rules, card borders, gridlines |
| `canvas` | `--il-surface` | `#FFFFFF` | Page, cards, menus, white buttons |
| `surface` | `--il-surface-muted` | `#EDF3F6` | Bands, form fields, quiet panels, hover and press fills |
| `brand` | `--il-primary` | `#007F73` | Action teal: primary fills, outline-button rules, current-item underlines, accent rules, the footer rule |
| `primary-hover` / `primary-active` | `--il-primary-hover` / `-active` | `#006B62` / `#00574F` | The Review queue's on/off switch track on hover and press; buttons turn white instead (D166) |
| `on-primary` | `--il-on-primary` | `#FFFFFF` | Labels on primary fills (4.9:1); under the pointer and pressed a primary button turns white with a `brand-strong` label (5.3:1, D166) |
| `disabled-fill` / `on-disabled` | `--il-disabled-bg` / `-text` | `#E4ECF0` / `#647A89` | Disabled buttons, whatever their variant (3.75:1), as the package's own button example draws them; a disabled text action takes `on-disabled` alone (4.5:1 on white). WCAG exempts disabled controls; a half-faded label was 2.1:1 |
| `brand-strong` | `--il-link` | `#00796E` | Teal text: links, text links, ghost buttons, kickers (5.3:1) |
| `brand-hover` | `--il-link-hover` | `#005F57` | Hovered or pressed link text: text links and text actions (D166) |
| `brand-tint` | `--il-primary-subtle` | `#E7F7F3` | Callouts, selected fills, the brand chip, the highlight under key figures, the chart band |
| `on-brand-tint` | `--il-on-primary-subtle` | `#006B62` | Text and rules of selected toggles and the brand chip on the tint (5.8:1) |
| `focus` | `--il-focus` | `#0868B2` | The 2 px focus ring and the field focus rule (5.8:1 on white, 5.2:1 on gray) |
| `selection` / `on-selection` | `--il-selection-bg` / `-text` | `#C4EFE5` / `#0B3554` | Selected text (10.2:1) |
| `brand-deep`, `utility` | `--il-secondary` | `#0B3554` | Navy surfaces: the landing page's bands, the toast, the avatar, Loopy's launcher and bar |
| `on-dark` | `--il-on-secondary` | `#FFFFFF` | Text on navy (12.7:1) and on the unread count |
| `on-dark-muted` | `--il-on-secondary-rgb` at 80 % | about `#CED7DD` on navy | Quieter text on navy (8.7:1); the package has no such token |
| `accent-on-dark` | `--il-brand-mint` | `#2BDFC2` | Rules, list markers and the success icon on navy (7.5:1); teal is 2.6:1 there |
| `focus-on-dark` | `--il-on-secondary` | `#FFFFFF` | The focus ring on navy; the focus blue is 2.2:1 there |
| `success` / `success-tint` | `--il-success` / `-bg` | `#146C43` / `#EDF9F2` | Success messages |
| `danger` / `danger-tint` | `--il-error` / `-bg` | `#B42318` / `#FFF1F0` | Errors (6.6:1 on white) |
| `caution` / `caution-tint` | `--il-warning` / `-bg` | `#92400E` / `#FFFBEB` | Warnings, overdue, drafts |
| `info` / `info-tint` | `--il-info` / `-bg` | `#075985` / `#EFF8FF` | Information |

Each status color passes AA as text on white and on its own tint; red, amber, green and blue keep their meanings, and none is the action teal. The brand's bright teal (`#00B5A5`), cyan and mint are for the logo and accents only: bright teal with a white label is 2.6:1.

**Forced colors** (Windows High Contrast, D182): the browser swaps every theme color for the reader's system colors, so a choice shown only by a teal rule or tint would vanish. Under `forced-colors:` the current nav item, the chosen tab, a chosen toggle and the chosen review action take `Highlight` (a chosen toggle's fill too, with `HighlightText` and `forced-color-adjust: none`), the other items' rules take `Canvas`, the Review queue's switch has a `ButtonText` edge and knob with a `Highlight` track when on, and the current Help link is underlined, its teal rule taking `Highlight`. These system color keywords are the one exception to "theme tokens only", and only under `forced-colors:`.

### Charts

Every mark has at least 3:1 contrast on white, and every count at least 4.5:1 on its bar. Verdict colors are painted from one map, `shared/verdictPaint.ts`, which the screen's charts, the downloaded summary and the tests read.

| Token | Brand token | Value | Use |
|---|---|---|---|
| `chart-team` | `--il-chart-1` | `#007F73` | The focus series (the team) |
| `chart-comparison` | `--il-text-secondary` | `#405A6D` | Similar teams, dashed |
| `chart-baseline` | `--il-border-control` | `#738998` | Baseline average, dotted |
| `chart-grid` | `--il-border` | `#D7E2E8` | Horizontal gridlines |
| `chart-improve` | `--il-chart-1` | `#007F73` | Meaningful improvement, with a white count |
| `chart-neutral` / `chart-neutral-edge` | `--il-border` / `--il-border-control` | `#D7E2E8` / `#738998` | No meaningful change: a pale fill with a slate edge, so it shows on white, and an ink count |
| `chart-mixed` | `--il-chart-3` | `#6D4BC3` | Mixed result: the package's chart purple, with a white count (6.1:1) |
| `chart-decline` | `--il-error` | `#B42318` | Decline: the error red, with a white count (6.6:1) |
| `chart-1` … `chart-6` | `--il-chart-1` … `-6` | `#007F73`, `#0868B2`, `#6D4BC3`, `#A34E00`, `#0B3554`, `#9B3C73` | Further categories, in the package's order |

Tooltip rows are ink, not their series color (Recharts' default), so a pale series stays readable. The verdict colors are chosen so color-blind readers can tell them apart too: under simulated protanopia, deuteranopia and tritanopia (Machado 2009 at full strength) every two of them stay at least 21.6 apart (CIEDE2000), and `tests/unit/brand.test.ts` fails below 15. Mixed result is the package's chart purple rather than an amber: any amber beside the red came within 6.3 under protanopia or deuteranopia (the warning amber was 4.7), because both sit on the red-yellow axis those readers lose. Verdict chips keep their status tones (Mixed result amber, Decline red): a chip carries its words, so its color is a second cue, while a bar's color is read against the key.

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
- Keep line length under about 80 characters: page ledes (18 px) `max-w-2xl`, reading paragraphs at 16 px `max-w-xl`, quiet notes and empty states (14 px) `max-w-xl`, 12 px notes `max-w-md`, the footer statement `max-w-xl`, page ledes balanced from 640 px (`sm:text-balance`; on phones balancing leaves ragged lines), with `text-pretty` so no paragraph ends on one word (D184).

### Spacing, shape, depth, layout

- **Spacing:** a 4 px base (Tailwind's scale): 4, 8, 12, 16, 24, 32, 48, 64.
- **Radius:** `radius-sm` 2 px for buttons, fields and chips (Gallup). `radius-md` 4 px is for toasts and the small Ask window (D168). Cards and sections are square.
- **Shadow:** `shadow-pop` is `0 3px 6px` in the brand's ink at Gallup's 16 % (`rgb(var(--il-text-rgb) / 0.16)`, so `theme.css` writes no color of its own, D169), from Gallup's sticky nav and menus. Use it only for the sticky header and things that float: menus, the notices panel, the demo bar's tab, the toast and the Ask widget's launcher and covering bar. `shadow-float` (ink at 12 % over 6 px and 16 % over 32 px) lifts the small Ask window alone, as floating chat windows are lifted (D168). Cards have no shadow.
- **Edges:** `shadow-edge-l` and `shadow-edge-r` are inset 1 px `line` hairlines for table columns pinned on phones. A sticky cell's own border stays where the cell started, so the edge is drawn inside the cell.
- **Rules and highlight:** Gallup's 3 px rules are `border-l-3`, `border-t-3` and `border-b-3`. `highlight` is the pale teal band (`brand-tint`) under the lower half of a key figure, one solid color, so every PDF viewer prints it as it is.
- **Container:** `max-w-page` 1232 px, as on gallup.com. Side padding is 24 px, and none from 1280 px.
- **Side column:** a screen with a main column and a side column uses `RAIL_GRID` (`primitives.tsx`): 320 px from lg and 380 px from xl, with a 32 px gap, so the column's edge stays put from screen to screen. Playbook's, which holds a chart, is 420 px; Check-ins' History column is 400 px and starts at xl, where its answer rows keep their width; Menu's side column starts at xl too (380 px), since its options table needs the full width at 1024 (D184).
- **Header:** a 36 px utility bar (the demo bar, which the reader may hide, D167), then a 52 px nav, as on gallup.com. The page's scroll padding clears the sticky header, so a jump to a field or section lands below it; on phones it follows the header's measured height, which takes a second row where the actions wrap (below 352 px with Log, and below 304 px without). Its bottom padding (160 px on phones, 120 px from 640 px) keeps a control that takes focus above the toast, which sits fixed at the bottom of the window (WCAG 2.4.11). Under 480 px tall (a phone turned sideways, 200 % zoom and more) the header stays at the page's top instead of sticking.
- **Motion:** color and background transitions of 150 ms with `ease-standard`. Since D199 (the owner's request for brief motion), a short set of entries and exits in `global.css`, opacity, clip-path and translations of 4 to 8 px only, with Material 3's curves (`ease-enter` `cubic-bezier(0,0,0,1)`, `ease-exit` `cubic-bezier(0.3,0,1,1)`) and Carbon-range durations (`--motion-fast` 150 ms, `--motion-base` 180 ms, `--motion-panel` 240 ms): a screen fades in as it opens (`#main > *`); menus, the command bar, the Correct and Stop panels and inline confirmations drop 4 px as they fade in (`motion-drop`); a toast rises 8 px (`motion-rise`); Loopy's small window grows out of its launcher's disc (`ask-grow`, clip-path) and closes back into it in 150 ms while inert (`ask-leave`, AskWidget's `useLeaving`), a covering view fades, a switch between views fades the new one in from 40 %, and the launcher fades back in; a disclosure's chevron (and a Show all toggle's) turns in 150 ms while its content opens at once, as gallup.com's accordions do; a toast inside Loopy drops from its bar instead. Loading skeletons stay still (D193). Nothing lifts on hover, no data, chart or number animates, buttons keep D166's look, and nothing moves on the landing page. The other movement is the Ask launcher's: let go after a drag, it slides in 150 ms from where it was dropped to the side it settles on, which shows where it went (D165). `prefers-reduced-motion` turns all transitions off and slows the loaders' spin to one turn in 6 s (`base.css`, which the app and the landing page share): transitions take no time at all, since any duration still shows a changed property's old value for a frame to a layout measured as it changes (D182).
- **Press:** touch screens never hover (Tailwind applies `hover:` only on devices that can), so every hover style has an `active:` twin that shows while a finger is down. Most repeat the hover's fill, rule or color; toggles and cards add a gray fill to their hover rule, and a primary button is white with its teal rule and label on hover and while pressed (D166). Hover and press never touch a disabled button: browsers match `:hover` and `:active` on one too, so the button recipes guard both with `not-disabled:`. A unit test holds every class list in `src` to this (`tests/unit/press-states.test.ts`).

## Components

| Component | Gallup treatment |
|---|---|
| Utility bar (demo bar) | White, with a 1 px bottom rule. Items are 11 px tracked capitals separated by thin rules: the workspace, the synthetic-data label, then at the right Help, Demo role and a 24 px up arrow, Hide demo bar (on phones it takes the first row's end, beside Help). Help, the current page on the Library for HR business partners and managers, takes a 2 px teal rule under it, never color alone (D197). It has no date (D167). Hidden, a 40 x 24 px tab with a down arrow, Show demo bar, hangs from the header's right end, white with a `line` edge, no top edge and the nav's shadow; it scrolls away with the page under the sticky header, and focus moves between the two controls. This browser remembers the choice for the account. |
| Main navigation | White with a 1 px rule and the nav shadow. Items are 14 px regular ink; the current item has a 3 px teal underline. A role that opens both Playbook and Leadership summary sees them as one item, Reports, with a row of two links (Playbook, Leadership summary) at the top of each (D193). Where the row scrolls sideways (below lg), a mouse or trackpad gets a thin scrollbar; touch screens hide it. |
| Primary button | Action teal (`brand`) with a white label (`on-primary`, 4.9:1), and 12 px medium tracked capitals. Under the pointer and pressed it turns white with its teal rule and a teal label (`brand-strong`, 5.3:1), and its look changes in no other case: the header's Log intervention is solid teal on every screen, whatever the page or the Ask widget shows (D166). Controls that keep their own size take the same colors (`buttonColors('primary')`: Log intervention, Switch, Ask). Disabled, every button variant but ghost takes the package's disabled pair (`disabled-fill` with `on-disabled`) instead of fading. |
| Secondary button | White with a 1 px teal border and ink text, in the same capitals. Hover and press add the pale teal tint (`brand-tint`, D166), as does an open panel's button (`aria-expanded`). |
| Inverse button | On a navy band: white with the teal border and ink text, taking the tint on hover and press as the secondary does. Its focus ring is white (`focus-on-dark`). |
| Ghost button | Teal text in capitals, no border. Hover and press add the teal tint and an underline (on a tinted panel the underline is what shows). Hover never restyles a disabled button. Disabled, its text takes `on-disabled`, with no fill; so do the text actions of Menu's table and Ask's suggested questions. A busy control that must keep showing its state, Review's switch while it saves and Ask's conversation list while an answer comes, fades instead. |
| Text link | Teal (`brand-strong`), 14 px semibold, followed by a chevron (›), with 2 px of padding so the target is at least 24 px tall; darker (`brand-hover`) and underlined on hover and press. Every link underlines on press as on hover (`base.css`). Text actions (Sign out, Menu's and the risk register's row actions, the inline disclosures) share Sign out's look (`TEXT_ACTION`); the landing page's text links copy `TEXT_LINK`. A chosen toggle (`TOGGLE_ON`, D166) has the selected pair's fill and text with an ink rule, so the choice shows by lightness as well as color, and its rule turns teal on hover and press. |
| Form field | `surface` fill with a 2 px `line-strong` bottom rule (the package's `border-control`, its token for input boundaries: 3.3:1 on the field) that turns the focus blue on focus, and red when the field is invalid. The label is an 11 px tracked capital kicker. Text is 16 px on phones, so iOS does not zoom, and 14 px from 640 px. Placeholders are `muted`. Only the top corners are rounded (`rounded-t-sm`), and the bottom rule sits on the square edge. The design hook's `border-accent-on-rounded` rule reads that rule as an accent stripe, so it is off in the 11 files that use the field (`.impeccable/config.json`, D69); check any new accent stripe on a rounded card in those files by eye. |
| Tabs | 14 px semibold. The current tab is ink with a 3 px teal underline; the others are muted. |
| Card | White and square, with a 1 px `line` border and no shadow. Use it only where content really is a card. The title is 20 px serif; a pre-title label is a quiet sentence-case line, not a kicker. |
| Page header | A teal kicker, a 39 px serif title (31 px on phones), and an 18 px light lede in ink. |
| Key number (stat tile) | A 3 px ink top rule, a kicker label, and a 52 px serif number on the pale teal highlight. A `compact` tile (a leader's unit figures) sits three to a row on every screen, on a subgrid so labels, figures and captions share their lines, with a 31 px figure on phones (D184). |
| Chip | Square-cornered and 12 px semibold, in a tinted fill with dark text in the matching tone (`on-brand-tint` on the teal tint). Words only: verdict and state chips carry no icon, wherever they appear. |
| Callout | The teal tint with a 3 px teal left rule, as in Gallup's "Trending Insights". |
| Table | Column headers are 12 px semibold sentence case, bottom-aligned over a 1 px ink rule. Rows are separated by 1 px `line` rules, and numbers use the sans with tabular figures. On phones a wide table scrolls inside its card, and its identifying column, its row actions or the column its readers came for (the leadership summary's Recommendation) stay pinned, with an edge hairline. A table that can hold nothing to focus scrolls in a `ScrollRegion`, whose box, while it scrolls, is a region named for the table, with a tab stop, so the keyboard can scroll it; a table with links or buttons is scrolled with the arrow keys from them. While a `ScrollRegion` scrolls, its edges fade where columns wait out of view, as the tab rows do; beside a pinned column the fade falls just inside it, and none crosses an editor kept in view (the Menu's option editor). Its focus ring, the global 2 px of `focus` inside its edge, is drawn by a frame above the fade and the pinned columns, so neither fades nor covers it. Two tables only a little wider than a narrow phone, Team results' items and Administration's accounts, pack closer as their card narrows (a container query on the card: 8 px between columns, and in the narrowest card 12 px edges, hyphenated headers and a mark or role that may wrap), so they fit a 320 px phone with the same words and type. The item table of a team whose latest survey is below the privacy minimum, whose "Not reportable" is wider than the column's words, still scrolls there (D137). |
| Quiet note, empty, loading | A plain `surface` panel with one icon in `muted`, and no rule. A page that loads its data first shows a still page-header skeleton (plain `surface` blocks at the kicker's, title's and lede's sizes, hidden from screen readers) over the loading note, so the page's start does not jump (D184). |
| Error | `danger` text with a 3 px `danger` left rule and one alert icon, on white, with no tint. With reduced motion the spinner turns slowly, one turn in 6 s. |
| Icons | Only where they carry meaning or mark a control: chevrons, the bell, search, alerts, the empty-state glyph, and one leading icon on a page's main actions (Log, Download, Print). No decorative glyphs beside labels, chips or list items, and none repeated down a list or table; the trash can on each row of Ask's Your conversations is that row's Delete button, a control rather than a glyph (D171). |
| Footer | White under a full-width 4 px teal rule, as on gallup.com: the logo and one 14 px paragraph, side by side from lg. The paragraph is the synthetic statement, then Gallup's notice, on every app screen (D193). Gallup content (the Library's Q12 items, Team results' item table, Discussion questions) repeats the notice beside it, by design (FR-14, FR-20; D67). |
| Wordmark | The brand package's horizontal logo for light surfaces, 200 px wide, as a decorative image, with "ImpactLoop" beside it as visually hidden text (see Brand). `<Wordmark compact />`, in the app's header, is 150 px wide below 640 px. |
| Toast | Navy (`utility`) with white text; the success icon is mint (`accent-on-dark`), and the dismiss button's ring is white. Ask's toasts show inside the Ask widget, under its bar, edged with a 2 px white ring so they never merge into the navy bar (D168); while the compact window is open, the app's own move to the other side of the window from 1000 px. |
| Ask widget | Ask lives in a floating window (D165). The launcher is a 60 px navy (`brand-deep`) disc with the brand's flat symbol at 48 px, `shadow-pop`, 24 px in from the bottom right (16 px on phones), lighter on hover and darker while pressed, a 2 px white ring that sits between it and the global focus outline, and a transparent 2 px border that draws its edge in forced colors; a mint dot (`accent-on-dark`) marks an answer that arrived while it was closed. The compact window is white, 400 px wide and 440 to 640 px tall, with 4 px corners, a 1 px `line` border and `shadow-float`, 24 px below the header at the launcher's side and height: placed high, the launcher gets a shorter window. Its bar is 52 px of the launcher's navy (`brand-deep`): the flat symbol at 48 px, "Loopy", the dialog's name (D170), as a white kicker, then 36 px white icon buttons (Move, Expand, Close) that take `brand-deep-hover` on hover and `brand-deep-active` pressed, with white focus rings (D168). The small window and the full screen under 640 px wide read as a chat (a full screen 640 px or wider keeps the Ask page's layout and white bar, as the expanded view does): an 18 px serif title and a 12 px lede in `ink-soft`, 14 px chat text, the suggested questions and earlier conversations under the greeting with 12 px muted labels, the answers on the open column with each team's result, chart or summary under Gallup's 3 px ink rule (never a card inside the window), and the question box docked at its foot over a 1 px rule from the first moment, with a 14 px field. The full screen on phones has the same chat under the same navy bar (56 px), with a 16 px field and the footer's statement ahead of the box, so the box stays docked to the end. While the reader looks at the conversation, its turns hold their place when the lists above them load. The dialog's own focus ring shows outside the small window's frame and inside a covering view. The expanded view is unchanged: white, covering the window, a strip with the synthetic-data label and Help (it goes with the demo bar), the bar on the page's 1232 px column with the nav shadow, the conversation as the Ask page laid it out, and the footer's statement under its 4 px teal rule. The Move menu is a menu panel (`shadow-pop`, 1 px `line`, 2 px corners) of 14 px items with a muted leading icon; a disabled item takes `on-disabled`, its icon too. Each row of Your conversations, in every view, ends in a delete button beside its link (D171): a 16 px trash can in `muted`, in a 36 px square that takes the `surface` fill and `ink` under the pointer and pressed, and fades with the links while an answer comes. It opens an inline confirmation in that row's place, the panel Administration's Add and Reset use: the `caution-tint` fill with a 3 px `caution` left rule (with tighter padding in the chat views), the question in semibold, one sentence in `ink`, the error under it if the deletion fails, and small Delete (primary) and Cancel (secondary) buttons. While Loopy answers, the question box's button shows the spinner alone, at the size it had beside the words (14 px in the small window, 16 px elsewhere), and stays at least as wide as it is with "Ask", so nothing moves; its name, "Loopy is answering", is visually hidden (D174). In every view the question box stays at the bottom while the conversation scrolls, as in any chat. |

## Brand

The ImpactLoop brand package v1.0.0 (D163) supplies the logo, the icons, the social card and the colors. Its files are
copied unmodified into `public/brand/` (`logos/`, `icons/`, `social/`); the package as delivered is kept out of git.

- **Logo:** the horizontal lockup for light surfaces (`/brand/logos/impactloop-horizontal-light.svg`) in the app's
  header and footer, the sign-in, welcome and error pages, and the landing page's header and footer. It is 200 px wide
  (26 px tall), within the package's recommended 194 to 260 px, except in the two headers on phones: there it is 150 px
  (20 px tall, its lettering 16 px from cap to descender), so the logo and the actions share the first row down to
  352 px; at 194 px they would wrap on 360 to 390 px phones, and the package's alternative, the symbol alone, would hide
  the name. The image is decorative (`alt=""`); "ImpactLoop" sits beside it as visually hidden text with
  `translate="no"`, so screen readers, the parity records and page translation read the name as before. Logos are
  images, not inline SVG: the gradient files share ids that would clash on one page.
- **Symbol:** `impactloop-symbol-gradient.svg`, 48 px wide (24 px tall, the package's smallest recommended size),
  beside Ask's replies from 640 px, level with their first line; phones hide it. On navy, the launcher and the bar of the
  small Ask window and the full screen carry the flat symbol, the package's version for dark surfaces (D168).
- **Not used here:** the stacked lockups, which the package suggests for sign-in. With the tagline at its 320 px
  minimum the sign-in page's button falls 56 px out of view on a 375 x 667 phone and keeps 7 px on a 1280 x 720 laptop;
  without it, at 200 px, the page grows 82 px. The horizontal lockup keeps the page as it was, with 103 px to spare on
  that phone (measured; `design-review/BRAND-RESULTS.md`). Also unused: the dark-surface lockups (no logo sits on navy)
  and the 2048 and 4096 px PNG masters, kept in `public/brand/` as the package's README asks (nothing downloads them).
- **Icons and metadata:** `favicon.svg` and `favicon.ico` (marked `32x32`, so browsers that read both prefer the SVG),
  `apple-touch-icon.png`, the Safari mask icon in action teal, `theme-color` navy (`#0B3554`), and
  `public/site.webmanifest`, the package's manifest fragment (name, colors and the 192, 512 and maskable icons; no
  start URL or display mode, so nothing becomes installable, as the README asks of a project without install
  behavior). `/favicon.ico` and `/apple-touch-icon.png` at the root are copies of the brand's, for browsers that ask for
  them by default. The ICO is marked `32x32` where the package's snippet says `any`, since Chrome picks an ICO marked
  `any` over the SVG.
- **Old addresses:** `/favicon.svg`, `/favicon-32.png` and `/og-image.png`, the files before the brand, answer 301 to
  their brand files (`MOVED_BRAND_FILES`, server/app.ts), so a browser or a link preview that kept one still gets a
  picture.
- **Social card:** `/brand/social/impactloop-og-1200x630.png` is the landing page's `og:image`.
- **Product icons:** lucide-react, unchanged, in `currentColor`.
- **Records:** `design-review/BRAND-RESULTS.md` holds the checks and measurements (contrast, simulated color
  blindness, the header from 300 to 1440 px, the screens before and after) and every design decision with its reason
  (D164); `design-review/ROLLBACK-brand.md` says how to undo the package.

## Landing page

The public page at `/` (`landing.html`, D159) follows the structure of Gallup's own product pages, Gallup Access
first (D162), drawn with this same system, so it and the app read as one product:

- **Styles:** `src/landing/landing.css` imports Tailwind for the classes in `landing.html` only, then `theme.css` and
  `base.css`, the base and component layers the app's `global.css` also imports, and the app's two fonts (preloaded).
- **Structure:**
  - The app's sticky header: the wordmark; from 64rem the section links How it works, Privacy and Pricing, below that
    Pricing alone; and the quiet header button, Sign in or Open app.
  - The hero: the page's one kicker and a centered serif title; from 80rem the copy on the left and a real verdict card
    on the right, ending on the page's right edge. Below that the copy and its buttons come first and the card after them,
    so a phone's first screen holds the title, the lede and Sign in (D184, after the reference hero in
    `design-review/refs/REFERENCES.md`; it was the card first, between the title and the copy, from D162).
  - Two navy bands (How It Works, and the AI) between white sections, with a 1 px `line` hairline between white
    sections.
  - The page ends on the gray (`surface`) Pricing band, its title and lede above the price card (as Gallup's closing
    band stacks), and the footer's teal rule. There is no closing band.
  - Two columns start only where every picture keeps its real size: the steps go four across, and the tiers sit beside
    Show your work, from 80rem; the role rows go side by side from 64rem.
  - Every account link (header, hero, price card, footer) reads Sign in, or Open app to the role's own first screen.
- **Navy bands:** `bg-brand-deep`, with text in `text-on-dark` and each heading `!text-on-dark` (base.css colors
  headings ink). Captions are `text-on-dark-muted`. Accents are mint (`accent-on-dark`, 7.5:1 on navy) for the rules
  and list markers, never teal (2.6:1).
- **Type:**
  - h1: `font-serif text-3xl sm:text-4xl lg:text-5xl leading-display`, Gallup's 52 px on a computer.
  - h2: `font-serif text-3xl lg:text-4xl leading-display`.
  - Statement h3s ("A verdict waits for enough evidence."): `font-serif text-2xl lg:text-3xl`.
  - Step, role and rule titles: `text-lg font-semibold` in the sans.
  - Reading text: `text-lg font-light text-ink`. Rule, tier and price text: `text-base`. Captions and footnotes: `text-xs`.
  - h1 and h2 are in Title Case, as gallup.com writes them; everything below is in sentence case.
- **Recipes:**
  - One solid teal button per view: `linkButtonClass('primary', 'md')`, Gallup's compact size, on the hero's and the
    price card's Sign in.
  - The stat row is the stat tile without its kicker, so the page keeps one: a 3 px ink rule, the serif number on the
    highlight, and a label that continues the number.
  - The four steps sit under 3 px mint rules with serif numerals, because they are a sequence.
  - The tiers sit under 3 px ink rules and use the app's TierBadge words.
  - The privacy groups have a 3 px teal left rule and no fill.
  - The price card is square, with a 1 px `line` border.
  - The text link with its chevron.
  - `tests/unit/landing.test.ts` checks the button, kicker and logo copies against the app's components.
- **Pictures:**
  - Real screens on the synthetic data (`npm run landing:shots`). Each crop is found from the screen's own content and
    never includes the app's header.
  - Each screen is taken at the width the page shows it at, so it appears at its real size: 1091 px for the hero's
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
  23rem to 25rem focus clears a header that wraps under wider text spacing. Printed, the navy bands keep their navy.

## Charts

These follow Gallup News:

- **Focus and context:** the focus series is `chart-team` teal; comparison and context are slate grays, dashed or dotted as their keys say.
- **Gridlines:** light horizontal gridlines only. No vertical gridlines, and no axis lines except the baseline.
- **Labels:** direct labels where possible (values in or beside bars). Legends use square swatches, above the chart and left-aligned. A count shows in its bar segment wherever its digits fit (7 px a digit, plus 2 px a side). A verdict bar chart narrower than 360 px (a phone) gives its category names a 120 px column instead of 160 px, so short segments keep their counts, as long as every name still fits its own row (`src/lib/chartLabels.ts`).
- **Type:** the title is 16 px bold sans. Ticks and labels are 12 px with tabular figures, in `muted`; category labels are 12 px in `ink`.
- **Titles and sources:** a title names the measure in plain words, as FR-09's fixed, plainly labeled charts require; the verdict or answer beside the chart states the finding. There is no "Source:" line: a method caption under the chart, where there is one, does that job, and the synthetic-data label is global (FR-26). FR-09 takes precedence over the redesign prompt's finding-stating titles and source notes (D68).
- **Wrapped labels:** labels that wrap (bar categories, and "After quarters" in the shaded band) are HTML in a `foreignObject`, so the browser wraps them in the real font. Recharts' own word measuring can read a stale 16 px style in Chrome and keeps those widths for the session. A band too narrow for "quarters" lends its label room up to the Start line and the chart's edge; with no quarter after the Start line there is no band, and no label.
- **Layers:** the after-start band is `brand-tint` under the gridlines. Layering uses only Recharts' default z-indexes (the band on the `grid` layer, the gridlines on `barBackground`). Any other z-index adds an SVG group with `tabindex="-1"`, which the parity inventory counts.
- **Print:** Recharts sizes a chart once, on screen, and print layout runs no script. A print rule in `src/styles/global.css` therefore shrinks a chart that is wider than its printed column to fit, keeping its proportions and labels; it never enlarges one. The chart's box then takes the drawing's height, so a shrunk chart leaves no gap under it. The leadership summary prints on two pages, with no section split across them (D74).
- **Recharts version:** pinned to exactly 3.10.1, since the label, layering and print rules rely on its internals (z-index layers, word measuring, the zero-size box inside `ResponsiveContainer`). Upgrade it only with a parity run and a fresh WebKit and print look: `npm run design:shoot -- <folder outside the repo> playbook,summary,IL-1042,ask-verdict,team-C --browser=webkit`, then again with `--media=print`.
- **WebKit and print check (November 1, 2026, ENG-14):**
  - **WebKit:** Playbook, the leadership summary, IL-1042, the Ask verdict and Mortgage Servicing were shot at 1440 and 390 px in Playwright's WebKit 27.2. On Windows this is a WebKit port, not Safari, and it draws text a little darker. Its layout matched Chromium's: the same page heights on desktop, the same X-axis ticks (every quarter on desktop; on phones every other one, where all of them would touch), and every wrapped label inside its box at 12 px (category names on one line, "After quarters" on two on a phone).
  - **Print:** the leader's summary was printed to PDF by Chromium (Letter and A4), and both engines rendered it with print styles. Before the print rule, a chart drawn at 460 px ran past its 364 px printed column: the last bar segment fell off the page, and the turnover chart's last tick ran into the unit table. Now both engines fit it to the column.
  - **Long names:** a 60-character menu name (the most FR-01 allows) wraps to three lines and reaches 4 to 5 px past its 36 px label box. It stays clear of shorter neighbours. Two such names in adjacent rows touch on Playbook (43 px rows) and keep 3 px apart on the summary (47 px rows); their text never overlaps.
  - **Server:** the production build did not load in WebKit over plain HTTP. helmet's default `upgrade-insecure-requests` made it request every script and style sheet over HTTPS, so the page stayed blank. That directive is now sent only when the app is served over HTTPS (`server/app.ts`).
- **Numbers:** rounded; percentages carry `%` on axes and labels.
- **Captions:** a method caption under a chart is 12 px in `muted`.
- **Accessibility:** every chart keeps its text alternative, the screen-reader table (R-17).

## Do and don't

- **Do:**
  - Use tokens only.
  - Use one teal accent per view, beside the header's Log intervention (D166).
  - Put a kicker above the page title and on the category line of a listed item.
  - Separate sections with rules and white space.
- **Don't:**
  - Add new hex values or one-off sizes.
  - Use gradients (other than those inside the logo files), glows, frosted glass or decorative shadows.
  - Put a kicker above every heading.
  - Set two colors in one headline.
  - Use number badges such as 01 or 02 on things that aren't a sequence.
  - Use hover lifts, entrance animations beyond D199's set (Motion, above), icons in colored circles, decorative icons beside text, or emoji.
  - Box a box: a framed panel inside a card, or a rule on a panel that already has a fill.

## How the design was checked

The redesign was checked with custom reviews instead of the Impeccable skill's own flow (init, then critique, audit and polish for each screen): eight critique reviews of the screens, then six visual reviews and three Web Interface Guidelines reviews of the result, alongside the parity suite and its axe runs. Impeccable's detector ran only in regex mode, through its edit and Stop hooks and once by hand over all of `src`, and there is no `PRODUCT.md`.

The UI pass of November 7, 2026 (D184) ran Impeccable's critique in its two isolated parts over all 50 shots at 1440, 1024, 768 and 390 px (`design-review/AUDIT.md`), including the page-level detector that D69 asked for: on the landing and sign-in pages by URL and on Home, Ask, Intervention detail, Playbook, the leadership summary, Log, Interventions, the Review queue and Administration through a DevTools port, at 1440 and 390 px. It found no contrast, tiny-text, overflow, occlusion or broken-image problem; its real findings, lines over about 90 characters and one-word last lines, were fixed as looks-only changes.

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
