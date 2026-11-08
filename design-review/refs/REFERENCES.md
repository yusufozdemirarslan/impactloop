# Layout references for the November 7, 2026 pass

Browsed headless with Playwright on 2026-11-07 (`design-review/refs/` holds the captures; only this file is committed). Layout only: no color, font, text, logo, image or code was taken from either site.

## Hero: Attio

- Gallery entry: https://supahero.io/hero/attio (live site: https://attio.com/). Capture: `hero-attio.png`.
- Why this one: light theme, generous white space, a short plain headline with one supporting line, one solid and one outline button, and a real product screen (a data table), no 3D art, video or gradient. A B2B data product, as ImpactLoop is.
- Considered and not chosen: Teamcamp (same pattern, but with decorative gradient washes; `hero-teamcamp-considered.png`), Ramp and Retool (dark), Notion Calendar (floating decorative icons), Tally (illustration rather than a product screen).

Traits borrowed:

1. **Headline proportions:** the headline is the largest thing on the page by a wide step, set tight (display leading), in at most two balanced lines that span about 60 % of the content width.
2. **Supporting text measure:** the line under the headline is set noticeably smaller and lighter, at a narrow measure (about 45 to 60 characters a line), so it reads as one thought.
3. **Button hierarchy:** one solid primary and one quieter secondary, the same height, about 8 to 24 px apart, directly under the supporting text, never competing with each other.
4. **Rhythm:** roughly 24 px from headline to supporting text, 32 px to the buttons, and a larger step (64 px or more) before the product screen, so the text block reads as one unit.
5. **Screenshot framing:** the real product screen sits on the page's grid, edged by a 1 px hairline with no shadow or device mockup, cropped to its most readable part.

## Header: Tabs

- Gallery entry: https://www.navbar.gallery/navbar/tabs, from the "Simple" style (https://www.navbar.gallery/style/simple, which listed three entries; Tabs is the only B2B product). Live site: https://www.tabs.com/. Capture: `navbar-tabs.png`.
- No entry in the Simple style has app-style tabs, so the app's main navigation keeps Gallup's 3 px current-item underline (DESIGN.md) and takes only the proportions below.

Traits borrowed:

1. **Three groups:** the logo at the left, a few links, and the account controls at the far right, each group vertically centered on one line.
2. **Height and edge:** a compact bar (about 52 to 64 px) closed by a single hairline.
3. **Quiet links:** links in the regular text weight and size; the current item is marked clearly but without a filled pill.
4. **A clear, not loud, action:** the right-hand action is a compact outline button (about 36 px tall), not a solid fill, so it never outweighs the page's own primary action.
5. **Spacing:** even gaps between the links, and a larger gap between the links and the action.

## How they apply here

The landing page's header already follows the Tabs pattern (logo, three section links, a 36 px outline Sign in), and its hero already pairs one solid button with one text link beside a real, bordered verdict screen (D162). The pass therefore uses the references as a measuring stick: hero text measure and rhythm, button spacing, the screen's framing and the header's proportions. What changed and why is in `design-review/AUDIT.md` and `REPORT.md`.
