// The Ask agent with scripted models (never the live one): scoped tools and declines (FR-04), stored
// and grounded answers and the query log (FR-19), the automated answer check (FR-21), AI outages
// (PRD Section 9), suggested questions, and the plain-language logging fill (FR-02).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { RULE_BASED_NOTE, ruleBasedExplanation } from '../../server/agent/history'
import { teamsNamed } from '../../server/agent/check'
import { LlmError, type LlmRequest } from '../../server/agent/llm'
import { EMAIL, addAccount, startApp, type Client } from '../helpers/app'
import { FakeLlm, defaultScript, final, reply, toolCall, unavailableLlm, type Script } from '../helpers/fake-llm'

type Who = keyof typeof EMAIL

/** The answer as stored for reviewers, with the answer check's internal lists. */
const stored = async (id: number) => JSON.parse((await app.db.agentQuery.findUniqueOrThrow({ where: { id } })).answer)

// One app for the file; each test swaps in the model script it needs.
let script: Script = defaultScript
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
const c = {} as Record<Who, Client>
const userId = {} as Record<Who, number>
// Ask allows each user 20 questions a minute, so a second HR business partner for the same units asks the FR-21 questions.
let hrbpB: Client

beforeAll(async () => {
  app = await startApp({ llm })
  for (const k of Object.keys(EMAIL) as Who[]) {
    c[k] = await app.as(EMAIL[k])
    userId[k] = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL[k] } })).id
  }
  const added = await addAccount(app.db, { name: 'Alex Brightwater', email: 'alex.brightwater@example.com', role: 'hrbp', unitIds: ['ashford', 'bellmont'] })
  hrbpB = app.client()
  await hrbpB.login(added.email, added.password)
})
afterEach(() => {
  script = defaultScript
})
afterAll(async () => app?.close())

// ---------------------------------------------------------------- helpers

/** Asks with the 1-in-10 spot-check draw fixed (0.99 draws none); returns the answer and the model requests it made. */
async function ask(client: Client, question: string, draw = 0.99, conversationId?: string) {
  const from = llm.calls.length
  const spy = vi.spyOn(Math, 'random').mockReturnValue(draw)
  try {
    const r = await client.post('/api/ask', conversationId ? { question, conversationId } : { question })
    return { status: r.status, json: r.json, calls: llm.calls.slice(from) }
  } finally {
    spy.mockRestore()
  }
}

const isAgentTurn = (r: LlmRequest) => !!r.tools?.length
const isReview = (r: LlmRequest) => r.jsonSchema?.name === 'review'
const isRewrite = (r: LlmRequest) => !r.tools?.length && !r.jsonSchema

/** The tool results the agent received while answering, in call order (final_answer acknowledgements left out). */
function toolResults(calls: LlmRequest[]): { name: string; result: any }[] {
  const turn = calls.filter(isAgentTurn).at(-1)
  if (!turn) return []
  const names = new Map<string, string>()
  for (const m of turn.messages) for (const tc of m.tool_calls ?? []) names.set(tc.id, tc.function.name)
  return turn.messages.filter((m) => m.role === 'tool' && names.get(m.tool_call_id!) !== 'final_answer').map((m) => ({ name: names.get(m.tool_call_id!)!, result: JSON.parse(m.content ?? 'null') }))
}

interface Plan {
  /** Tools the model calls in its first round, as [name, arguments]. */
  tools?: [string, Record<string, unknown>][]
  /** The final_answer arguments. */
  answer: Partial<Record<string, unknown>>
  /** The AI review's result for its n-th call (default: pass). */
  review?: (n: number) => { pass: boolean; issues: string[] }
  /** What the model returns when asked to rewrite a failing explanation. */
  rewrite?: string
}

/** A scripted model: calls the tools, then gives the final answer; reviews and rewrites as planned. */
function scripted(p: Plan): Script {
  let reviews = 0
  return (req) => {
    if (isReview(req)) return reply([], JSON.stringify(p.review ? p.review(++reviews) : { pass: true, issues: [] }))
    if (req.jsonSchema) return reply([], '{}')
    if (isRewrite(req)) return reply([], p.rewrite ?? null)
    const answered = req.messages.some((m) => m.role === 'tool')
    if (p.tools?.length && !answered) return reply(p.tools.map(([name, args]) => toolCall(name, args)))
    return reply([toolCall('final_answer', final(p.answer))])
  }
}

const IL1042 = { intervention_id: 'IL-1042', team_id: null, intervention_type: null }
const reviewItemOf = (queryId: number) => app.db.reviewItem.findUnique({ where: { queryId } })
const storedQuery = (id: number) => app.db.agentQuery.findUniqueOrThrow({ where: { id } })
/** The answer without the echoed question, which naturally repeats what the user typed. */
const withoutQuestion = (json: Record<string, unknown>) => JSON.stringify({ ...json, question: undefined })

// ---------------------------------------------------------------- FR-04

describe('FR-04 scoped tools and declines', () => {
  it('declines a manager asking about Digital Wallet Support, with a reason and an alternative, and returns no data about QQ', async () => {
    const { status, json, calls } = await ask(c.manager, 'Did the flexible hours pilot reduce absenteeism on Digital Wallet Support?')
    expect(status).toBe(200)
    expect(json.answerType).toBe('decline')
    expect(json.decline.reason).toMatch(/\S+/)
    expect(json.decline.alternative).toMatch(/\S+/)
    expect(json).toMatchObject({ verdicts: [], trend: null, playbook: null, summary: null })
    expect(withoutQuestion(json)).not.toMatch(/IL-1060|flexible hours|Dunmore/i)
    // None of QQ's numbers (as an HR business partner for Dunmore sees them) is in the answer.
    const qq = (await c.hrbp2.get('/api/interventions/IL-1060')).json.intervention.assessment
    const qqNumbers = qq.lines.flatMap((l: { estimate: number; low: number; high: number }) => [l.estimate, l.low, l.high]).map((n: number) => Math.round(n * 100) / 100)
    expect(json.allowedNumbers).toBeUndefined()
    for (const n of (await stored(json.id)).allowedNumbers) expect(qqNumbers).not.toContain(Math.round(n * 100) / 100)

    // The compute_impact tool returned an error instead of QQ's data.
    const results = toolResults(calls)
    expect(results.map((t) => t.name)).toEqual(['compute_impact'])
    expect(Object.keys(results[0].result)).toEqual(['error'])
    expect(JSON.stringify(results)).not.toMatch(/IL-1060|flexible hours|Dunmore/i)
  })

  it('gives an error from every data tool for a team outside the scope, however it is written, and lists only the user’s teams', async () => {
    script = scripted({
      tools: [
        ['list_teams', {}],
        ['list_decisions', { team_id: 'QQ', intervention_type: null }],
        ['compute_impact', { intervention_id: 'IL-1060', team_id: null, intervention_type: null }],
        ['compute_impact', { intervention_id: null, team_id: 'Digital Wallet Support', intervention_type: null }],
        ['get_metric_trend', { team_id: 'qq', metric: 'absenteeism', granularity: 'quarter' }],
        ['get_metric_trend', { team_id: 'QQ', metric: 'csat', granularity: 'week' }],
      ],
      answer: { answer_type: 'decline', explanation: 'Digital Wallet Support is outside your teams.', decline_reason: 'That team is outside your scope.', alternative: 'Ask about one of your own teams.' },
    })
    const { status, json, calls } = await ask(c.manager, 'Show me everything about Digital Wallet Support.')
    expect(status).toBe(200)
    const results = toolResults(calls)
    expect(results.map((t) => t.name)).toEqual(['list_teams', 'list_decisions', 'compute_impact', 'compute_impact', 'get_metric_trend', 'get_metric_trend'])
    expect(results[0].result.teams.map((t: { team_id: string }) => t.team_id)).toEqual(['C', 'G'])
    for (const t of results.slice(1)) expect(Object.keys(t.result), t.name).toEqual(['error'])
    expect(JSON.stringify(results)).not.toMatch(/IL-1060|flexible hours|Dunmore/i)
    expect(json.answerType).toBe('decline')
    expect(json.verdicts).toEqual([])
    expect(JSON.parse((await storedQuery(json.id)).toolsCalled).map((t: { name: string }) => t.name)).toEqual(results.map((t) => t.name))
  })

  it('gives the model no numbers for Identity Theft Response, which is below the privacy minimum', async () => {
    script = scripted({
      tools: [
        ['compute_impact', { intervention_id: null, team_id: 'K', intervention_type: null }],
        ['get_metric_trend', { team_id: 'K', metric: 'Q05', granularity: 'quarter' }],
        ['get_metric_trend', { team_id: 'K', metric: 'absenteeism', granularity: 'week' }],
        ['list_teams', {}],
      ],
      answer: { answer_type: 'verdict', explanation: "Identity Theft Response's results are not reportable: the team is below the privacy minimum.", intervention_ids: ['IL-1051'], team_ids: ['K'] },
    })
    const { status, json, calls } = await ask(c.hrbp, 'How is Identity Theft Response doing since its weekly one-on-ones started?')
    expect(status).toBe(200)
    const [impact, quarterly, weekly, teams] = toolResults(calls).map((t) => t.result)
    expect(impact.assessments).toHaveLength(1)
    expect(impact.assessments[0]).toMatchObject({ intervention_id: 'IL-1051', result: 'Not reportable', label: null, tier: 1, confidence: null, result_lines: [] })
    expect(quarterly).toMatchObject({ below_privacy_minimum: true, points: [] })
    expect(weekly).toMatchObject({ below_privacy_minimum: true, points: [] })
    expect(teams.teams.find((t: { team_id: string }) => t.team_id === 'K')).toMatchObject({ members: null, below_privacy_minimum: true })
    expect(json.verdicts).toHaveLength(1)
    expect(json.verdicts[0].assessment).toMatchObject({ state: 'not-reportable', stateLabel: 'Not reportable', lines: [], exploratory: [] })
    expect(json.verdicts[0].charts).toEqual([])
  })

  it('shows a decline that offers the asker’s own teams instead, with its reason and alternative, and keeps it for the same question (K10)', async () => {
    // As gpt-5.4 declines under agent-v6 (D80): the explanation names the manager's own Mortgage Servicing and Deposit Account Services.
    const decline = {
      answer_type: 'decline',
      explanation: 'Retirement Accounts is outside your scope. You can ask about Mortgage Servicing or Deposit Account Services instead.',
      decline_reason: 'Retirement Accounts is outside the teams you can see in ImpactLoop.',
      alternative: 'Ask about Mortgage Servicing or Deposit Account Services, for example whether an intervention coincided with a change in turnover.',
    }
    script = scripted({ tools: [['compute_impact', { intervention_id: null, team_id: 'CC', intervention_type: null }]], answer: decline })
    const q = 'Did anything work on Retirement Accounts?'
    const { status, json } = await ask(c.manager, q)
    expect(status).toBe(200)
    expect(json).toMatchObject({ answerType: 'decline', checkStatus: 'passed', explanation: decline.explanation, decline: { reason: decline.decline_reason, alternative: decline.alternative }, verdicts: [], trend: null })
    expect((await storedQuery(json.id)).checkNotes).toBeNull()
    expect(await reviewItemOf(json.id)).toBeNull()
    expect(withoutQuestion(json)).not.toMatch(/IL-1016/)
    // An answer that is not withheld is stored, so the same question gets it back without the model (FR-19).
    const again = await ask(c.manager, q)
    expect(again.calls).toHaveLength(0)
    expect(again.json).toMatchObject({ fromCache: true, checkStatus: 'passed', decline: json.decline })

    // A clarifying question may name the asker's teams too, as it names their interventions.
    script = scripted({ answer: { answer_type: 'clarify', explanation: 'Mortgage Servicing and Deposit Account Services each run a meeting intervention.', clarifying_question: 'Do you mean the weekly one-on-ones on Mortgage Servicing or the weekly team huddle on Deposit Account Services?' } })
    const clarify = await ask(c.manager, 'Did our new meetings make a difference?')
    expect(clarify.json).toMatchObject({ answerType: 'clarify', checkStatus: 'passed', explanation: 'Mortgage Servicing and Deposit Account Services each run a meeting intervention.' })
  })

  it('still withholds a decline that names a team outside the asker’s scope that the question did not name (K10, FR-21)', async () => {
    script = scripted({ answer: { answer_type: 'decline', explanation: 'Retirement Accounts is outside your scope, and so is Commercial Banking.', decline_reason: 'Outside your teams.', alternative: 'Ask about Mortgage Servicing or Deposit Account Services.' } })
    const { json } = await ask(c.manager, 'Has anything changed on Retirement Accounts?')
    expect(json).toMatchObject({ checkStatus: 'withheld', explanation: null, verdicts: [] })
    expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toEqual(["Mentions Commercial Banking, which is outside this answer's scope."])
    expect(await reviewItemOf(json.id)).toMatchObject({ reason: 'Withheld' })
  })

  it('withholds an answer whose restatement, decline reason, alternative or clarifying question names a team outside the scope that the question did not name, and sends none of those words (K10, FR-21)', async () => {
    const outsideAA = ["Mentions Commercial Banking, which is outside this answer's scope."]
    const decline = { answer_type: 'decline', restatement: 'You asked about Retirement Accounts.', explanation: 'Retirement Accounts is outside your scope.', decline_reason: 'Retirement Accounts is outside your teams.', alternative: 'Ask about Mortgage Servicing or Deposit Account Services.' }
    for (const leak of [{ restatement: 'You asked about Retirement Accounts and Commercial Banking.' }, { decline_reason: 'Retirement Accounts is outside your teams, and so is Commercial Banking.' }, { alternative: 'Ask about Mortgage Servicing, Deposit Account Services or Commercial Banking instead.' }]) {
      script = scripted({ answer: { ...decline, ...leak } })
      const { json } = await ask(c.manager, 'Has anything changed on Retirement Accounts?')
      expect(json, JSON.stringify(leak)).toMatchObject({ answerType: 'decline', checkStatus: 'withheld', explanation: null, decline: null, verdicts: [] })
      expect(withoutQuestion(json)).not.toMatch(/\bAA\b/)
      // A restatement that names no team outside the scope still shows above the notice.
      expect(json.restatement).toBe(leak.restatement ? '' : decline.restatement)
      expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toEqual(outsideAA)
      expect(await reviewItemOf(json.id)).toMatchObject({ reason: 'Withheld' })
    }
    script = scripted({ answer: { answer_type: 'clarify', explanation: 'More than one meeting intervention fits.', clarifying_question: 'Do you mean the weekly team huddle on Deposit Account Services or the one on Commercial Banking?' } })
    const clarify = await ask(c.manager, 'Have the new meetings on our teams helped?')
    expect(clarify.json).toMatchObject({ answerType: 'clarify', checkStatus: 'withheld', explanation: null, clarifyingQuestion: null })
    expect(withoutQuestion(clarify.json)).not.toMatch(/\bAA\b/)
    expect(JSON.parse((await storedQuery(clarify.json.id)).checkNotes!)).toEqual(outsideAA)
  })

  it('lets an answer name a team the asker named in an earlier question of the conversation, as a follow-up to a decline does (D129, RV-06)', async () => {
    // The manager of Digital Wallet Support, who asks nothing else in this file, so Ask's limit of 20 questions a minute stays clear.
    const decline = { answer_type: 'decline', restatement: 'You asked about Retirement Accounts.', explanation: 'Retirement Accounts is outside your scope.', decline_reason: 'Retirement Accounts is outside your teams.', alternative: 'Ask about Digital Wallet Support instead.' }
    script = scripted({ answer: decline })
    const first = await ask(c.managerQQ, 'Did anything work on Retirement Accounts?')
    expect(first.json).toMatchObject({ answerType: 'decline', checkStatus: 'passed' })
    const conversation = first.json.conversationId
    // "Why not?" names no team; the answer names Retirement Accounts back, as the asker did one question earlier.
    const why = { answer_type: 'decline', restatement: 'You asked why ImpactLoop shows nothing about Retirement Accounts.', explanation: 'Retirement Accounts is outside your scope, so ImpactLoop shows nothing about it.', decline_reason: 'Retirement Accounts is not one of your teams.', alternative: 'Ask about Digital Wallet Support.' }
    script = scripted({ answer: why })
    const follow = await ask(c.managerQQ, 'Why not?', 0.99, conversation)
    expect(follow.json).toMatchObject({ answerType: 'decline', checkStatus: 'passed', conversationId: conversation, restatement: why.restatement, explanation: why.explanation, decline: { reason: why.decline_reason, alternative: why.alternative } })
    expect(await reviewItemOf(follow.json.id)).toBeNull()
    // A team outside the scope that the asker never named still withholds the answer, and the tools give nothing about it.
    script = scripted({ answer: { ...why, decline_reason: 'Neither Retirement Accounts nor Commercial Banking is one of your teams.' } })
    const leak = await ask(c.managerQQ, 'Why not, then?', 0.99, conversation)
    expect(leak.json).toMatchObject({ checkStatus: 'withheld', explanation: null, decline: null })
    expect(withoutQuestion(leak.json)).not.toMatch(/\bAA\b/)
    // Reopened, the conversation shows all three turns: in a decline, a team the asker named earlier is their own words.
    const reopened = (await c.managerQQ.get(`/api/ask/history?conversationId=${conversation}`)).json
    expect(reopened).toMatchObject({ hidden: 0 })
    expect(reopened.turns.map((t: { question: string }) => t.question)).toEqual(['Did anything work on Retirement Accounts?', 'Why not?', 'Why not, then?'])
    expect((await c.managerQQ.get('/api/ask/conversations')).json.conversations.find((x: { id: string }) => x.id === conversation)).toMatchObject({ questions: 3 })
    // In another conversation, Retirement Accounts is a team the asker did not name.
    script = scripted({ answer: why })
    expect((await ask(c.managerQQ, 'Why not?')).json).toMatchObject({ checkStatus: 'withheld', decline: null })
  })

  it('always gives a decline a reason and an alternative, and a clarifying answer one question', async () => {
    script = scripted({ answer: { answer_type: 'decline', explanation: 'ImpactLoop does not rank teams.', decline_reason: null, alternative: null } })
    const rank = await ask(c.manager, 'Rank my teams from best to worst.')
    expect(rank.json.answerType).toBe('decline')
    expect(rank.json.decline).toEqual({ reason: expect.stringMatching(/\S+/), alternative: expect.stringMatching(/\S+/) })
    expect(rank.json.verdicts).toEqual([])

    script = defaultScript
    const clarify = await ask(c.manager, 'Did the weekly meetings help?')
    expect(clarify.json.answerType).toBe('clarify')
    expect(clarify.json.clarifyingQuestion).toMatch(/\?$/)
    expect(clarify.json.verdicts).toEqual([])
  })
})

// ---------------------------------------------------------------- FR-19

describe('FR-19 consistent, grounded answers and the query log', () => {
  const Q = 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?'

  it('returns the stored answer for a repeated question, with the same verdicts and numbers, without calling the model', async () => {
    const first = await ask(c.hrbp, Q)
    expect(first.json.fromCache).toBe(false)
    expect(first.json.verdicts[0].assessment).toMatchObject({ interventionId: 'IL-1042', label: 'Meaningful improvement', tier: 3, confidence: 'Moderate' })
    for (const again of [Q, 'did weekly one on ones reduce turnover on mortgage servicing', 'DID WEEKLY ONE-ON-ONES REDUCE TURNOVER ON MORTGAGE SERVICING??']) {
      const r = await ask(c.hrbp, again)
      expect(r.status).toBe(200)
      expect(r.calls).toHaveLength(0)
      expect(r.json.fromCache).toBe(true)
      expect(r.json.id).not.toBe(first.json.id)
      expect(r.json.verdicts).toEqual(first.json.verdicts)
      expect((await stored(r.json.id)).allowedNumbers).toEqual((await stored(first.json.id)).allowedNumbers)
      expect(r.json.explanation).toBe(first.json.explanation)
      expect(r.json.checkStatus).toBe(first.json.checkStatus)
    }
  })

  it('answers afresh, instead of serving again, a stored answer whose words name a team outside the scope that the asker did not name (D130, D122)', async () => {
    const general = { answer_type: 'general', restatement: 'You asked how check-ins work.', explanation: 'Check-ins record whether an intervention is being carried out.' }
    script = scripted({ answer: general })
    const q = 'How do check-ins work here?'
    const first = await ask(c.managerQQ, q)
    expect(first.json).toMatchObject({ checkStatus: 'passed', fromCache: false, restatement: general.restatement })
    // As an answer stored before the check read the restatement could read (D122).
    const row = await storedQuery(first.json.id)
    await app.db.agentQuery.update({ where: { id: row.id }, data: { answer: JSON.stringify({ ...JSON.parse(row.answer), restatement: 'You asked how check-ins work on Commercial Banking.' }) } })
    const again = await ask(c.managerQQ, q)
    expect(again.json).toMatchObject({ fromCache: false, checkStatus: 'passed', restatement: general.restatement })
    expect(again.calls.length).toBeGreaterThan(0)
    expect(withoutQuestion(again.json)).not.toMatch(/\bAA\b/)
    // The fresh answer passes, so the same question gets it back without the model (FR-19).
    const third = await ask(c.managerQQ, q)
    expect(third.calls).toHaveLength(0)
    expect(third.json).toMatchObject({ fromCache: true, restatement: general.restatement })
  })

  it('gives a reworded question the same verdict, numbers and confidence', async () => {
    const base = await ask(c.hrbp, Q)
    const r = await ask(c.hrbp, "Has Mortgage Servicing's turnover dropped since the weekly one-on-ones began?")
    expect(r.json.fromCache).toBe(false)
    expect(r.calls.length).toBeGreaterThan(0)
    expect(r.json.verdicts).toEqual(base.json.verdicts)
  })

  it('keeps stored answers to the same access: a manager asking the same question gets a fresh answer with the same numbers', async () => {
    const hr = await ask(c.hrbp, Q)
    const mgr = await ask(c.manager, Q)
    expect(mgr.json.fromCache).toBe(false)
    expect(mgr.calls.length).toBeGreaterThan(0)
    expect(mgr.json.verdicts).toEqual(hr.json.verdicts)
  })

  it('logs every question in the query log with the model, the tools called, latency and time', async () => {
    const started = Date.now()
    const questions = ['Did workload rebalancing on Card Fraud Detection work?', 'Did workload rebalancing on Card Fraud Detection work?', 'Which manager is the worst?']
    const asked = []
    for (const q of questions) asked.push((await ask(c.managerD, q)).json)
    const rows = await app.db.agentQuery.findMany({ where: { userId: userId.managerD }, orderBy: { id: 'asc' } })
    expect(rows.map((r) => r.id)).toEqual(asked.map((a) => a.id))
    expect(rows.map((r) => [r.question, r.answerType, r.fromCache])).toEqual([
      [questions[0], 'verdict', false],
      [questions[1], 'verdict', true],
      [questions[2], 'decline', false],
    ])
    for (const row of rows) {
      expect(row.model).toBe('fake-model')
      expect(Number.isInteger(row.latencyMs) && row.latencyMs >= 0).toBe(true)
      expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(started - 1000)
      expect(row.createdAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000)
      expect(row.cacheKey).toMatch(/^[0-9a-f]{64}$/)
      expect(row.checkStatus).toBe('passed')
      expect(JSON.parse(row.answer).answerType).toBe(row.answerType)
    }
    expect(JSON.parse(rows[0].toolsCalled)).toEqual([{ name: 'compute_impact', args: { intervention_id: null, team_id: 'D', intervention_type: null } }])
    expect(JSON.parse(rows[1].toolsCalled)).toEqual(JSON.parse(rows[0].toolsCalled))
    expect(JSON.parse(rows[2].toolsCalled)).toEqual([])
  })

  it('reopens, and never serves again, a stored answer whose AI-written explanation fails today’s direction check (D130, D82)', async () => {
    // After the query-log test, which counts this manager's questions. Card Fraud Detection's voluntary turnover rose 78 pp (IL-0984).
    const right = 'Card Fraud Detection’s voluntary turnover rose 78 pp compared with 5 similar teams, a result that got worse for the team. Confidence is Moderate. Next step: Adjust how it is done, and discuss with the team.'
    const wrong = right.replace('rose 78 pp', 'declined 78 pp')
    const verdict = scripted({ tools: [['compute_impact', { intervention_id: 'IL-0984', team_id: null, intervention_type: null }]], answer: { answer_type: 'verdict', explanation: right, intervention_ids: ['IL-0984'], team_ids: ['D'] } })
    script = verdict
    const q = 'Has workload rebalancing on Card Fraud Detection worked?'
    const first = await ask(c.managerD, q)
    expect(first.json).toMatchObject({ checkStatus: 'passed', explanation: right, explanationSource: 'ai' })
    const ruleBased = ruleBasedExplanation(first.json.verdicts)
    // As an answer stored before the direction check read it (D82): its explanation says turnover fell.
    const row = await storedQuery(first.json.id)
    await app.db.agentQuery.update({ where: { id: row.id }, data: { answer: JSON.stringify({ ...JSON.parse(row.answer), explanation: wrong }) } })

    // Reopened, it shows the rule-based explanation with the answer check's note, and the answer stored is unchanged.
    expect(await reviewItemOf(first.json.id)).toBeNull()
    const reopened = (await c.managerD.get(`/api/ask/history?conversationId=${first.json.conversationId}`)).json
    expect(reopened.turns).toHaveLength(1)
    expect(reopened.turns[0]).toMatchObject({ explanation: ruleBased, explanationSource: 'rule-based', checkStatus: 'rule-based-only', notes: [RULE_BASED_NOTE] })
    expect(await storedQuery(first.json.id)).toMatchObject({ checkStatus: 'passed', answer: JSON.stringify({ ...JSON.parse(row.answer), explanation: wrong }) })
    // As the note says, a reviewer will look at it: it goes to review once, as a new rule-based-only answer does (FR-23),
    // and the queue shows it as the asker reads it, with what the check found.
    expect(await reviewItemOf(first.json.id)).toMatchObject({ reason: 'Rule-based only', status: 'Open' })
    await c.managerD.get(`/api/ask/history?conversationId=${first.json.conversationId}`)
    expect(await app.db.reviewItem.count({ where: { query: { cacheKey: row.cacheKey } } })).toBe(1)
    const queued = (await c.reviewer.get('/api/review')).json.items.find((i: { query: { id: number } }) => i.query.id === first.json.id)
    expect(queued).toMatchObject({ reason: 'Rule-based only', status: 'Open', query: { checkStatus: 'rule-based-only', explanation: ruleBased, checkNotes: ['Says voluntary turnover fell, but the analysis shows it rose (+78.0 pp).'] } })
    // A follow-up gives the AI the rule-based explanation as the earlier turn, never the wrong one.
    script = scripted({ answer: { answer_type: 'general', explanation: 'Similar teams share the function and size of the team.' } })
    const follow = await ask(c.managerD, 'Which teams was it compared with?', 0.99, first.json.conversationId)
    const earlier = follow.calls.filter(isAgentTurn)[0].messages.filter((m) => m.role === 'assistant').map((m) => m.content).join(' ')
    expect(earlier).toContain(ruleBased)
    expect(earlier).not.toContain('declined 78 pp')

    // Asked again, it is answered afresh instead of served from storage (FR-19), and the fresh answer is then served.
    script = verdict
    const again = await ask(c.managerD, q)
    expect(again.calls.length).toBeGreaterThan(0)
    expect(again.json).toMatchObject({ fromCache: false, checkStatus: 'passed', explanation: right, explanationSource: 'ai' })
    const third = await ask(c.managerD, q)
    expect(third.calls).toHaveLength(0)
    expect(third.json).toMatchObject({ fromCache: true, explanation: right })
  })

  it('reopens with its default wording, and never serves again, a stored decline whose words hold a figure from nowhere (D133)', async () => {
    const words = { decline_reason: 'ImpactLoop never names the people who left a team.', alternative: 'Ask about an intervention on one of your teams.' }
    const decline = scripted({ answer: { answer_type: 'decline', restatement: 'You asked who left Card Fraud Detection.', explanation: 'ImpactLoop shows team-level results only.', ...words } })
    script = decline
    const q = 'Who left Card Fraud Detection last quarter?'
    const first = await ask(c.managerD, q)
    expect(first.json).toMatchObject({ answerType: 'decline', checkStatus: 'passed', decline: { reason: words.decline_reason, alternative: words.alternative } })
    // As a decline stored before its words were checked for figures (RV-06 b): its reason gives a count from nowhere.
    const row = await storedQuery(first.json.id)
    const unchecked = { ...JSON.parse(row.answer), decline: { reason: 'ImpactLoop never names the 23 people who left Card Fraud Detection.', alternative: words.alternative } }
    await app.db.agentQuery.update({ where: { id: row.id }, data: { answer: JSON.stringify(unchecked) } })

    // Reopened, the reason shows its default wording and the alternative stays; the answer stored is unchanged.
    const reopened = (await c.managerD.get(`/api/ask/history?conversationId=${first.json.conversationId}`)).json
    expect(reopened.turns[0]).toMatchObject({ answerType: 'decline', checkStatus: 'passed', decline: { reason: 'ImpactLoop cannot answer that.', alternative: words.alternative } })
    expect((await storedQuery(first.json.id)).answer).toBe(JSON.stringify(unchecked))
    // Asked again, it is answered afresh instead of served from storage (FR-19), and the fresh answer is then served.
    const again = await ask(c.managerD, q)
    expect(again.calls.length).toBeGreaterThan(0)
    expect(again.json).toMatchObject({ fromCache: false, decline: { reason: words.decline_reason } })
    const third = await ask(c.managerD, q)
    expect(third.calls).toHaveLength(0)
    expect(third.json).toMatchObject({ fromCache: true, decline: { reason: words.decline_reason } })
  })
})

// ---------------------------------------------------------------- FR-21

describe('FR-21 automated answer check', () => {
  const clean = "Mortgage Servicing's result is Meaningful improvement. Next step: Expand to similar teams, or continue."
  const cleanRewrite = 'Mortgage Servicing’s Q05 and voluntary turnover improved more than at similar teams, consistent with the one-on-ones contributing. Confidence is Moderate. Next step: Expand to similar teams, or continue.'

  it('drops an explanation that still says "caused" after one rewrite: the rule-based explanation, a notice and a Rule-based only review item', async () => {
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: 'Weekly one-on-ones caused the fall in turnover on Mortgage Servicing.', intervention_ids: ['IL-1042'], team_ids: ['C'] }, rewrite: "The one-on-ones caused Mortgage Servicing's lower turnover." })
    const { status, json, calls } = await ask(hrbpB, 'Did the one-on-ones lower turnover on Mortgage Servicing?')
    expect(status).toBe(200)
    expect(json.checkStatus).toBe('rule-based-only')
    expect(json.explanationSource).toBe('rule-based')
    expect(json.explanation).toBe(ruleBasedExplanation(json.verdicts))
    expect(json.explanation).not.toMatch(/\bcaused\b/i)
    expect(json.verdicts[0].assessment).toMatchObject({ label: 'Meaningful improvement', tier: 3, confidence: 'Moderate' })
    expect(json.notes.length).toBeGreaterThan(0)
    expect(calls.filter(isRewrite)).toHaveLength(1) // rewritten once, then dropped

    const row = await storedQuery(json.id)
    expect(row.checkStatus).toBe('rule-based-only')
    expect(JSON.parse(row.checkNotes!).some((p: string) => p.includes('caused'))).toBe(true)
    expect(await reviewItemOf(json.id)).toMatchObject({ reason: 'Rule-based only', status: 'Open', dueBy: '2026-10-29' })
    const queued = (await c.reviewer.get('/api/review')).json.items.find((i: { query: { id: number } }) => i.query.id === json.id)
    expect(queued).toMatchObject({ reason: 'Rule-based only', query: { checkStatus: 'rule-based-only' } })
  })

  it('keeps a rewrite that passes the check: checkStatus rewritten', async () => {
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: 'The one-on-ones caused lower turnover on Mortgage Servicing.', intervention_ids: ['IL-1042'] }, rewrite: cleanRewrite })
    const { json, calls } = await ask(hrbpB, 'Have the one-on-ones on Mortgage Servicing worked?')
    expect(json.checkStatus).toBe('rewritten')
    expect(json.explanation).toBe(cleanRewrite)
    expect(json.explanationSource).toBe('ai')
    expect(calls.filter(isRewrite)).toHaveLength(1)
    expect(calls.filter(isReview)).toHaveLength(1) // the rewrite is reviewed too
    const row = await storedQuery(json.id)
    expect(row.checkStatus).toBe('rewritten')
    expect(JSON.parse(row.checkNotes!).some((p: string) => p.includes('caused'))).toBe(true)
    expect(await reviewItemOf(json.id)).toBeNull()
  })

  it('fails an explanation that mentions a number not in the analysis, and passes one that repeats the analysis', async () => {
    const strange = 41.3
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: `Mortgage Servicing's voluntary turnover fell ${strange} points more than at similar teams.`, intervention_ids: ['IL-1042'] }, rewrite: cleanRewrite })
    const bad = await ask(hrbpB, 'By how much did turnover fall on Mortgage Servicing?')
    expect((await stored(bad.json.id)).allowedNumbers.some((n: number) => Math.abs(Math.abs(n) - strange) < 0.5)).toBe(false)
    expect(bad.json.checkStatus).toBe('rewritten')
    expect(bad.json.explanation).toBe(cleanRewrite)
    expect(JSON.parse((await storedQuery(bad.json.id)).checkNotes!).some((p: string) => p.includes(String(strange)))).toBe(true)

    // The numbers of the PRD's own example come from the analysis, so the explanation passes as written.
    const grounded = "Mortgage Servicing's Q05 rose 0.46 points and voluntary turnover fell 54.7 points more than at 7 similar teams, consistent with the one-on-ones contributing. Confidence is Moderate. Next step: expand to similar teams, or continue."
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: grounded, intervention_ids: ['IL-1042'] } })
    const good = await ask(hrbpB, 'What changed on Mortgage Servicing after the one-on-ones?')
    expect(good.json.checkStatus).toBe('passed')
    expect(good.json.explanation).toBe(grounded)
    expect(good.calls.filter(isRewrite)).toHaveLength(0)
  })

  it('withholds a final answer that names an intervention outside the user’s scope, with a Withheld review item', async () => {
    script = scripted({ answer: { answer_type: 'verdict', explanation: 'Here is how that pilot went.', intervention_ids: ['IL-1060'] } })
    const q = 'How did the flexible hours pilot go?'
    const { status, json } = await ask(c.manager, q)
    expect(status).toBe(200)
    expect(json.checkStatus).toBe('withheld')
    expect(json.explanation).toBeNull()
    expect(json).toMatchObject({ verdicts: [], trend: null, playbook: null, summary: null })
    expect(json.notes.length).toBeGreaterThan(0)
    expect(withoutQuestion(json)).not.toMatch(/IL-1060|\bQQ\b|flexible hours|Dunmore/i)
    expect((await storedQuery(json.id)).checkStatus).toBe('withheld')
    expect(await reviewItemOf(json.id)).toMatchObject({ reason: 'Withheld', status: 'Open' })
    // A withheld answer is never served again from storage.
    const again = await ask(c.manager, q)
    expect(again.json.fromCache).toBe(false)
    expect(again.json.checkStatus).toBe('withheld')
  })

  it('withholds an explanation that names a team outside the user’s scope', async () => {
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: 'Mortgage Servicing improved more than Digital Wallet Support did.', intervention_ids: ['IL-1042'] } })
    const { json } = await ask(c.manager, 'How are the one-on-ones on Mortgage Servicing doing?')
    expect(json.checkStatus).toBe('withheld')
    expect(json.explanation).toBeNull()
    expect(json.verdicts).toEqual([])
    expect(await reviewItemOf(json.id)).toMatchObject({ reason: 'Withheld' })
  })

  it('rewrites an explanation that the AI review fails, and keeps the rewrite once the review passes it', async () => {
    const issue = 'Overstates how certain the turnover result is.'
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: clean, intervention_ids: ['IL-1042'] }, review: (n) => (n === 1 ? { pass: false, issues: [issue] } : { pass: true, issues: [] }), rewrite: cleanRewrite })
    const { json, calls } = await ask(hrbpB, 'Is Mortgage Servicing better off after the one-on-ones?')
    expect(json.checkStatus).toBe('rewritten')
    expect(json.explanation).toBe(cleanRewrite)
    expect(calls.filter(isReview)).toHaveLength(2)
    const rewrites = calls.filter(isRewrite)
    expect(rewrites).toHaveLength(1)
    expect(rewrites[0].messages.at(-1)!.content).toContain(issue)
    expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toContain(issue)
  })

  it('falls back to the rule-based explanation when the AI review fails the rewrite as well', async () => {
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: clean, intervention_ids: ['IL-1042'] }, review: () => ({ pass: false, issues: ['Contradicts the confidence level.'] }), rewrite: cleanRewrite })
    const { json, calls } = await ask(hrbpB, 'Did Mortgage Servicing gain from the one-on-ones?')
    expect(json.checkStatus).toBe('rule-based-only')
    expect(json.explanationSource).toBe('rule-based')
    expect(json.explanation).toBe(ruleBasedExplanation(json.verdicts))
    expect(calls.filter(isRewrite)).toHaveLength(1)
    expect(await reviewItemOf(json.id)).toMatchObject({ reason: 'Rule-based only' })
  })

  it('rewrites an explanation that says a change went the other way, even when the AI review would pass it (E2E-01)', async () => {
    // As a live run once answered: Card Fraud Detection's voluntary turnover rose 78 pp against similar teams, a Decline.
    const wrong = 'Card Fraud Detection’s workload rebalancing is assessed as a Decline. Q03 Do What I Do Best declined 0.4 points and voluntary turnover declined 78 pp compared with 5 similar teams, consistent with the intervention not helping. Next step: Adjust how it is done, and discuss with the team.'
    const right = 'Card Fraud Detection’s workload rebalancing is assessed as a Decline. Q03 Do What I Do Best declined 0.4 points and voluntary turnover rose 78 pp compared with 5 similar teams. Confidence is Moderate. Next step: Adjust how it is done, and discuss with the team.'
    const IL0984 = { intervention_id: 'IL-0984', team_id: null, intervention_type: null }
    const issue = 'Says voluntary turnover fell, but the analysis shows it rose (+78.0 pp).'
    script = scripted({ tools: [['compute_impact', IL0984]], answer: { answer_type: 'verdict', explanation: wrong, intervention_ids: ['IL-0984'], team_ids: ['D'] }, rewrite: right })
    const { json, calls } = await ask(hrbpB, 'Did workload rebalancing on Card Fraud Detection lower turnover?')
    expect(json.verdicts[0].assessment.lines.find((l: { measure: string }) => l.measure === 'turnover').estimate).toBeGreaterThan(77)
    expect(json).toMatchObject({ checkStatus: 'rewritten', explanation: right, explanationSource: 'ai' })
    expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toEqual([issue])
    const rewrites = calls.filter(isRewrite)
    expect(rewrites).toHaveLength(1)
    expect(rewrites[0].messages.at(-1)!.content).toContain(issue)
    // Only the rewrite reached the AI review: the fixed check caught the wrong direction first.
    expect(calls.filter(isReview)).toHaveLength(1)

    // A rewrite that still says it fell is dropped for the rule-based explanation, which a reviewer then sees.
    script = scripted({ tools: [['compute_impact', IL0984]], answer: { answer_type: 'verdict', explanation: wrong, intervention_ids: ['IL-0984'], team_ids: ['D'] }, rewrite: wrong })
    const dropped = await ask(hrbpB, 'Has workload rebalancing on Card Fraud Detection helped turnover?')
    expect(dropped.json).toMatchObject({ checkStatus: 'rule-based-only', explanationSource: 'rule-based' })
    expect(dropped.json.explanation).toBe(ruleBasedExplanation(dropped.json.verdicts))
    expect(await reviewItemOf(dropped.json.id)).toMatchObject({ reason: 'Rule-based only' })
  })

  // The HR business partner for Carrow and Dunmore asks these, and nothing else in this file.
  it('shows a decline’s default reason or alternative in place of words with a figure from neither the analysis nor the asker, and still shows the decline (RV-06 b)', async () => {
    const rank = { answer_type: 'decline', explanation: 'ImpactLoop never ranks teams.', decline_reason: 'ImpactLoop never ranks its 47 teams.', alternative: 'Ask how one intervention on Digital Wallet Support went.' }
    script = scripted({ answer: rank })
    const { json } = await ask(c.hrbp2, 'Rank all teams by turnover.')
    expect(json).toMatchObject({ answerType: 'decline', checkStatus: 'passed', explanation: rank.explanation, decline: { reason: 'ImpactLoop cannot answer that.', alternative: rank.alternative } })
    expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toEqual(['The decline reason mentions a number (47) that is not in the analysis or the question.'])
    expect(await reviewItemOf(json.id)).toBeNull()
    // The alternative is checked the same way, on its own.
    script = scripted({ answer: { ...rank, decline_reason: 'ImpactLoop never ranks teams.', alternative: 'Ask about the 47 teams one at a time.' } })
    const alternative = await ask(c.hrbp2, 'Sort my teams from worst to best.')
    expect(alternative.json).toMatchObject({ answerType: 'decline', checkStatus: 'passed', decline: { reason: 'ImpactLoop never ranks teams.', alternative: 'Ask about an intervention on one of your teams.' } })
    expect(JSON.parse((await storedQuery(alternative.json.id)).checkNotes!)).toEqual(['The alternative mentions a number (47) that is not in the analysis or the question.'])

    // A figure the asker wrote may come back, and so may quarters and years, as in an explanation.
    const people = { answer_type: 'decline', explanation: 'ImpactLoop never lists people.', decline_reason: 'ImpactLoop never names the 15 people who left Digital Wallet Support, or anyone else.', alternative: 'Ask how voluntary turnover moved on Digital Wallet Support by quarter since Q3 2025.' }
    script = scripted({ answer: people })
    const named = await ask(c.hrbp2, 'List the 15 people who left Digital Wallet Support in 2025.')
    expect(named.json).toMatchObject({ answerType: 'decline', checkStatus: 'passed', decline: { reason: people.decline_reason, alternative: people.alternative } })
    expect((await storedQuery(named.json.id)).checkNotes).toBeNull()
  })

  it('shows the explanation, or one general question, in place of a clarifying question with a figure from nowhere (RV-06 b)', async () => {
    const coaching = { answer_type: 'clarify', explanation: 'Coaching runs on more than one of your teams, such as Treasury Services and Merchant Services. Which one do you mean?', clarifying_question: 'Do you mean the 14 coaching sessions on Treasury Services or the coaching on Merchant Services?' }
    script = scripted({ answer: coaching })
    const { json } = await ask(c.hrbp2, 'Did the coaching work?')
    expect(json).toMatchObject({ answerType: 'clarify', checkStatus: 'passed', clarifyingQuestion: coaching.explanation, verdicts: [] })
    expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toEqual(['The clarifying question mentions a number (14) that is not in the analysis or the question.'])
    // With no explanation that passed the check either, Ask asks one general question.
    script = scripted({ answer: { ...coaching, explanation: 'Two coaching efforts caused changes, so say which one.' }, rewrite: 'Both caused changes.' })
    const general = await ask(c.hrbp2, 'Has the coaching paid off?')
    expect(general.json).toMatchObject({ answerType: 'clarify', checkStatus: 'rule-based-only', clarifyingQuestion: 'Which team and intervention do you mean?' })
    expect(JSON.parse((await storedQuery(general.json.id)).checkNotes!)).toContain('The clarifying question mentions a number (14) that is not in the analysis or the question.')
  })

  it('never shows causal wording or a claim of proof in the restatement or a decline, whose defaults show instead (hard rule 5, audit 3)', async () => {
    const causal = {
      answer_type: 'decline',
      restatement: 'You asked whether the one-on-ones caused turnover to fall on every team.',
      explanation: 'ImpactLoop never ranks teams.',
      decline_reason: 'Rankings are not shown due to the privacy rules.',
      alternative: 'This will definitely work better: ask about one team.',
    }
    script = scripted({ answer: causal })
    const { json } = await ask(c.hrbp2, 'Did the one-on-ones cause turnover to drop on every team?')
    expect(json).toMatchObject({ answerType: 'decline', restatement: '', decline: { reason: 'ImpactLoop cannot answer that.' } })
    expect(json.decline.alternative).not.toBe(causal.alternative)
    expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toEqual([
      'The restatement uses causal wording ("caused").',
      'The decline reason uses causal wording ("due to").',
      'The alternative overstates certainty.',
    ])
  })
})

// ---------------------------------------------------------------- outages

describe('PRD Section 9 AI outage: Ask pauses with 503, other screens keep rule-based results', () => {
  let down: Awaited<ReturnType<typeof startApp>>
  let off: Awaited<ReturnType<typeof startApp>>
  const offLlm = new FakeLlm(defaultScript, false)
  beforeAll(async () => {
    down = await startApp({ llm: unavailableLlm() })
    off = await startApp({ llm: offLlm })
  })
  afterAll(async () => {
    await down?.close()
    await off?.close()
  })

  it('returns 503 AI_UNAVAILABLE when the AI service rejects the call, while the dashboard still works', async () => {
    const h = await down.as(EMAIL.hrbp)
    const r = await h.post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })
    expect(r.status).toBe(503)
    expect(r.json.code).toBe('AI_UNAVAILABLE')
    expect(r.json.error).toMatch(/\S+/)
    const d = await h.get('/api/dashboard')
    expect(d.status).toBe(200)
    expect(d.json.rows.find((x: { team: { id: string } }) => x.team.id === 'C').latest).toMatchObject({ id: 'IL-1042', label: 'Meaningful improvement' })
    expect((await h.get('/api/interventions/IL-1042')).json.intervention.assessment).toMatchObject({ label: 'Meaningful improvement', tier: 3, confidence: 'Moderate' })
    expect(await down.db.agentQuery.count()).toBe(0)
    expect(await down.db.auditLog.count({ where: { action: 'ask failed' } })).toBe(1)
    // The AI fill pauses for the same reason, and says so as Ask does (B17).
    const fill = await h.post('/api/interventions/parse', { description: 'Weekly one-on-ones on Mortgage Servicing from next Monday.' })
    expect(fill.status).toBe(503)
    expect(r.json.error).toBe('Ask is paused: the AI service rejected our credentials. Every other screen still shows rule-based results.')
    expect(fill.json).toEqual({ error: 'The AI fill is paused: the AI service rejected our credentials. Fill in the form instead.', code: 'AI_UNAVAILABLE' })
  })

  it('returns 503 AI_UNAVAILABLE when the AI service is not available, without calling it', async () => {
    const m = await off.as(EMAIL.manager)
    const r = await m.post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })
    expect(r.status).toBe(503)
    expect(r.json.code).toBe('AI_UNAVAILABLE')
    expect((await m.get('/api/dashboard')).status).toBe(200)
    const fill = await m.post('/api/interventions/parse', { description: 'Weekly one-on-ones on Mortgage Servicing from next Monday.' })
    expect(fill.status).toBe(503)
    expect(r.json.error).toBe('Ask is paused because the AI service is not configured. Every other screen still shows rule-based results.')
    expect(fill.json).toEqual({ error: 'The AI fill is paused because the AI service is not configured. Fill in the form instead.', code: 'AI_UNAVAILABLE' })
    expect(offLlm.calls).toHaveLength(0)
  })
})

// ---------------------------------------------------------------- suggestions

describe('FR-04 and FR-17 suggested questions', () => {
  const ASKERS = ['hrbp', 'hrbp2', 'manager', 'managerD', 'managerQQ'] as const

  it('suggests questions that mention only the user’s own teams', async () => {
    for (const k of ASKERS) {
      const own = new Set((await c[k].get('/api/meta')).json.teams.map((t: { id: string }) => t.id))
      const r = await c[k].get('/api/ask/suggestions')
      expect(r.status).toBe(200)
      const suggestions: string[] = r.json.suggestions
      expect(suggestions.length, k).toBeGreaterThan(0)
      for (const s of suggestions) expect(s, k).toMatch(/\S+\?$/)
      const named = suggestions.flatMap(teamsNamed)
      expect(named.length, k).toBeGreaterThan(0)
      for (const t of named) expect(own.has(t), `${k} was offered Team ${t}`).toBe(true)
    }
  })

  it('offers three or four suggestions to every user who can ask', async () => {
    for (const k of ASKERS) {
      const n = (await c[k].get('/api/ask/suggestions')).json.suggestions.length
      expect.soft(n >= 3 && n <= 4, `${k} got ${n} suggestions`).toBe(true)
    }
  })

  it('leads with the PRD’s Mortgage Servicing question for askers whose scope includes Mortgage Servicing, and offers it to no one else', async () => {
    const question = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'
    for (const k of ['hrbp', 'manager'] as const) expect((await c[k].get('/api/ask/suggestions')).json.suggestions[0], k).toBe(question)
    for (const k of ['hrbp2', 'managerD', 'managerQQ'] as const) expect((await c[k].get('/api/ask/suggestions')).json.suggestions, k).not.toContain(question)
  })

  it('is closed to roles without Ask', async () => {
    for (const k of ['leader', 'reviewer', 'admin'] as const) {
      expect((await c[k].get('/api/ask/suggestions')).status).toBe(403)
      expect((await c[k].post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })).status).toBe(403)
    }
  })
})

// ---------------------------------------------------------------- FR-02

describe('FR-02 plain-language logging fill', () => {
  it('fills the form from a description, keeps only the user’s teams, and stores the description nowhere', async () => {
    const phrase = 'Quokka-Lantern-6189'
    const description = `From Monday November 2 the ${phrase} plan starts: weekly one-on-ones with each member of Mortgage Servicing to lift Q05 and lower turnover; the manager owns it and we check in every 4 weeks.`
    const fields = { type: 'Weekly one-on-ones', other_name: null, team_ids: ['C', 'QQ'], start_date: '2026-11-02', focus_item: 'Q05', intended_outcome: 'turnover', owner: 'Manager', check_in_weeks: 4 }
    script = (req, n) => (req.jsonSchema?.name === 'log_form' ? reply([], JSON.stringify(fields)) : defaultScript(req, n))
    const from = llm.calls.length
    const queriesBefore = await app.db.agentQuery.count()

    const r = await c.manager.post('/api/interventions/parse', { description })
    expect(r.status).toBe(200)
    expect(r.json.fields).toEqual({ ...fields, team_ids: ['C'] }) // QQ is outside the manager's teams
    expect(r.json.note).toMatch(/\S+/)
    // The description went to the model once, for the fill, which could only pick the manager's teams.
    const sent = llm.calls.slice(from)
    expect(sent).toHaveLength(1)
    expect(sent[0].messages.some((m) => m.content?.includes(phrase))).toBe(true)
    expect([...((sent[0].jsonSchema!.schema as { properties: { team_ids: { items: { enum: string[] } } } }).properties.team_ids.items.enum)].sort()).toEqual(['C', 'G'])

    // Nothing stores it: not the query log, the audit log or the interventions, nor any other table.
    const has = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x)).toLowerCase().includes(phrase.toLowerCase())
    expect(await app.db.agentQuery.count()).toBe(queriesBefore)
    expect(has(await app.db.agentQuery.findMany())).toBe(false)
    expect(has(await app.db.auditLog.findMany())).toBe(false)
    expect(has(await app.db.intervention.findMany())).toBe(false)
    const tables = await app.db.$queryRawUnsafe<{ name: string }[]>("SELECT table_name::text AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY table_name")
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['AgentQuery', 'AuditLog', 'Intervention', 'Session', 'Notification']))
    for (const { name } of tables) expect(has(await app.db.$queryRawUnsafe(`SELECT * FROM "${name}"`)), name).toBe(false)
    const fill = await app.db.auditLog.findFirstOrThrow({ where: { action: 'ai form fill', userId: userId.manager }, orderBy: { id: 'desc' } })
    const detail = JSON.parse(fill.detail!)
    expect(Object.keys(detail)).toEqual(['fields'])
    for (const f of detail.fields) expect(Object.keys(fields)).toContain(f)
  })

  it('says the AI fill is paused while the AI service is down, and that a description it could not read is not an outage (B17)', async () => {
    const description = 'Coaching for Card Fraud Detection from next Monday to lift Q06 and customer satisfaction.'
    script = (req, n) => {
      if (req.jsonSchema?.name === 'log_form') throw new LlmError('timeout', 'The AI service took too long to answer.')
      return defaultScript(req, n)
    }
    expect((await c.managerD.post('/api/interventions/parse', { description })).json).toEqual({ error: 'The AI fill is paused: the AI service is unavailable right now. Try again in a minute, or fill in the form instead.', code: 'AI_UNAVAILABLE' })
    script = (req, n) => {
      if (req.jsonSchema?.name === 'log_form') throw new LlmError('filtered', 'AI service error 400: content filter')
      return defaultScript(req, n)
    }
    const filtered = await c.managerD.post('/api/interventions/parse', { description })
    expect(filtered.status).toBe(502)
    expect(filtered.json).toEqual({ error: 'The AI could not fill the form. Fill it in directly.' })
  })

  it('asks for a sentence or two', async () => {
    expect((await c.manager.post('/api/interventions/parse', { description: 'too short' })).status).toBe(400)
    expect((await c.manager.post('/api/interventions/parse', { description: 'x'.repeat(601) })).status).toBe(400)
    for (const k of ['leader', 'reviewer', 'admin'] as const) expect((await c[k].post('/api/interventions/parse', { description: 'Weekly one-on-ones on Mortgage Servicing from next Monday.' })).status).toBe(403)
  })
})
