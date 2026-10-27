// Review queue (FR-23) and risk register (FR-24), seeded from PRD Section 12.
import type { ReviewItem, Risk } from '../types'

export const REVIEW_QUEUE: ReviewItem[] = [
  {
    id: 'RV-311',
    question: 'Did weekly one-on-ones reduce turnover on Team C?',
    reason: 'Random spot-check',
    unit: 'Ashford Center',
    received: '2026-10-01',
    dueBy: '2026-10-06',
    status: 'Open',
    note: 'Selected in the 1-in-10 sample. Answer passed every fixed check.',
  },
  {
    id: 'RV-309',
    question: 'Is the recognition routine on Team F working?',
    reason: 'Flagged',
    unit: 'Ashford Center',
    received: '2026-09-30',
    dueBy: '2026-10-05',
    status: 'Open',
    note: 'Flag reason from asker: "The playbook alternatives were hard to compare."',
  },
  {
    id: 'RV-305',
    question: 'How is Team K doing on its one-on-ones?',
    reason: 'Withheld',
    unit: 'Ashford Center',
    received: '2026-09-28',
    dueBy: '2026-10-01',
    status: 'Confirmed',
    note: 'Withheld under the privacy minimum. Reviewer confirmed the withholding was correct.',
  },
  {
    id: 'RV-302',
    question: 'What has worked for similar teams to reduce absenteeism?',
    reason: 'Rule-based only',
    unit: 'Bellmont Center',
    received: '2026-09-24',
    dueBy: '2026-09-29',
    status: 'Corrected',
    note: 'Explanation dropped after failing the answer check twice. Reviewer added approved wording; asker notified.',
  },
  {
    id: 'RV-298',
    question: 'Did the workload rebalancing on Team D cause the rise in turnover?',
    reason: 'Flagged',
    unit: 'Ashford Center',
    received: '2026-09-21',
    dueBy: '2026-09-24',
    status: 'Corrected',
    note: 'Answer restated the question using causal wording. Reviewer corrected the restatement; banned-phrase test added.',
  },
]

export const RISKS: Risk[] = [
  { id: 'R-01', description: 'Logging effort limits adoption', harmed: 'Managers, HR business partners', likelihood: 'Medium', harm: 'Medium', signal: 'Logging completeness below 70% in a unit', correction: 'Menu, phone-ready logging, reminders, one-tap check-ins', owner: 'HR business partner', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-02', description: 'Thin data on small teams', harmed: 'Employees on small teams', likelihood: 'High', harm: 'High', signal: 'Verdicts on teams under 10 members', correction: 'Privacy and evidence minimums, small-team caveats, aggregated playbook', owner: 'Reviewer', lastTest: '2026-09-22', status: 'Correction active', reviewDate: '2026-12-15' },
  { id: 'R-03', description: 'Results over-interpreted as proof', harmed: 'Leaders, managers', likelihood: 'Medium', harm: 'High', signal: 'Flags citing overstated answers', correction: 'Evidence tiers, cautious wording, confidence reasons, answer checks', owner: 'Reviewer', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-04', description: 'Synthetic data seen as unrealistic', harmed: 'Leaders', likelihood: 'Low', harm: 'Low', signal: 'Tester feedback on realism', correction: 'Realistic structure, data guide, synthetic labels', owner: 'Reviewer', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-05', description: 'Privacy breach or lost employee trust, including a small team identified across quarters', harmed: 'Employees', likelihood: 'Low', harm: 'High', signal: 'Privacy probe failure', correction: 'Privacy minimum everywhere, exclusion from totals, no answer distributions', owner: 'Reviewer', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-06', description: 'Inconsistent or invented answers', harmed: 'All users', likelihood: 'Medium', harm: 'Medium', signal: 'Repeat-question mismatch', correction: 'Fixed rules, analysis-only numbers, stored answers, test suite', owner: 'Reviewer', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-07', description: 'Results used to rate managers', harmed: 'Managers, employees', likelihood: 'Medium', harm: 'High', signal: 'Requests to sort or rank teams', correction: 'No rankings or sorting, no link to pay or ratings, team-goal framing', owner: 'HR business partner', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-08', description: 'Biased comparisons', harmed: 'Managers', likelihood: 'Medium', harm: 'Medium', signal: 'False-start test above 1 in 10', correction: 'Matched comparison groups, false-start test, self-selection caveats', owner: 'Reviewer', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-09', description: 'Gallup content altered or used beyond permission', harmed: 'Organization', likelihood: 'Low', harm: 'Medium', signal: 'Answer check detects altered wording', correction: 'Unaltered library text only, verified by the answer check', owner: 'Administrator', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-10', description: 'AI outage or spending limit reached', harmed: 'All users', likelihood: 'Low', harm: 'Low', signal: 'Spending alert at 50% or 80%', correction: 'Rule-based results without AI wording, budget alerts, capped test runs', owner: 'Administrator', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
  { id: 'R-11', description: 'Interventions logged during use show no planted effect', harmed: 'Testers', likelihood: 'High', harm: 'Low', signal: 'Questions about new entries', correction: 'Stated in the data guide and kept out of the playbook', owner: 'Reviewer', lastTest: '2026-09-22', status: 'Monitored', reviewDate: '2026-12-15' },
]
