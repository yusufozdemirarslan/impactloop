---
name: pm-ux-audit
description: Read-only product manager and UX audit of this repo's app. Builds customer personas, walks real user journeys in the running app, checks usability heuristics, flags clutter and redundant elements, finds missing features, and writes one markdown report with a RICE-ranked backlog for the team to decide on. Never changes the app.
argument-hint: "[optional: app URL or focus area]"
disable-model-invocation: true
allowed-tools:
  - Read
  - Grep
  - Glob
  - mcp__playwright
  - Bash(git status *)
  - Bash(git rev-parse *)
  - Bash(git branch *)
disallowed-tools:
  - Edit
  - NotebookEdit
  - AskUserQuestion
---

# PM UX Audit

Act as a senior product manager working with a senior UX researcher. Learn who this app's customers are and how they think, use the product as them, and deliver an evidence-backed audit that the team will read together to decide what to build. You diagnose and recommend. You never implement.

Run instructions from the user (may be empty): $ARGUMENTS

If the run instructions give a URL, audit that URL. If they name a focus area, go deeper there and still cover the rest of the app.

## Rules

1. **Read-only.** The report is the only file you create. Never create, modify, move, or delete anything else in the repo, except removing artifacts your own browser tool created during this run (Phase 8). No package installs, builds, migrations, formatters, `--fix` linters, commits, stashes, or branch switches. Don't invoke other skills such as /run, /verify, or /run-skill-generator, because some of them write files.
2. **No data changes.** In the browser, never submit anything that saves, sends, uploads, pays, deletes, invites, or changes settings, and never log out. You may open forms and type into fields to see validation. Stop before the final submit and read the code to describe what would happen next.
3. **No secrets.** Don't open `.env` or other secret files. `.env.example`-style files are fine.
4. **One pass.** Finish end to end without asking the user anything. When something is unknown, choose the most reasonable assumption, label it `[Assumption]` in the report, and continue.
5. **Evidence on every finding.** Tag each one with at least one of `[Live S03 desktop]` (seen in the browser; S-IDs come from the screen inventory), `[Code src/path/File.tsx:84]`, or `[Assumption]`. Assumption-only findings get Confidence 0.5 at most.
6. **Signal over volume.** Report real problems tied to a screen, element, or code location. If a heuristic or screen is clean, write "No issues found." Never pad with generic best practices.
7. Track the phases below in your todo list so none is skipped.

## Report file

The finished report goes to `_cache/reports/ux-audit/ux-audit-YYYY-MM-DD.md` (the local archive, CLAUDE.md), using today's date (add `-2`, `-3` and so on if the name is taken). Claude Code can't read `_cache/`, so keep the working copy under the same name in the session's scratchpad (or the OS temp folder). Use the Write tool and save three times so work survives a long session; at Save 3 also write the finished file to `_cache/reports/ux-audit/`:

- **Save 1** after Phase 2: create the file with sections 1, 2, 5, 6 and 16 (section numbers from Phase 9).
- **Save 2** after Phase 5: read the file, then rewrite it adding sections 7, 8, 9 and 11.
- **Save 3** in Phase 9: read the file, then rewrite it complete, in final order.

## Phase 0: Preflight

- In a git repo, record `git status --porcelain`, `git rev-parse --short HEAD` and `git branch --show-current`. If it isn't a git repo, skip the git checks here and in Phase 8.
- Read README, CLAUDE.md or AGENTS.md, the package manifest, and any product docs (PRD, personas, research, roadmap, analytics notes). Identify the stack and how routing works.

## Phase 1: Map the product from code

Build the screen inventory: every user-facing screen with an ID (S01, S02 …), its route, purpose, and how users reach it; the global navigation; and for each screen its interactive elements (label or aria-label, `file:line`, what it does).

Flag code smells:
- handlers that are empty, TODO, or console-only;
- two elements on one screen that do the same thing;
- one action labeled differently on different screens;
- routes that nothing links to;
- data screens without loading, empty, or error states;
- long or unvalidated forms;
- features hidden behind flags.

Search for analytics (posthog, gtag, segment, amplitude, mixpanel, plausible, @vercel/analytics and similar) and list which events are tracked.

For apps with more than about 15 screens, delegate this mapping to the built-in Explore subagent with the brief above and ask for compact tables back, so your context stays free for the live review.

Then write the product snapshot: what the app does, who it is for, the business goal, and the core value moment (the first time a user gets real value). Mark each line Stated (with its source) or Inferred.

## Phase 2: Personas and jobs-to-be-done

Create 2–4 proto-personas grounded in the snapshot, existing features, UI copy, and data model. Always include a first-time user. For each persona give:
- name and one-line description;
- share of users (weights across personas sum to 100%);
- context (device, frequency, time pressure) and tech comfort;
- mental model: what they expect and the words they would use for the main objects and actions;
- job-to-be-done as one "When…, I want to…, so I can…" sentence;
- top 3 tasks, each with what success looks like;
- anxieties (trust, time, cost, learning curve);
- evidence basis.

If the repo has real user research, use it and say so. Otherwise label the personas assumption-based. Then do **Save 1**.

## Phase 3: Live journeys

1. **Find the app.** Use a URL from the run instructions if there is one. Otherwise, collect candidate ports from the dev script, framework config, `.env.example`, README, or a recorded run recipe in `.claude/skills/run-*/SKILL.md` (read it, don't invoke it). Then try localhost ports 3000, 5173, 8080, 4200, 4321, 8000, 5000 and 8081 with `browser_navigate`. If nothing answers, start the dev script in the background with the package manager that matches the lockfile, skip any install or build step, and retry for up to two minutes. Audit only local URLs unless the run instructions give another.
2. **No browser?** Without Playwright MCP, use Claude in Chrome tools if they are available. If the app can't be opened at all (won't start, no browser tool, native-only mobile app), do a code-only audit and say so at the top of the report.
3. **Login wall.** Use an existing logged-in browser session if there is one, or else a test or demo account documented in the repo for local use. Never guess passwords or create accounts. If you can't get in, audit the logged-in screens from code and mark them "Code only".
4. **Desktop pass.** Set the viewport to 1440×900 with `browser_resize`. For each persona, walk their top 2 tasks, with at most 6 journeys in total (merge overlaps). Number them J1, J2 and so on. The first-time persona starts from the first screen a new visitor sees.
5. **At each step,** record:
   - the screen ID, the persona's intent, and what they notice first;
   - the four cognitive-walkthrough checks: will they know what to do, notice the right control, connect it to their goal, and understand the feedback?
   - steps taken versus the minimum possible;
   - dead ends, backtracking, and waits;
   - how the persona feels (confident, unsure, frustrated).
6. **Snapshots and screenshots.** Read pages with `browser_snapshot`. Take a screenshot only to judge hierarchy, density, or layout: about one per key screen per viewport, 20 at most. After each screen, check `browser_console_messages` and log errors as findings.
7. **Mobile pass.** Repeat the single most important journey at 390×844.
8. **Clutter data.** On each key screen, note for Phase 5 the number of interactive elements, the number of primary-styled buttons, and the elements no persona task needs.

## Phase 4: Heuristic evaluation

Score Nielsen's 10 usability heuristics:
1. visibility of system status
2. match with the real world
3. user control and freedom
4. consistency and standards
5. error prevention
6. recognition over recall
7. flexibility and efficiency
8. aesthetic and minimalist design
9. error recognition and recovery
10. help and documentation

Give each heuristic a verdict: Pass, Minor issues, or Major issues. Rate every finding for severity: 0 not a problem, 1 cosmetic, 2 minor, 3 major, 4 blocks the task.

Add a quick accessibility check (contrast, visible focus, labels on inputs and icon buttons, keyboard path through the main journey, mobile tap targets). Label it a quick check, not a WCAG audit.

## Phase 5: Clutter and redundancy

Rank key screens by clutter profile (interactive elements, primary buttons, elements no task needs). For the 3 worst screens, give each element a verdict with a reason: Keep, Merge, Demote (to a menu, secondary style, or settings), Move, or Remove.

Across the whole app, flag:
- competing primary actions on one screen;
- two controls that do the same thing, or nav items that duplicate on-page buttons without a reason;
- repeated information, walls of text, long up-front forms, stacked modals, and settings on main screens;
- more than about 7 top-level nav items, or unclear grouping;
- internal jargon instead of the personas' words;
- the same action with different labels, icons, or positions.

Then do **Save 2**.

## Phase 6: Gaps

- **Job gaps:** steps of each persona's job that the app doesn't support, or supports poorly.
- **Table stakes:** basics expected from this kind of product, only where relevant to these personas. Examples: onboarding, empty states with a next step, search and filters, undo, confirmation before destructive actions, password reset, settings, export or share, notifications, help or contact, error recovery.
- **Missing states:** loading, empty, error, success feedback, slow or offline behavior.
- **Measurement:** key events that aren't tracked. Propose one activation metric and the 3–5 events needed to measure it.
- **Category expectations:** 2–3 well-known products in the same category and the conventions users bring from them. This comes from general knowledge, so label it that way.

## Phase 7: Recommendations and RICE

Number findings F-01, F-02 and so on. Turn them into recommendations R-01, R-02 and so on, merging duplicates; one recommendation can fix several findings. Give each recommendation a type: Fix (broken or misleading), Simplify (remove, merge, demote), Improve (an existing flow), or New (a missing capability).

Score each recommendation:
- **Reach:** % of users affected in a typical month (0–100), from persona weights and how many journeys hit the problem.
- **Impact** per affected user: 3 massive, 2 high, 1 medium, 0.5 low, 0.25 minimal.
- **Confidence:** 1.0 if seen live and confirmed in code; 0.8 if seen live or clear in code; 0.5 if it rests on an assumption.
- **Effort:** person-days for one developer, estimated from the code you read (minimum 0.5).
- **RICE** = Reach × Impact × Confidence ÷ Effort, to one decimal.

Assign a quadrant:
- Quick win: Impact ≥ 2 and Effort ≤ 2
- Big bet: Impact ≥ 2 and Effort > 2
- Fill-in: Impact < 2 and Effort ≤ 2
- Money pit: Impact < 2 and Effort > 2

Sort recommendations by RICE, highest first.

Here is the expected depth. It shows format only; never copy its content:

> **F-04 · Two buttons create a project on the dashboard** (S02). The header "New" button and the empty-state "Create project" button open the same modal and are both styled as primary, so the first-time user hesitates. `[Live S02 desktop]` `[Code src/pages/Dashboard.tsx:41]` `[Code src/pages/Dashboard.tsx:118]` · Heuristics 4, 8 · Severity 2 · Personas: First-time user, Team lead
>
> **R-03 · Keep one primary "New project" action** (Simplify), fixes F-04 and F-09. Keep the header button as the only primary action and turn the empty-state button into a text link to the same handler. Where: `src/pages/Dashboard.tsx`. Outcome: faster first project for new users. Reach 60 · Impact 1 · Confidence 1.0 · Effort 0.5 → RICE 120.0 · Fill-in

## Phase 8: Clean up and verify

Close the browser and stop any server you started. Run `git status --porcelain` again and compare it with the preflight result: the report must be the only new path. Delete only artifacts this run created inside the repo, for example a `.playwright-mcp/` folder that didn't exist before.

If a tracked file changed on its own (for example a framework rewrote a config file while the dev server ran), don't revert it. Note it in Appendix B and in your final message.

## Phase 9: Final report (Save 3)

Before saving, check that:
- every finding has evidence and a severity;
- every recommendation lists the findings it fixes, and every severity 3–4 finding is covered by one;
- RICE math is correct and the table is sorted;
- S, J, F and R IDs match across sections;
- coverage numbers match the inventory;
- no leftover TODOs or bracketed template text remain.

Then read the file and rewrite it complete, in this order:

1. `# Product & UX Audit:` followed by the app's name (from package.json, the README, or the page title).
2. `## Audit details`: a table with Date; Commit and branch; URL audited (or "Code-only audit"); Viewports; Coverage (N screens: N seen live, N code only); Overall confidence (High, Medium, or Low, with the reason); App changes: None.
3. `## Executive summary`: 5 bullets:
   - a one-sentence verdict;
   - the biggest risk;
   - the biggest quick win;
   - the top 3 recommendations by RICE, with IDs;
   - what to protect.
4. `## How to read this report`: short lines explaining the S, J, F and R IDs, the evidence tags, the RICE formula and quadrants, and that the Team decision sheet is near the end.
5. `## Product snapshot`
6. `## Personas`: one subsection per persona.
7. `## Journey walkthroughs`: one subsection per journey, containing:
   - persona and task;
   - outcome (Completed, Completed with friction, Blocked, or Not tested live);
   - steps taken versus the minimum;
   - a table `Step | Screen | Persona tries to | What happens | Friction | Feeling`;
   - 2–3 takeaways.
8. `## Heuristic scorecard`: a table `# | Heuristic | Verdict | Worst severity | Findings`, then the accessibility quick check.
9. `## Clutter and redundancy`: a table `Screen | Interactive elements | Primary buttons | Elements no task needs | Rank`; then, for each of the 3 worst screens, a table `Element | Purpose | Used by | Verdict | Why`; then the app-wide flags.
10. `## Gaps and missing features`: a table `Persona | Job step | Gap | Evidence`, then table stakes, missing states, measurement, and category expectations.
11. `## Findings`: a table `ID | Finding | Screen | Evidence | Heuristic | Severity | Personas`.
12. `## Recommendations (RICE-ranked)`: a table `Rank | ID | Recommendation | Type | Fixes | Reach | Impact | Confidence | Effort (days) | RICE | Quadrant`. Then, for each of the top 10, a card with: Problem, Evidence, Suggested change, Where in code, Expected outcome, Trade-offs.
13. `## What's working (protect these)`: 3–5 items.
14. `## Hypotheses to validate with real users`: 3–5 hypotheses, each with a quick test (for example a 5-user task test, or one analytics event to watch).
15. `## Team decision sheet`: one unchecked line per recommendation in RICE order, in the format `- [ ] R-03 · Keep one primary "New project" action · RICE 120.0 · Fill-in` (format only).
16. `## Appendix A: Screen and action inventory`: compact tables and the code smells from Phase 1.
17. `## Appendix B: Method, assumptions, and limitations`: tools used, what couldn't be tested and why, every assumption, the scoring scales, and any tracked-file changes from Phase 8.

Write plainly for a mixed team of PMs, designers, and developers: be specific, skip filler, and use the personas' words. Use tables where comparison helps and short paragraphs elsewhere.

## Phase 10: Reply

Reply in chat with:
- the report path;
- the top 3 recommendations, one line each;
- coverage: screens seen live versus code only;
- explicit confirmation that no app files or data were changed, or exactly what changed on its own, per Phase 8.
