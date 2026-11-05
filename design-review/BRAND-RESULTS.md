# Brand package: what changed, and how it was checked

The ImpactLoop brand package v1.0.0 (D163), applied on the branch `brand-package` (from `landing-page` at `34240dd`,
saved as the tag `pre-brand`) on November 5, 2026. Nothing was pushed or deployed: production still runs
`deploy/vercel`. Rolling back is in [ROLLBACK-brand.md](ROLLBACK-brand.md); the rules are in `DESIGN.md` (Color, Charts,
Brand).

## Commits

| Commit | What it holds |
| --- | --- |
| `d5c136a` chore(brand) | The package's files in `public/brand/` (63 files, identical to its checksums) and its two token files, unmodified: `src/styles/impactloop.css` and `shared/impactloop.tokens.ts` |
| `39dadeb` style(brand) | The app and landing page on those tokens; the logo, icons and metadata; the charts and the downloaded summary; the tests |
| `452d98a` style(landing) | The landing page's 15 product pictures, taken again from the app |
| The docs commit after them | `DESIGN.md`, the design-system skill, `CLAUDE.md`, `README.md`, `DEPLOYMENT.md`, D163 and these records |

## What changed

- **Tokens:** `src/styles/impactloop.css` is the one place a color value is written. `src/styles/theme.css` keeps the
  app's names and points each at an `--il-*` token, so the 1,266 color-utility uses in `src/` and `landing.html`
  changed without being edited. The downloaded leadership summary reads `shared/impactloop.tokens.ts`. A unit test keeps
  the two token files equal and fails on a color value written anywhere else.
- **New names, where one meaning split in two:** `on-primary` (white labels on the teal fill), `primary-hover` and
  `primary-active`, `on-brand-tint` (text on the pale teal), `focus` (rings and focused fields), `selection` and
  `on-selection`, `accent-on-dark` (mint on navy), `focus-on-dark` (white rings on navy), `chart-neutral-edge`, and
  `chart-1` to `chart-6`. Four unused names went: `brand-tint-strong`, `chart-navy`, `chart-teal` and `chart-gray`.
- **Components:** the primary button, Switch, Ask's button and the header's Log are teal with white labels, darker on
  hover and press. Fields turn the focus blue on focus. Selected toggles and the brand chip use the selected pair. The
  toast's success icon is mint, and its Dismiss and the inverse button get white rings. While the Log page works out the
  earliest verdict date, its note fades to 85 % instead of 60 %, so its text keeps 4.5:1 (4.96 on white and 4.56 on
  the pale teal, against 2.82 and 2.66 at 60 %). Ask's list rules use the decorative separator.
- **Logo:** the horizontal lockup for light surfaces is shown as an image with `alt=""` beside the visually hidden word
  "ImpactLoop". It is 150 px wide on phones and 200 px from 640 px, in the app's header and footer, the sign-in,
  welcome and error pages and the landing page. The symbol sits beside Ask's replies.
- **Icons and metadata:** the package's favicons, the Apple touch icon (copies also at `/favicon.ico` and
  `/apple-touch-icon.png`), the Safari pinned-tab icon, `theme-color` navy, `public/site.webmanifest` and the package's
  social card as the landing page's `og:image`. The old `favicon.svg`, `favicon-32.png` and `og-image.png` are gone,
  and the screenshot script no longer makes icons or a social card.
- **Charts:** the team and Meaningful improvement are action teal, and comparisons are slate. No meaningful change is a
  pale fill with a slate edge and an ink count, Mixed result is amber and Decline is red, all from one map
  (`shared/verdictPaint.ts`). Tooltip rows are ink.
- **Landing page:** the dark bands are navy, with mint step rules and list markers.
- **Unchanged:** layout, type, spacing, copy, routes, behavior, every ARIA record and control, the lucide icons, and the
  light-only page. The package's dark theme is in its token file but never applies.

## Checks

Every check ran offline: `AZURE_OPENAI_ENDPOINT` pointed at a closed local port, so no test reached the model.

| Check | Result |
| --- | --- |
| Build, type check, content check, data check | Pass |
| Unit tests | 358 pass in 32 files, including `tests/unit/brand.test.ts` (12) |
| Integration tests | 527 pass in 30 files |
| End-to-end, Chromium, without `@live` | 219 pass |
| Parity | 100 pass. No ARIA snapshot, control inventory or axe record changed, and every axe record is still empty |
| Landing end-to-end again, after the new pictures | 33 pass, axe included |
| Lighthouse 13.5.0 on the landing page (production build) | Mobile 95 / 100 / 100 / 100; desktop 100 / 100 / 100 / 100 (performance, accessibility, best practices, SEO); layout shift 0. The landing page's earlier record was mobile 96 |

Not run: `npm test`'s two live-model questions, which spend real AI calls and read no color, and the full check
(Firefox and the evaluation suite).

## Contrast

WCAG 2.2 ratios. `tests/unit/brand.test.ts` holds each pair, and axe found no contrast failure on any of the 90 screens.

| Pair | Ratio |
| --- | --- |
| White label on action teal; on hover; pressed | 4.90; 6.40; 8.48 |
| Link teal on white | 5.30 |
| Ink on white | 16.22 |
| Ink-soft on the field gray (the field's underline) | 6.46 |
| Muted text on white; on gray | 5.61; 5.01 |
| Control boundary (`line-strong`) on white; on gray | 3.65; 3.26 |
| Selected text on the pale teal | 5.79 |
| Focus ring on white; on gray | 5.78; 5.16 |
| White on navy; white at 80 % on navy; mint on navy | 12.72; 8.71; 7.53 |
| Selection text on the selection color | 10.19 |
| Error on white; warning on its tint | 6.57; 6.84 |
| Chart marks on white: team teal; Decline red; the No meaningful change edge | 4.90; 4.83; 3.65 |
| Counts on bars: white on red; white on amber; ink on the pale gray | 4.83; 7.09; 12.31 |
| Avoided: ink on teal; white on bright teal; focus blue on navy; teal on navy | 3.31; 2.58; 2.20; 2.59 |

## Color blindness

The four verdict colors under simulated color blindness (Machado 2009 at full strength), as CIEDE2000 differences:
above about 10 reads as clearly different side by side, below about 5 is easy to confuse.

| Pair | Normal | Protanopia | Deuteranopia | Tritanopia |
| --- | --- | --- | --- | --- |
| Meaningful improvement / No meaningful change | 38.6 | 31.4 | 34.5 | 35.7 |
| Meaningful improvement / Mixed result | 46.6 | 24.7 | 28.3 | 54.9 |
| Meaningful improvement / Decline | 57.3 | 21.2 | 30.8 | 59.9 |
| No meaningful change / Mixed result | 53.0 | 55.6 | 48.8 | 55.0 |
| No meaningful change / Decline | 47.6 | 49.5 | 40.5 | 48.4 |
| Mixed result / Decline | 16.0 | **4.7** | 12.7 | 15.5 |

Gallup's orange and red were 17.3 apart under protanopia. None of the package's other ambers and reds does better:
every pair of them that is further apart under protanopia is 6.3 or less apart under deuteranopia, the commoner kind.
In each bar, the fixed order, the key, the tooltip and the screen-reader table still tell Mixed result from Decline.

## Layout and responsiveness

- **90 screens before and after** (`npm run design:shoot`, at 1440 and 390 wide): the same layout on every screen. Page
  heights differ only by the footer logo's own height, which follows the logo's proportions: 2 to 3 px taller at 1440
  and 4 to 5 px shorter at 390 (84 pages). The six pages one window tall are unchanged.
- **Main navigation at 1024 to 1440 px**, for all five roles: every item shows; nothing scrolls out of view, though the
  logo is about 37 px wider than the old wordmark (161 px drawn, now 196 px in its 200 px box), so the items start
  37 px further right.
- **Phones, 300 to 400 px:** the logo and the header's actions share the first row down to 352 px with Log (HR business
  partner and people manager) and down to 304 px without. No page scrolls sideways.
- **Focus, measured after keyboard Tab:** links on light surfaces get the 2 px focus blue; the inverse button on Home's
  navy band gets the 2 px white ring. The landing page's navy bands hold nothing that takes focus.
- **Landing page** at 1440 and 390, signed out: no console error and no failed request; its end-to-end tests check
  Sign in in view at 1440, 1024, 768, 390 and 320.

## Files served

On the production build, each answered 200 with its type: the favicons (`.ico`, `.svg`), the Apple touch icon, the
Safari pinned-tab icon, `/site.webmanifest` (`application/manifest+json`) and its three icons, the social card, both
logos, and the root `/favicon.ico` and `/apple-touch-icon.png`. The removed `/favicon.svg`, `/favicon-32.png` and
`/og-image.png` answer 302 to the sign-in page, as any unknown path does for a visitor who is signed out. Every color in the downloaded leadership summary is a
package value.

## Decisions for the owner

1. **Sign-in logo:** the horizontal lockup, as in the header. The stacked lockup with the tagline would stand 116 px
   tall at the same width, against 26 px, and push the form about 90 px down.
2. **Phone logo:** 150 px wide (20 px tall), so the header keeps one row down to 352 px.
3. **White page:** the page and cards stay `surface` white, as Gallup's are, rather than the package's `bg` (`#F5F8FA`).
4. **Social card:** the package's card, with its tagline "Measure. Act. Learn. Improve.", replaces the landing page
   screenshot. A link shared before keeps the old image address, which now answers 302, until the site is scraped again.
5. **Browser color:** `theme-color` is navy (`#0B3554`), as the manifest is.
6. **Manifest:** added from the package's fragment, without a start URL or display mode, so nothing becomes installable.
7. **Mixed result and Decline:** amber and red from the package's status colors, 4.7 apart under protanopia (above).
8. **Disabled controls:** unchanged at half opacity, which WCAG exempts (a primary button's white label is 2.09:1). The
   package's disabled pair would give 3.75:1.
9. **PNG masters:** the 2048 and 4096 px PNGs stay in `public/brand/` as delivered, so they deploy though no page uses
   them (2.1 MB of the folder's 3.4 MB).
10. **CLAUDE.md:** line 7 and rule 4 now name the brand package as the source of colors, the logo and the icons.
