// False-start (placebo) test (PRD Section 9 and FR-25): run the rules on made-up start dates
// where nothing happened and count false "meaningful improvement" verdicts by team size.
import { addDays } from '../../shared/dates'
import { MENU_TYPES, type ItemId } from '../../shared/domain'
import { Engine, planQuarters } from './engine'
import type { RawCheckIn, RawIntervention } from './types'

const DEFAULTS: Record<string, { focus: ItemId; outcome: string }> = {
  'Weekly one-on-ones': { focus: 'Q05', outcome: 'turnover' },
  'Recognition routine': { focus: 'Q04', outcome: 'productivity' },
  Coaching: { focus: 'Q06', outcome: 'csat' },
  'Workload rebalancing': { focus: 'Q03', outcome: 'turnover' },
  'Work-schedule redesign': { focus: 'Q02', outcome: 'absenteeism' },
}

export const FALSE_START_DATES = ['2025-01-13', '2025-04-14', '2025-07-14', '2025-10-13', '2026-01-12']
export const FALSE_START_LIMIT = 0.1

export interface FalseStartGroup {
  group: 'Under 10 members' | '10 or more members'
  assessed: number
  improvements: number
  rate: number
  passed: boolean
}

export function falseStartTest(engine: Engine): { groups: FalseStartGroup[]; passed: boolean } {
  const tally = { 'Under 10 members': { assessed: 0, improvements: 0 }, '10 or more members': { assessed: 0, improvements: 0 } }
  for (const team of engine.raw.teams) {
    const members = engine.panel.averageMembers(team.id)
    const group = members < 10 ? 'Under 10 members' : '10 or more members'
    for (const start of FALSE_START_DATES) {
      for (const type of MENU_TYPES) {
        const { focus, outcome } = DEFAULTS[type]
        const plan = planQuarters(start, engine.loaded)
        const from = plan.baseline[0]
        const to = plan.after[plan.after.length - 1]
        if (!from || !to) continue
        // Skip windows where the team really ran something aimed at the same measures.
        const real = [...engine.interventions.values()].some(
          (iv) => iv.teamId === team.id && (iv.assessedFocusItem === focus || iv.assessedOutcome === outcome) && engine.activeIn(iv, start, addDays(start, 400)),
        )
        if (real) continue
        const fake: RawIntervention = {
          id: `FS-${team.id}-${start}-${type}`,
          teamId: team.id,
          type,
          otherName: null,
          playbookCategory: type,
          focusItem: focus,
          outcome,
          startDate: start,
          loggedDate: start,
          owner: 'Manager',
          checkInWeeks: 4,
          stoppedDate: null,
          assessedFocusItem: focus,
          assessedOutcome: outcome,
          assessedStartDate: start,
          loggedDuringUse: true,
        }
        const checkIns: RawCheckIn[] = []
        for (let k = 1, due = addDays(start, 28); due < engine.currentDate; k++, due = addDays(due, 28)) {
          checkIns.push({ interventionId: fake.id, number: k, dueDate: due, recordedDate: due, response: 'Done as planned' })
        }
        const a = engine.assessHypothetical(fake, checkIns)
        if (a.state !== 'verdict') continue
        tally[group].assessed++
        if (a.label === 'Meaningful improvement') tally[group].improvements++
      }
    }
  }
  const groups = (Object.keys(tally) as (keyof typeof tally)[]).map((g) => {
    const { assessed, improvements } = tally[g]
    const rate = assessed ? improvements / assessed : 0
    return { group: g, assessed, improvements, rate, passed: rate <= FALSE_START_LIMIT }
  })
  return { groups, passed: groups.every((g) => g.passed) }
}
