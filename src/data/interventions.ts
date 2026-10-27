// Interventions logged for the 24 teams in the demo HR business partner's units.
// Planted stories follow PRD Section 8; the remaining entries are ordinary history.
// Each spec holds the planted change and its likely-range half-width. Labels, tiers,
// confidence and next steps are NOT stored: lib/rules.ts derives them with the PRD's rules.
import type { CheckIn, CheckInResponse, Intervention, InterventionSpec, InterventionType, ItemId, OutcomeId } from '../types'
import { addDays, daysBetween, quarterOf } from '../lib/dates'
import { ORG } from './org'

interface Draft {
  id: string
  teamId: string
  type: InterventionType
  otherName?: string
  categorized?: boolean
  focusItem: ItemId
  outcome: OutcomeId
  startDate: string
  loggedAfterDays?: number
  owner?: 'Manager' | 'Team member'
  checkInWeeks?: number
  stoppedDate?: string
  /** Check-ins stop when the fourth after quarter arrives. */
  finalDate?: string
  /** Responses by check-in index; any index not listed is "Done as planned". */
  responses?: Record<number, CheckInResponse>
  /** Check-ins due on or after this date were never recorded. */
  missedFrom?: string
  /** Days late by check-in index. */
  late?: Record<number, number>
  /** Planted stories with every check-in on time. */
  onTimeOnly?: boolean
  spec: InterventionSpec
}

const spec = (
  focus: number,
  outcome: number,
  hwFocus: number,
  hwOutcome: number,
  comparisonTeams: number,
  comparisonInStep = true,
): InterventionSpec => ({
  effect: { focus, outcome },
  halfWidth: { focus: hwFocus, outcome: hwOutcome },
  comparisonTeams,
  comparisonInStep,
})

const DRAFTS: Draft[] = [
  // Planted stories (PRD Section 8)
  { id: 'IL-1042', onTimeOnly: true, teamId: 'C', type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2026-01-08', spec: spec(0.48, -11.2, 0.21, 7.2, 7) },
  { id: 'IL-1043', onTimeOnly: true, teamId: 'F', type: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity', startDate: '2026-01-08', spec: spec(0.06, 0.8, 0.21, 2.7, 8) },
  { id: 'IL-1044', onTimeOnly: true, teamId: 'H', type: 'Work-schedule redesign', focusItem: 'Q02', outcome: 'absenteeism', startDate: '2026-01-08', spec: spec(0.04, -0.2, 0.18, 0.7, 9) },
  { id: 'IL-1051', teamId: 'K', type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2026-02-02', spec: spec(0, 0, 0, 0, 0, false) },
  { id: 'IL-1077', teamId: 'M', type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: '2026-09-03', spec: spec(0, 0, 0.2, 3, 6) },
  { id: 'IL-1045', teamId: 'P', type: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity', startDate: '2026-01-08', loggedAfterDays: 2, late: { 4: 9 }, spec: spec(0.31, 4.6, 0.17, 2.4, 6) },
  { id: 'IL-1046', teamId: 'P', type: 'Coaching', focusItem: 'Q06', outcome: 'productivity', startDate: '2026-01-12', owner: 'Team member', loggedAfterDays: 1, spec: spec(0.27, 4.6, 0.16, 2.4, 6) },
  { id: 'IL-1049', teamId: 'R', type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', startDate: '2026-02-09', loggedAfterDays: 3, responses: { 0: 'Partly done', 1: 'Not done', 2: 'Not done', 3: 'Not done', 4: 'Partly done', 5: 'Not done', 6: 'Not done', 7: 'Not done', 8: 'Not done' }, spec: spec(0.02, 0.6, 0.2, 6, 7) },
  { id: 'IL-1008', teamId: 'S', type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: '2025-07-07', finalDate: '2026-07-01', late: { 6: 11 }, spec: spec(0.33, -4.2, 0.16, 2.6, 6) },
  { id: 'IL-1011', teamId: 'W', type: 'Work-schedule redesign', focusItem: 'Q02', outcome: 'absenteeism', startDate: '2025-10-06', loggedAfterDays: 77, spec: spec(0.08, -0.3, 0.2, 0.9, 6) },
  { id: 'IL-1047', teamId: 'Y', type: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity', startDate: '2026-01-14', spec: spec(0.34, 4.1, 0.22, 2.9, 3) },

  // Other history in these units
  { id: 'IL-0961', teamId: 'V', type: 'Work-schedule redesign', focusItem: 'Q02', outcome: 'absenteeism', startDate: '2024-10-07', finalDate: '2025-10-01', spec: spec(0.29, -1.6, 0.15, 0.9, 6) },
  { id: 'IL-0972', teamId: 'A', type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2025-01-13', finalDate: '2026-01-01', spec: spec(0.31, -7.5, 0.16, 4.8, 7) },
  { id: 'IL-0975', teamId: 'T', type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', startDate: '2025-01-20', finalDate: '2026-04-01', late: { 5: 10 }, responses: { 2: 'Partly done' }, spec: spec(0.07, -2.0, 0.15, 4.4, 7) },
  { id: 'IL-0978', teamId: 'J', type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2025-02-03', finalDate: '2026-04-01', spec: spec(0.09, -6.2, 0.17, 4.1, 6) },
  { id: 'IL-0983', teamId: 'Z', type: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity', startDate: '2025-04-07', finalDate: '2026-04-01', spec: spec(0.08, 1.1, 0.15, 2.4, 5) },
  { id: 'IL-0984', teamId: 'D', type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', startDate: '2025-04-14', finalDate: '2026-04-01', late: { 3: 12 }, spec: spec(-0.27, 6.4, 0.17, 5.0, 5) },
  { id: 'IL-0986', teamId: 'U', type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: '2025-04-21', finalDate: '2026-07-01', spec: spec(0.12, 1.0, 0.3, 4.0, 5) },
  { id: 'IL-0990', teamId: 'X', type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', startDate: '2025-05-05', loggedAfterDays: 12, finalDate: '2026-07-01', spec: spec(-0.1, 2.5, 0.17, 5.1, 6) },
  { id: 'IL-1003', teamId: 'N', type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2025-07-14', finalDate: '2026-07-01', late: { 8: 9 }, spec: spec(0.05, -1.4, 0.18, 5.2, 5) },
  { id: 'IL-1013', teamId: 'Q', type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', startDate: '2025-10-13', finalDate: '2026-10-01', spec: spec(-0.04, 1.8, 0.16, 5.0, 8) },
  { id: 'IL-1048', teamId: 'L', type: 'Work-schedule redesign', focusItem: 'Q02', outcome: 'absenteeism', startDate: '2026-01-19', checkInWeeks: 6, spec: spec(0.1, -0.4, 0.35, 1.6, 6) },
  { id: 'IL-1050', teamId: 'G', type: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity', startDate: '2026-02-16', missedFrom: '2026-07-01', spec: spec(0.12, 1.5, 0.2, 2.8, 7) },
  { id: 'IL-1055', teamId: 'B', type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: '2026-03-02', stoppedDate: '2026-06-15', responses: { 2: 'Partly done' }, spec: spec(0, 0, 0.2, 3, 7) },
  { id: 'IL-1068', teamId: 'E', type: 'Other', otherName: 'Peer buddy program', categorized: false, focusItem: 'Q10', outcome: 'turnover', startDate: '2026-07-13', owner: 'Team member', spec: spec(0.06, -1.2, 0.24, 6.5, 7) },
]

function buildCheckIns(d: Draft): CheckIn[] {
  const weeks = d.checkInWeeks ?? 4
  const loggedDate = addDays(d.startDate, d.loggedAfterDays ?? 0)
  const end = [ORG.currentDate, d.stoppedDate, d.finalDate].filter(Boolean).sort()[0] as string
  const out: CheckIn[] = []
  let i = 0
  for (let due = addDays(d.startDate, weeks * 7); ; due = addDays(due, weeks * 7), i++) {
    if (due < loggedDate) continue
    if (due >= end) {
      // Next upcoming check-in for active interventions.
      if (!d.stoppedDate && !d.finalDate) out.push({ due })
      break
    }
    if (d.missedFrom && due >= d.missedFrom) {
      out.push({ due })
      continue
    }
    const lateDays = d.late?.[i] ?? (i % 8 === 6 && !d.onTimeOnly ? 10 : i % 3 === 1 ? 2 : 0)
    out.push({ due, recorded: addDays(due, lateDays), response: d.responses?.[i] ?? 'Done as planned' })
  }
  return out
}

export const INTERVENTIONS: Intervention[] = DRAFTS.map((d) => ({
  id: d.id,
  teamId: d.teamId,
  type: d.type,
  otherName: d.otherName,
  categorized: d.categorized,
  focusItem: d.focusItem,
  outcome: d.outcome,
  startDate: d.startDate,
  loggedDate: addDays(d.startDate, d.loggedAfterDays ?? 0),
  owner: d.owner ?? 'Manager',
  checkInWeeks: d.checkInWeeks ?? 4,
  stoppedDate: d.stoppedDate,
  checkIns: buildCheckIns(d),
  spec: d.spec,
}))

export const isLate = (c: CheckIn) => !!c.recorded && daysBetween(c.due, c.recorded) > 7
export const isOverdue = (c: CheckIn) => !c.recorded && c.due < ORG.currentDate
export const checkInQuarter = (c: CheckIn) => quarterOf(c.due)
