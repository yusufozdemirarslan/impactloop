// Slice S11: the model-side parts S10 left. A team's review set opened by open_scene (P6 phase 2), answers for several
// check-ins placed by code from propose_check_ins (A3's model path), the rules' dates for planned starts from plan_dates
// (E3) and the answer check's date rule (F15's review note). Scripted model only. Each guard's test was seen failing with
// the guard off (D176).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { AnswerDto } from '../../shared/api'
import { PLAN_TEXT } from '../../shared/briefing'
import { formatDate, formatLongDate } from '../../shared/dates'
import { PROPOSE_TEXT, SCENE_TOOL_TEXT } from '../../server/agent/actions'
import { CLARIFY_DEFAULT } from '../../server/agent/history'
import { CATCH_UP_TEXT } from '../../server/agent/logFill'
import { OUTSIDE_SCOPE } from '../../server/agent/tools'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { defaultScript, FakeLlm, final, reply, toolCall, type Script } from '../helpers/fake-llm'

let script: Script = defaultScript
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
let manager: Client
let hrbp: Client
afterEach(() => {
  script = defaultScript
})
beforeAll(async () => {
  app = await startApp({ llm, cfg: { aiRateLimitPerMinute: 500 } })
  manager = await app.as(EMAIL.manager)
  hrbp = await app.as(EMAIL.hrbp)
})
afterAll(async () => app?.close())

/** A turn whose first round calls `tools`, then answers `answer`; the review passes and a rewrite says so. */
function scripted(tools: [string, Record<string, unknown>][], answer: Record<string, unknown>): Script {
  return (req) => {
    if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
    if (!req.tools?.length) return reply([], 'Rewritten explanation.')
    if (tools.length && !req.messages.some((m) => m.role === 'tool')) return reply(tools.map(([n, a]) => toolCall(n, a)))
    return reply([toolCall('final_answer', final(answer))])
  }
}
const ask = async (c: Client, question: string) => {
  const r = await c.post('/api/ask', { question })
  expect(r.status, r.text).toBe(200)
  return r.json as AnswerDto
}
/** The tool results the model was sent in the last question's rounds. */
const toolResults = () => llm.calls.filter((c) => c.tools?.length).at(-1)!.messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content!))
const cards = () => app.db.pendingAction.count()
const recorded = () => app.db.checkIn.count({ where: { recordedById: { not: null } } })
const GENERAL = { answer_type: 'general', explanation: 'Here it is.' }

describe('P6 phase 2: open_scene opens the review set for a team the asker named, in the scope', () => {
  it('shows Deposit Account Services’s review set beside the answer, and reopens it with the turn', async () => {
    script = scripted([['open_scene', { team_id: 'G' }]], GENERAL)
    const a = await ask(manager, 'Help me get ready for Deposit Account Services’s review meeting on Thursday.')
    expect(a.scene).toEqual({ teamId: 'G' })
    const history = await manager.get(`/api/ask/history?conversationId=${a.conversationId}`)
    expect(history.json.turns.at(-1).scene).toEqual({ teamId: 'G' })
  })

  it('opens none for a team the asker did not name, one outside the scope, or words that ask for no review', async () => {
    script = scripted([['open_scene', { team_id: 'C' }]], GENERAL)
    expect((await ask(manager, 'Get me ready for my next review.')).scene).toBeUndefined()
    expect(toolResults()[0]).toEqual({ error: SCENE_TOOL_TEXT.notNamed })
    script = scripted([['open_scene', { team_id: 'D' }]], GENERAL)
    expect((await ask(manager, 'Help me get ready for Card Fraud Detection’s review.')).scene).toBeUndefined()
    // Named beside one of the asker's own, so code's decline for a question about other teams only does not apply.
    expect((await ask(manager, 'Help me get ready for the reviews of Deposit Account Services and Card Fraud Detection.')).scene).toBeUndefined()
    expect(toolResults()[0]).toEqual({ error: OUTSIDE_SCOPE })
    script = scripted([['open_scene', { team_id: 'G' }]], GENERAL)
    expect((await ask(manager, 'How is Deposit Account Services doing lately?')).scene).toBeUndefined()
    // One team's set only: two teams' reviews open neither.
    script = scripted([['open_scene', { team_id: 'G' }], ['open_scene', { team_id: 'C' }]], GENERAL)
    expect((await ask(manager, 'Help me get ready for the reviews of Deposit Account Services and Mortgage Servicing.')).scene).toBeUndefined()
  })
})

describe('S11’s blocks and cards only on an answer that shows results or none, never a withheld, declined or clarifying one', () => {
  // Words that pass every new tool's gate: a report on check-ins, a review, and a start with a menu option.
  const WORDS = 'Deposit Account Services did the recognition routine as planned in July, though September went partly done, so get me ready for Deposit Account Services’s review, with the dates if Deposit Account Services starts coaching on November 2.'
  const TOOLS: [string, Record<string, unknown>][] = [
    ['propose_check_ins', { intervention_id: 'IL-1050', parts: [{ response: 'Done as planned', check_ins: 'month', value: 'July' }, { response: 'Partly done', check_ins: 'month', value: 'September' }] }],
    ['open_scene', { team_id: 'G' }],
    ['plan_dates', { team_ids: ['G'], intervention_type: 'Coaching', start_dates: ['November 2'] }],
  ]

  it('makes no card, scene or timeline on a decline or a withheld answer, though each tool read its rows', async () => {
    const made = await cards()
    for (const [answer, status] of [
      [{ answer_type: 'decline', decline_reason: 'Loopy cannot do that.', alternative: 'Ask about one team.' }, 'passed'],
      [{ answer_type: 'general', explanation: 'Card Fraud Detection is doing well.' }, 'withheld'],
    ] as const) {
      script = scripted(TOOLS, answer)
      const a = await ask(manager, WORDS)
      // (The last result is final_answer's own.)
      expect(toolResults().slice(0, 3).map((r) => r.error)).toEqual([undefined, undefined, undefined])
      expect(a.checkStatus).toBe(status)
      expect([a.checkIns, a.scene, a.timeline]).toEqual([undefined, undefined, undefined])
    }
    expect(await cards()).toBe(made)
  })

  it('makes a clarifying question and no card when a catch-up comes with another change', async () => {
    const made = await cards()
    script = scripted([TOOLS[0], ['propose_check_in', { intervention_id: 'IL-1050', response: 'Partly done' }]], GENERAL)
    const a = await ask(manager, `Record it: ${WORDS}`)
    expect(toolResults().slice(0, 2).map((r) => r.error)).toEqual([undefined, undefined])
    expect(a.answerType).toBe('clarify')
    expect(a.checkIns).toBeUndefined()
    expect(await cards()).toBe(made)
  })
})

describe('a statement that only asks to read check-ins keeps the model’s checked answer (F3)', () => {
  it('neither claims nor declines become a change request when propose_check_ins never ran', async () => {
    script = scripted([], { answer_type: 'general', explanation: 'Mortgage Servicing recorded some check-ins as Partly done.' })
    const read = await ask(manager, 'Show Mortgage Servicing’s check-ins that were partly done')
    expect(read.explanation).toBe('Mortgage Servicing recorded some check-ins as Partly done.')
    expect(read.restatement).not.toMatch(/^Change request/)
    // A word a report may hold ("nearly") makes no change request until propose_check_ins reads the sentence.
    script = scripted([], { answer_type: 'decline', decline_reason: 'ImpactLoop never ranks teams.', alternative: 'Ask about one team.' })
    expect((await ask(manager, 'The teams that nearly doubled productivity, best first')).decline?.reason).toBe('ImpactLoop never ranks teams.')
  })
})

describe('A3’s model path: propose_check_ins, placed by code, one card per check-in', () => {
  const SAID = 'Deposit Account Services did the recognition routine as planned every month except September, which was only partly done.'
  const PARTS = [
    { response: 'Partly done', check_ins: 'month', value: 'September' },
    { response: 'Done as planned', check_ins: 'rest', value: null },
  ]
  /** IL-1050's check-ins open to record now: four overdue, one due today. */
  const open = async () => ((await manager.get('/api/check-ins')).json.due as { id: number; dueDate: string; intervention: { id: string } }[]).filter((c) => c.intervention.id === 'IL-1050')

  it('places the answers the sentence gives, each row its own pending card, records nothing and keeps none of the words', async () => {
    const rows = await open()
    expect(rows.map((r) => r.dueDate)).toEqual(['2026-07-06', '2026-08-03', '2026-08-31', '2026-09-28', '2026-10-26'])
    const [before, made] = [await recorded(), await cards()]
    script = scripted([['propose_check_ins', { intervention_id: 'IL-1050', parts: PARTS }]], { answer_type: 'general', explanation: 'I recorded them all.' })
    const a = await ask(manager, SAID)
    expect(a.explanation).toBe(CATCH_UP_TEXT.placed(4, 'Recognition routine', 'Deposit Account Services'))
    expect(a.checkIns).toMatchObject({ interventionId: 'IL-1050', teamId: 'G', ids: rows.map((r) => r.id) })
    // The rest are the overdue ones the month did not name; today's stays blank.
    expect(a.checkIns!.placed!.map((p) => [p.row.id, p.action.preview.rows[0].after])).toEqual([
      [rows[0].id, 'Done as planned'],
      [rows[1].id, 'Done as planned'],
      [rows[2].id, 'Done as planned'],
      [rows[3].id, 'Partly done'],
    ])
    expect([await recorded(), await cards()]).toEqual([before, made + 4])
    const stored = await app.db.pendingAction.findMany({ where: { id: { in: a.checkIns!.placed!.map((p) => p.action.id) } } })
    expect(stored.every((x) => x.kind === 'check-in.record' && x.status === 'pending' && x.source === 'model' && x.agentQueryId === a.id)).toBe(true)
    // F3: the turn keeps code's summary, and the stored answer no cards, which a reopened turn shows as its rows then are.
    const row = await app.db.agentQuery.findUniqueOrThrow({ where: { id: a.id } })
    expect(row.question).toBe('Change request: Check-ins for IL-1050 on Deposit Account Services')
    expect(JSON.stringify(row)).not.toMatch(/except September|only partly/)
    expect(JSON.parse(row.answer).checkIns).toEqual({ interventionId: 'IL-1050', teamId: 'G', ids: rows.map((r) => r.id) })

    // One Confirm records its one check-in (FR-03: never all at once).
    const [first, ...rest] = a.checkIns!.placed!
    expect((await manager.post(`/api/ask/actions/${first.action.id}/confirm`)).status).toBe(200)
    expect(await recorded()).toBe(before + 1)
    expect((await manager.post(`/api/ask/actions/${first.action.id}/undo`)).status).toBe(200)
    for (const p of rest) expect((await manager.post(`/api/ask/actions/${p.action.id}/cancel`)).status).toBe(200)
    expect(await recorded()).toBe(before)
  })

  it('makes no card from an answer, month, date, count or rest the asker did not say, nor one that drops an answer said; the rows show blank', async () => {
    const made = await cards()
    const rows = await open()
    const SEPTEMBER = { response: 'Partly done', check_ins: 'month', value: 'September' }
    for (const parts of [
      [{ response: 'Not done', check_ins: 'month', value: 'September' }],
      [{ response: 'Partly done', check_ins: 'month', value: 'August' }],
      [{ response: 'Done as planned', check_ins: 'last', value: '3' }],
      [{ response: 'Done as planned', check_ins: 'rest', value: null }, SEPTEMBER],
      [{ response: 'Done as planned', check_ins: 'date', value: 'September 28' }, SEPTEMBER],
      [{ response: null, check_ins: 'last', value: null }, SEPTEMBER],
      // "Partly done" dropped, so every overdue one would read as planned.
      [{ response: 'Done as planned', check_ins: 'last', value: null }],
    ]) {
      script = scripted([['propose_check_ins', { intervention_id: 'IL-1050', parts }]], GENERAL)
      // Words readCatchUp does not read whole ("though", "went"), so the model reads them.
      const a = await ask(manager, 'Deposit Account Services did the recognition routine as planned last time, though September went partly done.')
      // Nothing placed: the entry's rows, blank, under the rules' words, as in logging mode.
      expect(a.checkIns, JSON.stringify(parts)).toEqual({ interventionId: 'IL-1050', teamId: 'G', ids: rows.map((r) => r.id), placed: [] })
      expect(a.explanation).toBe(CATCH_UP_TEXT.unplaced)
    }
    expect(await cards()).toBe(made)
  })

  it('pairs each answer with the check-ins its own clause names, never as the model swaps them', async () => {
    const rows = await open()
    const made = await cards()
    const said = 'Deposit Account Services did the recognition routine as planned in September, though July went only partly done.'
    const july = { check_ins: 'month', value: 'July' }
    const september = { check_ins: 'month', value: 'September' }
    script = scripted([['propose_check_ins', { intervention_id: 'IL-1050', parts: [{ ...september, response: 'Partly done' }, { ...july, response: 'Done as planned' }] }]], GENERAL)
    expect((await ask(manager, said)).checkIns!.placed).toEqual([])
    expect(await cards()).toBe(made)
    script = scripted([['propose_check_ins', { intervention_id: 'IL-1050', parts: [{ ...september, response: 'Done as planned' }, { ...july, response: 'Partly done' }] }]], GENERAL)
    const a = await ask(manager, said)
    expect(a.checkIns!.placed!.map((p) => [p.row.dueDate, p.action.preview.rows[0].after])).toEqual([
      [rows[0].dueDate, 'Partly done'],
      ['2026-09-28', 'Done as planned'],
    ])
    for (const p of a.checkIns!.placed!) expect((await manager.post(`/api/ask/actions/${p.action.id}/cancel`)).status).toBe(200)
  })

  it('gives an HR business partner the entry’s Check-ins instead of cards (Q15b)', async () => {
    const made = await cards()
    script = scripted([['propose_check_ins', { intervention_id: 'IL-1050', parts: PARTS }]], GENERAL)
    const a = await ask(hrbp, SAID)
    expect(a.checkIns).toBeUndefined()
    expect(a.handoff).toMatchObject({ interventionId: 'IL-1050', panel: 'checkins', links: [{ to: '/check-ins?intervention=IL-1050' }] })
    expect(a.explanation).toBe(PROPOSE_TEXT.checkInPage)
    expect(await cards()).toBe(made)
  })
})

describe('E3: plan_dates, every date from the rules, never a date to chase a result', () => {
  const PLAN = { team_ids: ['G'], intervention_type: 'Recognition routine', start_dates: ['next Monday', 'January 18'] }

  it('shows the Log preview’s own dates for each start the asker wrote, conditionally worded, with the Log form one tap away', async () => {
    script = scripted([['plan_dates', PLAN]], GENERAL)
    const a = await ask(manager, 'If Deposit Account Services starts a recognition routine next Monday, when could we have a verdict? And if it starts January 18?')
    const menu = await app.db.menuOption.findUniqueOrThrow({ where: { type: 'Recognition routine' } })
    const rows = a.timeline!.rows
    expect(rows.map((r) => r.title)).toEqual([PLAN_TEXT.ifStarts('Deposit Account Services', formatLongDate('2026-11-02')), PLAN_TEXT.ifStarts('Deposit Account Services', formatLongDate('2027-01-18'))])
    for (const [i, startDate] of ['2026-11-02', '2027-01-18'].entries()) {
      const preview = (await manager.post('/api/interventions/preview', { startDate, focusItem: menu.focusItem, outcome: menu.outcome, teamIds: ['G'], type: menu.type })).json
      const t = preview.teams[0]
      expect(rows[i].lines[0]).toBe(t.earliestVerdictDate ? PLAN_TEXT.verdicts(formatDate(t.earliestVerdictDate), formatDate(preview.finalVerdictDate)) : PLAN_TEXT.noVerdict(t.reason))
      expect(rows[i].lines).toEqual(expect.arrayContaining(preview.calendar))
    }
    expect(a.timeline!.form).toBe(`/log?team=G&type=Recognition+routine&focus=${menu.focusItem}&outcome=${menu.outcome}`)
    // Two starts, so the form keeps its own date.
    expect(a.timeline!.formState.startDate).toBeUndefined()
  })

  it('gives no dates for a start chosen so a result reads better, a vague start, or a team the asker did not name', async () => {
    script = scripted([['plan_dates', { ...PLAN, start_dates: ['next Monday'] }]], GENERAL)
    expect((await ask(manager, 'Which start should we log for Deposit Account Services’s recognition routine, next Monday, so the result shows an improvement?')).timeline).toBeUndefined()
    expect(toolResults()[0]).toEqual({ error: PLAN_TEXT.chasing })
    script = scripted([['plan_dates', { ...PLAN, start_dates: ['mid-January'] }]], GENERAL)
    expect((await ask(manager, 'If Deposit Account Services starts a recognition routine in mid-January, when could we have a verdict?')).timeline).toBeUndefined()
    expect(toolResults()[0]).toEqual({ error: PLAN_TEXT.date })
    script = scripted([['plan_dates', { ...PLAN, team_ids: ['C'] }]], GENERAL)
    expect((await ask(manager, 'If Deposit Account Services starts a recognition routine next Monday, when could we have a verdict?')).timeline).toBeUndefined()
  })

  it('gives no dates for a named team outside the scope, an option the words do not name, a start past the Log form’s limit, or too many teams or starts', async () => {
    const cases: [string, Record<string, unknown>, string][] = [
      ['If Deposit Account Services and Card Fraud Detection start a recognition routine next Monday, when could we have verdicts?', { ...PLAN, team_ids: ['G', 'D'], start_dates: ['next Monday'] }, OUTSIDE_SCOPE],
      // Worded apart from the questions above, whose stored answers would be served again (FR-19).
      ['If Deposit Account Services starts a recognition routine next Monday, when would a verdict be possible?', { ...PLAN, intervention_type: 'Coaching', start_dates: ['next Monday'] }, PLAN_TEXT.option],
      ['If Deposit Account Services starts a recognition routine on February 15, when could we have a verdict?', { ...PLAN, start_dates: ['February 15'] }, PLAN_TEXT.range],
      ['If Retail Lending Operations, Auto Loan Servicing, Mortgage Servicing, Card Fraud Detection, Online Banking Support, Credit Card Services and Deposit Account Services start a recognition routine next Monday, when could we have verdicts?', { ...PLAN, team_ids: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], start_dates: ['next Monday'] }, PROPOSE_TEXT.notNamed],
      ['If Deposit Account Services starts a recognition routine on November 2, November 9, November 16 or November 23, when could we have a verdict?', { ...PLAN, start_dates: ['November 2', 'November 9', 'November 16', 'November 23'] }, PLAN_TEXT.date],
    ]
    for (const [question, args, error] of cases) {
      script = scripted([['plan_dates', args]], GENERAL)
      expect((await ask(manager, question)).timeline, question).toBeUndefined()
      expect(toolResults()[0], question).toEqual({ error })
    }
  })

  it('never shows a date the model worked out in its clarifying question', async () => {
    script = scripted([['plan_dates', { ...PLAN, start_dates: ['mid-January'] }]], { answer_type: 'clarify', clarifying_question: 'Do you mean Monday, January 11, 2027 or Tuesday, January 19, 2027?' })
    const a = await ask(manager, 'And if Deposit Account Services started the recognition routine around mid-January, when is the verdict?')
    expect(a.clarifyingQuestion).toBe(CLARIFY_DEFAULT)
    const row = await app.db.agentQuery.findUniqueOrThrow({ where: { id: a.id } })
    expect(JSON.parse(row.checkNotes!)).toContain('The clarifying question mentions a date (January 11, 2027) that is not in the analysis or the question.')
  })
})

describe('FR-21 for dates: a date in the explanation comes from code', () => {
  it('rewrites an explanation naming a date no tool or fact gave, and passes one the tools gave', async () => {
    script = scripted([], { answer_type: 'general', explanation: 'A verdict could come on March 3, 2027.' })
    const made = await ask(manager, 'When could a recognition routine on Deposit Account Services give a verdict?')
    expect(made.checkStatus).toBe('rewritten')
    const row = await app.db.agentQuery.findUniqueOrThrow({ where: { id: made.id } })
    expect(JSON.parse(row.checkNotes!)).toContain('Mentions a date (March 3, 2027) that is not in the analysis.')

    // The plan's own earliest verdict date, as the tool gave it.
    const menu = await app.db.menuOption.findUniqueOrThrow({ where: { type: 'Recognition routine' } })
    const date = (await manager.post('/api/interventions/preview', { startDate: '2026-11-02', focusItem: menu.focusItem, outcome: menu.outcome, teamIds: ['G'] })).json.teams[0].earliestVerdictDate
    expect(date).toBeTruthy()
    script = scripted([['plan_dates', { team_ids: ['G'], intervention_type: 'Recognition routine', start_dates: ['next Monday'] }]], { answer_type: 'general', explanation: `The earliest verdict date would be ${formatDate(date)}.` })
    // Worded apart from the question above, whose stored answer would be served again (FR-19).
    const passed = await ask(manager, 'If Deposit Account Services starts a recognition routine next Monday, when is its earliest verdict date?')
    expect(passed.checkStatus).toBe('passed')
    expect(passed.explanation).toBe(`The earliest verdict date would be ${formatDate(date)}.`)
  })
})
