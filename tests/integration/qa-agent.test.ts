// QA fixes in the Ask agent and the logging fill (November 6, 2026), through the real app with a scripted model (never
// the live one): the leadership summary's started counts by the quarter's end and the facts a rewrite reads (loopy-2), no
// yes or no to whether an intervention worked (loopy-3), each reviewer mode in its own words (govern-5), an answer given
// under a mode that has ended (govern-6), and a fill that keeps its fields when the interval is one the form does not
// offer (log-1).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { answersYesOrNo, startedInQuarterNote, YES_OR_NO } from '../../server/agent/check'
import { LIMITED_ENDED_NOTE, LIMITED_NOTE, PAUSED_ENDED_NOTE, PAUSED_SUMMARY_NOTE, RULE_BASED_NOTE, ruleBasedExplanation } from '../../server/agent/history'
import type { LlmRequest } from '../../server/agent/llm'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm, defaultScript, final, reply, toolCall, type Script } from '../helpers/fake-llm'

// One app for the file; each test swaps in the model script it needs.
let script: Script = defaultScript
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
/** Jordan, the demo account, as the HR business partner of all four sites. */
let hrbp: Client
/** The manager of Mortgage Servicing and Deposit Account Services. */
let manager: Client
let reviewer: Client
let managerId = 0

beforeAll(async () => {
  app = await startApp({ llm })
  hrbp = await app.as(EMAIL.hrbp)
  manager = await app.as(EMAIL.manager)
  reviewer = await app.as(EMAIL.reviewer)
  managerId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.manager } })).id
})
afterEach(() => {
  script = defaultScript
})
afterAll(async () => app?.close())

// ---------------------------------------------------------------- helpers

/** Asks with the 1-in-10 spot-check draw fixed (0.99 draws none); returns the answer and the model requests it made. */
async function ask(client: Client, question: string, conversationId?: string) {
  const from = llm.calls.length
  const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
  try {
    const r = await client.post('/api/ask', conversationId ? { question, conversationId } : { question })
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    return { json: r.json, calls: llm.calls.slice(from) }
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

/** A scripted model: calls the tools, then gives the final answer; reviews pass, and a rewrite returns `rewrite`. */
function scripted(p: { tools?: [string, Record<string, unknown>][]; answer: Partial<Record<string, unknown>>; rewrite?: string }): Script {
  return (req) => {
    if (isReview(req)) return reply([], JSON.stringify({ pass: true, issues: [] }))
    if (req.jsonSchema) return reply([], '{}')
    if (isRewrite(req)) return reply([], p.rewrite ?? null)
    const answered = req.messages.some((m) => m.role === 'tool')
    if (p.tools?.length && !answered) return reply(p.tools.map(([name, args]) => toolCall(name, args)))
    return reply([toolCall('final_answer', final(p.answer))])
  }
}

/** The leadership summary as the model reads it (server/agent/tools.ts, summaryForModel). */
type ModelSummary = { quarterLabel: string; interventionsStartedByQuarterEnd: number | null; teamsWithInterventionsStartedByQuarterEnd: number | null; note: string; byType: Record<string, unknown>[] } & Record<string, unknown>

/** A model that reads the leadership summary, then answers, and rewrites, in words made from what it read. */
function summaryScript(explain: (m: ModelSummary) => string, rewriteTo?: (m: ModelSummary) => string, quarter: string | null = null): Script {
  let read: ModelSummary | null = null
  return (req) => {
    if (isReview(req)) return reply([], JSON.stringify({ pass: true, issues: [] }))
    if (isRewrite(req)) return reply([], rewriteTo && read ? rewriteTo(read) : null)
    const tool = req.messages.find((m) => m.role === 'tool')
    if (!tool) return reply([toolCall('get_leadership_summary', { quarter })])
    read = JSON.parse(tool.content!) as ModelSummary
    return reply([toolCall('final_answer', final({ answer_type: 'summary', restatement: 'You asked for a leadership summary.', explanation: explain(read) }))])
  }
}

const IL1042 = { intervention_id: 'IL-1042', team_id: null, intervention_type: null }
const storedQuery = (id: number) => app.db.agentQuery.findUniqueOrThrow({ where: { id } })
const history = async (client: Client, conversationId: string) => (await client.get(`/api/ask/history?conversationId=${conversationId}`)).json
async function modes(body: { pauseVerdicts?: boolean; limitToDescriptions?: boolean }) {
  const r = await reviewer.patch('/api/reviewer-modes', body)
  expect(r.status).toBe(200)
}

/** A verdict's words while only the limit is on (govern-5). */
const LIMITED = {
  stateLabel: 'Descriptive only: reviewers limited answers to descriptions',
  nextStep: 'Continue; reviewers limited answers to descriptions',
  nextStepReason: 'Reviewers limited answers to descriptions while they check answers. Changes are shown with their ranges only.',
  explanation: 'Reviewers have limited answers to descriptions. Here is what has changed so far, shown with likely ranges and no label.',
}

// ---------------------------------------------------------------- loopy-2

describe('loopy-2: a leadership summary counts every intervention started by its quarter’s end (FR-12)', () => {
  it('gives the model the started counts as counts by the quarter’s end, with a note saying so, and keeps the card’s facts', async () => {
    script = summaryScript((m) => `The summary covers every intervention started by the end of ${m.quarterLabel}.`)
    const { json, calls } = await ask(hrbp, "Summarize last quarter's intervention results for the steering committee.")
    expect(json).toMatchObject({ answerType: 'summary', checkStatus: 'passed', explanationSource: 'ai' })
    const tools = toolResults(calls)
    expect(tools.map((t) => t.name)).toEqual(['get_leadership_summary'])
    const read = tools[0].result as ModelSummary
    // The card shows summaryFacts as it is, with its started counts as numbers.
    const card = json.summary.facts
    expect(card).toMatchObject({ started: expect.any(Number), startedTeams: expect.any(Number) })
    expect(read).toMatchObject({ quarterLabel: card.quarterLabel, interventionsStartedByQuarterEnd: card.started, teamsWithInterventionsStartedByQuarterEnd: card.startedTeams })
    expect(read).not.toHaveProperty('started')
    expect(read).not.toHaveProperty('startedTeams')
    expect(read.byType.length).toBeGreaterThan(0)
    read.byType.forEach((t, i) => {
      expect(t).not.toHaveProperty('started')
      expect(t.teamsStartedByQuarterEnd, String(t.type)).toBe(card.byType[i].started)
    })
    expect(read.note).toContain(`by the end of ${card.quarterLabel}`)
    expect(Object.keys(read)[0]).toBe('note')
  })

  it('rewrites a summary explanation that puts the started counts inside the quarter, from the tools’ facts, never from none', async () => {
    const inQuarter = (m: ModelSummary) => `In ${m.quarterLabel}, ${m.interventionsStartedByQuarterEnd} interventions started on ${m.teamsWithInterventionsStartedByQuarterEnd} teams.`
    const byTheEnd = (m: ModelSummary) => `By the end of ${m.quarterLabel}, ${m.interventionsStartedByQuarterEnd} interventions had started on ${m.teamsWithInterventionsStartedByQuarterEnd} teams.`
    script = summaryScript(inQuarter, byTheEnd)
    const { json, calls } = await ask(hrbp, 'Give me a leadership summary of the latest quarter for my units.')
    const read = toolResults(calls)[0].result as ModelSummary
    expect(read.interventionsStartedByQuarterEnd).toEqual(expect.any(Number))
    const note = startedInQuarterNote(read.interventionsStartedByQuarterEnd!, read.quarterLabel)
    expect(json).toMatchObject({ answerType: 'summary', checkStatus: 'rewritten', explanationSource: 'ai', explanation: byTheEnd(read) })
    expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toEqual([note])
    // The rewrite read the summary the model read, and the note, where it once read "Facts: []".
    const rewrites = calls.filter(isRewrite)
    expect(rewrites).toHaveLength(1)
    const sent = rewrites[0].messages.at(-1)!.content!
    expect(sent).not.toContain('Facts: []')
    expect(sent).toContain('"interventionsStartedByQuarterEnd"')
    expect(sent).toContain(JSON.stringify(read.note))
    expect(sent).toContain(note)

    // A rewrite that still puts them inside the quarter gives way to the rule-based wording, which a reviewer then sees.
    script = summaryScript(inQuarter, inQuarter)
    const dropped = await ask(hrbp, 'Summarize the latest quarter for leadership.')
    expect(dropped.json).toMatchObject({ checkStatus: 'rule-based-only', explanationSource: 'rule-based', explanation: 'ImpactLoop could not phrase this answer safely. The rule-based results below are unchanged.' })
    expect(dropped.json.notes).toContain(RULE_BASED_NOTE)
    expect(await app.db.reviewItem.findUnique({ where: { queryId: dropped.json.id } })).toMatchObject({ reason: 'Rule-based only' })
  })

  it('shows the card of the quarter the summary tool read, never the latest in its place (D198)', async () => {
    script = summaryScript((m) => `The summary covers every intervention started by the end of ${m.quarterLabel}.`, undefined, '2024Q4')
    const { json, calls } = await ask(hrbp, 'Show the Q4 2024 leadership summary.')
    const read = toolResults(calls)[0].result as ModelSummary
    expect(read).toMatchObject({ quarterId: '2024Q4' })
    expect(json.summary.facts).toMatchObject({ quarterId: '2024Q4', started: read.interventionsStartedByQuarterEnd, startedTeams: read.teamsWithInterventionsStartedByQuarterEnd })
  })

  it('shows no card for a quarter with no data, and its error never repeats the words the model sent (D198)', async () => {
    script = (req) => {
      if (isReview(req)) return reply([], JSON.stringify({ pass: true, issues: [] }))
      if (!req.messages.some((m) => m.role === 'tool')) return reply([toolCall('get_leadership_summary', { quarter: 'Q1 2022 at 97%' })])
      return reply([toolCall('final_answer', final({ answer_type: 'summary', restatement: 'You asked for a leadership summary.', explanation: 'ImpactLoop has no leadership summary for that quarter.' }))])
    }
    const { json, calls } = await ask(hrbp, 'Show the Q1 2022 leadership summary.')
    const result = toolResults(calls)[0].result as { error: string }
    expect(result.error).toMatch(/^No leadership summary for that quarter: /)
    expect(result.error).not.toContain('97')
    expect(json.summary).toBeNull()
  })
})

// ---------------------------------------------------------------- loopy-3

describe('loopy-3: no yes or no to whether an intervention worked (PRD Section 2, FR-07)', () => {
  const right = 'Mortgage Servicing’s voluntary turnover fell 54.7 pp more than at 7 similar teams, which coincided with the weekly one-on-ones. Next step: Expand to similar teams, or continue.'

  it('rewrites a verdict explanation that opens with "Yes."', async () => {
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: `Yes. ${right}`, intervention_ids: ['IL-1042'], team_ids: ['C'] }, rewrite: right })
    const { json, calls } = await ask(manager, 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?')
    expect(json).toMatchObject({ checkStatus: 'rewritten', explanation: right, explanationSource: 'ai' })
    expect(answersYesOrNo(json.explanation)).toBe(false)
    expect(JSON.parse((await storedQuery(json.id)).checkNotes!)).toEqual([YES_OR_NO])
    const rewrites = calls.filter(isRewrite)
    expect(rewrites).toHaveLength(1)
    expect(rewrites[0].messages.at(-1)!.content).toContain(YES_OR_NO)
    // The fixed check caught it first: only the rewrite reached the AI review.
    expect(calls.filter(isReview)).toHaveLength(1)
  })

  it('reopens rule-based, sends to review once, and never serves again a stored verdict explanation that opens with "Yes."', async () => {
    script = scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: right, intervention_ids: ['IL-1042'], team_ids: ['C'] } })
    const q = 'Have the weekly one-on-ones on Mortgage Servicing made a difference to turnover?'
    const first = await ask(manager, q)
    expect(first.json).toMatchObject({ checkStatus: 'passed', explanation: right, explanationSource: 'ai' })
    // As an answer stored before the check read a yes or a no.
    const row = await storedQuery(first.json.id)
    const yes = JSON.stringify({ ...JSON.parse(row.answer), explanation: `Yes. ${right}` })
    await app.db.agentQuery.update({ where: { id: row.id }, data: { answer: yes } })

    const turn = (await history(manager, first.json.conversationId)).turns[0]
    expect(turn).toMatchObject({ explanation: ruleBasedExplanation(first.json.verdicts), explanationSource: 'rule-based', checkStatus: 'rule-based-only', notes: [RULE_BASED_NOTE] })
    expect((await storedQuery(first.json.id)).answer).toBe(yes)
    expect(await app.db.reviewItem.findUnique({ where: { queryId: first.json.id } })).toMatchObject({ reason: 'Rule-based only', status: 'Open' })
    const queued = (await reviewer.get('/api/review')).json.items.find((i: { query: { id: number } }) => i.query.id === first.json.id)
    expect(queued.query).toMatchObject({ checkStatus: 'rule-based-only', explanation: ruleBasedExplanation(first.json.verdicts) })
    expect(queued.query.checkNotes).toContain(YES_OR_NO)

    // Asked again, it is answered afresh instead of served from storage (FR-19).
    const again = await ask(manager, q)
    expect(again.calls.length).toBeGreaterThan(0)
    expect(again.json).toMatchObject({ fromCache: false, checkStatus: 'passed', explanation: right })
  })
})

// ---------------------------------------------------------------- govern-5 and govern-6

describe('govern-5 and govern-6: reviewer modes in their own words, and once they have ended (FR-24)', () => {
  const verdict = () => scripted({ tools: [['compute_impact', IL1042]], answer: { answer_type: 'verdict', explanation: 'Mortgage Servicing’s voluntary turnover fell 54.7 pp. Next step: Continue.', intervention_ids: ['IL-1042'], team_ids: ['C'] } })

  it('names the mode in force in a new answer’s result, in the model’s facts and in its instructions', async () => {
    script = verdict()
    await modes({ limitToDescriptions: true })
    try {
      const { json, calls } = await ask(hrbp, 'Did the one-on-ones on Mortgage Servicing coincide with lower turnover?')
      const a = json.verdicts[0].assessment
      expect(a).toMatchObject({ ...LIMITED, tier: 1 })
      expect(a.label).toBeUndefined()
      expect(JSON.stringify(json.verdicts)).not.toMatch(/paused verdicts|verdicts paused|Meaningful improvement|Expand to similar teams/i)
      expect(toolResults(calls)[0].result.assessments[0]).toMatchObject({ result: LIMITED.stateLabel, next_step: LIMITED.nextStep, next_step_reason: '' })
      const data = JSON.parse(calls.filter(isAgentTurn)[0].messages[1].content!).request_data
      expect(data.reviewer_modes).toEqual({ verdicts_paused: false, limited_to_descriptions: true })
    } finally {
      await modes({ limitToDescriptions: false })
    }
    await modes({ pauseVerdicts: true })
    try {
      const { json, calls } = await ask(hrbp, 'Did the one-on-ones on Mortgage Servicing coincide with lower turnover?')
      expect(json.verdicts[0].assessment).toMatchObject({ stateLabel: 'Verdicts paused by reviewers', nextStep: 'Continue; reviewers have paused verdicts' })
      expect(toolResults(calls)[0].result.assessments[0]).toMatchObject({ result: 'Verdicts paused by reviewers', next_step: 'Continue; reviewers have paused verdicts' })
      expect(JSON.stringify(toolResults(calls))).not.toMatch(/limited answers/)
      const data = JSON.parse(calls.filter(isAgentTurn)[0].messages[1].content!).request_data
      expect(data.reviewer_modes).toEqual({ verdicts_paused: true, limited_to_descriptions: false })
    } finally {
      await modes({ pauseVerdicts: false })
    }
  })

  it('says a mode was on when an answer was given, once the mode is off, and gives a fresh answer when asked again', async () => {
    script = verdict()
    const q = 'Has Mortgage Servicing’s turnover moved since the weekly one-on-ones started?'
    let limited: any
    await modes({ limitToDescriptions: true })
    try {
      limited = (await ask(hrbp, q)).json
      expect(limited.notes).toEqual([LIMITED_NOTE])
      expect((await history(hrbp, limited.conversationId)).turns[0].notes).toEqual([LIMITED_NOTE])
    } finally {
      await modes({ limitToDescriptions: false })
    }
    const after = (await history(hrbp, limited.conversationId)).turns[0]
    expect(after.notes).toEqual([LIMITED_ENDED_NOTE])
    // The rest reads as it was given: the result without its label.
    expect(after.verdicts[0].assessment).toMatchObject({ stateLabel: LIMITED.stateLabel, tier: 1 })
    expect(after.explanation).toBe(limited.explanation)
    // The list still shows the conversation.
    expect((await hrbp.get('/api/ask/conversations')).json.conversations.map((c: { id: string }) => c.id)).toContain(limited.conversationId)
    // Asked again, the answer is fresh, with the verdict and no mode's note.
    const again = await ask(hrbp, q)
    expect(again.json.fromCache).toBe(false)
    expect(again.json.verdicts[0].assessment).toMatchObject({ label: 'Meaningful improvement', tier: 3 })
    expect(again.json.notes).toEqual([])

    // A summary asked while verdicts were paused says they were paused, once they resume.
    script = scripted({ answer: { answer_type: 'summary', explanation: 'Leadership summaries wait until reviewers resume verdicts.' } })
    let paused: any
    await modes({ pauseVerdicts: true })
    try {
      paused = (await ask(hrbp, 'Summarize this quarter for the steering committee.')).json
      expect(paused).toMatchObject({ answerType: 'summary', summary: null, notes: [PAUSED_SUMMARY_NOTE] })
    } finally {
      await modes({ pauseVerdicts: false })
    }
    expect((await history(hrbp, paused.conversationId)).turns[0].notes).toEqual([PAUSED_ENDED_NOTE])
  })

  it('says verdicts were paused when a verdict was given under the pause alone, once they resume, with its card as stored (agent-2)', async () => {
    script = verdict()
    let paused: any
    await modes({ pauseVerdicts: true })
    try {
      paused = (await ask(hrbp, 'Did turnover on Mortgage Servicing fall after the weekly one-on-ones began?')).json
      // The pause gives a verdict no note: only its card says verdicts are paused.
      expect(paused).toMatchObject({ answerType: 'verdict', checkStatus: 'passed', notes: [] })
      expect(paused.verdicts[0].assessment).toMatchObject({ stateLabel: 'Verdicts paused by reviewers', nextStep: 'Continue; reviewers have paused verdicts', tier: 1 })
      expect((await history(hrbp, paused.conversationId)).turns[0].notes).toEqual([])
    } finally {
      await modes({ pauseVerdicts: false })
    }
    const turn = (await history(hrbp, paused.conversationId)).turns[0]
    expect(turn.notes).toEqual([PAUSED_ENDED_NOTE])
    // The rest reads as it was given: the card as stored, without its label, and the explanation.
    expect(turn.verdicts).toEqual(JSON.parse((await storedQuery(paused.id)).answer).verdicts)
    expect(turn.verdicts).toEqual(paused.verdicts)
    expect(turn.verdicts[0].assessment.label).toBeUndefined()
    expect(turn.explanation).toBe(paused.explanation)
  })
})

// ---------------------------------------------------------------- log-1

describe('log-1: the logging fill keeps what it read when the interval is one the form does not offer (FR-02, D48, D85)', () => {
  const description = 'Mortgage Servicing will start coaching sessions on December 1 to lift customer satisfaction, with check-ins every 10 weeks.'
  const FILLED = { type: 'Coaching', other_name: null, team_ids: ['C'], start_date: '2026-12-01', focus_item: 'Q06', intended_outcome: 'csat', owner: null, check_in_weeks: 4 }
  const filling = (content: string): Script => (req, n) => (req.jsonSchema?.name === 'log_form' ? reply([], content) : defaultScript(req, n))
  const lastFill = async () => JSON.parse((await app.db.auditLog.findFirstOrThrow({ where: { action: 'ai form fill', userId: managerId }, orderBy: { id: 'desc' } })).detail!)

  it('fills the other fields and leaves the interval unfilled for weekly or every 10 weeks, and fails only a reply that is not the form', async () => {
    for (const weeks of [1, 10]) {
      script = filling(JSON.stringify({ ...FILLED, check_in_weeks: weeks }))
      const r = await manager.post('/api/interventions/parse', { description })
      expect(r.status, `${weeks} weeks`).toBe(200)
      expect(r.json.fields).toEqual({ ...FILLED, check_in_weeks: null })
      expect(r.json.note).toBe('Check each field before saving. Your description was not stored.')
      expect((await lastFill()).fields).toEqual(['type', 'team_ids', 'start_date', 'focus_item', 'intended_outcome'])
    }
    // An interval the form offers is still filled.
    script = filling(JSON.stringify({ ...FILLED, check_in_weeks: 8 }))
    const eight = await manager.post('/api/interventions/parse', { description })
    expect(eight.json.fields).toEqual({ ...FILLED, check_in_weeks: 8 })
    expect((await lastFill()).fields).toContain('check_in_weeks')
    // A reply that is not the form still fails the fill (D85).
    script = filling('not a form')
    const bad = await manager.post('/api/interventions/parse', { description })
    expect(bad.status).toBe(502)
    expect(bad.json).toEqual({ error: 'The AI could not fill the form. Fill it in directly.' })
  })
})
