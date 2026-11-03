# ImpactLoop UX Audit: Suggested Changes

The PDF (`ux-audit-2026-10-27-one-pager.pdf`) is the October 27 deliverable. What was built afterwards is logged in the full report's implementation log (`ux-audit-2026-10-27.md`, Implementation log; D36).

One-page summary for discussion · 27 October 2026 · Full report: ux-audit-2026-10-27.pdf (35 pages)

**Scope.** An expert review by an AI agent, not user research. Six journeys (one also on a phone) for four assumed personas (HR business partner, manager, leader, first-time user), plus a heuristic review of 19 screens, gave 29 findings and 17 recommendations. Confidence is medium: leader, reviewer and admin screens, Ask answers and the result of each save were read from code.

**Verdict.** On desktop, ImpactLoop delivers its core promise: a verdict reads plainly, with its confidence, limits and next step. Biggest risk (R-02): check-ins, the one-tap completion reports behind every verdict, can't be undone, and their styling nudges "Done as planned". Phones also lose the main navigation, and HR business partners can't list the interventions worth expanding.

## Suggested changes, ranked by value for effort (RICE)

| ID | Change | Why it matters | Effort | RICE |
|---|---|---|---|---|
| R-01 | **Give phones a working main navigation.** Let the navigation bar take its own row on small screens, keeping the approved items and styles, and fix the overlapping labels in the top bar. | On a phone the navigation bar is 1 pixel wide, so users reach Ask, Check-ins and Interventions only through links on Home. | 1 day | 60 |
| R-02 | **Make check-ins neutral and correctable.** Give all three answers the same style, offer Undo after a tap, and allow same-day corrections that keep a change history. | Every verdict depends on completion data, yet one tap is permanent and 42 green "Done as planned" buttons favor the most positive answer. | 2 days | 37 |
| R-03 | **Take HR business partners straight to decision-ready verdicts.** Add a Result filter and team search to Interventions, and link Home's "18 with a meaningful improvement" to that list. Teams stay alphabetical, never ranked. | Finding what to expand means scanning 53 verdict rows, and there is no search anywhere. | 2 days | 35 |
| R-04<br>R-05<br>R-06 | **Three small clarity fixes.** Use "notices" only for the bell. Show errors on the Log intervention form next to their field, and clear them once fixed. Put the Ask box first on phones. | Home says "13 notices" while the bell says "No notices yet"; an error on that form appears far from its field; on a phone the Ask box starts below the fold. | 0.5 day each | 35<br>30<br>30 |
| R-07 | **Explain the two kinds of change on Team results.** Label the column "Change since Q2 2026 (last quarter)" and add one line on how verdicts compare quarters. | Team C shows "−0.49" next to "Meaningful improvement" on the same survey item, which looks contradictory. | 0.5 day | 30 |
| R-08 | **Add a first-run path for evaluators and new users.** A dismissible "Start here" card on Home (Team C's verdict, a pre-typed Ask question, Log intervention), a sign-in hint, and one sample approved leadership summary. | Nothing orients a newcomer after the data-use notice, and a leader finds no summary to read. | 2 days | 20 |

These eight take about 9 developer-days. **How we'd know they worked:** a higher share of check-ins on phones (R-01), the check-in answer mix (R-02), time to list what to expand (R-03), and the share of new users who open a verdict in their first session (R-08); phone share and verdict views need the tracking in R-11. Nine lower-priority changes (R-09 to R-17) are in the full report.

## Protect what works

- **The verdict page:** a plain verdict with its evidence tier, confidence and likely ranges, plus "This does not prove the intervention made the difference" and "Show your work".
- **Four-tap logging** with smart defaults and a live preview of the earliest verdict date.
- **Privacy by design:** no numbers below the privacy minimum, no sorting or ranking of teams, and the synthetic-data label on every screen.
- **Sound basics:** the server checks access on every page, and visible focus, labeled controls and a skip link are in place.

## For discussion: where we need your advice

1. **What ships before the competition?** The top three take about 5 developer-days. If evaluators come to the demo cold, should the first-run path (R-08) and the Team C explanation (R-07) go first? *Answered by the implementation: all 17 recommendations were built after the audit (D36); the full report's implementation log lists each one's commits.*
2. **Should a recorded check-in be editable (R-02)?** Same-day corrections with a visible history trade some finality for cleaner completion data. *Decided November 1, 2026 (`EXECUTION_PLAN.md` D38, D66): yes, on the same synthetic day. Anyone with the team in scope can undo an answer recorded in the app, then record it again; the earlier answer stays in the change history.*
3. **Can you help us reach real users?** Our personas are assumptions. A first test could check the requirements' target: at least 8 of 10 testers restate a verdict, its confidence and next step after about 30 seconds. *Still open (November 2, 2026): the chosen route is moderated sessions with about 10 volunteers, with the same request to the Gallup sponsors in parallel (UX-10, D61); no session is recorded yet.*

---

RICE = Reach × Impact × Confidence ÷ Effort. All four are our estimates, not usage data: Reach is the assumed share of monthly users affected, from the personas; Impact runs from 0.25 to 3; Confidence from 0.5 to 1.0; Effort is in developer-days. Ties go to more severe findings, then higher confidence. Audit of commit 40fad9e on synthetic data; nothing in the app was changed (at audit time; implemented later, D36).
