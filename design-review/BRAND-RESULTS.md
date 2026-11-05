# Brand package: what changed, and how it was checked

The ImpactLoop brand package v1.0.0, on the branch `brand-package` (from `landing-page` at `34240dd`, saved as the tag
`pre-brand`), November 5, 2026. D163 applied it; D164 decided every open design point on the owner's behalf, at the
owner's request. Nothing was pushed or deployed: production still runs `deploy/vercel`. Rolling back is in
[ROLLBACK-brand.md](ROLLBACK-brand.md); the rules are in `DESIGN.md` (Color, Charts, Brand).

## Commits

| Commit | What it holds |
| --- | --- |
| `d5c136a` chore(brand) | The package's files in `public/brand/` (63 files, identical to its checksums) and its two token files, unmodified: `src/styles/impactloop.css` and `shared/impactloop.tokens.ts` |
| `39dadeb` style(brand) | The app and landing page on those tokens; the logo, icons and metadata; the charts and the downloaded summary; the tests |
| `452d98a` style(landing) | The landing page's 15 product pictures, taken again from the app |
| `65c3065` docs(brand) | D163 in `EXECUTION_PLAN.md`, `DESIGN.md`, the design-system skill, `CLAUDE.md`, `README.md`, `DEPLOYMENT.md` and these records |
| `06f3218` style(brand) | D164's changes: verdict colors, disabled controls, field boundaries, logo sizes, Ask's symbol, the old addresses' redirects, and their tests |
| The docs commit after it | D164 in the same documents, and the landing page's open points decided |

## What changed

- **Tokens:** `src/styles/impactloop.css` is the one place a color value is written. `src/styles/theme.css` keeps the
  app's names and points each at an `--il-*` token, so the 1,266 color-utility uses in `src/` and `landing.html`
  changed without being edited. The downloaded leadership summary reads `shared/impactloop.tokens.ts`. A unit test keeps
  the two token files equal and fails on a color value written anywhere else.
- **New names, where one meaning split in two:** `on-primary` (white labels on the teal fill), `primary-hover` and
  `primary-active`, `on-brand-tint` (text on the pale teal), `focus` (rings and focused fields), `selection` and
  `on-selection`, `accent-on-dark` (mint on navy), `focus-on-dark` (white rings on navy), `disabled-fill` and
  `on-disabled`, `chart-neutral-edge`, and `chart-1` to `chart-6`. Four unused names went: `brand-tint-strong`,
  `chart-navy`, `chart-teal` and `chart-gray`.
- **Actions:** the primary button, Switch, Ask's button and the header's Log are teal with white labels, darker on
  hover and press. Disabled, a button of any variant takes the package's disabled pair (`#647A89` on `#E4ECF0`, 3.75:1),
  as the package's own button example draws it, instead of fading to half (2.09:1); a text action takes the disabled
  text color alone. Review's switch while it saves, and Ask's conversation list while an answer comes, still fade: they
  must keep showing their state.
- **Fields:** every field's underline is the package's `border-control` (`line-strong`, 3.26:1 on the field and 3.65:1
  on the white below it), its token for input boundaries, and turns the focus blue on focus (5.16:1) and red when the
  field has a problem.
- **Other states:** selected toggles and the brand chip use the selected pair. The toast's success icon is mint, and
  its Dismiss and the inverse button get white rings. While the Log page works out the earliest verdict date, its note
  fades to 85 % instead of 60 %, so its text keeps 4.5:1 (4.96 on white and 4.56 on the pale teal, against 2.82 and 2.66
  at 60 %). Ask's list rules use the decorative separator.
- **Logo:** the horizontal lockup for light surfaces, shown as an image with `alt=""` beside the visually hidden word
  "ImpactLoop". It is 200 px wide (26 px tall), within the package's recommended 194 to 260 px, on the sign-in, welcome
  and error pages and in both footers. The two headers, whose phone row also holds the actions, keep 150 px below
  640 px. Ask's replies show the 48 px symbol from 640 px, level with their first line.
- **Icons and metadata:** the package's favicons, the Apple touch icon (copies also at `/favicon.ico` and
  `/apple-touch-icon.png`), the Safari pinned-tab icon, `theme-color` navy, `public/site.webmanifest` and the package's
  social card as the landing page's `og:image`. The old `favicon.svg`, `favicon-32.png` and `og-image.png` are gone from
  `public/`, and their addresses answer 301 to the brand files that replaced them.
- **Charts:** the team and Meaningful improvement are action teal, and comparisons are slate. No meaningful change is a
  pale fill with a slate edge and an ink count, Mixed result the package's chart purple and Decline its error red, all
  from one map (`shared/verdictPaint.ts`); counts on them are 4.5:1 or more. Tooltip rows are ink.
- **Landing page:** the dark bands are navy, with mint step rules and list markers.
- **Unchanged:** layout, type, spacing, copy, routes (but the three redirects), behavior, every ARIA record and control,
  the lucide icons, and the light-only page. The package's dark theme is in its token file but never applies.

## Checks

After D164, on the code as committed (`06f3218`):

| Check | Result |
| --- | --- |
| `npm test`, the project's fast check | Every step passes: type check; content check (no mock data, placeholder copy, leftover markers or causal wording); data check; 360 unit tests in 32 files; 528 integration tests in 30 files; the two live-model questions (the smoke test and IL-1042); 219 end-to-end tests in Chromium; parity |
| Parity | 100 pass. No ARIA snapshot, control inventory or axe record changed, and every axe record is still empty |
| End-to-end in Firefox, without the live-model tests | 218 pass; PDF printing, which only Chromium can do, is skipped by design. The landing page's "Sign in stays in view" test first failed at all five widths: Firefox scrolls one mouse-wheel event by a page at most (on a plain page too, 866 px of a 2400 px turn), so the test's single turn stopped at 670 px. It now turns the wheel four times, and the landing spec passes in Firefox and Chromium |
| Built CSS | Every new color variable and class is in the built stylesheets (Tailwind leaves out anything it does not detect) |
| Landing page pictures | Taken again after D164: byte for byte the same, as none of the 15 shows a changed element |
| Lighthouse 13.5.0 on the landing page (production build) | Mobile 95 / 100 / 100 / 100; desktop 100 / 100 / 100 / 100 (performance, accessibility, best practices, SEO); layout shift 0. Four of six attempts (three runs of both modes) stopped on Lighthouse's own trace error (NO_NAVSTART, "please run Lighthouse again"); each mode finished once, with the scores given here. The landing page's first record was mobile 96 |

D163's own run, before these decisions, was offline: 358 unit, 527 integration, 219 end-to-end on Chromium and 100
parity. Not run: `npm run verify:full`'s further live-model questions and its 198-question evaluation, which spend real
AI calls and read no color.

## Contrast

WCAG 2.2 ratios. `tests/unit/brand.test.ts` holds each pair, and axe found no contrast failure on any of the 90 screens.

| Pair | Ratio |
| --- | --- |
| White label on action teal; on hover; pressed | 4.90; 6.40; 8.48 |
| Link teal on white | 5.30 |
| Ink on white | 16.22 |
| Muted text on white; on gray | 5.61; 5.01 |
| A field's underline (`line-strong`) on the field gray; on white; the focus underline on the field gray | 3.26; 3.65; 5.16 |
| Selected text on the pale teal | 5.79 |
| Focus ring on white; on gray | 5.78; 5.16 |
| White on navy; white at 80 % on navy; mint on navy | 12.72; 8.71; 7.53 |
| Selection text on the selection color | 10.19 |
| Error on white; warning on its tint | 6.57; 6.84 |
| Disabled label on its gray; disabled text on white (both exempt from WCAG) | 3.75; 4.48 |
| Chart marks on white: team teal; Mixed purple; Decline red; the No meaningful change edge | 4.90; 6.10; 6.57; 3.65 |
| Counts on bars: white on teal; white on purple; white on red; ink on the pale gray | 4.90; 6.10; 6.57; 12.31 |
| Avoided: ink on teal; white on bright teal; focus blue on navy; teal on navy; a half-faded primary label | 3.31; 2.58; 2.20; 2.59; 2.09 |

## Color blindness

The four verdict colors under simulated color blindness (Machado 2009 at full strength), as CIEDE2000 differences:
above about 10 reads as clearly different side by side, below about 5 is easy to confuse.
`tests/unit/brand.test.ts` computes the same measure and fails if any two fall below 15 in any of the four visions.

| Pair | Normal | Protanopia | Deuteranopia | Tritanopia |
| --- | --- | --- | --- | --- |
| Meaningful improvement / No meaningful change | 38.6 | 31.4 | 34.5 | 35.7 |
| Meaningful improvement / Mixed result | 38.7 | 29.6 | 21.6 | 22.8 |
| Meaningful improvement / Decline | 55.8 | 23.6 | 28.5 | 58.3 |
| No meaningful change / Mixed result | 41.6 | 43.7 | 44.5 | 39.6 |
| No meaningful change / Decline | 53.0 | 56.3 | 46.0 | 53.3 |
| Mixed result / Decline | 40.7 | 50.6 | 55.4 | 38.4 |

D163 had painted Mixed result in the warning amber beside the error-border red: those two were 4.7 apart under
protanopia (Gallup's orange and red had been 17.3). Every amber in the package, beside either red, came within 6.3
under protanopia or deuteranopia, since both sit on the red-yellow axis those readers lose, so D164 moved Mixed result
to the package's chart purple (`chart-3`) and Decline to the error red. Verdict chips keep their status tones (Mixed
result amber, Decline red): a chip carries its words, while a bar's color is read against the key.

## Layout and responsiveness

- **90 screens before and after** (`npm run design:shoot`, at 1440 and 390 wide, after D164): the same layout on every
  screen. 83 pages are 2 or 3 px taller, the footer logo's own height (26 px at every width now, against the old
  wordmark's 24); the six pages one window tall are unchanged; and the Ask verdict screen at 1440 is 23 px taller, as the
  48 px symbol narrows the reply column enough for one long answer to wrap once more.
- **Main navigation at 1024 to 1440 px,** for all five roles: every item shows, and nothing scrolls out of view, though
  the logo is about 37 px wider than the old wordmark (161 px drawn, now 196 px in its 200 px box).
- **Phones, 300 to 400 px:** the logo and the header's actions share the first row down to 352 px with Log (HR business
  partner and people manager) and down to 304 px without. No page scrolls sideways.
- **The sign-in page with each logo the package offers for it,** measured: px between the Sign in button and the bottom
  of the window (negative: out of view).

  | Viewport | Horizontal, 200 px (chosen) | Stacked with tagline, 320 px | Stacked without tagline, 200 px |
  | --- | --- | --- | --- |
  | 320 x 568 | -25 | -156 | -106 |
  | 360 x 740 | +176 | +22 | +95 |
  | 375 x 667 | +103 | -56 | +22 |
  | 390 x 844 | +234 | +121 | +193 |
  | 768 x 1024 | +329 | +249 | +288 |
  | 1280 x 720 | +166 | +7 | +85 |
  | 1366 x 768 | +201 | +55 | +133 |
  | 1440 x 900 | +267 | +187 | +226 |

  On a 320 x 568 phone the button was already 18 px out of view with the first pass's 150 px logo; 200 px adds 7 px.
- **Focus,** measured after keyboard Tab: links on light surfaces get the 2 px focus blue; the inverse button on Home's
  navy band gets the 2 px white ring. The landing page's navy bands hold nothing that takes focus.
- **Landing page** at 1440 and 390, signed out: no console error and no failed request; its end-to-end tests check Sign
  in in view at 1440, 1024, 768, 390 and 320.

## Files served

On the production build, each answered 200 with its type: the favicons (`.ico`, `.svg`), the Apple touch icon, the
Safari pinned-tab icon, `/site.webmanifest` (`application/manifest+json`) and its three icons, the social card, both
logos, and the root `/favicon.ico` and `/apple-touch-icon.png`. The Vercel build copies all of `dist/` (so all of
`public/`) to the CDN and sends every other address to the Express function, so the deployed site serves the same
files. The removed `/favicon.svg`, `/favicon-32.png` and `/og-image.png` answer 301 to their brand files
(`MOVED_BRAND_FILES`, server/app.ts; an integration test checks each target exists). Every color in the downloaded
leadership summary is a package value.

## Decisions (D164)

Every point the first pass left open, decided on the owner's behalf on November 5, 2026, at the owner's request.

| Point | Decision | Reason |
| --- | --- | --- |
| Mixed result and Decline in charts | Changed: the package's chart purple and its error red | Every two verdict colors now stay 21.6 or more apart under each simulated color blindness; the amber and red were 4.7 under protanopia, and no package amber did better |
| Disabled controls | Changed: the package's disabled pair, instead of a half fade | The package's own button example uses it; the label reads at 3.75:1 instead of 2.09:1, and the token set is applied in full |
| Field boundaries | Changed: `border-control` (`line-strong`) instead of the secondary text color | The package's README puts input boundaries on `border-control`; it keeps 3:1, and the change to the focus blue on focus is now a change of lightness as well as of hue |
| Logo size | Changed: 200 px (the package's 194 to 260 px) wherever it fits; 150 px in the two headers on phones | At 194 px the header's actions would wrap on 360 to 390 px phones; the symbol alone, the package's other answer, would hide the name; at 150 px the lettering stands 16 px from cap to descender |
| Ask's symbol | Changed: 48 px, level with the reply's first line | The package's smallest recommended size; the first pass drew a 32 px symbol stretched down the reply, so it sat halfway down a long answer |
| Old icon and preview addresses | Changed: 301 to the brand files | A browser or a link preview that kept an old address gets the new picture instead of the sign-in page |
| Sign-in logo | Kept: the horizontal lockup | The stacked lockup with the tagline (the package's suggestion), at its 320 px minimum, puts the Sign in button 56 px out of view on a 375 x 667 phone and leaves 7 px on a 1280 x 720 laptop; without the tagline it adds 82 px. Both would change a page the brief keeps as it is |
| Page background | Kept: white (`surface`) | Gallup's design language; the package's `bg` (`#F5F8FA`) would leave the gray bands, fields and panels (`#EDF3F6`) at 1.05:1 against the page, under half the step white gives them (1.12:1), so the bands would all but vanish |
| Social card and browser color | Kept: the package's card and navy `theme-color` | Both are the package's own head snippet |
| Manifest | Kept: the package's fragment, with no start URL or display mode | The README asks not to add install behavior a project does not have |
| PNG masters | Kept in `public/brand/` | The README asks for `assets/` as delivered; nothing downloads them, so they cost no page any time |
| ICO marked `32x32` | Kept, where the package's snippet says `any` | Chrome picks an ICO marked `any` over the SVG |
| Verdict chips | Kept: Mixed result amber, Decline red | Status colors keep their meanings in chips, which carry their words |
| CLAUDE.md line 7 and rule 4 | Kept as reworded in D163 | The owner delegated the decision |
