---
name: gallup-design-system
description: ImpactLoop's Gallup design language in the ImpactLoop brand's colors and logo (D163). Final tokens, component recipes, chart rules, and the looks-only rules with how to check them. Use before any visual or UI change, new screen or component, chart, or restyle in src/, and when reviewing UI changes.
---

# Gallup design system for ImpactLoop

ImpactLoop keeps Gallup's design language (type, sizes, spacing, components, structure) in its own brand package's colors, logo and icons (D163). `DESIGN.md` has the sources and rationale. Color values live only in `src/styles/impactloop.css` (the brand package's `--il-*` tokens, unmodified); `src/styles/theme.css` names them for Tailwind and holds every other token. This skill is the working checklist.

## 1. Looks only

- **Never change behavior or content:**
  - text, features, routes, API calls, auth, form fields, validation or defaults;
  - control order, keyboard behavior, IDs, `data-*` attributes, or ARIA attributes;
  - which sections or controls exist.
- **Restyle, never hide or reword.** Typo and capitalization fixes are the only wording changes allowed; list each one in the change's report.
- **Decorative, `aria-hidden` glyphs** (icons, index numbers) may be restyled or replaced.
- **Approved changes are the one exception:** a behavior, ARIA or copy change the owner approved item by item (D62) may change the items above, and re-records the parity records of only the screens it touches (D63). PRD wording changes only as CNT-03's approved list allows.
- **Verify every change:**

  ```bash
  npm run build && npm run lint:content && npm run typecheck
  npm run test:parity                                  # ARIA snapshots, control inventories, axe: a looks-only change keeps them identical
  npm test                                             # the project's check; it resets db/verify-scratch.db, never db/impactloop.db
  npm run design:shoot -- after [filter]               # screenshots at 1440 and 390 into design-review/after/
  npm run parity:rerecord -- <screen keys>             # approved changes only: re-records those screens, then prints what changed
  ```

  A looks-only change never updates `tests/parity/baseline`: a difference there means usage changed, so revert it. An approved change re-records only its own screens (a key is a screen at both sizes, or one record such as `hrbp-menu-phone`), in its own commit after the code commit: `test(parity): re-record <screens> for <ID>`, listing every changed record. `npm run test:parity` must pass on the result. Axe counts may only go down, and the check fails when a screen has fewer failing elements than its record as well as more, so a fix lowers its records in the same change; a re-record that would raise a count keeps the record and fails. Look at the screenshots; don't judge a screen from code alone.

## 2. Tokens (use these only)

- **Fonts:**
  - `font-sans` is Archivo (Gallup's Aktiv Grotesk stand-in).
  - `font-serif` is Source Serif 4 at weight 600 for headings and display numbers.
- **Type scale:**

  | Class | Size | Use |
  |---|---|---|
  | `text-2xs` | 11 | Kicker |
  | `text-xs` | 12 | Caption, chip, tick |
  | `text-sm` | 14 | UI |
  | `text-base` | 16 | Body |
  | `text-lg` | 18 | Lede, light |
  | `text-xl` | 20 | Card title, serif |
  | `text-2xl` | 24 | Section title, serif |
  | `text-3xl` | 31 | Phone page title |
  | `text-4xl` | 39 | Page title |
  | `text-5xl` | 52 | Display number |

  Never write `text-[13px]`, other arbitrary sizes, or new hex values.
- **Color** (light only; values from the brand package, never typed in a component):
  - Text: `ink` `#0B2235` (navy-toned), `ink-soft` `#405A6D`, `muted` `#526B7A`.
  - Lines and surfaces: `line` `#D7E2E8` (decorative separators only), `line-strong` and `subtle` `#738998` (control boundaries, 3:1: every field's underline, unselected toggles), `surface` `#EDF3F6`, `canvas` white (the page stays white).
  - Teal: `brand` `#007F73` (action fills, outline rules, current-item underlines, accent rules) with `on-primary` white labels (under the pointer and pressed a solid teal button turns white with its teal rule and a `brand-strong` label, D166; `primary-hover` / `primary-active` are left to Review's switch track); `brand-strong` `#00796E` (links, kickers); `brand-hover` `#005F57` (hovered or pressed link text and text actions); `brand-tint` `#E7F7F3` (callouts, selected fills, highlight) with `on-brand-tint` `#006B62` for text on it.
  - Focus and selection: `focus` `#0868B2` (rings, field focus rules); `selection` / `on-selection`.
  - Disabled: `disabled-fill` `#E4ECF0` with `on-disabled` `#647A89` (the package's pair, 3.75:1) for disabled buttons; text actions take `on-disabled` alone. Never fade a disabled control; only a busy control that must keep showing its state fades.
  - Navy: `brand-deep` and `utility` `#0B3554` (bands, toast, avatar) with `on-dark` white, `on-dark-muted`, `accent-on-dark` mint `#2BDFC2` and `focus-on-dark` white.
  - Status: `success`, `danger`, `caution`, `info`, each with a `-tint`; they keep their meanings and are never the action teal.
  - Forced colors (D182): a choice shown only by color (the current nav item, a chosen tab, toggle or review action, a switch that is on) also gets a `forced-colors:` style in system colors (`Highlight`, `HighlightText`, `Canvas`, `CanvasText`, `ButtonText`), the only place a component may name a color outside the tokens.
- **Charts:** `chart-team` and `chart-improve` `#007F73`; `chart-comparison` `#405A6D` (dashed); `chart-baseline` `#738998` (dotted); `chart-neutral` `#D7E2E8` with `chart-neutral-edge` `#738998`; `chart-mixed` `#6D4BC3` (the package's chart purple); `chart-decline` `#B42318` (error red); then `chart-1` to `chart-6`, the package's order. Paint verdicts from `shared/verdictPaint.ts`; every two verdict colors stay 15 or more apart (CIEDE2000) under simulated color blindness (`tests/unit/brand.test.ts`), so never put an amber beside the red.
- **Shape and depth:** `rounded-sm` (2 px) for controls and chips. Cards are square. `shadow-pop` only on the sticky nav, menus and popovers, and `shadow-float` only on the small Ask window (D168), both in the brand's ink through `--il-text-rgb` (no `rgba(0, 0, 0, …)`: `tests/unit/brand.test.ts` refuses any rgb() or hsl() literal outside the token files, D169). `shadow-edge-l` and `shadow-edge-r` are the hairline edges of table columns pinned on phones (a sticky cell's own border does not move with it).
- **Tracking:** `tracking-kicker` (0.1em), for capitals only.
- **Leading and rules:** `leading-display` (1.1) for page titles and display figures; Gallup's 3 px rules are `border-l-3`, `border-t-3` and `border-b-3`; `highlight` is the pale teal band (`brand-tint`) under key figures. Never write `[3px]`-style arbitrary values for these.
- **Layout:** `max-w-page` 1232 px; 52 px nav; 4 px spacing grid; a side column takes `RAIL_GRID` (`primitives.tsx`: 320 px from lg, 380 px from xl), never its own width, except Playbook's 420 px chart column, Check-ins' 400 px History column from xl, and Menu's rail from xl only (D184).
- **Measure:** ledes `max-w-2xl text-balance`, 16 px reading paragraphs and 14 px notes `max-w-xl`, 12 px notes `max-w-md`, paragraphs `text-pretty` (D184).

## 3. Component recipes

| Element | Classes or rule |
|---|---|
| Page kicker (one per page) | `<Eyebrow tone="brand">`: 11 px, 600, tracked capitals, teal |
| List-item category line | `<Eyebrow>` (ink-soft); the only other place for capitals |
| Pre-title label in a card or section | `text-xs font-semibold text-muted`, sentence case, never a kicker |
| Page title | `font-serif text-3xl sm:text-4xl leading-display`, weight 600 |
| Lede | `text-lg font-light text-ink` |
| Section title | `font-serif text-2xl`; card title `font-serif text-xl` |
| Primary button | `<Button>`: `bg-brand text-on-primary border-brand`, capitals `tracking-kicker font-medium`; under the pointer and pressed white with the teal rule and a `brand-strong` label (`not-disabled:hover:` and `not-disabled:active:`, since browsers match both on a disabled button), and no other change, ever: no page, mode or widget restyles a button (D166, retiring D45's quiet header shortcut). A control with its own size takes `buttonColors('primary')` (the header's Log intervention, Switch, Ask's button); disabled, `<Button>` draws the disabled pair itself |
| Secondary button | `variant="secondary"`: white with a 1 px `brand` border and ink text; `brand-tint` on hover and press, and while its panel is open (`aria-expanded:bg-brand-tint`) |
| Inverse button | `variant="inverse"`, on a navy band: white with the `brand` border and a white focus ring, `brand-tint` on hover and press |
| Link drawn as a button | `<ButtonLink>`, or `linkButtonClass(variant, size)` on a plain `<a>` such as a download |
| Text link | `<TextLink>`: `text-brand-strong` 14 px semibold, then a chevron; `brand-hover` and underlined on hover and press (every link underlines on press too, `base.css`). Text actions take `TEXT_ACTION` (Sign out's look), a ghost button's press underlines as its hover does, and a chosen toggle takes `TOGGLE_ON` (the selected pair's fill and text with an ink rule, teal on hover and press: the choice never shows by color alone) |
| Demo bar (D167) | The utility bar in `AppShell.tsx` (`DemoBarPlace`, state in `src/lib/demoBar.tsx`): the workspace, `Synthetic data`, Help, Demo role and a `size-6` up arrow, Hide demo bar, after a `line` rule (on phones pinned to the first row's end); no date. Hidden, a 40 x 24 px tab (Show demo bar) hangs from the header's right end at `top-(--header-height)`, white, `line` edge without a top, `shadow-pop`, `z-20` under the sticky header; `--chrome-top` counts it, so the Ask widget keeps clear. Focus moves to the control that undoes the toggle; the choice is kept per account in this browser (`impactloop.demobar.<user id>`). The covering Ask views' strip goes with the bar |
| Field | Label in tracked capitals; the control is `bg-surface border-0 border-b-2 border-line-strong rounded-t-sm focus:border-focus normal-case tracking-normal`, with `text-base sm:text-sm` (no iOS zoom), `placeholder:text-muted` and `aria-[invalid=true]:border-danger` |
| Card | `<Card>`: `border border-line bg-canvas`, square, no shadow; only where content really is a card |
| Callout | `border-l-3 border-brand bg-brand-tint` |
| Quiet note, empty or loading state | `flex items-start gap-3 bg-surface p-4` with one `text-muted` icon; no rule (a filled panel never also gets a rule) |
| Error | `flex items-start gap-2 border-l-3 border-danger text-danger` with an `AlertCircle` icon, on white: no `bg-danger-tint` |
| Table | Header `text-xs font-semibold text-ink` in sentence case over `border-b border-ink`; rows `border-b border-line`; numbers `tabular` in the sans |
| Key number | `<StatTile>`: serif `text-5xl` 600 with `highlight` (the pale teal band) under a 3 px ink rule |
| Logo | `<Wordmark />` (the brand package's horizontal logo, 200 px, `alt=""`, with "ImpactLoop" as visually hidden text); `<Wordmark compact />` only in a header whose phone row also holds actions (150 px below 640 px); `<LoopMark />` is the 48 px symbol, aligned with `items-start` so its row never stretches it. Never inline the logo SVGs, recolor them or draw a new mark |
| Chip | `<Chip>`: square, 12 px semibold, a tinted fill with the tone's text color; words only, no icon (verdict chips use `VerdictBadge`'s tones) |
| Pinned column (phone tables) | `max-sm:sticky max-sm:left-0` or `max-sm:right-0`, `bg-canvas`, and `max-sm:shadow-edge-r` or `max-sm:shadow-edge-l` |
| Icons | Only where they mean something or mark a control (chevrons, bell, search, alerts, empty states, one leading icon on main actions); never repeated down a list or table, except as a row's own icon button (Your conversations' Delete, `Trash2`, D171) |
| Ask widget (D165, D168, D170, D171, D174) | `src/components/ask/AskWidget.tsx`: a `bg-brand-deep` launcher disc with the flat symbol and `shadow-pop`; a compact window (`border border-line rounded-md shadow-float`, 400 x 440 to 640 px, 24 px under the header) or a covering view (`inset-0`). The compact window's and the full screen's bar is navy (`bg-brand-deep`, the flat symbol, "Loopy" in `!text-on-dark`, the dialog's name in `#ask-widget-title` (D170), `iconButton(true)`: white icons, `brand-deep-hover` / `-active`, `focus-visible:outline-focus-on-dark`); the expanded view's stays white. `AskChat` draws the small window and the full screen under 640 px wide as a chat (`chat`, from the widget's `isChat`; a wider full screen keeps the page layout): 18 px title, 12 px lede, 14 px text (`@max-[40rem]/ask:text-sm leading-normal`), the suggestions and conversations under the greeting (both copies mounted, one hidden, so focus hands over to the twin), every rich answer block under the 3 px ink rule with no card frame, and the question box docked last (`mt-auto`, sticky). `AskChat` lays out by the window (`@container/ask`): use `@min-[40rem]/ask:`, `@min-[64rem]/ask:` and `@max-[40rem]/ask:` there, never viewport breakpoints, and in shared files (`verdict.tsx`) only add `/ask` overrides beside the viewport ones. Your conversations (`Conversations` in `AskChat.tsx`, drawn in both layouts) makes each row a flex row: the `<Link>` (`flex-1`, unchanged) and after it, never inside it, a 36 px square icon button (`Trash2` at 16 px, `text-muted`, taking `bg-surface` and `text-ink` under the pointer and pressed, the app's focus ring; `aria-label` "Delete conversation: {title}"; while `busy`, `aria-disabled` with the links' `opacity-50 cursor-not-allowed`). It opens Administration's inline confirmation in the row's place (D171): `role="group"` named by its question, `border-l-3 border-caution bg-caution-tint`, compact padding in the chat views, the sentence as Delete's `aria-describedby` and an error under it with `role="alert"`, then `size="sm"` primary Delete and secondary Cancel; one at a time, its state in `AskChat` so both renderings share it, ids from `useId` in each rendering; Escape in it cancels (`preventDefault`, so the widget stays open), and while `busy` it stays with Delete disabled. While `busy`, the submit button holds only `Loader2` (`animate-spin`, `h-3.5 w-3.5` in the small window, `h-4 w-4` elsewhere) and an `sr-only` "Loopy is answering", keeping at least its width with Ask and `cursor-wait`, and the polite live region says "Loopy is answering." (D174). The window grows out of the launcher's disc and closes back into it while inert, and the launcher's settle slide stays; all of it stops with reduced motion (D199). |

## 4. Charts (Gallup News)

- **Series:** the focus series is `chart-team` teal; comparisons are slate grays, keeping the dash patterns their keys describe.
- **Gridlines:** light horizontal gridlines only, with no vertical gridlines and no extra axis lines.
- **Labels:** values go directly in or beside bars, in white on teal, purple and red, and in ink on the pale gray of no change (`shared/verdictPaint.ts`). Tooltip rows are ink. A count shows wherever its digits fit (7 px a digit plus 4 px); narrower means no label. Verdict bars narrower than 360 px give category names a 120 px column instead of 160 (`src/lib/chartLabels.ts`).
- **Legends:** square swatches above the chart.
- **Type:** the title is `text-base font-bold`; ticks are 12 px `muted`; category labels are 12 px `ink`; the drawing's wrapper is `tabular`.
- **Wrapped labels:** render them as HTML in a `foreignObject` (see `CategoryTick`), never with Recharts `<Text width>`: its word measuring can read a stale 16 px style in Chrome and caches it.
- **Layers:** use only Recharts' `DefaultZIndexes`. Any other z-index adds an SVG group with `tabindex="-1"`, which changes the parity inventory.
- **Print and upgrades:** a print rule in `src/styles/global.css` shrinks a chart to its printed column. Recharts is pinned to 3.10.1: an upgrade needs a parity run and a fresh WebKit and print look (`DESIGN.md`, Charts).
- **Accessibility:** keep every chart's screen-reader table and caption. The drawing stays `aria-hidden`.

## 5. Avoid (AI tells)

- Gradients and glows, frosted glass, and decorative shadows.
- Hover lifts, and entrance animations beyond D199's set (`global.css`: `#main > *` fade, `motion-drop`, `motion-rise`, `ask-grow`/`ask-leave`, a disclosure's chevron turning (`transition-transform`) while its content opens at once); skeletons stay still; never animate data, charts or numbers.
- Icons in tinted circles, sparkle or "magic" icons, and decorative glyphs beside labels, chips or list items.
- Capitals above every heading.
- Two-color headlines.
- 01/02/03 badges on things that aren't a sequence.
- Emoji.
- Identical boxed cards for everything: prefer rules, white space and Gallup's `surface` bands.

## 6. Accessibility floor

- **Contrast:** text at least 4.5:1, or 3:1 for large text and UI parts.
- **Focus:** a visible focus ring everywhere (`:focus-visible`, 2 px `focus`; white, `focus-on-dark`, on navy).
- **Targets:** at least 24×24 px.
- **Press:** every `hover:` style has an `active:` twin, since touch screens never hover; on buttons both are `not-disabled:` (browsers match `:hover` and `:active` on a disabled button).
- **Motion:** brief, from D199's tokens only (`ease-enter`, `ease-exit`, `--motion-fast` 150 ms, `--motion-base` 180 ms, `--motion-panel` 240 ms), opacity, clip-path or a 4 to 8 px translation, never a transform on a box something measures. A new transition sits inside `prefers-reduced-motion: no-preference` (global.css) or is a utility transition that base.css's reduced-motion 0 s already stops; any `animation` must be `motion-safe:` or inside that block. Reduced motion turns motion off, except the loaders' spin, which slows to one turn in 6 s (D197).
- **Layout:** no horizontal page scroll at 390 px.
- **axe:** no new violations, and a fix lowers its screen's record (the parity suite checks both).
