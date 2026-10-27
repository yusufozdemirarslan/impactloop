// Verdicts from the organization's other two sites, held only as unnamed aggregate
// records (no team names leave their units). Combined with this unit's verdicts in the playbook.
import type { FunctionName, InterventionType, OutcomeId, PlaybookRecord, VerdictLabel } from '../types'

type T = Exclude<InterventionType, 'Other'>
const CS: FunctionName = 'Customer service'
const DF: FunctionName = 'Card disputes and fraud'
const OUT: Record<T, OutcomeId> = {
  'Weekly one-on-ones': 'turnover',
  'Recognition routine': 'productivity',
  Coaching: 'csat',
  'Workload rebalancing': 'turnover',
  'Work-schedule redesign': 'absenteeism',
}

let n = 0
const r = (type: T, fn: FunctionName, label: VerdictLabel, tier: 2 | 3 = 3, overlap = false): PlaybookRecord => ({
  type,
  function: fn,
  outcome: OUT[type],
  label,
  tier,
  overlap,
  teamKey: `other-${++n}`,
})

export const OTHER_UNIT_VERDICTS: PlaybookRecord[] = [
  r('Weekly one-on-ones', CS, 'Meaningful improvement'),
  r('Weekly one-on-ones', CS, 'Meaningful improvement'),
  r('Weekly one-on-ones', CS, 'No meaningful change'),
  r('Weekly one-on-ones', DF, 'Meaningful improvement'),
  r('Recognition routine', CS, 'No meaningful change'),
  r('Recognition routine', CS, 'Meaningful improvement', 2),
  r('Recognition routine', CS, 'No meaningful change'),
  r('Recognition routine', DF, 'No meaningful change'),
  r('Coaching', CS, 'Meaningful improvement'),
  r('Coaching', CS, 'No meaningful change'),
  r('Coaching', DF, 'Decline'),
  r('Coaching', DF, 'No meaningful change', 2),
  r('Workload rebalancing', CS, 'Meaningful improvement'),
  r('Workload rebalancing', CS, 'No meaningful change'),
  r('Workload rebalancing', DF, 'No meaningful change'),
  r('Workload rebalancing', DF, 'No meaningful change', 2),
  r('Work-schedule redesign', CS, 'No meaningful change'),
  r('Work-schedule redesign', CS, 'Meaningful improvement'),
  r('Work-schedule redesign', DF, 'Meaningful improvement'),
  r('Work-schedule redesign', DF, 'No meaningful change'),
  r('Work-schedule redesign', DF, 'Meaningful improvement', 2),
  r('Work-schedule redesign', DF, 'No meaningful change'),
]

/** Interventions organization-wide (PRD Section 8: 10 per menu type plus 4 "Other"). */
export const ORG_INTERVENTION_TOTALS = { perType: 10, other: 4 }
