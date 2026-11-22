// S9, G4: Loopy as a leadership summary co-pilot. New connecting wording for the asker's draft, drafted from its facts as
// their words ask, reaches a card only once the wording check passes; Confirm saves it through the page's own service with
// `from`, its Undo puts the earlier wording back, and approval stays on the page. The model call counts on the session's
// AI limits and keeps to the deadline; on any failure the rule-based wording stands in. Scripted model only. Each guard's
// test was seen failing with the guard off (D176).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { LlmError } from '../../server/agent/llm'
import { ACTION_TEXT } from '../../server/agent/pending'
import { readSummaryFacts } from '../../server/analysis/reports'
import { templateWording, WORDING_TEXT } from '../../server/routes/summaries'
import { addAccount, EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm, final, reply, toolCall, type Script } from '../helpers/fake-llm'

type Reworded = (req: Parameters<Script>[0]) => unknown
/** A turn that proposes new wording for `parts`; the wording call answers `reworded` (or throws it). */
const WORDING = (parts: string[], reworded: Reworded): Script => async (req) => {
  if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (req.jsonSchema?.name === 'reworded') {
    const r = reworded(req)
    if (r instanceof Error) throw r
    return reply([], JSON.stringify(r))
  }
  if (!req.tools?.length) return reply([], 'Rewritten explanation.')
  if (!req.messages.some((m) => m.role === 'tool')) return reply([toolCall('propose_summary_wording', { parts })])
  return reply([toolCall('final_answer', final({ answer_type: 'general', explanation: 'Here is a card.' }))])
}
/** Any other request: the review passes, anything else is not JSON (a summary's draft then gets the rule-based wording). */
const PLAIN: Script = (req) => (req.jsonSchema?.name === 'review' ? reply([], JSON.stringify({ pass: true, issues: [] })) : req.tools?.length ? reply([toolCall('final_answer', final({ answer_type: 'general', explanation: 'Leadership summaries hold the rules’ figures.' }))]) : reply([], 'x'))

let script: Script = PLAIN
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
let draftId: number
afterEach(() => {
  script = PLAIN
})
// Three AI requests a minute for each session: a question, and the wording calls it makes.
beforeAll(async () => {
  app = await startApp({ llm, cfg: { aiRateLimitPerMinute: 3 } })
  const r = await (await app.as(EMAIL.hrbp)).post('/api/summaries', { quarterId: '2026Q3' })
  expect(r.status, r.text).toBe(201)
  draftId = r.json.id
})
afterAll(async () => app?.close())

const QUESTION = 'Make the intro of my summary draft one sentence.'
const NEW_INTRO = 'This summary covers interventions started by the end of Q3 2026 in these units.'
const stored = async () => JSON.parse((await app.db.leadershipSummary.findUniqueOrThrow({ where: { id: draftId } })).wording)
const reworded = () => llm.calls.filter((c) => c.jsonSchema?.name === 'reworded').length
async function as(role?: string) {
  const c = await app.as(EMAIL.hrbp)
  if (role) expect((await c.post('/api/auth/role', { role })).status).toBe(200)
  return c
}
/** The page's own Save wording, with what it showed. */
async function pageSave(c: Client, change: Record<string, string>) {
  const from = await stored()
  const r = await c.patch(`/api/summaries/${draftId}`, { wording: { ...from, ...change }, from })
  expect(r.status, r.text).toBe(200)
}

describe('new wording for a draft, on a card (G4, contract section A)', () => {
  it('shows each changed part beside what the draft holds once the check passes, saves it on Confirm only, and Undo puts it back; approval stays on the page', async () => {
    const before = await stored()
    script = WORDING(['intro'], () => ({ intro: NEW_INTRO }))
    const c = await as()
    const r = await c.post('/api/ask', { question: QUESTION })
    expect(r.json.proposal, r.text).toMatchObject({ kind: 'summary.wording', targetTeams: [] })
    const units = JSON.parse((await app.db.leadershipSummary.findUniqueOrThrow({ where: { id: draftId } })).unitIds)
    expect(r.json.proposal.preview).toEqual({ title: WORDING_TEXT.title('Q3 2026'), question: 'Save this wording?', form: '/summary', rows: [{ label: 'Intro', before: before.intro, after: NEW_INTRO }], notes: [WORDING_TEXT.checked, WORDING_TEXT.approve], summary: draftId, units })
    // The model drafted from the person's words and the draft's facts, as data beside its rules.
    const call = llm.calls.filter((x) => x.jsonSchema?.name === 'reworded').at(-1)!
    expect(JSON.parse(call.messages.at(-1)!.content!)).toMatchObject({ rewrite: ['intro'], request: QUESTION, stored_wording: before })
    expect(await stored()).toEqual(before)

    const done = await c.post(`/api/ask/actions/${r.json.proposal.actionId}/confirm`)
    expect(done.status, done.text).toBe(200)
    expect(await stored()).toEqual({ ...before, intro: NEW_INTRO })
    const row = await app.db.leadershipSummary.findUniqueOrThrow({ where: { id: draftId } })
    expect(row.status).toBe('Draft')
    expect(await app.db.notification.count({ where: { kind: 'summary' } })).toBe(0)
    expect((await c.post(`/api/ask/actions/${r.json.proposal.actionId}/undo`)).status).toBe(200)
    expect(await stored()).toEqual(before)
  })

  it('a page save since the card was made refuses Confirm, even of another part, and is never overwritten (I1)', async () => {
    script = WORDING(['intro'], () => ({ intro: NEW_INTRO }))
    const c = await as()
    const r = await c.post('/api/ask', { question: QUESTION })
    expect(r.json.proposal, r.text).toBeDefined()
    await pageSave(c, { closing: 'Teams and managers decide what to do next, in their own team reviews.' })
    const saved = await stored()
    const refused = await c.post(`/api/ask/actions/${r.json.proposal.actionId}/confirm`)
    expect(refused.status).toBe(409)
    expect(refused.json.error).toBe('This summary changed while it was checked. Reload it and try again.')
    expect(await stored()).toEqual(saved)
  })

  it('wording that fails the wording check never reaches a card: the rule-based wording stands in, and the card says so', async () => {
    const c = await as()
    await pageSave(c, { intro: NEW_INTRO })
    script = WORDING(['intro'], () => ({ intro: 'Mortgage Servicing caused the gains, proving the routine works.' }))
    const r = await c.post('/api/ask', { question: QUESTION })
    expect(r.json.proposal, r.text).toBeDefined()
    const facts = readSummaryFacts((await app.db.leadershipSummary.findUniqueOrThrow({ where: { id: draftId } })).facts)
    expect(r.json.proposal.preview.rows).toEqual([{ label: 'Intro', before: NEW_INTRO, after: templateWording(facts).intro }])
    expect(r.json.proposal.preview.notes).toEqual([WORDING_TEXT.template, WORDING_TEXT.checked, WORDING_TEXT.approve])
    const card = await app.db.pendingAction.findUniqueOrThrow({ where: { id: r.json.proposal.actionId } })
    expect(JSON.stringify(card)).not.toMatch(/caused|proving|Mortgage Servicing/)
  })

  it('a model that fails gives the rule-based wording; asked to sound stronger, the card says Loopy kept to the facts', async () => {
    const c = await as()
    await pageSave(c, { intro: NEW_INTRO })
    script = WORDING(['intro', 'results'], () => new LlmError('server', 'AI service error 500'))
    const r = await c.post('/api/ask', { question: 'Make the intro one sentence and make the results sound stronger.' })
    expect(r.json.proposal, r.text).toBeDefined()
    expect(r.json.proposal.preview.notes).toEqual([WORDING_TEXT.kept, WORDING_TEXT.template, WORDING_TEXT.checked, WORDING_TEXT.approve])
  })

  it('counts its model call on the session’s AI limits: over them, no call and the rule-based wording (Q11b)', async () => {
    const c = await as()
    await pageSave(c, { intro: NEW_INTRO })
    // This session's first two AI requests.
    for (let i = 0; i < 2; i++) expect((await c.post('/api/ask', { question: 'What is a leadership summary?' })).status).toBe(200)
    const calls = reworded()
    script = WORDING(['intro'], () => ({ intro: 'Any words at all.' }))
    const r = await c.post('/api/ask', { question: QUESTION })
    expect(r.json.proposal, r.text).toBeDefined()
    expect(reworded()).toBe(calls)
    expect(r.json.proposal.preview.notes).toContain(WORDING_TEXT.template)
  })

  it('is an HR business partner’s alone: the same account acting as a manager gets no card', async () => {
    script = WORDING(['intro'], () => ({ intro: NEW_INTRO }))
    const r = await (await as('manager')).post('/api/ask', { question: QUESTION })
    expect(r.json.proposal).toBeUndefined()
    expect(r.json.explanation).toBe(ACTION_TEXT.roleCreate)
  })

  it('while reviewers pause verdicts, makes no card, and a card already made shows none of its wording (FR-24)', async () => {
    const c = await as()
    await pageSave(c, { intro: NEW_INTRO })
    script = WORDING(['intro'], () => ({ intro: 'This summary covers the interventions these units started by the end of Q3 2026.' }))
    const made = await c.post('/api/ask', { question: QUESTION })
    expect(made.json.proposal, made.text).toBeDefined()
    const reviewer = await app.as(EMAIL.reviewer)
    expect((await reviewer.patch('/api/reviewer-modes', { pauseVerdicts: true })).status).toBe(200)
    try {
      const listed = (await c.get('/api/ask/actions')).json.actions.find((a: { id: string }) => a.id === made.json.proposal.actionId)
      expect(listed.preview.rows).toEqual([])
      const calls = reworded()
      const r = await (await as()).post('/api/ask', { question: QUESTION })
      expect(r.json.proposal).toBeUndefined()
      // Summaries wait, so no model call drafts wording for one.
      expect(reworded()).toBe(calls)
    } finally {
      expect((await reviewer.patch('/api/reviewer-modes', { pauseVerdicts: false })).status).toBe(200)
    }
  })
})

describe('S9 review: who sees a wording card, which draft and which parts, and what one turn spends (G4)', () => {
  /** A turn whose model calls the tools `calls` all at once, then answers. */
  const PARALLEL = (calls: [string, Record<string, unknown>][], reworded: Reworded): Script => async (req) => {
    if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
    if (req.jsonSchema?.name === 'reworded') return reply([], JSON.stringify(reworded(req)))
    if (!req.tools?.length) return reply([], 'Rewritten explanation.')
    if (!req.messages.some((m) => m.role === 'tool')) return reply(calls.map(([name, args]) => toolCall(name, args)))
    return reply([toolCall('final_answer', final({ answer_type: 'general', explanation: 'Here is a card.' }))])
  }
  /** New wording for the intro, a little different on each call. */
  let n = 0
  const intro = () => ({ intro: `This summary covers interventions started by the end of Q3 2026 ${['across', 'for', 'within', 'throughout'][n++ % 4]} these units.` })

  it('switched to the manager role in the same session, the card leaves the list and its turn the conversation (D35)', async () => {
    const c = await as()
    await pageSave(c, { intro: NEW_INTRO })
    script = WORDING(['intro'], () => ({ intro: 'This summary covers the interventions started by the end of Q3 2026 in these units.' }))
    const r = await c.post('/api/ask', { question: QUESTION })
    expect(r.json.proposal, r.text).toBeDefined()
    expect(r.json.proposal.preview.units.length).toBeGreaterThan(0)
    const listed = async () => ((await c.get('/api/ask/actions')).json.actions as { id: string }[]).map((a) => a.id)
    const turns = async () => ((await c.get(`/api/ask/history?conversationId=${r.json.conversationId}`)).json.turns as { id: number }[]).map((t) => t.id)
    expect(await listed()).toContain(r.json.proposal.actionId)
    expect(await turns()).toContain(r.json.id)
    expect((await c.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
    try {
      expect(await listed()).not.toContain(r.json.proposal.actionId)
      expect(await turns()).not.toContain(r.json.id)
    } finally {
      expect((await c.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    }
    expect(await listed()).toContain(r.json.proposal.actionId)
  })

  it('edits the draft of the quarter the words name, never the newest when another is named', async () => {
    const q2 = await (await as()).post('/api/summaries', { quarterId: '2026Q2' })
    expect(q2.status, q2.text).toBe(201)
    try {
      script = WORDING(['intro'], () => ({ intro: 'This summary covers the interventions these units started by the end of the quarter.' }))
      const named = await (await as()).post('/api/ask', { question: 'Shorten the intro of the Q3 2026 summary.' })
      expect(named.json.proposal, named.text).toMatchObject({ preview: { summary: draftId, title: WORDING_TEXT.title('Q3 2026') } })
      const newest = await (await as()).post('/api/ask', { question: QUESTION })
      expect(newest.json.proposal, newest.text).toMatchObject({ preview: { summary: q2.json.id } })
      const none = await (await as()).post('/api/ask', { question: 'Shorten the intro of the Q1 2026 summary.' })
      expect(none.json.proposal).toBeUndefined()
      expect(none.json.explanation).toBe(WORDING_TEXT.noDraftFor('Q1 2026'))
      const both = await (await as()).post('/api/ask', { question: 'Shorten the intro of the Q2 2026 and Q3 2026 summaries.' })
      expect(both.json.proposal).toBeUndefined()
      expect(both.json.explanation).toBe(WORDING_TEXT.oneQuarter)
    } finally {
      await app.db.leadershipSummary.delete({ where: { id: q2.json.id } })
    }
  })

  it('narrows the parts to the asker’s words whatever the model lists: intro asked for, intro and closing proposed, the intro alone', async () => {
    const c = await as()
    await pageSave(c, { intro: NEW_INTRO })
    script = WORDING(['intro', 'closing'], () => ({ intro: 'This summary covers the interventions these units started by the end of Q3 2026.' }))
    const r = await c.post('/api/ask', { question: QUESTION })
    expect(r.json.proposal, r.text).toBeDefined()
    expect(r.json.proposal.preview.rows.map((x: { label: string }) => x.label)).toEqual(['Intro'])
    expect(JSON.parse(llm.calls.filter((x) => x.jsonSchema?.name === 'reworded').at(-1)!.messages.at(-1)!.content!).rewrite).toEqual(['intro'])
  })

  it('asked for the results part alone, makes a card for it', async () => {
    script = WORDING(['results'], () => ({ results: 'Results from these units are in the figures above, as the rules give them.' }))
    const r = await (await as()).post('/api/ask', { question: 'Make the results paragraph of my draft one sentence.' })
    expect(r.json.proposal, r.text).toBeDefined()
    expect(r.json.proposal.preview.rows.map((x: { label: string }) => x.label)).toEqual(['Results'])
  })

  it('one turn that proposes the same wording twice makes one card and one model call; two calls drafting the same part make one card', async () => {
    const c = await as()
    await pageSave(c, { intro: NEW_INTRO })
    let calls = reworded()
    script = PARALLEL([['propose_summary_wording', { parts: ['intro'] }], ['propose_summary_wording', { parts: ['intro'] }]], intro)
    const same = await c.post('/api/ask', { question: QUESTION })
    expect(same.json.proposal, same.text).toBeDefined()
    expect(reworded()).toBe(calls + 1)
    calls = reworded()
    script = PARALLEL([['propose_summary_wording', { parts: ['intro'] }], ['propose_summary_wording', { parts: ['intro', 'closing'] }]], intro)
    const narrowed = await (await as()).post('/api/ask', { question: QUESTION })
    expect(reworded(), 'two drafts of the intro').toBe(calls + 2)
    expect(narrowed.json.proposal.preview.rows[0].after).toMatch(/^This summary covers interventions started by the end of Q3 2026 (across|for|within|throughout) these units\.$/)
    expect(narrowed.json.answerType).not.toBe('clarify')
    expect(narrowed.json.proposal, narrowed.text).toBeDefined()
    expect(narrowed.json.proposal.preview.rows.map((x: { label: string }) => x.label)).toEqual(['Intro'])
  })

  it('while reviewers pause Loopy’s actions, no model call drafts wording for a card that cannot be made (I5)', async () => {
    const reviewer = await app.as(EMAIL.reviewer)
    expect((await reviewer.patch('/api/reviewer-modes', { pauseActions: true })).status).toBe(200)
    try {
      const calls = reworded()
      script = WORDING(['intro'], () => ({ intro: NEW_INTRO }))
      const r = await (await as()).post('/api/ask', { question: QUESTION })
      expect(r.json.proposal).toBeUndefined()
      expect(reworded()).toBe(calls)
    } finally {
      expect((await reviewer.patch('/api/reviewer-modes', { pauseActions: false })).status).toBe(200)
    }
  })

  it('a request for a quarter whose draft the asker has for these units links to that draft, never a second request; get_summaries lists it', async () => {
    const c = await as()
    const before = await app.db.leadershipSummary.count()
    const cards = await app.db.pendingAction.count()
    script = PARALLEL([['get_summaries', {}], ['propose_summary_request', { quarter_id: '2026Q3' }]], () => ({}))
    const r = await c.post('/api/ask', { question: 'Request the Q3 2026 leadership summary.' })
    expect(r.status, r.text).toBe(200)
    expect(r.json.proposal).toBeUndefined()
    expect(r.json.handoff).toEqual({ panel: 'summary', links: [{ text: WORDING_TEXT.openDraft('Q3 2026'), to: '/summary', state: { summary: draftId } }] })
    expect(r.json.explanation).toBe(WORDING_TEXT.draftExists('Q3 2026'))
    expect(await app.db.pendingAction.count()).toBe(cards)
    expect(await app.db.leadershipSummary.count()).toBe(before)
    const listed = llm.calls.at(-1)!.messages.find((m) => m.role === 'tool' && !!m.content?.includes('"summaries"'))!
    expect(JSON.parse(listed.content!).summaries).toContainEqual(expect.objectContaining({ quarter: 'Q3 2026', quarter_id: '2026Q3', status: 'Draft' }))
    expect(listed.content).not.toMatch(/teamsCovered|verdictCounts|intro/)
    // The same account as a manager reads no summaries, so the turn with the link is not shown.
    expect((await c.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
    try {
      expect(((await c.get(`/api/ask/history?conversationId=${r.json.conversationId}`)).json.turns as { id: number }[]).map((t) => t.id)).not.toContain(r.json.id)
    } finally {
      expect((await c.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    }
  })

  it('an answer from get_summaries is the asker’s own: never served to another HR business partner of the same units (agent-3)', async () => {
    // A second HR business partner of every site, with the same scope as the demo account, and no summaries of their own.
    const other = await addAccount(app.db, { name: 'Casey Second', email: 'casey.second@example.com', role: 'hrbp', unitIds: ['ashford', 'bellmont', 'carrow', 'dunmore'] })
    const question = 'Which leadership summaries do I have?'
    script = PARALLEL([['get_summaries', {}]], () => ({}))
    const mine = await (await as()).post('/api/ask', { question })
    expect(mine.status, mine.text).toBe(200)
    const calls = llm.calls.length
    const c = app.client()
    await c.login(other.email, other.password)
    const r = await c.post('/api/ask', { question })
    expect(r.status, r.text).toBe(200)
    expect(r.json.fromCache).toBe(false)
    expect(llm.calls.length).toBeGreaterThan(calls)
    const listed = llm.calls.at(-1)!.messages.find((m) => m.role === 'tool' && !!m.content?.includes('"summaries"'))!
    expect(JSON.parse(listed.content!).summaries).toEqual([])
  })
})
