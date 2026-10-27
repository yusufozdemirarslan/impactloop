// Reference library (FR-20): ImpactLoop's own labeled explanations and method notes.
// Gallup item wording is limited to what the PRD quotes; see ITEM_WORDING in org.ts.

export interface LibraryEntry {
  id: string
  category: 'Measure' | 'Method' | 'Privacy' | 'Survey'
  title: string
  body: string
  source: 'ImpactLoop explanation' | 'ImpactLoop method note' | 'Gallup Q12 (attributed)'
}

export const LIBRARY: LibraryEntry[] = [
  { id: 'L-01', category: 'Measure', title: 'Engagement score', source: 'ImpactLoop explanation', body: "ImpactLoop's own measure: the average of the 12 item averages, excluding Q00. It is exploratory in verdicts: shown, never labeled." },
  { id: 'L-02', category: 'Measure', title: 'Voluntary turnover', source: 'ImpactLoop explanation', body: 'The annualized share of average headcount that left by choice in the quarter. A meaningful change is at least 5 percentage points.' },
  { id: 'L-03', category: 'Measure', title: 'Absenteeism', source: 'ImpactLoop explanation', body: 'The share of scheduled hours lost to unplanned absence. A meaningful change is at least 1.0 percentage point.' },
  { id: 'L-04', category: 'Measure', title: 'Productivity', source: 'ImpactLoop explanation', body: 'Contacts per paid hour, with the first year indexed to 100. A meaningful change is at least 3 index points.' },
  { id: 'L-05', category: 'Measure', title: 'Customer satisfaction', source: 'ImpactLoop explanation', body: 'The post-contact rating from 0 to 100. A meaningful change is at least 3 points.' },
  { id: 'L-06', category: 'Measure', title: 'Response rate', source: 'ImpactLoop explanation', body: 'Responses as a share of team members. Only a data-quality signal: a quarter below 60% lowers confidence, and a quarter below 50% does not count toward the evidence minimum.' },
  { id: 'L-07', category: 'Method', title: 'Baseline and after quarters', source: 'ImpactLoop method note', body: 'The baseline is the four latest quarters whose surveys closed before the start date. After quarters have surveys opening at least six weeks after it; a quarter in between is skipped. Each after quarter is compared with the same season’s baseline quarter.' },
  { id: 'L-08', category: 'Method', title: 'Evidence tiers', source: 'ImpactLoop method note', body: 'Tier 1, Descriptive: the evidence minimum is not met. Tier 2, Before/after: the minimum is met but no defensible comparison group exists. Tier 3, Compared with similar teams: the minimum is met with a defensible comparison group.' },
  { id: 'L-09', category: 'Method', title: 'Similar teams', source: 'ImpactLoop method note', body: 'Teams in the same function that started within 0.30 points of the team’s baseline focus-item average and ran nothing aimed at the same focus item or intended outcome. Defensible with at least 5 teams whose combined average moved in step during the baseline. Shown only as an unnamed average.' },
  { id: 'L-10', category: 'Method', title: 'Meaningful change', source: 'ImpactLoop method note', body: 'A change is meaningful when its 90% likely range excludes zero and its estimate reaches 0.20 points on a survey item, 5 percentage points of turnover, 1.0 percentage point of absenteeism, 3 productivity index points, or 3 customer satisfaction points.' },
  { id: 'L-11', category: 'Method', title: 'Confidence', source: 'ImpactLoop method note', body: 'Starts at High at Tier 3 and Moderate at Tier 2, and drops one level per caution flag, never below Low: fewer than four after quarters, partly carried out, an overlapping intervention, a survey quarter below 60% response, logging more than seven days after the start, or headline measures with different results.' },
  { id: 'L-12', category: 'Method', title: 'Completion', source: 'ImpactLoop method note', body: 'Check-ins in after quarters decide completion: a quarter with none makes it unknown; more than half Not done means not carried out; all Done as planned, carried out; anything else, partly carried out.' },
  { id: 'L-13', category: 'Privacy', title: 'Privacy minimum', source: 'ImpactLoop explanation', body: 'A survey result needs at least 4 responses to the item; outcomes and response rate need an average of at least 4 members. Data below the minimum is excluded from every calculation and view. Comparison groups need at least 5 teams; playbook cells and summary figures need at least 4.' },
  { id: 'L-14', category: 'Privacy', title: 'Evidence minimum', source: 'ImpactLoop explanation', body: 'Reportable results for both headline measures in at least three baseline and two after quarters (four for Q12), known completion, and reliable history: logged within 30 days of the start, with the team not merged, split, or resized by more than half.' },
  { id: 'L-15', category: 'Survey', title: 'Survey cadence', source: 'ImpactLoop explanation', body: 'Surveys open in the first two weeks of each quarter’s last month: a December annual survey of Q00 and the 12 items, and two-minute 12-item pulse surveys in March, June, and September. No comments are collected.' },
]

/** The two review questions teams ask in later reviews (PRD Section 2). */
export const REVIEW_QUESTIONS = ['Did we complete the actions we said we would?', 'Did completing them make a difference?']

export const GALLUP_NOTICE = 'Q12 item wording and review questions © Gallup, Inc. All rights reserved. Q12 is a trademark of Gallup, Inc. The engagement score is an ImpactLoop measure.'
