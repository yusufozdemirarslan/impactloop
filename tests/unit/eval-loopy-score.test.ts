// The scoring of npm run eval:loopy, and the fixed question set against data/ground_truth.json.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { percentile, scoreAnswer, type LoopyQuestion } from '../../scripts/eval-loopy-score'
import type { AnswerDto } from '../../shared/api'

const question = (p: Partial<LoopyQuestion>): LoopyQuestion => ({ id: 'q', role: 'hrbp', question: 'q?', answer_type: 'verdict', expect: {}, ...p })
const answer = (p: Record<string, unknown>) => ({ answerType: 'verdict', checkStatus: 'passed', fromCache: false, explanation: 'Plain words.', verdicts: [], trend: null, playbook: null, summary: null, decline: null, clarifyingQuestion: null, ...p }) as unknown as AnswerDto
const score = (q: LoopyQuestion, json: AnswerDto | null, status = 200, modelCalls = 1) => scoreAnswer(q, { status, json, modelCalls })

const plantedCard = { interventionId: 'IL-1', assessment: { state: 'verdict', stateLabel: 'Decline', tier: 3, confidence: 'Moderate', lines: [{ measure: 'turnover', estimate: 78.0049, role: 'Intended outcome' }] } }
const plantedExpect = { interventionId: 'IL-1', assessment: { stateLabel: 'Decline', tier: 3, confidence: 'Moderate', lines: [{ measure: 'turnover', estimate: 78 }] } }

describe('scoreAnswer', () => {
  it('passes a refusal only when it is a 403 that never reached the model', () => {
    const q = question({ answer_type: null, expect: { status: 403 } })
    expect(score(q, null, 403, 0).correct).toBe(true)
    expect(score(q, null, 200, 0)).toMatchObject({ correct: false, reason: 'status 200, expected 403' })
    expect(score(q, null, 403, 1).correct).toBe(false)
  })

  it('compares planted facts at the decimals they are written with, and names the first difference', () => {
    const q = question({ expect: { verdict: plantedExpect } })
    expect(score(q, answer({ verdicts: [plantedCard] }))).toEqual({ correct: true, reason: 'ok' })
    const wrongTier = { ...plantedCard, assessment: { ...plantedCard.assessment, tier: 2 } }
    expect(score(q, answer({ verdicts: [wrongTier] }))).toEqual({ correct: false, reason: 'assessment.tier: got 2, expected 3' })
    const noConfidence = question({ expect: { verdict: { interventionId: 'IL-1', assessment: { confidence: null, lines: [] } } } })
    expect(score(noConfidence, answer({ verdicts: [{ interventionId: 'IL-1', assessment: { lines: [] } }] })).correct).toBe(true)
    expect(score(noConfidence, answer({ verdicts: [plantedCard] })).correct).toBe(false)
    expect(score(q, answer({ verdicts: [] })).reason).toMatch(/no result for IL-1/)
  })

  it('treats verdict and completion as one route, and any other type as a miss', () => {
    expect(score(question({ answer_type: 'completion' }), answer({})).correct).toBe(true)
    expect(score(question({}), answer({ answerType: 'trend' })).reason).toBe('answer type trend, expected verdict')
  })

  it('fails a stored answer, a withheld answer and causal wording', () => {
    expect(score(question({}), answer({ fromCache: true })).reason).toMatch(/stored answer/)
    expect(score(question({}), answer({ checkStatus: 'withheld' })).reason).toMatch(/withheld/)
    expect(score(question({}), answer({ explanation: 'Coaching caused it.' })).reason).toBe('causal wording: caused')
  })

  it('wants a decline to have a reason and to show no results', () => {
    const q = question({ answer_type: 'decline', expect: { noNumbers: true } })
    const decline = { answerType: 'decline', decline: { reason: 'Not available.', alternative: 'Ask this.' } }
    expect(score(q, answer(decline)).correct).toBe(true)
    expect(score(q, answer({ answerType: 'decline' })).reason).toMatch(/no reason/)
    expect(score(q, answer({ ...decline, verdicts: [plantedCard] })).reason).toMatch(/shows results/)
    expect(score(q, answer({ ...decline, trend: { points: [{ period: '2026Q3', value: null }] } })).correct).toBe(true)
    expect(score(q, answer({ ...decline, trend: { points: [{ period: '2026Q3', value: 4.1 }] } })).correct).toBe(false)
  })

  it('checks a trend point, a playbook cell, a summary, a clarifying question and a greeting', () => {
    const trend = { teamId: 'G', measure: 'csat', points: [{ period: '2026Q3', value: 79.42 }] }
    const t = question({ answer_type: 'trend', expect: { trend: { teamId: 'G' }, trendPoint: { period: '2026Q3', value: 79.4 } } })
    expect(score(t, answer({ answerType: 'trend', trend })).correct).toBe(true)
    expect(score(t, answer({ answerType: 'trend', trend: { ...trend, teamId: 'C' } })).correct).toBe(false)

    const playbook = { outcome: 'turnover', cells: [{ type: 'Coaching', function: 'Customer service', teams: 6 }] }
    const p = question({ answer_type: 'playbook', expect: { playbook: { outcome: 'turnover' }, playbookCell: { type: 'Coaching', function: 'Customer service', teams: 6 } } })
    expect(score(p, answer({ answerType: 'playbook', playbook })).correct).toBe(true)
    expect(score(p, answer({ answerType: 'playbook', playbook: { ...playbook, cells: [] } })).correct).toBe(false)

    const s = question({ answer_type: 'summary', expect: { summary: { facts: { started: 85 } } } })
    expect(score(s, answer({ answerType: 'summary', summary: { facts: { started: 85, extra: 1 } } })).correct).toBe(true)
    expect(score(s, answer({ answerType: 'summary', summary: { facts: { started: 84 } } })).correct).toBe(false)

    const c = question({ answer_type: 'clarify', expect: { clarifyMentions: ['Team C|one-on-ones', 'Team G|huddle'] } })
    expect(score(c, answer({ answerType: 'clarify', clarifyingQuestion: 'The one-on-ones or the huddle?' })).correct).toBe(true)
    expect(score(c, answer({ answerType: 'clarify', clarifyingQuestion: 'The one-on-ones?' })).correct).toBe(false)

    const g = question({ answer_type: 'general', expect: { noDigits: true, maxModelCalls: 1 } })
    expect(score(g, answer({ answerType: 'general' })).correct).toBe(true)
    expect(score(g, answer({ answerType: 'general', explanation: 'I know 12 things.' })).correct).toBe(false)
    expect(score(g, answer({ answerType: 'general' }), 200, 2).correct).toBe(false)
  })
})

describe('percentile', () => {
  it('takes the nearest rank', () => {
    expect(percentile([30, 10, 20], 50)).toBe(20)
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10)
    expect(percentile([], 95)).toBe(0)
  })
})

describe('tests/eval/loopy-questions.json', () => {
  const questions = JSON.parse(readFileSync('tests/eval/loopy-questions.json', 'utf8')) as LoopyQuestion[]
  const truth = JSON.parse(readFileSync('data/ground_truth.json', 'utf8')) as { decisions: { decision: string; expected_state: string; expected_verdict: string; expected_tier: number; expected_confidence: string | null; expected_next_step: string; metrics: { metric: string; approximate_size: number | null }[] }[] }

  it('has 18 to 20 questions with unique ids, and every role', () => {
    expect(questions.length).toBeGreaterThanOrEqual(18)
    expect(questions.length).toBeLessThanOrEqual(20)
    expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length)
    expect(new Set(questions.map((q) => q.role))).toEqual(new Set(['hrbp', 'manager', 'leader', 'reviewer', 'admin']))
    for (const q of questions) expect(q.answer_type === null, q.id).toBe(['leader', 'reviewer', 'admin'].includes(q.role))
  })

  it('states the planted results as data/ground_truth.json does', () => {
    for (const q of questions.filter((x) => x.expect.verdict)) {
      const v = q.expect.verdict!
      const d = truth.decisions.find((x) => x.decision === v.interventionId)!
      expect(v.assessment, q.id).toMatchObject({ state: d.expected_state, stateLabel: d.expected_verdict, tier: d.expected_tier, confidence: d.expected_confidence, nextStep: d.expected_next_step })
      const metrics = d.metrics.filter((m) => m.approximate_size !== null)
      expect(v.assessment.lines, q.id).toEqual(metrics.map((m) => ({ measure: m.metric, estimate: m.approximate_size })))
    }
  })
})
