# Report: UI/UX polish, QA and Vercel deployment, November 7 to 8, 2026

Branch `ui-polish-2026-11-07`, from `chore/token-optimization` at `d9f4ebd`, the snapshot commit "chore: snapshot before UI polish" (tag `pre-ui-polish-2026-11-07`, branch `backup/pre-ui-polish-2026-11-07`). The decision record is D184 in `EXECUTION_PLAN.md`. The details are in these files:

- `AUDIT.md`: every issue, fix and score;
- `QA.md`: local production QA;
- `refs/REFERENCES.md`: the layout references;
- `ROLLBACK.md`: how to undo the pass;
- `PROGRESS.md`: the phase log.

## What stayed the same

- **Palette:** the brand package's `--il-*` values and hues are untouched. Existing tokens were only reassigned, such as a muted loading spinner and a caution color on overdue counts.
- **Fonts and brand:** the font families, logo, wordmark and icons are untouched.
- **Design scheme:** Gallup's design language stays. Deliberate elements kept: kickers, serif titles, 3 px rules, navy bands, the demo bar, the Ask launcher.
- **Functionality:** routes, roles, data, API calls, form fields, validation and flow order are untouched.
- **App copy:** no visible text or accessible name changed. Text was only wrapped in spans that keep phrases together.
- **Landing copy:** one lede was split into two sentences, keeping every fact.
- **Controls:** the parity suite's ARIA snapshots and control inventories are unchanged at 1440 and 390. The same inventories, plus axe, match the untouched app at 1024 and 768 too, on all 200 shots.

## Global changes

| Area | Change |
|---|---|
| Side column | One rail width on every screen (`RAIL_GRID`: 320 px from lg, 380 px from xl). The exceptions are Playbook's chart (420), Check-ins' History (400 from xl) and Menu (rail from xl), each because its content needs the room |
| Measure | Reading text kept under about 80 characters a line: page ledes, paragraphs, quiet notes, 12 px notes and the footer. `text-pretty` everywhere, so no paragraph ends on one word; ledes balanced from 640 px |
| Loading and error | A still page-header skeleton at its real size on the six pages whose header loads with their data, with a breadcrumb form for the two detail pages. The loading note became DESIGN's quiet gray note. The error box has a reading width. Page-level states keep the footer low |
| Tables | Home's team table pins its Team column while it scrolls and fades only its right edge. A keyboard-focused link scrolls clear of the pin, never under it. Numbers are right-aligned in Data guide and Playbook |
| Charts | X labels clear the lowest Y label. A share's axis stops at 100 %. Single verdict bars are at most 24 px thick. The verdict key breaks two and two only in narrow charts |
| Shell | The demo bar keeps one row from 640 to 1023 px. The user menu spans the header on phones, like Notices, and lines up with Notices from 640 px. The footer statement has a reading width |
| Components | Card headers come from one component. Verdict footers lose a rule that doubled their fill. Chip and tier rows lay out by the width of their list (a container query), not the window |

## Per screen

| Screen | Main changes |
|---|---|
| Landing | Below 1280 px the hero copy and Sign in come before the product screen (Sign in was at y≈1115 on a phone). From 1280 the copy starts on the screen's top edge (the Attio reference's rhythm). Prose measures; the pricing card sets its own measure. Role captions sit under their screens. Both framed pictures end on the page edge. Sign in sits 40 px from the links (the Tabs reference). Every product picture was re-shot from the current app |
| Home | Pinned team column. A leader's unit figures sit three to a row on a subgrid, with no hyphenation. Bands stack below 1024, so the Ask launcher never covers their button on a tablet. Spacing and alignment of the Start here card, Recent interventions and dashboard summary |
| Interventions | From 640 to 1023 px the table fits its box: each result sits under its intervention, as on phones. Filters have one width. "Carried out" never splits |
| Intervention detail | Subtitle and title wrap, details-card spacing, an overdue count in the caution color, chart labels, a breadcrumb-shaped loading state |
| Log | The error rule hangs in the gutter (nothing shifts), and the option grid now marks errors the same way. Card insets, measures |
| Check-ins | The side column starts at xl (names broke mid-word at 1024). The review band aligns with the cards. On phones the toggle sits in the corner, as on Home |
| Teams | Figures on a subgrid (a "Not reportable" score no longer pushes its neighbor down), tighter phone cards, the privacy note open on the card (not a box in a box) |
| Team results | Shared rail. Two metric columns from 768 to lg. Trend tiles have proper titles and room. The items table gives item names room at 1024 and at phone width. Chip and tier rows lay out by the list's width |
| Playbook | Chart card header like its sibling, title lines aligned, counts right-aligned, line measure |
| Leadership summary | Verdict bar thickness, chart height and key as on Playbook. Phone table width. Action alignment. Measures with print widths kept (D74) |
| Ask | Measures. The scroll gutter centered in the expanded view. The question box lines up with the answers, and its rule spans the column |
| Library, Menu, Review queue, Data guide, Administration | Shared rail (Menu from xl). Measures. Menu's pinned Status column only for editors, and item names kept whole. The Review switch row and Admin's buttons at tablet width. Data guide's planted stories in three lines, not four, at tablet width |

## Scores (1 to 10; full table in AUDIT.md)

Every screen group scores 8 or more on every dimension in round 3, except where a locked choice holds a dimension below 8:

- the landing page's length (copy and structure);
- the 85-row interventions list repeating its result block (structure; 6 for the full list, 7 filtered);
- Check-ins' alike answer buttons (R-02);
- Teams' verdict chips;
- Ask's empty expanded view (structure and copy);
- Administration's section order (element order).

Before the pass, overall impressions ran from 6 to 8. After round 3 they are 8 everywhere.

## References (layout only; nothing else taken)

- **Hero, Attio** (supahero.io):
  - headline proportions;
  - a narrow supporting measure;
  - one solid button with a quieter link;
  - copy that reads as one unit with the headline (copy top-aligned from 1280 px);
  - a 1 px hairline frame with no shadow.
- **Header, Tabs** (navbar.gallery, Simple):
  - three groups on one line;
  - a compact bar closed by a hairline;
  - quiet links;
  - an outline action;
  - a larger step before the action (40 px).
- No app-style tab header was in the Simple style, so the app keeps Gallup's 3 px current-item underline.

## Issues fixed and deferred

- **Fixed:** every High and Medium found, from the first session's audit (50 shots at 4 widths, four blind reviews and the detector) through the second session's code review and three visual rounds. The second session found one Medium in the code review and seven, then two, in the visual rounds.
- **Deferred,** each needing a copy, ARIA, structure or shared-logic change the brief does not cover in the app:
  - Check-ins' two date formats (I11);
  - Ask's two-line placeholder (T18);
  - the risk register's pinned column (G7, needs ARIA);
  - Administration's section order (G8);
  - three kickers (A1, A2);
  - the landing header's links at tablet width (navigation, pinned by tests);
  - "one-on-ones" breaking at its hyphen in verdict explanations (the shared `wholeDates` helper).
- **Kept as deliberate:** listed with reasons in AUDIT.md.

## QA

See `QA.md` for the full detail.

- **Local production:**
  - type check, content check, build, unit (450) and integration (609) pass;
  - end-to-end (323 of 323) and parity (102 of 102) pass on the final code; the pinned-column test also failed with its fix switched off, so it guards the fix;
  - the crawl was clean: 84 screen visits, 130 tabs and disclosures, 189 links, 29 assets, 1 download, 0 unexpected problems;
  - no screen scrolls sideways at 320 to 1440.
- **Accessibility:** axe on every screen and state at 4 widths matches the untouched app (no new violation; one the pass briefly caused was fixed). There is a new keyboard test for the pinned column.
- **Lighthouse (landing):** mobile 95 / 100 / 100 / 100 (performance, accessibility, best practices, SEO), CLS 0; desktop 100 / 100 / 100 / 100.
- **Bugs fixed:**
  - focus scrolling under Home's pinned column;
  - a target-size regression;
  - the landing Ask picture's crop (tooling);
  - the Not available title at 320 px.
- **Bugs logged only:**
  - the footer's year range breaking at its hyphen (server data);
  - the `wholeDates` hyphen break.

## Deployment (Vercel)

- **Hosting:** Vercel can host the stack. It already ran the same layout: the Build Output API from `scripts/vercel-build.ts` with the Express app as one function. Every runtime write (sessions, records, conversations) goes to the hosted Neon database, so nothing relies on local files.
- **Environment variables:** the code reads `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `SESSION_SECRET`, `APP_ENV`, `SEED_PROFILE`, `COOKIE_SECURE`, `HOST`, `PORT`, `AZURE_OPENAI_ENDPOINT`, `GW_AZURE_OPENAI_KEY`, `AZURE_OPENAI_CHAT_API_VERSION`, `AZURE_OPENAI_RESPONSES_API_VERSION`, `LLM_MODEL`, `LLM_FALLBACK_MODEL`, `LLM_MAX_OUTPUT_TOKENS`, `LLM_TIMEOUT_MS`, `AI_MONTHLY_LIMIT_USD`, `AI_PRICE_INPUT_PER_MTOK`, `AI_PRICE_OUTPUT_PER_MTOK`, `AI_RATE_LIMIT_PER_DAY`, `AI_RATE_LIMIT_PER_MINUTE`, `AI_REQUEST_DEADLINE_MS`, and Vercel's own `VERCEL`, `VERCEL_ENV` and `VERCEL_PROJECT_PRODUCTION_URL`. The ones that need a value are already set in the project, the rest have code defaults. **No variable was added.**
- **Preview:** https://impactloop-gxrlu8ljc-yusuf-725b.vercel.app (`dpl_5ZqLSNBCBG773D4G57nT1AVa9WiK`). It sits behind Vercel's login (302), so the full QA ran locally and in production. Through `vercel curl`, health and the landing page answered 200.
- **Production:** https://impactloop-app.vercel.app, deployment `dpl_79HZZ4yxdbpRqg7y2PjKXF8Cn9ju` (https://impactloop-eq3jwyou9-yusuf-725b.vercel.app), built from `30c724d`, Ready. There was no database migration.
- **Production QA** (read-only, demo account):
  - every screen of every role at 1440 and 390, with no console error, failed request or sideways scroll;
  - every internal link and asset;
  - the landing page's title, description, Open Graph tags, favicon and pictures (sizes match, no layout shift);
  - the shared side column, and the interventions table fitting at 768;
  - sign-in and sign-out;
  - one real question to Loopy, answered with a checked verdict and shown on the page.
- **Results:** 26 of 26 checks pass. A first run flagged three Team results pages as still loading. That was the check's own error: it counted a loading line inside a closed disclosure as shown. The check was fixed and rerun without a second question. Landing smoke tests against production: 25 of 25.
- **Logs:** `vercel inspect` reports Ready. In the last 30 minutes there are no error logs and no 5xx. The 4xx responses are all by design: the not-found and not-available test pages, signed-out probes, a page outside the signed-in role, and one image request cut off by a navigation.
- **One side effect to know:** `vercel curl` added a *Protection Bypass for Automation* secret to the project so it could reach the protected preview. It stays until revoked. If you don't want it, open Vercel → impactloop → Settings → Deployment Protection → Protection Bypass for Automation → Revoke.


## Assumptions

- The owner's re-sent brief was the go-ahead to rerun browser work after the first session's low-memory stop. The owner then approved the rerun of the final check.
- Structural changes D184 lists (the landing hero order below 1280 px, results under interventions below lg, Check-ins' and Menu's rails from xl) count as refinements within the scheme. No control, label or route changed.
- Landing pictures were re-shot from the current app. Real screenshots only: the Ask picture now shows the compact chat the app renders at that width.
- No app copy was changed, so copy issues are deferred, not fixed.

## Your next steps

1. **Look at it:** https://impactloop-app.vercel.app. If anything is off, roll back (below).
2. **Merging:** nothing here pushes or merges. The repo has no remote, and Vercel is not Git-connected, so no push can redeploy old code. To merge this branch's chain into `main`:
   - review the branch chain: `deploy/vercel` → … → `qa-fixes` → `chore/token-optimization` → `ui-polish-2026-11-07`;
   - run `git switch main`, then `git merge --no-ff ui-polish-2026-11-07`;
   - run `npm test`.
   If you later connect Vercel to Git (`vercel git connect`), merge first: otherwise the next push to the production branch redeploys `main` without this pass.
3. **The bypass secret:** revoke it if you don't want it (see Deployment above).
4. **Deferred items:** decide on them if you want them. Each needs a copy, ARIA or structure change: date formats, Ask's placeholder, the risk register's pinned column, Administration's section order, three kickers, the landing header's tablet links.
5. **The stray Vercel project `probe`** from November 4 is still waiting for your OK to delete it.

No hosted database is needed: the app already runs on Neon.

## Rolling back

- **Git:** see ROLLBACK.md. In short, `git switch chore/token-optimization` discards the pass, `git switch -c restore-pre-ui-polish pre-ui-polish-2026-11-07` restores the snapshot, and `git revert <commit>` undoes single commits.
- **Vercel:** `npx vercel rollback` restores the previous production deployment. After a rollback, new deploys do not go live until `npx vercel promote <deployment-url>` is run.
