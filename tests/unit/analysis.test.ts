// compute_impact (the PRD Section 7 engine) matches data/ground_truth.json for every planted decision.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Engine, planQuarters } from '../../server/analysis/engine'
import { rawFromCsv } from '../../server/data/load'
import { BANNED_PHRASES } from '../../shared/domain'
import { ANY_TEAM } from '../helpers/teams'

const truth = JSON.parse(readFileSync('data/ground_truth.json', 'utf8'))
const engine = new Engine(rawFromCsv())
const afterTwo = new Engine(rawFromCsv(['2026Q4', '2027Q1']))

describe('planted decisions reach their intended results (FR-05 to FR-08, FR-18)', () => {
  it('has at least 12 planted decisions covering positive, negative, no effect and confounded', () => {
    const kinds = new Set(truth.decisions.map((d: { kind: string }) => d.kind))
    expect(truth.decisions.length).toBeGreaterThanOrEqual(12)
    for (const k of ['positive', 'negative', 'no effect', 'confounded']) expect(kinds).toContain(k)
  })

  for (const d of truth.decisions) {
    it(`${d.decision} ${d.team}: ${d.expected_verdict}`, () => {
      const a = engine.assess(d.decision)
      expect(a.state).toBe(d.expected_state)
      expect(a.direction).toBe(d.expected_direction)
      expect(a.tier).toBe(d.expected_tier)
      expect(a.confidence ?? null).toBe(d.expected_confidence)
      expect(a.nextStep).toBe(d.expected_next_step)
      if (d.expected_state === 'verdict') expect(a.label).toBe(d.expected_verdict)
      if (d.expected_caveat) expect(a.caveats.join(' ')).toContain(d.expected_caveat)
      if (d.expected_earliest_verdict_date) expect(a.earliestVerdictDate).toBe(d.expected_earliest_verdict_date)
      for (const m of d.metrics) {
        if (m.approximate_size === null) continue
        const line = a.lines.find((l) => l.measure === m.metric)!
        const size = a.tier === 3 ? line.estimate : line.beforeAfter
        expect(size).toBeCloseTo(m.approximate_size, 1)
      }
    })
  }

  it('Home Equity Lending gets its recorded verdict after two quarters are added (acceptance scenario 6)', () => {
    for (const d of truth.after_two_quarters) {
      const a = afterTwo.assess(d.decision)
      expect(a.label).toBe(d.expected_verdict)
      expect(a.tier).toBe(d.expected_tier)
      expect(a.confidence).toBe(d.expected_confidence)
    }
  })
})

describe('periods and verdict rules (PRD Section 7)', () => {
  it('uses the four latest quarters before the start as the baseline and skips quarters within six weeks', () => {
    const plan = planQuarters('2026-01-08', new Set(['2025Q1', '2025Q2', '2025Q3', '2025Q4', '2026Q1', '2026Q2', '2026Q3']))
    expect(plan.baseline).toEqual(['2025Q1', '2025Q2', '2025Q3', '2025Q4'])
    expect(plan.after).toEqual(['2026Q1', '2026Q2', '2026Q3'])
    expect(plan.pairs['2026Q2']).toBe('2025Q2')
    const late = planQuarters('2026-09-03', new Set())
    expect(late.skipped).toEqual(['2026Q3'])
    expect(late.allAfter[0]).toBe('2026Q4')
  })

  it('never uses causal wording in rule-based explanations and keeps them within 80 words', () => {
    for (const iv of engine.interventions.values()) {
      const text = engine.assess(iv.id).explanation.toLowerCase()
      for (const banned of BANNED_PHRASES) expect(text).not.toMatch(new RegExp(`\\b${banned}\\b`))
      expect(text.split(/\s+/).length).toBeLessThanOrEqual(80)
    }
  })

  it('gives every result a next step and a reason (FR-08)', () => {
    for (const iv of engine.interventions.values()) {
      const a = engine.assess(iv.id)
      expect(a.nextStep.length).toBeGreaterThan(5)
      expect(a.nextStepReason.length).toBeGreaterThan(5)
    }
  })

  it('describes comparison groups without naming teams (FR-06)', () => {
    for (const iv of engine.interventions.values()) {
      const c = engine.assess(iv.id).comparison
      if (c) expect(c.description).not.toMatch(ANY_TEAM)
    }
  })

  it('confounded Tier 3 verdicts say the change matched similar teams', () => {
    const h = engine.assess('IL-1044')
    expect(h.matchedSimilarTeams).toBe(true)
    expect(h.lines.every((l) => l.direction === 'no meaningful change')).toBe(true)
    expect(Math.abs(h.lines.find((l) => l.measure === 'absenteeism')!.beforeAfter)).toBeGreaterThan(1)
  })
})
