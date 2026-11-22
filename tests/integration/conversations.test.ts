// Ask conversations (R-13): the asker's earlier conversations from the query log (FR-19), each stored turn checked again
// on every read against the active role's current scope (PRD Section 4, D35), with reviewer outcomes (FR-22, FR-23)
// and the reviewer modes in force (FR-24); the AI's follow-up context holds only what the role may see. Reading Ask is
// limited per session (UX-22).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { EMAIL, addAccount, startApp, type Client } from '../helpers/app'
import { FakeLlm, defaultScript, final, reply, toolCall, type Script } from '../helpers/fake-llm'

type Listed = { id: string; title: string; questions: number }
type Turn = { question: string; [k: string]: any }

// One app for the file; a test swaps in the model script it needs.
let script: Script = defaultScript
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
let jordan: Client
let reviewer: Client

beforeAll(async () => {
  app = await startApp({ llm })
  jordan = await app.as(EMAIL.hrbp)
  reviewer = await app.as(EMAIL.reviewer)
})
afterEach(() => {
  script = defaultScript
})
afterAll(async () => app?.close())

const C = 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?'
const F = 'Did the recognition routine on Credit Card Services work?'
const G = 'Did weekly one-on-ones on Deposit Account Services work?'
const K = 'How is Identity Theft Response doing since its weekly one-on-ones started?'
const SUMMARY = "Summarize last quarter's intervention results for the steering committee."

/** Answers the agent's turns with one final answer (no tools); reviews and rewrites as the default script does. */
const answering =
  (args: Partial<Record<string, unknown>>): Script =>
  (req, n) =>
    req.tools?.length ? reply([toolCall('final_answer', final(args))]) : defaultScript(req, n)

/** Asks with the 1-in-10 spot-check draw fixed (0.99 draws none), in a conversation when one is given. */
async function ask(client: Client, question: string, conversationId?: string) {
  const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
  try {
    const r = await client.post('/api/ask', conversationId ? { question, conversationId } : { question })
    expect(r.status, question).toBe(200)
    return r.json
  } finally {
    spy.mockRestore()
  }
}

async function list(client: Client): Promise<Listed[]> {
  const r = await client.get('/api/ask/conversations')
  expect(r.status).toBe(200)
  return r.json.conversations
}

async function history(client: Client, conversationId: string): Promise<{ conversationId: string; turns: Turn[]; hidden: number }> {
  const r = await client.get(`/api/ask/history?conversationId=${conversationId}`)
  expect(r.status).toBe(200)
  return r.json
}

const questions = (h: { turns: Turn[] }) => h.turns.map((t) => t.question)

async function flag(client: Client, queryId: number) {
  expect((await client.post(`/api/answers/${queryId}/flag`, { reason: 'Checking how a review shows here.' })).status).toBe(200)
  return app.db.reviewItem.findUniqueOrThrow({ where: { queryId } })
}

// Conversations asked as Jordan's HR business partner role in the first test, reopened in the next ones.
let c = ''
let k = ''
let s = ''

describe('R-13 Ask conversations', () => {
  it('lists the asker’s own conversations, newest first, each titled by its first question', async () => {
    c = (await ask(jordan, C)).conversationId
    k = (await ask(jordan, K)).conversationId
    script = answering({ answer_type: 'summary', explanation: 'Here is last quarter in brief.' })
    const summary = await ask(jordan, SUMMARY)
    expect(summary.summary).not.toBeNull()
    s = summary.conversationId
    script = defaultScript
    expect((await ask(jordan, F, c)).conversationId).toBe(c)
    // Listing and reopening show answers already counted: only answers from POST /api/ask are verdict views (R-11).
    const views = await app.db.auditLog.count({ where: { action: 'verdict_viewed' } })
    expect(views).toBeGreaterThan(0)

    expect(await list(jordan)).toEqual([
      { id: c, title: C, questions: 2 },
      { id: s, title: SUMMARY, questions: 1 },
      { id: k, title: K, questions: 1 },
    ])
    expect(questions(await history(jordan, c))).toEqual([C, F])
    expect(await app.db.auditLog.count({ where: { action: 'verdict_viewed' } })).toBe(views)

    // Another asker sees none of them, even a manager whose teams include Mortgage Servicing.
    const sam = await app.as(EMAIL.manager)
    expect((await list(sam)).map((x) => x.id)).not.toContain(c)
    expect(await history(sam, c)).toEqual({ conversationId: c, turns: [], hidden: 0 })
  })

  it('shows only what the active role may see after a role switch (D35), and gives the AI only that as context', async () => {
    // A general answer has no result card: only its words show that it describes Credit Card Services, the team the question named.
    script = answering({ answer_type: 'general', explanation: 'Credit Card Services logged a recognition routine this year.' })
    const general = (await ask(jordan, 'What has Credit Card Services logged so far?')).conversationId
    script = defaultScript
    expect((await jordan.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
    try {
      // As a manager of Mortgage Servicing and Deposit Account Services: every turn read from the data under the HR business partner's 48 teams is left out,
      // Mortgage Servicing's verdict too, since its words could cite any of them (S4); so are Credit Card Services's follow-up and general answer,
      // Identity Theft Response and the leadership summary.
      expect(await list(jordan)).toEqual([])
      const reopened = await history(jordan, c)
      expect(questions(reopened)).toEqual([])
      expect(reopened.hidden).toBe(2)
      expect(await history(jordan, k)).toMatchObject({ turns: [], hidden: 1 })
      expect(await history(jordan, s)).toMatchObject({ turns: [], hidden: 1 })
      expect(await history(jordan, general)).toMatchObject({ turns: [], hidden: 1 })

      const from = llm.calls.length
      expect((await ask(jordan, G, c)).conversationId).toBe(c)
      const sent = JSON.stringify(llm.calls.slice(from).map((r) => r.messages.filter((m) => m.role !== 'system')))
      expect(sent).toContain(G)
      expect(sent).not.toContain(C)
      expect(sent).not.toContain('Credit Card Services')
      expect((await list(jordan))[0]).toEqual({ id: c, title: G, questions: 1 })
    } finally {
      expect((await jordan.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    }
    expect(questions(await history(jordan, c))).toEqual([C, F, G])
  })

  it('checks the scope again on every read: a team removed from a manager hides the answers read while they had it (S4)', async () => {
    const added = await addAccount(app.db, { name: 'Casey Rowe', email: 'casey.rowe@example.com', role: 'manager', teamIds: ['C', 'G'] })
    const casey = app.client()
    await casey.login(added.email, added.password)
    const g = (await ask(casey, G)).conversationId
    script = answering({ answer_type: 'decline', explanation: 'Digital Wallet Support is outside your teams.', decline_reason: 'That team is outside your scope.', alternative: 'Ask about one of your own teams.' })
    const declined = await ask(casey, 'How did the flexible hours pilot on Digital Wallet Support go?')
    expect(declined.checkStatus).toBe('passed')
    const qq = declined.conversationId
    expect((await list(casey)).map((x) => x.id)).toEqual([qq, g])

    await app.db.managerTeam.delete({ where: { userId_teamId: { userId: added.id, teamId: 'G' } } })
    // The decline named a team, so it was read under Mortgage Servicing and Deposit Account Services too, and goes with Deposit Account Services; a decline read from no
    // data keeps the teams the asker named as their own words (D129, tests/unit/ask-history.test.ts).
    expect(await list(casey)).toEqual([])
    expect(await history(casey, g)).toMatchObject({ turns: [], hidden: 1 })
    expect(await history(casey, qq)).toMatchObject({ turns: [], hidden: 1 })
  })

  it('reopens a reviewer’s correction and retraction as they are now, with the asker’s flag, and links the notice to the conversation (FR-22, FR-23)', async () => {
    const q = 'Did workload rebalancing on Card Fraud Detection work?'
    const a = await ask(jordan, q)
    const item = await flag(jordan, a.id)
    const fixed = "Card Fraud Detection's Q03 and voluntary turnover moved in an unfavorable direction compared with similar teams. Confidence is Moderate. This is learning about the intervention, not about the manager."
    expect((await reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: fixed })).status).toBe(200)
    const notices = (await jordan.get('/api/notifications')).json.notifications.filter((n: { kind: string }) => n.kind === 'review')
    expect(notices[0].link).toBe(`/ask?c=${a.conversationId}&turn=${a.id}`)
    expect((await history(jordan, a.conversationId)).turns[0]).toMatchObject({ explanation: fixed, explanationSource: 'reviewer', flagged: true, rating: null })

    // The same question again is served from storage, corrected, and its own conversation reopens corrected.
    const again = await ask(jordan, q)
    expect(again).toMatchObject({ fromCache: true, explanation: fixed, explanationSource: 'reviewer' })
    expect((await history(jordan, again.conversationId)).turns[0]).toMatchObject({ explanation: fixed, explanationSource: 'reviewer', flagged: false })
    // A copy stored without the correction (as before copies kept it) still reopens corrected, from the original
    // answer; the asker's rating comes back too.
    await app.db.agentQuery.update({ where: { id: again.id }, data: { correctedExplanation: null } })
    expect((await jordan.post(`/api/answers/${again.id}/rate`, { helpful: true })).status).toBe(200)
    expect((await history(jordan, again.conversationId)).turns[0]).toMatchObject({ explanation: fixed, explanationSource: 'reviewer', rating: 'helpful', flagged: false })

    const R = 'Did workload rebalancing on Account Opening reduce turnover?'
    const r = await ask(jordan, R)
    expect(r.explanation).toMatch(/Account Opening/)
    const retract = await flag(jordan, r.id)
    expect((await reviewer.post(`/api/review/${retract.id}`, { action: 'retract' })).status).toBe(200)
    // A retracted turn reopens with its question and none of its answer (UX-01): Ask shows the retraction notice there.
    const withdrawn = (await history(jordan, r.conversationId)).turns[0]
    expect(withdrawn).toMatchObject({ id: r.id, question: R, answerType: r.answerType, retracted: true, restatement: '', explanation: null, verdicts: [], trend: null, playbook: null, summary: null, library: [], notes: [], flagged: true })
    expect(JSON.stringify(withdrawn)).not.toContain(r.explanation)
    expect((await list(jordan)).find((x) => x.id === r.conversationId)).toMatchObject({ questions: 1 })

    // A follow-up in the same conversation gives the AI nothing of the retracted turn, not even its question.
    const from = llm.calls.length
    await ask(jordan, 'And how complete was it?', r.conversationId)
    const sent = llm.calls
      .slice(from)
      .flatMap((c) => c.messages.filter((m) => m.role !== 'system').map((m) => m.content ?? ''))
      .join('\n')
    expect(sent).toContain('And how complete was it?')
    expect(sent).not.toContain(R)
    expect(sent).not.toContain(r.explanation)
  })

  it('never carries a retracted answer’s correction to a fresh answer to the same question, on screen or for the AI (UX-01)', async () => {
    const q = 'Did workload rebalancing on Online Banking Support work?'
    const a = await ask(jordan, q)
    const item = await flag(jordan, a.id)
    const fixed = 'This result is learning about the intervention, not about the manager, and the team decides what to do next.'
    expect((await reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: fixed })).status).toBe(200)
    // Flagged again, then retracted: the corrected answer is withdrawn as a whole.
    await flag(jordan, a.id)
    expect((await reviewer.post(`/api/review/${item.id}`, { action: 'retract' })).status).toBe(200)

    // The same question again: storage holds only the withdrawn answer, so the AI answers afresh (FR-19).
    const again = await ask(jordan, q)
    expect(again).toMatchObject({ fromCache: false, explanationSource: 'ai' })
    expect(again.explanation).not.toBe(fixed)
    const turn = (await history(jordan, again.conversationId)).turns[0]
    expect(turn).toMatchObject({ id: again.id, retracted: false, explanation: again.explanation, explanationSource: 'ai' })
    expect(JSON.stringify(await history(jordan, again.conversationId))).not.toContain(fixed)

    // Its follow-up gives the AI the fresh answer, never the withdrawn correction.
    const from = llm.calls.length
    await ask(jordan, 'And how complete was it?', again.conversationId)
    const sent = JSON.stringify(llm.calls.slice(from).map((r) => r.messages.filter((m) => m.role !== 'system')))
    expect(sent).toContain(q)
    expect(sent).not.toContain(fixed)
  })

  it('follows the reviewer modes in force now: a reopened verdict shows no label while verdicts are paused (FR-24)', async () => {
    const a = await ask(jordan, C)
    expect(a.verdicts[0].assessment.label).toBe('Meaningful improvement')
    expect((await reviewer.patch('/api/reviewer-modes', { pauseVerdicts: true })).status).toBe(200)
    try {
      const turn = (await history(jordan, a.conversationId)).turns[0]
      expect(turn.verdicts[0].assessment).toMatchObject({ paused: true, tier: 1, stateLabel: 'Verdicts paused by reviewers' })
      expect(turn.verdicts[0].assessment.label).toBeUndefined()
      expect(turn).toMatchObject({ explanation: null, explanationSource: 'rule-based' })
      expect(JSON.stringify(turn)).not.toMatch(/Meaningful improvement|Expand to similar teams/)

      // The AI's follow-up context reads the same: the explanation written before the pause is left out.
      const from = llm.calls.length
      await ask(jordan, 'And how complete was it?', a.conversationId)
      const sent = JSON.stringify(llm.calls.slice(from).map((r) => r.messages.filter((m) => m.role !== 'system')))
      expect(sent).toContain(C)
      expect(sent).not.toMatch(/Meaningful improvement|Expand to similar teams/)
    } finally {
      expect((await reviewer.patch('/api/reviewer-modes', { pauseVerdicts: false })).status).toBe(200)
    }
    expect((await history(jordan, a.conversationId)).turns[0].verdicts[0].assessment).toMatchObject({ label: 'Meaningful improvement', tier: 3 })
  })
})

describe('UX-22 reading Ask', () => {
  it('takes at most 120 reads a minute from one session, across suggestions, the list and a conversation; other sessions still read', async () => {
    const flood = await app.as(EMAIL.hrbp)
    const reads = ['/api/ask/suggestions', '/api/ask/conversations', `/api/ask/history?conversationId=${c}`]
    const statuses: number[] = []
    for (let i = 0; i < 120; i++) statuses.push((await flood.get(reads[i % 3])).status)
    expect(statuses).toEqual(Array(120).fill(200))
    const over = await flood.get(`/api/ask/history?conversationId=${c}`)
    expect(over.status).toBe(429)
    expect(over.json).toEqual({ error: 'Too many requests in a minute. Wait a moment and try again.', code: 'RATE_LIMITED' })
    expect((await flood.get('/api/ask/suggestions')).status).toBe(429)
    // Every demo viewer shares the one account (D35), so the limit is each session's, never the account's.
    expect((await jordan.get(`/api/ask/history?conversationId=${c}`)).status).toBe(200)
    expect((await (await app.as(EMAIL.hrbp)).get('/api/ask/conversations')).status).toBe(200)
  })
})
