// Checks that every planted story reaches its intended result under the PRD Section 7 rules.
import type { Assessment } from '../../shared/types'
import { Engine } from '../analysis/engine'
import type { RawData } from '../analysis/types'
import type { Expectation, InterventionSpec } from './planted'
import { PLANTED } from './planted'

export interface StoryCheck {
  id: string
  teamId: string
  when: 'original data' | 'after two added quarters'
  expected: Expectation
  actual: Pick<Assessment, 'state' | 'label' | 'tier' | 'confidence' | 'direction' | 'nextStep' | 'matchedSimilarTeams' | 'earliestVerdictDate'> & { comparisonTeams: number | null }
  ok: boolean
  problems: string[]
}

export function compare(spec: InterventionSpec, exp: Expectation, a: Assessment, when: StoryCheck['when']): StoryCheck {
  const problems: string[] = []
  const check = (name: string, want: unknown, got: unknown) => {
    if (want !== undefined && want !== got) problems.push(`${name}: expected ${String(want)}, got ${String(got)}`)
  }
  check('state', exp.state, a.state)
  check('label', exp.label, a.label)
  check('tier', exp.tier, a.tier)
  check('confidence', exp.confidence, a.confidence)
  check('direction', exp.direction, a.direction)
  check('next step', exp.nextStep, a.nextStep)
  check('matched similar teams', exp.matchedSimilarTeams, exp.matchedSimilarTeams === undefined ? undefined : a.matchedSimilarTeams)
  check('earliest verdict date', exp.earliestVerdictDate, a.earliestVerdictDate)
  return {
    id: spec.id,
    teamId: spec.teamId,
    when,
    expected: exp,
    actual: {
      state: a.state,
      label: a.label,
      tier: a.tier,
      confidence: a.confidence,
      direction: a.direction,
      nextStep: a.nextStep,
      matchedSimilarTeams: a.matchedSimilarTeams,
      earliestVerdictDate: a.earliestVerdictDate,
      comparisonTeams: a.comparison?.teams ?? null,
    },
    ok: problems.length === 0,
    problems,
  }
}

export function verifyPlanted(base: RawData, future: RawData): StoryCheck[] {
  const e0 = new Engine(base)
  const e1 = new Engine(future)
  const out: StoryCheck[] = []
  for (const p of PLANTED) {
    if (p.expect) out.push(compare(p, p.expect, e0.assess(p.id), 'original data'))
    if (p.expectAfterTwoQuarters) out.push(compare(p, p.expectAfterTwoQuarters, e1.assess(p.id), 'after two added quarters'))
  }
  return out
}
