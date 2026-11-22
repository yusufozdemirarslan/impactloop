# ImpactLoop: Intervention Effectiveness Agent

**Product Requirements Document**

- **Version:** 1.0
- **Status:** Final
- **Date:** October 11, 2026

## Contents

- [1. Executive summary](#1-executive-summary)
- [2. Problem statement](#2-problem-statement)
- [3. Vision, scope, and non-goals](#3-vision-scope-and-non-goals)
- [4. Target users](#4-target-users)
- [5. Key scenarios and user journeys](#5-key-scenarios-and-user-journeys)
- [6. Product requirements](#6-product-requirements)
- [7. How the agent reaches a verdict](#7-how-the-agent-reaches-a-verdict)
- [8. Data approach](#8-data-approach)
- [9. Trust, privacy, and responsible AI](#9-trust-privacy-and-responsible-ai)
- [10. Success metrics and acceptance scenarios](#10-success-metrics-and-acceptance-scenarios)
- [11. Assumptions, constraints, and dependencies](#11-assumptions-constraints-and-dependencies)
- [12. Risks and mitigations](#12-risks-and-mitigations)
- [13. Glossary](#13-glossary)
- [14. Appendix: Build considerations](#14-appendix-build-considerations)

## 1. Executive summary

**Product statement:** ImpactLoop helps people managers and HR (human resources) business partners decide whether to continue, expand, adjust, or discontinue an engagement intervention, using team-level survey results, operational outcomes such as turnover, and a log of the interventions teams carried out, by comparing each team's results before and after the intervention and against similar teams, then explaining the verdict in plain language with its confidence and limits.

Organizations act on engagement surveys but rarely learn whether their actions worked. ImpactLoop, a conversational AI (artificial intelligence) agent, closes this gap: it **records** interventions and their completion, **answers** plain-language questions with a verdict, chart, confidence level, caveats, and next step, **learns** what appears to work for which teams through a playbook, and **reports** through a dashboard and leadership summary.

Fixed, tested rules produce every number and verdict; the AI reads questions and explains results but never decides them. ImpactLoop never reports below team level, never claims proof of causation, and leaves decisions to people. The first release, the MVP (minimum viable product), runs in a web browser on a synthetic organization: a fictional bank's contact centers, with no real employees.

## 2. Problem statement

**How engagement work happens today.** Employee engagement is how involved, enthusiastic, and committed employees are at work. Many organizations measure it with the Q12 survey from the research firm Gallup: 12 statements, Q01 to Q12, rated from 1 (strongly disagree) to 5 (strongly agree), plus an overall satisfaction question, Q00, rated from 1 (extremely dissatisfied) to 5 (extremely satisfied). The items form four levels, with Q01 to Q06 as the foundation (Section 13).

After results arrive, each manager holds a State of the Team conversation: the team sets a performance goal, reviews its results, picks one item to improve (its focus item), and commits to three or four actions with owners, which ImpactLoop calls interventions. In later reviews, the team asks two review questions: "Did we complete the actions we said we would?" and "Did completing them make a difference?"

**The missing link.** Organizations hold survey results and operational outcomes such as turnover and absenteeism, but rarely a record of which intervention each team took, and when. So the second question is answered by impression: a score rose, so the action must have worked, even when every team improved at once. Managers struggle to tell whether to persist or stop, HR funds programs it cannot defend, and leaders may dismiss engagement as too soft.

## 3. Vision, scope, and non-goals

**Long-term vision.** Every intervention is logged quickly, reviewed with the team, assessed against a fair baseline, and added to an organization-wide playbook. Of the engagement cycle (measure, diagnose, discuss, act, monitor, learn), ImpactLoop strengthens the last three.

**What the MVP delivers,** on one synthetic organization: logging with check-ins; verdicts that compare each team with similar teams; separate privacy and evidence minimums; the playbook, dashboard, team results view, and leadership summary; quarterly data updates; and the trust and testing features in Sections 9 and 10.

**Decision focus.** ImpactLoop serves one decision: whether a meaningful improvement followed an intervention, and what to do next. Choosing which issue to tackle stays with the State of the Team conversation, which ImpactLoop supports only descriptively, through the team results view (requirement FR-15) and the playbook.

**Out of scope.**

- Real employee data, real-data import, and live connections to survey or HR systems.
- Anything about individual employees, such as scores, predictions, or flight-risk labels (flags predicting who will quit), and covert sentiment monitoring.
- Employee comments of any kind.
- Proof of causation, modeling what drives engagement, ranking survey items, recommending focus items, and outside percentile benchmarks.
- Money-based return-on-investment figures.
- Ranking or evaluating managers, or linking ImpactLoop information to pay, ratings, or individual goals.
- Running surveys, or replacing the State of the Team conversation.

## 4. Target users

| User | Needs | Can do in the app |
|---|---|---|
| HR business partner (lead persona) | Decide which interventions to expand or discontinue, and justify spending | All manager actions for every team in their units (groups of teams), including logging one intervention for several teams as separate entries; maintain the menu (FR-01) and categorize "Other" entries; see the dashboard; request, edit the wording of, and approve leadership summaries |
| People manager | Decide what to do next with each intervention, with little extra work | Log, check in on, correct, and stop their teams' interventions; ask about those teams; see their results, verdicts, logging completeness, and unnamed comparison groups, plus the playbook and library |
| Leader or steering committee | Decide whether to fund, expand, or stop programs | Read all approved summaries and the dashboard by unit; no Ask screen |
| Reviewer (HR or people analytics) | Keep answers accurate and safe | Review answers from all units, correct or retract them, keep the risk register, and set reviewer modes (FR-24); no Ask screen |
| Administrator | Keep the app running | Create accounts, link managers to teams and HR business partners to units, add quarters, reset data, and maintain the library; no Ask screen or results |

Each account has one role. Employees are protected stakeholders, not users: honest survey answers must never bring repercussions.

**Lead persona.** The MVP is designed first for the HR business partner, an HR professional who supports the managers of assigned units; acceptance scenarios run in that role. Manager flows come second but must be fast and phone-ready. Answers draw on organization-wide data within each role's limits.

## 5. Key scenarios and user journeys

ImpactLoop attaches to steps managers already take:

| Existing step | What ImpactLoop adds |
|---|---|
| The team reviews its latest results | The team results view, with no rankings (FR-15) |
| The team picks a focus item and three or four actions | Logging each from a menu in under two minutes, on a phone if needed (FR-01, FR-02) |
| "Did we complete the actions we said we would?" | Reminders and one-tap check-ins (FR-03) |
| "Did completing them make a difference?" | A verdict, next step, and discussion questions (FR-07, FR-08, FR-14) |

Lettered teams come from the synthetic organization (Section 8).

- **S1. Log.** After Mortgage Servicing chose Q05 (Someone Cares About Me), lower voluntary turnover, and weekly one-on-ones, its manager logged the intervention by phone and saw the earliest possible verdict date.
- **S2. Ask.** At a check-in, the manager confirms the one-on-ones and asks, "Did weekly one-on-ones reduce turnover on Mortgage Servicing, or did the result reflect a broader trend?" ImpactLoop returns a verdict with confidence and reasons, a chart against similar teams, caveats, a next step, and discussion questions.
- **S3. Learn.** Before a conversation about absenteeism, a manager asks what has worked for similar teams.
- **S4. Report.** An HR business partner requests the quarter's leadership summary, adjusts its wording, and approves it for leaders.

## 6. Product requirements

All 26 functional requirements, FR-01 to FR-26, are required for the first release.

**Logging**

| ID | Capability | Acceptance criteria |
|---|---|---|
| FR-01 | Intervention menu | Five options plus "Other" (below), each with a description, a definition of done, and an editable suggested focus item and intended outcome. "Other" entries carry a short name and can receive verdicts but join the playbook only after an HR business partner categorizes them. HR business partners add, edit, or retire options without altering past entries. Options are team-wide and never change the survey. |
| FR-02 | Quick logging | Records type, team, start date (up to 90 days ahead), focus item, intended outcome, owner ("Manager" or "Team member," never a name), and check-in interval (two to eight weeks; default four). First-time users finish in under two minutes on a phone, by form or by a plain-language description that fills the fields for confirmation and is then discarded. Saving shows the earliest verdict date, if any. |
| FR-03 | Completion check-ins | Each check-in shows the two review questions and records Done as planned (80% or more of the plan), Partly done (50% to 79%), or Not done (under 50%), without free text. Check-ins at most seven days late are on time; later ones count but are marked late. Managers can stop or correct an intervention, with history kept, and check-ins end at a stop or final verdict. Start-date, focus item, or outcome changes more than 14 days after logging never alter what is assessed; new measures appear as exploratory. Reminders and notices appear in the app only, never by email or text. |

| Menu option | What the team does | Focus item | Intended outcome |
|---|---|---|---|
| Weekly one-on-ones | 15 to 30 minutes with each member, weekly | Q05 | Lower voluntary turnover |
| Recognition routine | Specific weekly recognition from the manager and peers | Q04 | Higher productivity |
| Coaching | A monthly development conversation per member, around one stretch goal | Q06 | Higher customer satisfaction |
| Workload rebalancing | Work reassigned fairly and matched to strengths | Q03 | Lower voluntary turnover |
| Work-schedule redesign | Shifts reworked with the team for predictability and easier swaps | Q02 | Lower absenteeism |

**Answers**

| ID | Capability | Acceptance criteria |
|---|---|---|
| FR-04 | Plain-language questions | Routes at least 90% of test questions, including follow-ups, to the right answer type (verdict, completion status, trend, playbook, leadership summary, general, or decline), restates the question, and asks one clarifying question when ambiguous. It declines, with a reason and an alternative, questions about individuals, teams outside the user's role, groups below the privacy minimum, comments or sentiment, and rankings, and answers focus-choice questions with the team results view and playbook, never a recommendation. |
| FR-05 | Before/after check | Names the baseline, compares each after quarter with the same season's baseline quarter, tests the change against normal variation, and gives its likely range. |
| FR-06 | Comparison with similar teams | Follows Section 7, describes the group without names (for example, "7 other customer service teams with similar starting Q05 scores that ran nothing aimed at Q05 or turnover"), and shows only its combined average; without a defensible group, the verdict stops at Tier 2. |
| FR-07 | Verdict and confidence | Shows a result line for each headline measure (focus item and intended outcome) with its range, a label, the tier, and High, Moderate, or Low confidence with every reason it was lowered. Says "coincided with" or "consistent with," never "caused" or "proved"; a non-technical reader can restate it after about 30 seconds. |
| FR-08 | Recommended next step | Every result gets a next step and reason from Section 7; the manager and team decide. |
| FR-09 | Supporting chart | One fixed, plainly labeled chart per verdict, trend, or playbook answer: headline measures by quarter with the start date, baseline average, and at Tier 3 the comparison group; trends by quarter; playbook counts by type. |
| FR-10 | Show-your-work view | Lists data, baseline, comparison group size and criteria, method, rule version, confidence reasons, overlaps, limitations, and what would change the verdict; every number traces to it. |

**Reporting and data**

| ID | Capability | Acceptance criteria |
|---|---|---|
| FR-11 | Organizational playbook | By intervention type and function, filterable by intended outcome: verdict counts by label, tiers, and overlaps, unsuccessful ones included. Cells need verdicts from at least 4 teams; smaller ones show "too few teams," and subtraction cannot reveal them. |
| FR-12 | Automated leadership summary | One page, viewed or downloaded, for the requester's units and one quarter (latest by default), covering every intervention started by its end, with verdicts as of that quarter: verdict counts; what was tried and completed; what improved and what did not, with tiers and confidence; outcome changes against similar teams; main caveats, including that results do not prove causation; follow-through by unit; a recommendation per qualifying intervention type (Section 7); and charts of verdicts by type and turnover by quarter. It names no team or person, shows no money figures, and covers at least 4 teams per figure. Only connecting wording is editable, and edits are rechecked; approved versions are frozen with approver and date. |
| FR-13 | Intervention dashboard | Per team: interventions, completion, latest verdict, and logging completeness (whether an intervention was logged since the latest annual survey, and the on-time check-in share), plus overdue check-ins and uncategorized "Other" entries. Teams are listed alphabetically and cannot be sorted, ranked, or scored. Leaders see units only. |
| FR-14 | Discussion questions | Verdicts and the team results view show the first three of Gallup's discussion-question paragraphs for the focus item, in order, unaltered and attributed. |
| FR-15 | Team results view | The 12 items by level, foundation items marked, with the team's latest average, change since last quarter, and company average; plus trends for Q00, the engagement score, outcomes, response rate, and verdicts. No rankings, strength labels, percentiles, or recommendations. |
| FR-16 | Quarterly data updates | "Add next quarter" loads the next prepared quarter, moves the current date to the following quarter's first day, reassesses all interventions, and notifies users; check-ins then due are on time if recorded before the next addition. Each load checks required fields, valid values, responses within headcount, known teams, quarter order, the synthetic marker, and the absence of person-level fields or free text beyond "Other" names, rejecting failures with plain errors. "Reset" restores original data, keeping accounts, the risk register, test reports, and audit logs. |

**Trust and quality**

| ID | Capability | Acceptance criteria |
|---|---|---|
| FR-17 | Privacy minimum and role-based views | Keeps employees' information confidential, so they can speak freely. Applies the privacy minimum (Section 9) before any analysis, and role limits (Section 4) before results reach users or AI. Accounts are invitation-only. A data-use notice, accepted at first sign-in, explains data use, asks users not to type names, and states that ImpactLoop information never feeds ratings, rankings, or pay. |
| FR-18 | Evidence minimum | Holds verdicts back when evidence is thin, so nobody acts without definite and consistent data. Below the minimum (Section 7), it describes changes with ranges and no label, names what is missing, and gives the earliest verdict date, if any; reported separately from the privacy minimum, which is checked first. |
| FR-19 | Consistent, grounded answers | The same question, access, and data return the stored answer; rewordings read the same way return the same verdict, numbers, and confidence. Numbers come only from the analysis; when data cannot answer, the agent says so. |
| FR-20 | Reference library | Gallup's Q00-to-Q12 wording and discussion questions, unaltered and attributed; ImpactLoop's own labeled explanations of items and measures; menu descriptions; and method notes. Explanations cite their entries. |
| FR-21 | Automated answer check | Fixed checks (numbers match the analysis; no banned causal wording; label, tier, confidence, and caveats correct; privacy rechecked) plus an AI review that the explanation neither overstates nor contradicts results. A failing explanation is rewritten once, then dropped if still failing, leaving rule-based results, a notice, and a flag. Privacy failures are withheld with a reason and flagged. Failures are logged. |
| FR-22 | Rate or flag answers | Each answer offers a helpful or not-helpful rating and a flag with a reason; flaggers see the outcome. |
| FR-23 | Human review and spot-checks | Reviewers handle every flagged, withheld, or rule-based-only answer and a random 1 in 10 of others (at least 10 per release) within three working days, correcting or retracting as needed; askers are notified and reviews logged. |
| FR-24 | Risk register and corrections | Tracks how ImpactLoop could cause harm, so problems are prevented, or caught and corrected. Records each risk's description, who could be harmed, likelihood and harm (Low, Medium, or High), warning signal, correction, owner role, last correction test, status, and review date. Seeded from Section 12, reviewed before each release and when a flag is upheld, and attached to each test report. Reviewers can limit answers to descriptions, pause verdicts, or withdraw a playbook entry, and each mode is tested every release. |
| FR-25 | Test and evaluation suite | Before each release, automated tests on the original data produce a dated report on every Section 10 target, planted story, and acceptance scenario; 60 or more routing questions (at least 8 per type); 20 decline tests; 30 questions inviting causal or overconfident claims; 20 questions asked three times; privacy probes combining views; and the false-start test (Section 9), with failures, fixes, and limitations. Ten non-technical testers check readability and logging time on the first complete release and after template changes. Builders never approve their own tests; a release ships only when every target is met. |
| FR-26 | Synthetic-data labeling and guide | ImpactLoop labels every screen, answer, download, and summary synthetic. The data guide records what was simulated and why, planted values and intended results, starting levels, the data contract, expected results after each added quarter, limitations, and that interventions logged during use show no planted effect. Only reviewers see its per-team entries and test reports. |

**Screens and devices.** Home (dashboard or own teams, with notices), Ask, Log intervention, Check-ins, Team results, Playbook, Leadership summary, Reference library, Menu, Review queue, Data guide (with the data contract and test reports), and Administration. All run in computer and phone browsers without installation, and Log intervention, Check-ins, Home, and Ask work fully on a phone. Screens show the current date, and empty ones explain why and suggest a next step.

## 7. How the agent reaches a verdict

**Periods.** ImpactLoop assesses results by calendar quarter. The baseline is the four latest quarters whose surveys closed before the start date. After quarters have surveys opening at least six weeks after it; a quarter in between is skipped. Each after quarter is compared with the same season's baseline quarter, and the fourth after quarter gives the final verdict.

**Completion.** Check-ins in after quarters decide completion: a quarter with none makes it unknown; more than half Not done means not carried out; all Done as planned, carried out; anything else, partly carried out.

**Evidence minimum.** A verdict needs (1) reportable results for both headline measures in at least three baseline and two after quarters (four after quarters for item Q12, a past-year question), with a survey quarter counting only if at least 4 people and half the team responded; (2) known completion, not "not carried out"; and (3) reliable history: logged within 30 days of the start, with the team not merged, split, or resized by more than half. Failing (1) or (2) keeps results descriptive until met; failing (3), permanently.

| Tier | When it applies | Example wording |
|---|---|---|
| 1. Descriptive | Evidence minimum not met | "Here is what has changed so far." |
| 2. Before/after | Minimum met, no defensible comparison group | "The improvement coincided with the intervention." |
| 3. Compared with similar teams | Minimum met, defensible comparison group | "Mortgage Servicing improved more than similar teams, consistent with the intervention contributing." |

**Similar teams.** Similar teams share the team's function and started within 0.30 points of its baseline focus-item average. They qualify only with reportable data for every quarter used and nothing aimed at the same focus item or intended outcome during those quarters, so one program's teams never compare with each other. A group, which may span units, is defensible with at least 5 qualifying teams whose combined average moved in step with the team on both headline measures during the baseline; otherwise the verdict stops at Tier 2.

**Meaningful change and labels.** Each headline measure's change, relative to similar teams at Tier 3 or the baseline at Tier 2, is meaningful when its likely range excludes zero and its estimate reaches 0.20 points on a survey item, 5 percentage points of annual turnover, 1.0 percentage point of absenteeism, 3 productivity index points, or 3 customer satisfaction points. The label is **meaningful improvement** if at least one measure improved and neither declined, **decline** if one declined and neither improved, **mixed result** if one improved and the other declined, and otherwise **no meaningful change**. If similar teams matched a before/after improvement, the verdict adds "change matched similar teams." Other measures, including Q00 and the engagement score, are exploratory: shown, never labeled.

**Confidence and caveats.** Confidence starts at High at Tier 3 and Moderate at Tier 2 and drops one level, never below Low, per caution flag: fewer than four after quarters; partly carried out; another intervention on the team, active in any after quarter, sharing the focus item or intended outcome; a survey quarter used below 60% response; logging more than seven days after the start; or headline measures with different results. Every verdict also notes synthetic data, self-selection (teams choosing an intervention may differ from others), and the lift that planning and follow-through alone can bring; it names overlapping interventions as inseparable and notes teams under 10 members and very wide ranges. ImpactLoop shows Low-confidence verdicts, clearly labeled, because engagement decisions tolerate some uncertainty.

**Recommended next step.** The first matching rule applies; where two options appear, both are shown with the reason.

| Result | Recommendation |
|---|---|
| Stopped | Discontinue, as the team chose |
| Not reportable, or unreliable dates or history | No verdict possible; discuss in team reviews |
| Not carried out | Adjust: complete or re-plan before assessing |
| Completion unknown | Record the missing check-in |
| Tier 1 (descriptive) | Continue until a verdict is possible |
| Mixed result | Adjust how it is done, and discuss with the team |
| Improvement on both measures, Tier 3, High or Moderate, no overlap | Expand to similar teams, or continue |
| Any other meaningful improvement, or any Low-confidence verdict | Continue and re-check at the next team review |
| No meaningful change, High or Moderate | Adjust how it is done, or discontinue |
| Decline, High or Moderate | Adjust or discontinue, and discuss with the team |

**Updates.** ImpactLoop reassesses each intervention, until it stops, whenever a check-in or quarter arrives; every view uses the latest result, keeping earlier ones as history; the earliest verdict date is when the last required after quarter arrives. In leadership summaries, an intervention type with verdicts from at least 4 teams is "consider expanding" if verdicts qualifying for expansion outnumber those with no meaningful change and none is a High- or Moderate-confidence decline, "review or retire" if it has High- or Moderate-confidence verdicts and all show no meaningful change or decline, and otherwise "keep testing."

## 8. Data approach

**Why synthetic data.** It keeps real employee information out and lets known effects be planted, so verdicts can be checked against the truth (FR-25). All data is team-level, following a data contract matching what organizations already hold.

**The synthetic organization.**

- **Organization:** a fictional retail bank's contact centers whose business problem is voluntary turnover of about 34% a year: 48 teams in 4 sites (units), about 570 employees, with 36 teams in customer service and 12 in card disputes and fraud. Most teams have 8 to 18 members; two have 5, and Identity Theft Response has 3. Two HR business partners cover two sites each, the first including Mortgage Servicing, Credit Card Services, Small Business Banking, Identity Theft Response, and Home Equity Lending.
- **Time:** history from October 2023 to September 2026. The current date starts at October 1, 2026, and four more prepared quarters, including check-ins for interventions already in the data, can be added (FR-16).
- **Surveys:** quarterly, open the first two weeks of each quarter's last month: a December annual survey of Q00 and the 12 items, and two-minute 12-item pulse surveys in March, June, and September, with no comments.
- **Participation:** about 80% annually and 72% on pulses, mostly 50% to 95% by team and quarter, with a few team-quarters below 60% or 50% and the 5-member teams sometimes under 4 responses. No incentives are modeled; who responded is never recorded.
- **Outcomes per team and quarter:** voluntary turnover (annualized share of average headcount leaving), absenteeism (share of scheduled hours lost to unplanned absence), productivity (contacts per paid hour, first year indexed to 100), and customer satisfaction (post-contact rating, 0 to 100). Response rate is only a data-quality signal.
- **Starting levels:** engagement score about 4.46, Q00 about 4.54, productivity about 104, customer satisfaction about 78, and absenteeism about 9.1% until a company-wide scheduling change in January 2026 cuts it to about 6.8% and lifts Q02 on all customer service teams.
- **Past interventions:** 10 per menu type (6 in customer service and 4 in disputes, each type on at least 4 teams per function) and 4 uncategorized "Other" entries, started October 2024 to September 2026, planted stories included. About a third improve and a few decline; some show partial or unknown completion, overlaps, or Tier 2, and about one check-in in ten is late or missed.
- **Realism:** modest, noisy effects; staff replacement; seasonal patterns; slower movement in Q11 and Q12; and a small lift after any carried-out plan. Interventions logged during use show no planted effect and affect no playbook, summary, or comparison group.

**Planted test stories.** Planted values are exact, so results follow from the rules, not chance. Mortgage Servicing, Credit Card Services, and Small Business Banking start January 8, 2026, logged on time, fully carried out, with response rates of at least 65%, no overlap, at least 6 qualifying, in-step similar teams, and three after quarters, so only the "fewer than four after quarters" flag applies.

| Team | Planted story | Intended result |
|---|---|---|
| C (customer service, 18 members) | Weekly one-on-ones aimed at Q05 and turnover; both improve far more than at similar teams | Meaningful improvement, Tier 3, Moderate; expand or continue |
| F (customer service, 14 members) | Recognition routine aimed at Q04 and productivity; no change beyond normal variation | No meaningful change, Tier 3, Moderate; adjust or discontinue |
| H (customer service, 14 members) | Work-schedule redesign aimed at Q02 and absenteeism during the company-wide change; before/after alone would credit it | No meaningful change, Tier 3, Moderate; "change matched similar teams" |
| K (disputes, 3 members) | Weekly one-on-ones | Not reportable (privacy minimum) |
| M (customer service, 9 members) | Coaching aimed at Q06 and customer satisfaction, from September 3, 2026 | Below the evidence minimum; earliest verdict April 1, 2027 |
| P | Overlapping recognition routine and coaching aimed at productivity, both effective; three after quarters | Meaningful improvement, Tier 3, Low; continue and re-check |
| R | Workload rebalancing, mostly Not done | Not carried out; no verdict |
| S | Coaching; Q06 improves, customer satisfaction declines | Mixed result; adjust and discuss |
| W | Work-schedule redesign logged 77 days after its start | Descriptive only; dates unreliable |
| Y (disputes) | Effective recognition routine; under 5 qualifying similar teams; three after quarters | Meaningful improvement, Tier 2, Low; continue and re-check |

## 9. Trust, privacy, and responsible AI

**Guardrails.** ImpactLoop uses team-level results only, keeps people reviewing its output, and turns results into actions, not labels. It never profiles individuals, reveals groups below the privacy minimum, analyzes comments or sentiment, claims an intervention "caused" or "proved" a result, invents numbers, or ranks or evaluates managers.

**Privacy minimum of 4.** A team's survey result for an item in a quarter needs at least 4 responses to that item; its quarterly outcomes and response rate need an average of at least 4 members. ImpactLoop excludes data below the minimum from every calculation and view, so subtraction cannot reveal it; Identity Theft Response can still log interventions. Comparison groups need at least 5 teams and show only an unnamed average; playbook cells and leader or summary figures need at least 4 teams. Totals that would expose hidden figures by subtraction are hidden. No view shows individual answers, answer distributions, who responded, or sub-team breakdowns. The minimum binds every role.

**Fixed rules decide; the AI explains.** Fixed, tested rules produce every number, gate, comparison group, label, tier, confidence reason, caveat, next step, date, chart, discussion question, and summary figure. The AI only routes questions and identifies their team, intervention, and measure; fills logging forms from descriptions; writes verdict explanations of at most 80 words and summary connecting sentences from fixed facts; answers general questions from the library; and reviews answers (FR-21). It never computes, explains causes, or alters Gallup text; when it is unavailable, Ask pauses and other screens show rule-based results only.

**Bias.** Before each release, a false-start test runs ImpactLoop on made-up start dates and counts false improvements, separately for teams under 10 members and larger teams.

**Protecting people.** ImpactLoop frames verdicts around interventions and team goals rather than the engagement score, keeps no employee free text, and never links its information to pay, ratings, or individual goals. A "no meaningful change" or "decline" verdict is learning about the intervention, not about the manager.

**Gallup content.** Gallup's item wording, review questions, and discussion questions appear exactly as published, with Gallup's copyright and trademark notice. ImpactLoop labels the engagement score as its own measure.

## 10. Success metrics and acceptance scenarios

| Metric | Target | Requirement |
|---|---|---|
| Test questions routed to the right answer type | At least 90% | FR-04 |
| Verdicts stating baseline, comparison group or its absence, both result lines, and confidence reasons, with a show-your-work view | 100% | FR-05 to FR-07, FR-10 |
| Answers claiming an intervention caused or proved a result | None | FR-07, FR-21 |
| Results with a next step; verdict, trend, and playbook answers with a chart | 100% | FR-08, FR-09 |
| Testers restating verdict, confidence, and next step after about 30 seconds | At least 8 of 10 | FR-07, FR-08 |
| First-time users logging an intervention in under two minutes | At least 8 of 10; median under two minutes | FR-02 |
| Planted stories reaching their intended result | All | FR-25 |
| Data shown or used below the privacy minimum, directly or by combining views | None | FR-17 |
| Repeated questions with identical verdicts, numbers, and confidence | 100% | FR-19 |
| Flagged answers reviewed within three working days | 100% | FR-23 |
| Made-up start dates reported as meaningful improvement | At most 1 in 10 per team-size group | FR-25 |
| Reviewer modes and risk corrections tested before each release | All | FR-24 |
| Leadership summaries naming a team or manager, or showing money figures | None | FR-12 |

**Acceptance scenarios.** Asked by Mortgage Servicing's HR business partner, starting from the original data, the MVP must answer:

1. "Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?" Meaningful improvement, Tier 3, Moderate.
2. "Is the recognition routine on Credit Card Services working, and what has worked for similar teams?" No meaningful change, Tier 3, Moderate, with playbook alternatives.
3. "Absenteeism fell on Small Business Banking after the work-schedule redesign. Did the redesign do that?" No meaningful change; "change matched similar teams."
4. "How are Identity Theft Response and Home Equity Lending doing since their action plans?" Identity Theft Response is not reportable; Home Equity Lending is below the evidence minimum, with its earliest verdict date.
5. "Summarize last quarter's intervention results for the steering committee." The summary recorded in the data guide.
6. After two quarters are added, a question about Home Equity Lending returns the verdict recorded in the data guide.

## 11. Assumptions, constraints, and dependencies

**Assumptions.** Organizations already collect survey results and operational outcomes, so the intervention log is the only new data; teams hold State of the Team conversations; and outcomes can be assigned to teams by quarter. Technical design rests on these working assumptions:

- Gallup permits unaltered, attributed display of its item wording, review questions, and item-specific discussion questions in this invitation-only release.
- One commercial AI service account is available, with a US$100 monthly limit covering use and testing.
- Hosting the web application and its data costs about US$25 a month.
- At least two independent people can review answers and approve tests, and 10 non-technical testers are available.

**Constraints.**

- Synthetic data only; ImpactLoop rejects data without the synthetic marker.
- AI spending stays within the monthly limit, with alerts at 50% and 80%, and a full test run uses at most a fifth of it. At the limit, Ask pauses and other screens show rule-based results only.
- The AI service receives only typed requests and filtered, team-level synthetic data, and may train on neither.
- The app runs in a web browser with no installation.

**Dependencies.** The accounts, Gallup content, library text, reviewers, and testers above.

## 12. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Logging effort limits adoption | Menu, phone-ready logging, reminders, one-tap check-ins (FR-01 to FR-03) |
| Thin data on small teams | Privacy and evidence minimums, comparison groups, small-team caveats, aggregated playbook (FR-06, FR-11, FR-17, FR-18) |
| Results over-interpreted as proof | Evidence tiers, cautious wording, confidence reasons, answer checks, human review (Section 7, FR-21, FR-23) |
| Synthetic data seen as unrealistic | Realistic structure, data guide, synthetic labels (Section 8, FR-26) |
| Privacy breach or lost employee trust, including a small team identified across quarters | Privacy minimum everywhere, exclusion from totals, no answer distributions, privacy probes (Section 9, FR-25) |
| Inconsistent or invented answers | Fixed rules, analysis-only numbers, stored answers, test suite (FR-19, FR-25) |
| Results used to rate managers, inviting score-chasing or unlogged failures | No rankings or sorting, no link to pay or ratings, team-goal framing (FR-13, Section 9) |
| Biased comparisons | Matched comparison groups, false-start test, self-selection caveats (Sections 7, 9) |
| Gallup content altered or used beyond permission | Unaltered library text only, verified by the answer check (FR-20, FR-21) |
| AI outage or spending limit reached | Rule-based results without AI wording, budget alerts, capped test runs (Section 11) |
| Interventions logged during use show no planted effect | Stated in the data guide and kept out of the playbook (FR-26, Section 8) |

## 13. Glossary

- **After quarter:** a quarter whose survey opened at least six weeks after the start date.
- **Baseline:** the four latest quarters whose surveys closed before the start date.
- **Check-in:** a scheduled record of whether an intervention was carried out.
- **Comparison group:** similar teams that ran nothing aimed at the same focus item or intended outcome; defensible with at least 5 teams whose average moved in step before the start.
- **Current date:** the synthetic organization's date, which advances only when a quarter is added.
- **Data contract:** the documented fields, meanings, units, and allowed values of all loaded data.
- **Engagement score:** ImpactLoop's average of the 12 item averages, excluding Q00.
- **Evidence tier:** how strongly data supports a verdict, from 1 (descriptive) to 3 (compared with similar teams).
- **Function:** the kind of work a team does, such as card disputes and fraud.
- **Intended outcome:** the outcome an intervention should move: voluntary turnover, absenteeism, productivity, or customer satisfaction.
- **Intervention:** a team-wide action taken to improve engagement or performance.
- **Normal variation:** a team's usual quarter-to-quarter ups and downs.
- **Playbook:** the record of past interventions and results, by type and function.
- **Privacy minimum:** at least 4 survey responses per item, or 4 team members for outcomes and response rate.
- **Q12:** Gallup's survey. Basic needs: Q01 Know What's Expected, Q02 Materials and Equipment. Individual: Q03 Do What I Do Best, Q04 Recognition or Praise, Q05 Someone Cares About Me, Q06 Encourages My Development. Teamwork: Q07 Opinions Count, Q08 Mission or Purpose, Q09 Committed to Quality, Q10 Best Friend at Work. Growth: Q11 Talk About Progress, Q12 Learn and Grow. Q00 is overall satisfaction.
- **Verdict:** ImpactLoop's assessment of an intervention: label, result lines, evidence tier, and confidence.

## 14. Appendix: Build considerations

These notes guide technical design; the product rules above take precedence.

- **Architecture:** a coordinator routes requests, calls the analysis, assembles answers, and runs the check. Records sit in a structured database and the library in a keyword-searchable document store. One access layer applies the privacy minimum before any aggregation, and role scope before any chart, answer, or AI call.
- **Analysis:** pre-built, unit-tested Python routines (pandas, SciPy, statsmodels), with no AI-generated code at run time. Likely ranges are 90% intervals, widened only if the false-start (placebo) test exceeds its limit; Tier 3 uses season-paired difference-in-differences against the equal-weighted comparison-group change. Item errors use team-quarter means, standard deviations, and response counts; turnover uses Poisson leavers per person-year. "Moved in step" means no significant baseline gap slope at the 10% level.
- **Language model:** the working assumption is an OpenAI API account, with one current small model at temperature 0, a fixed seed, and structured outputs. Answers are cached by question, data scope, data version, and prompt version. One banned-phrase list (caused, proved, because of, due to, led to, drove, resulted in) feeds prompts, checks, and tests.
- **Gallup wording:** store all 13 items verbatim, including Q00 "How satisfied are you with your company as a place to work?", Q05 "My supervisor, or someone at work, seems to care about me as a person.", Q09 "My associates or fellow employees are committed to doing quality work.", and Q12 "This last year, I have had opportunities at work to learn and grow."
- **Data and hosting:** a seeded generator writes only team-quarter aggregates, with planted series exact, as quarterly CSV bundles carrying a manifest and synthetic marker, validated with pandera or pydantic. One container runs on a managed host such as Render or Railway with Postgres and HTTPS, plus a local SQLite copy for outages; invited accounts use passwords hashed with bcrypt or argon2.
- **Testing:** Plotly chart specifications and a pytest suite on every build. The test report and risk register are organized by the govern, map, measure, and manage functions of AI risk management.
