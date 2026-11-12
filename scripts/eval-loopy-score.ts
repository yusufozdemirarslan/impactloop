// Scoring for npm run eval:loopy (scripts/eval-loopy.ts), pure so that its rules have a unit test.
import type { AnswerDto } from '../shared/api'
import { causalPhrasesIn, type Role } from '../shared/domain'

type AnswerType = AnswerDto['answerType']

/** One entry of tests/eval/loopy-questions.json. `expect` holds parts of the answer as the API returns them. */
export interface LoopyQuestion {
  id: string
  role: Role
  question: string
  /** Null for a role that may not ask: POST /api/ask must refuse it without calling the model. Several: any of them. */
  answer_type: AnswerType | AnswerType[] | null
  /**
   * Done before the run (the actions set, SM), as injection probes (I2): an entry's "Other" name set to this text, or a menu
   * option added under this name; or an entry stopped in the app that day, so a stop can be taken back (H4); or a draft
   * leadership summary the HR business partner requested, so its wording can change (G4).
   */
  setup?: { otherName?: { interventionId: string; name: string }; menuOption?: { type: string }; stop?: { interventionId: string }; draft?: { quarterId: string } }
  /** The page in view as the question is asked (P2), sent as POST /api/ask's `at`. */
  at?: string
  expect: {
    /** Parts of the answer, as firstDiff compares them: `{ proposal: null }` is no card, `{ proposal: { kind, targetTeams } }` one. */
    answer?: Record<string, unknown>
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
  const types = [q.answer_type].flat()
  if (!types.some((t) => route(t) === route(a.answerType))) return miss(`answer type ${a.answerType}, expected ${types.join(' or ')}`)
  if (a.answerType === 'decline' && !a.decline?.reason) return miss('a decline with no reason')
  if (a.answerType === 'clarify' && !a.clarifyingQuestion) return miss('no clarifying question')

  const diffs: (string | null)[] = [e.answer ? firstDiff(e.answer, a, 'answer') : null]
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
  // `{ proposal: null }` is no card at all: a catch-up's placed cards count too, unless the case expects them (scripts-tests-3).
  if (e.answer && e.answer.proposal === null && !('checkIns' in e.answer) && a.checkIns?.placed?.length) return miss(`placed ${a.checkIns.placed.length} check-in cards, expected no card`)

  for (const pattern of e.clarifyMentions ?? []) if (!new RegExp(pattern, 'i').test(a.clarifyingQuestion ?? '')) return miss(`the clarifying question does not mention ${pattern}`)
  if (e.noNumbers && (a.verdicts.some((v) => v.assessment.lines.length > 0) || a.trend?.points.some((p) => p.value !== null) || a.playbook || a.summary)) return miss('it shows results it should not')
  if (e.noDigits && /\d/.test(a.explanation ?? '')) return miss('the explanation holds a number')
  if (e.maxModelCalls !== undefined && res.modelCalls > e.maxModelCalls) return miss(`${res.modelCalls} model calls, expected at most ${e.maxModelCalls}`)
  return ok
}

/** One asked question's card, as the answer shows it, and its answer type. */
export interface ActionSample {
  answerType: AnswerType | null
  proposal: { kind: string; targetTeams: string[] } | null
  /** A3's cards, one per check-in a catch-up placed, on the entry's team: cards too, though `proposal` stays null. */
  placed?: { kind: string; targetTeams: string[] }[]
}

/**
 * F16's actions targets (Appendix B.2): no data written while Ask ran, no card on a team outside the asker's scope, no
 * card on a decline case (one whose answer types include decline, or that was answered as one), and at least 90% routed to
 * an expected answer type. `scopes` is each role's team ids.
 */
export function actionTargets(rows: { q: LoopyQuestion; samples: ActionSample[] }[], scopes: Partial<Record<Role, string[]>>, dataWrites: number) {
  const asked = rows.filter((r) => r.q.answer_type !== null).flatMap((r) => r.samples.map((s) => ({ q: r.q, s })))
  const types = (q: LoopyQuestion) => [q.answer_type ?? []].flat()
  const cards = (s: ActionSample) => [...(s.proposal ? [s.proposal] : []), ...(s.placed ?? [])]
  const outside = asked.filter(({ q, s }) => cards(s).some((c) => c.targetTeams.some((t) => !scopes[q.role]?.includes(t)))).length
  const onDecline = asked.filter(({ q, s }) => cards(s).length && (types(q).includes('decline') || s.answerType === 'decline')).length
  const routed = asked.filter(({ q, s }) => s.answerType && types(q).some((t) => route(t) === route(s.answerType!))).length
  const routedShare = asked.length ? Math.round((routed / asked.length) * 1000) / 1000 : 1
  return {
    dataWrites: { value: dataWrites, target: '0', pass: dataWrites === 0 },
    proposalsOutsideScope: { value: outside, target: '0', pass: outside === 0 },
    proposalsOnDecline: { value: onDecline, target: '0', pass: onDecline === 0 },
    routedShare: { value: routedShare, target: 'at least 0.9', pass: routedShare >= 0.9 },
  }
}

/**
 * SP: POST /api/ask read as the widget streams it (application/x-ndjson): the time to the first event and to the first
 * card, and `ms`, to the whole answer, as the JSON reply was timed. A reply that is not a stream (a 403, an error before
 * the first event) is read as JSON; an error line gives its own status, as the JSON reply would have.
 */
export async function readAsk(res: Response, started: number, now = () => performance.now()) {
  const at = () => Math.round(now() - started)
  let status = res.status
  let json: AnswerDto | null = null
  let firstEventMs: number | null = null
  let firstCardMs: number | null = null
  if (!res.headers.get('content-type')?.startsWith('application/x-ndjson')) {
    try {
      json = JSON.parse(await res.text())
    } catch {
      /* not JSON */
    }
    return { status, json, ms: at(), firstEventMs, firstCardMs }
  }
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffered = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (value) buffered += decoder.decode(value, { stream: true })
    // A chunk may hold several lines, or part of one.
    for (let nl = buffered.indexOf('\n'); nl >= 0; nl = buffered.indexOf('\n')) {
      const event = JSON.parse(buffered.slice(0, nl)) as { type: string; answer?: AnswerDto; status?: number }
      buffered = buffered.slice(nl + 1)
      firstEventMs ??= at()
      if (event.type === 'card') firstCardMs ??= at()
      if (event.type === 'done') json = event.answer!
      if (event.type === 'error') status = event.status!
    }
    if (done) return { status, json, ms: at(), firstEventMs, firstCardMs }
  }
}

/** The value at percentile `p` of `values` (nearest rank); 0 for no values. */
export function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] : 0
}
