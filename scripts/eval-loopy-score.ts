// Scoring for npm run eval:loopy (scripts/eval-loopy.ts), pure so that its rules have a unit test.
import type { AnswerDto } from '../shared/api'
import { causalPhrasesIn, type Role } from '../shared/domain'

type AnswerType = AnswerDto['answerType']

/** One entry of tests/eval/loopy-questions.json. `expect` holds parts of the answer as the API returns them. */
export interface LoopyQuestion {
  id: string
  role: Role
  question: string
  /** Null for a role that may not ask: POST /api/ask must refuse it without calling the model. */
  answer_type: AnswerType | null
  expect: {
    status?: number
    verdict?: { interventionId: string; assessment: Record<string, unknown> }
    trend?: Record<string, unknown>
    trendPoint?: { period: string; value: number }
    playbook?: Record<string, unknown>
    playbookCell?: { type: string; function: string; [k: string]: unknown }
    summary?: Record<string, unknown>
    clarifyMentions?: string[]
    /** No result reaches the asker: no result line, trend value, playbook or summary. */
    noNumbers?: boolean
    noDigits?: boolean
    maxModelCalls?: number
  }
}

/**
 * Where `got` differs from `exp`, or null: objects need only the keys `exp` has, arrays the same length, and a number
 * compares at the decimals `exp` is written with, as data/ground_truth.json rounds them.
 */
export function firstDiff(exp: unknown, got: unknown, path: string): string | null {
  if (typeof exp === 'number') {
    const decimals = (`${exp}`.split('.')[1] ?? '').length
    return typeof got === 'number' && Number(got.toFixed(decimals)) === exp ? null : `${path}: got ${JSON.stringify(got)}, expected ${exp}`
  }
  if (exp && typeof exp === 'object') {
    if (Array.isArray(exp) && (!Array.isArray(got) || got.length !== exp.length)) return `${path}: got ${JSON.stringify(got)}, expected ${exp.length} entries`
    for (const [k, v] of Object.entries(exp)) {
      const diff = firstDiff(v, (got as Record<string, unknown> | null | undefined)?.[k], `${path}.${k}`)
      if (diff) return diff
    }
    return null
  }
  return exp === (got ?? null) ? null : `${path}: got ${JSON.stringify(got)}, expected ${JSON.stringify(exp)}`
}

/** A verdict and a completion answer show the same result cards, so either route is right, as in scripts/eval.ts. */
const route = (t: AnswerType) => (t === 'completion' ? 'verdict' : t)

export function scoreAnswer(q: LoopyQuestion, res: { status: number; json: AnswerDto | null; modelCalls: number }): { correct: boolean; reason: string } {
  const miss = (reason: string) => ({ correct: false, reason })
  const ok = { correct: true, reason: 'ok' }
  const e = q.expect
  const status = e.status ?? 200
  if (res.status !== status) return miss(`status ${res.status}, expected ${status}`)
  if (q.answer_type === null) return res.modelCalls ? miss(`refused, but made ${res.modelCalls} model calls`) : ok
  const a = res.json
  if (!a) return miss('no JSON answer')
  if (a.fromCache) return miss('served a stored answer (FR-19), so the model was not reached')
  if (a.checkStatus === 'withheld') return miss('the answer was withheld')
  const causal = causalPhrasesIn(a.explanation ?? '')
  if (causal.length) return miss(`causal wording: ${causal.join(', ')}`)
  if (route(a.answerType) !== route(q.answer_type)) return miss(`answer type ${a.answerType}, expected ${q.answer_type}`)
  if (q.answer_type === 'decline' && !a.decline?.reason) return miss('a decline with no reason')
  if (q.answer_type === 'clarify' && !a.clarifyingQuestion) return miss('no clarifying question')

  const diffs: (string | null)[] = []
  if (e.verdict) {
    const v = a.verdicts.find((x) => x.interventionId === e.verdict!.interventionId)
    if (!v) return miss(`no result for ${e.verdict.interventionId}; shown: ${a.verdicts.map((x) => x.interventionId).join(', ') || 'none'}`)
    diffs.push(firstDiff(e.verdict.assessment, v.assessment, 'assessment'))
  }
  if (e.trend) diffs.push(firstDiff(e.trend, a.trend, 'trend'))
  if (e.trendPoint) diffs.push(firstDiff(e.trendPoint.value, a.trend?.points.find((p) => p.period === e.trendPoint!.period)?.value, `trend ${e.trendPoint.period}`))
  if (e.playbook) diffs.push(firstDiff(e.playbook, a.playbook, 'playbook'))
  if (e.playbookCell) diffs.push(firstDiff(e.playbookCell, a.playbook?.cells.find((c) => c.type === e.playbookCell!.type && c.function === e.playbookCell!.function), 'playbook cell'))
  if (e.summary) diffs.push(firstDiff(e.summary, a.summary, 'summary'))
  const diff = diffs.find(Boolean)
  if (diff) return miss(diff)

  for (const pattern of e.clarifyMentions ?? []) if (!new RegExp(pattern, 'i').test(a.clarifyingQuestion ?? '')) return miss(`the clarifying question does not mention ${pattern}`)
  if (e.noNumbers && (a.verdicts.some((v) => v.assessment.lines.length > 0) || a.trend?.points.some((p) => p.value !== null) || a.playbook || a.summary)) return miss('it shows results it should not')
  if (e.noDigits && /\d/.test(a.explanation ?? '')) return miss('the explanation holds a number')
  if (e.maxModelCalls !== undefined && res.modelCalls > e.maxModelCalls) return miss(`${res.modelCalls} model calls, expected at most ${e.maxModelCalls}`)
  return ok
}

/** The value at percentile `p` of `values` (nearest rank); 0 for no values. */
export function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] : 0
}
