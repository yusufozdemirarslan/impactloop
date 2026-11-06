---
target: Ask chat widget (D165)
total_score: 29
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 1
target_identity: "file:C:\\Users\\yusuf\\Desktop\\Gallup\\src\\components\\ask\\AskWidget.tsx"
target_fingerprint: "sha256:51f1a9083dd9c9fcf77f91c2865592ccb97887e2a8f6dcd4ef5c18d85781da14"
target_path: "C:\\Users\\yusuf\\Desktop\\Gallup\\src\\components\\ask\\AskWidget.tsx"
timestamp: 2026-11-06T02-57-34Z
slug: src-components-ask-askwidget-tsx
---
Method: dual-agent (A: design review sub-agent · B: detector and live-page sub-agent)

Target: the Ask chat widget (D165), `src/components/ask/AskWidget.tsx` with the conversation it hosts, `src/components/ask/AskChat.tsx`. Operate mode. The owner asked not to be asked anything during this task, so the closing questions were skipped and the findings acted on directly (see Resolution).

## Design health score

| # | Heuristic | Score | Key issue |
|---|-----------|-------|-----------|
| 1 | Visibility of system status | 3 | Move up and Move down mostly moved only the hidden launcher: the compact window rose 54 px at 1440x900, not at all at 1366x768 |
| 2 | Match system / real world | 3 | The four-arrow Move glyph suggests a draggable window; the question box was docked only in the compact window |
| 3 | User control and freedom | 3 | Exits are strong (layered Escape, Close, Collapse, Android Back); covering views dropped Help; on iPhone an edge swipe goes back a page |
| 4 | Consistency and standards | 3 | The box was sticky in compact but inline in expanded and full screen; unread is a dot here, a count on the bell |
| 5 | Error prevention | 3 | Drag thresholds and no opening after a drag; Move up stayed enabled with no visible effect |
| 6 | Recognition rather than recall | 2 | The labeled Ask tab became an unlabeled logo disc (hover title only) |
| 7 | Flexibility and efficiency | 3 | Position memory, deep links, Enter to ask; no key summons Ask, the window does not resize |
| 8 | Aesthetic and minimalist design | 3 | The compact window opened on a page hero (title, lede, greeting) before the box |
| 9 | Error recovery | 3 | Ask's errors keep the draft; a window that fails to draw closes without a message |
| 10 | Help and documentation | 3 | Nothing explains what Move moves; the covering strip dropped Help |
| **Total** | | **29/40** | **Good** |

## Design specificity verdict

**LLM assessment:** the inside is unmistakably ImpactLoop (the old page's kicker as the dialog's name, Gallup's field, square verdict cards with serif titles, "This is not proof.", the synthetic-data strip and the footer notice); the frame (a disc bottom right, a 400 px box with logo, label and three icons, a full-page takeover) is the category's stock support chat in the right tokens, which is what the brief asked for. Missed chances: the launcher says "ImpactLoop" (a logo) where it could say "Ask" (a verb), and the compact window was the Ask page's narrow layout poured into a box.

**Deterministic scan:** the CLI scan found 0 issues in both files (regex mode only for TSX, so an undercount); with `--no-config` it reports the waived `border-accent-on-rounded` at AskChat.tsx:454, a false positive (DESIGN.md's field, D69). The browser overlay needed `bypassCSP` (the app's CSP blocks the injected script) and then ran in four states: launcher 2 findings, compact 5, expanded 7, phone full screen 4. Real but outside the widget and kept as the Ask page had them: line length of the greeting (about 93 characters) and the verdict explanation (about 96) in the expanded view, and of the footer statement (about 141); advisory single-word last lines in data-driven answer text. False positives under DESIGN.md: the kicker above Home's title and the field's bottom rule. AskWidget.tsx itself: 0 findings.

**Visual overlays:** run headless only; no user-visible overlay.

## Overall impression

A careful, on-brand widget whose frame is right for the brief; its weak spots were chat conventions (a docked composer everywhere) and a Move menu whose up and down did not visibly move the window.

## What's working

- Exact use of the design system: the bar's icon buttons are the bell's recipe, the Move menu is the header menus' panel, Log steps down to secondary while Ask is open (D45), the 2 px white ring separates the disc from navy bands, no decorative motion.
- One conversation, three layouts, through a container query (`@container/ask`): compact, expanded and full screen each draw the Ask page as it looked at that width, with the same DOM and Tab order.
- State and accessibility care: the conversation survives closing, view changes and page changes; unread answers get a dot, a new name and an announcement; Escape is layered; the Move menu is the WCAG 2.5.7 alternative to dragging.

## Priority issues

- **[P1] The question box was docked only in the compact view.** Phones (always full screen) and the expanded view put the box after the whole answer. Fix: dock it in every view, with the scroll padding that keeps focus clear of it. (/impeccable adapt)
- **[P2] Move up and Move down moved something the reader could not see.** Fix: the compact window sits at the launcher's height (shorter, down to 440 px, when placed high), and Move up stops where the window stops following. (/impeccable clarify)
- **[P2] A labeled tab became an unlabeled logo.** The disc is what the brief asked for; a one-time "Ask moved here" note or a labeled pill from 1024 px would help people who knew the tab. (/impeccable onboard)
- **[P2] Screen readers never heard "Please don't type names."** Focus lands in the box, described only by the Enter hint. Fix: describe the dialog by Ask's lede. (/impeccable harden)
- **[P3] The compact window opened on a page hero.** Fix: a 20 px title, a 14 px lede and tighter spacing in the compact view. (/impeccable typeset)

## Persona red flags

- **Alex (power user):** no key summons Ask (about 14 Tab stops); the four-arrow glyph invites dragging the window, which does not move; the window cannot be widened.
- **Sam (screen reader and keyboard):** the scope and privacy line were not read on entry; Move does not say what it moves; Tab from the compact window reaches page controls under it (Escape from the page closes it without moving focus, but nothing says so); the dialog had no visible focus ring on the fallback path.
- **Casey (one-handed phone):** the follow-up box sat screens away under each answer; Close and Move are at the top; the disc floats over bottom-right content.

## Minor observations

- A failed draw closes silently (focus returns to the launcher).
- Expanded opens mid-lede when the reader's place is kept.
- From 640 to 1023 px the 400 px window covers much of the page (links in it close it there).
- DESIGN.md said "darker on hover"; `brand-deep-hover` is lighter, only press is darker.
- On Log, Menu and Summary the page's own primary stays solid beside the window's Ask.

## Questions to consider

- What if the window, not the launcher, were what you drag?
- What would compact be if it were only the conversation and a docked box, with the title in the bar?
- From 1280 px, should Ask dock as a side panel that narrows the page?

## Resolution (same change, D165)

Fixed: the box is docked in every view (P1); the compact window sits at the launcher's height and Move up stops where it stops following (P2); the dialog is described by Ask's lede (P2); the compact title and lede are smaller and the spacing tighter (P3); the covering strip has Help; the window itself shows a focus ring when it takes keyboard focus; DESIGN.md's hover wording. Kept: the logo disc (the brief's request), with its hover title; the detector's line-length and straggler findings in shared answer components, which the brief keeps as they were.
