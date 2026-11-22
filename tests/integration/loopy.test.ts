// Loopy's conversations, with scripted models (the live model: tests/live/loopy.test.ts). An asker deletes a conversation
// of their own (D171), at most 120 a minute from one session: it leaves their list, their history, their notices, Loopy's
// context and the stored answers Ask serves again (FR-19), while reviewers keep its turns (FR-23), whose outcome reaches
// that answer and its copies only and tells the asker at a copy they still have; a question asked in it, or answered
// while it was being deleted, never brings it back. Each conversation stands alone (D172): a new one gives the model
// nothing from another. A greeting is answered without the tools (D173).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { LlmRequest } from '../../server/agent/llm'
import type { Db } from '../../server/db'
import { EMAIL, startApp, type Client, type Res } from '../helpers/app'
import { FakeLlm, defaultScript, final, reply, toolCall, type Script } from '../helpers/fake-llm'

type Listed = { id: string; title: string; questions: number }
type Turn = { id: number; question: string; [k: string]: any }
type Notice = { id: number; kind: string; text: string; link: string | null }

// One app for the file; a test swaps in the model script it needs.
let script: Script = defaultScript
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
let jordan: Client
let sam: Client
let priya: Client
let dana: Client
let reviewer: Client
const userId = {} as Record<'jordan' | 'sam', number>

/** Armed only inside the review race test: the next notice sent waits here until the test lets it go. */
let noticeHold: { reached: () => void; release: Promise<void> } | null = null

beforeAll(async () => {
  app = await startApp({
    llm,
    wrapDb: (db) =>
      db.$extends({
        query: {
          notification: {
            async createMany({ args, query }) {
              const hold = noticeHold
              noticeHold = null
              if (hold) {
                hold.reached()
                await hold.release
              }
              return query(args)
            },
          },
        },
      }) as unknown as Db,
  })
  // The account that holds every role (D35), as the HR business partner of all four sites, and one-role accounts.
  jordan = await app.as(EMAIL.hrbp)
  sam = await app.as(EMAIL.manager)
  priya = await app.as(EMAIL.hrbp2)
  dana = await app.as(EMAIL.managerD)
  reviewer = await app.as(EMAIL.reviewer)
  userId.jordan = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id
  userId.sam = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.manager } })).id
})
afterEach(() => {
  script = defaultScript
  noticeHold = null
})
afterAll(async () => app?.close())

// ---------------------------------------------------------------- helpers

/** Asks with the 1-in-10 spot-check draw fixed (0.99 draws none), in a conversation when one is given; returns the answer and the model requests it made. */
async function ask(client: Client, question: string, conversationId?: string) {
  const from = llm.calls.length
  const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
  try {
    const r = await client.post('/api/ask', conversationId ? { question, conversationId } : { question })
    expect(r.status, question).toBe(200)
    return { answer: r.json, calls: llm.calls.slice(from) }
  } finally {
    spy.mockRestore()
  }
}

const remove = (client: Client, conversationId: string) => client.delete(`/api/ask/conversations/${conversationId}`)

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

async function flag(client: Client, queryId: number) {
  expect((await client.post(`/api/answers/${queryId}/flag`, { reason: 'Checking where a deleted answer goes.' })).status).toBe(200)
  return app.db.reviewItem.findUniqueOrThrow({ where: { queryId } })
}

/** The review outcomes the bell lists for a conversation. */
async function outcomes(client: Client, conversationId: string): Promise<Notice[]> {
  const r = await client.get('/api/notifications')
  expect(r.status).toBe(200)
  return r.json.notifications.filter((n: Notice) => n.kind === 'review' && n.link?.startsWith(`/ask?c=${conversationId}`))
}

/** The review outcomes a database holds for a conversation, listed or not. */
const storedOutcomes = (user: number, conversationId: string) => app.db.notification.count({ where: { userId: user, kind: 'review', link: { startsWith: `/ask?c=${conversationId}` } } })

const isAgentTurn = (r: LlmRequest) => !!r.tools?.length
/** Everything the agent's model requests held besides the system prompt. */
const sentToModel = (calls: LlmRequest[]) => JSON.stringify(calls.filter(isAgentTurn).map((r) => r.messages.filter((m) => m.role !== 'system')))
/**
 * What the agent's model was given to answer `question` with: its first request's messages up to the question. The agent
 * adds each round's tool calls and results to the same list afterwards.
 */
function contextOf(calls: LlmRequest[], question: string) {
  const messages = calls.filter(isAgentTurn)[0]?.messages ?? []
  return messages.slice(0, messages.findIndex((m) => m.role === 'user' && m.content === question) + 1)
}

/** A model whose next agent turn waits until the test lets it go, so a request is held after it has read its conversation. */
function heldModel() {
  let reached!: () => void
  let release!: () => void
  const atModel = new Promise<void>((r) => (reached = r))
  const gate = new Promise<void>((r) => (release = r))
  let held = false
  script = async (req, n) => {
    if (isAgentTurn(req) && !held) {
      held = true
      reached()
      await gate
    }
    return defaultScript(req, n)
  }
  return { atModel, release }
}

/**
 * The default script with a sentence added to each final explanation: the same question answered afresh in other words,
 * as a live model may, so the new answer is no copy of an earlier one (FR-19).
 */
function reworded(sentence: string): Script {
  return async (req, n) => {
    const res = await defaultScript(req, n)
    return {
      ...res,
      toolCalls: res.toolCalls.map((tc) => {
        if (tc.function.name !== 'final_answer') return tc
        const args = JSON.parse(tc.function.arguments)
        return { ...tc, function: { ...tc.function, arguments: JSON.stringify({ ...args, explanation: `${sentence} ${args.explanation}` }) } }
      }),
    }
  }
}

async function until(check: () => Promise<boolean>, what: string) {
  for (let i = 0; i < 400; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error(`Timed out waiting until ${what}.`)
}

// ---------------------------------------------------------------- D171

describe('D171 deleting a conversation', () => {
  it('deletes the asker’s own conversation from their list and history, keeps its turns in the query log, audits it, and finds nothing the second time', async () => {
    const q = 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?'
    const first = (await ask(jordan, q)).answer
    const x = first.conversationId
    const follow = (await ask(jordan, 'And how complete was it?', x)).answer
    expect(follow.conversationId).toBe(x)
    expect((await list(jordan)).find((c) => c.id === x)).toEqual({ id: x, title: q, questions: 2 })

    const r = await remove(jordan, x)
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ conversationId: x, deleted: 2 })
    expect((await list(jordan)).map((c) => c.id)).not.toContain(x)
    expect(await history(jordan, x)).toEqual({ conversationId: x, turns: [], hidden: 0 })
    // The query log keeps both turns for reviewers, marked by one deletion (FR-23).
    const rows = await app.db.agentQuery.findMany({ where: { conversationId: x }, orderBy: { id: 'asc' } })
    expect(rows.map((row) => row.id)).toEqual([first.id, follow.id])
    expect(rows[0].deletedAt).toBeInstanceOf(Date)
    expect(rows[1].deletedAt).toEqual(rows[0].deletedAt)
    const audit = await app.db.auditLog.findMany({ where: { action: 'delete conversation' } })
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ userId: userId.jordan, target: x, detail: JSON.stringify({ turns: 2 }) })

    // Its answers can no longer be rated or flagged (FR-22).
    for (const id of [first.id, follow.id]) {
      expect(await jordan.post(`/api/answers/${id}/rate`, { helpful: true })).toMatchObject({ status: 404, json: { error: 'No answer with that id.' } })
      expect(await jordan.post(`/api/answers/${id}/flag`, { reason: 'Looking at it again.' })).toMatchObject({ status: 404, json: { error: 'No answer with that id.' } })
    }
    expect(await app.db.answerFeedback.count({ where: { queryId: { in: [first.id, follow.id] } } })).toBe(0)

    // Deleted already, or never there: nothing to delete, and nothing more audited.
    expect(await remove(jordan, x)).toMatchObject({ status: 404, json: { error: 'No conversation with that id.' } })
    expect(await remove(jordan, '00000000-0000-4000-8000-000000000000')).toMatchObject({ status: 404, json: { error: 'No conversation with that id.' } })
    for (const bad of ['not-a-conversation', x.toUpperCase(), `${x}0`, x.slice(1), "x' OR '1'='1"]) {
      expect(await remove(jordan, encodeURIComponent(bad)), bad).toMatchObject({ status: 400, json: { error: 'That is not a conversation id.' } })
    }
    expect(await app.db.auditLog.count({ where: { action: 'delete conversation' } })).toBe(1)
  })

  it('finds no conversation of another account’s, which stays listed for its asker, and is closed to roles without Ask', async () => {
    const own = (await ask(sam, 'Did weekly one-on-ones on Deposit Account Services work?')).answer.conversationId
    expect(await remove(jordan, own)).toMatchObject({ status: 404, json: { error: 'No conversation with that id.' } })
    expect(await remove(priya, own)).toMatchObject({ status: 404, json: { error: 'No conversation with that id.' } })
    for (const role of ['leader', 'reviewer', 'admin'] as const) {
      expect((await (await app.as(EMAIL[role])).delete(`/api/ask/conversations/${own}`)).status, role).toBe(403)
    }
    // The account that holds every role, switched to a role without Ask (D35), and a visitor who is not signed in.
    const switched = await app.as(EMAIL.hrbp)
    expect((await switched.post('/api/auth/role', { role: 'reviewer' })).status).toBe(200)
    expect((await remove(switched, own)).status).toBe(403)
    expect((await remove(app.client(), own)).status).toBe(401)

    expect((await list(sam)).map((c) => c.id)).toContain(own)
    expect((await history(sam, own)).turns.map((t) => t.question)).toEqual(['Did weekly one-on-ones on Deposit Account Services work?'])
    expect(await app.db.agentQuery.count({ where: { conversationId: own, deletedAt: { not: null } } })).toBe(0)
  })

  it('leaves the turn with reviewers, whose outcome then sends the asker no notice (FR-23)', async () => {
    const a = (await ask(sam, 'Did the weekly team huddle on Deposit Account Services help?')).answer
    const item = await flag(sam, a.id)
    expect((await remove(sam, a.conversationId)).json).toEqual({ conversationId: a.conversationId, deleted: 1 })
    const queued = (await reviewer.get('/api/review')).json.items.find((i: { id: number }) => i.id === item.id)
    expect(queued).toMatchObject({ reason: 'Flagged', status: 'Open', query: { id: a.id, question: 'Did the weekly team huddle on Deposit Account Services help?', explanation: a.explanation, flagReason: 'Checking where a deleted answer goes.', retracted: false } })

    expect((await reviewer.post(`/api/review/${item.id}`, { action: 'confirm', note: 'Matches the rule-based result.' })).status).toBe(200)
    expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ status: 'Confirmed', reviewNote: 'Matches the rule-based result.' })
    expect(await storedOutcomes(userId.sam, a.conversationId)).toBe(0)
    expect(await outcomes(sam, a.conversationId)).toEqual([])
    expect(await app.db.auditLog.count({ where: { action: 'review confirm', target: String(a.id) } })).toBe(1)
  })

  it('takes the asker’s review notices away with the conversation, in a one-role account and in the account that holds every role (FR-22, R-16)', async () => {
    for (const [who, client, q] of [
      ['sam', sam, 'Did weekly one-on-ones on Mortgage Servicing help?'],
      ['jordan', jordan, 'Did workload rebalancing on Card Fraud Detection work?'],
    ] as const) {
      const a = (await ask(client, q)).answer
      const item = await flag(client, a.id)
      expect((await reviewer.post(`/api/review/${item.id}`, { action: 'confirm' })).status).toBe(200)
      expect((await outcomes(client, a.conversationId)).map((n) => n.link)).toEqual([`/ask?c=${a.conversationId}&turn=${a.id}`])
      // An outcome from before notices named their turn opens the conversation alone, and goes with it too.
      await app.db.notification.create({ data: { userId: userId[who], kind: 'review', text: `A reviewer confirmed it: "${q}"`, link: `/ask?c=${a.conversationId}` } })
      expect(await outcomes(client, a.conversationId)).toHaveLength(2)
      // A notice about another conversation stays, even one whose id starts the same way.
      const other = `${a.conversationId.slice(0, 35)}${a.conversationId.endsWith('0') ? '1' : '0'}`
      await app.db.notification.create({ data: { userId: userId[who], kind: 'review', text: 'A reviewer confirmed it: "Another question"', link: `/ask?c=${other}&turn=1` } })

      expect((await remove(client, a.conversationId)).status).toBe(200)
      expect(await outcomes(client, a.conversationId)).toEqual([])
      expect(await storedOutcomes(userId[who], a.conversationId)).toBe(0)
      expect(await storedOutcomes(userId[who], other)).toBe(1)
    }
  })

  it('answers a question sent with a deleted conversation’s id in a new conversation, giving the model none of the deleted turns', async () => {
    const q = 'Did the recognition routine on Credit Card Services work?'
    const first = (await ask(jordan, q)).answer
    const x = first.conversationId
    expect((await remove(jordan, x)).status).toBe(200)

    const follow = 'How complete was that one, then?'
    const again = await ask(jordan, follow, x)
    expect(again.answer.conversationId).toMatch(/^[a-f0-9-]{36}$/)
    expect(again.answer.conversationId).not.toBe(x)
    expect(again.answer.fromCache).toBe(false)
    expect(contextOf(again.calls, follow).map((m) => m.role)).toEqual(['system', 'user', 'user'])
    const sent = sentToModel(again.calls)
    expect(sent).not.toContain(q)
    expect(sent).not.toContain(first.explanation)

    // The new conversation holds that question alone, and the deleted one stays deleted: the id is never used again.
    expect((await history(jordan, again.answer.conversationId)).turns.map((t) => t.question)).toEqual([follow])
    expect((await list(jordan)).find((c) => c.id === again.answer.conversationId)).toEqual({ id: again.answer.conversationId, title: follow, questions: 1 })
    expect(await history(jordan, x)).toEqual({ conversationId: x, turns: [], hidden: 0 })
    expect(await app.db.agentQuery.count({ where: { conversationId: x } })).toBe(1)
  })

  it('keeps a conversation deleted while one of its questions was being answered: the answer’s turn joins the deletion', async () => {
    const first = (await ask(priya, 'How do check-ins work here?')).answer
    const x = first.conversationId
    // Deleted from another tab, or by another viewer of the shared demo account (D35), while the model answers.
    const model = heldModel()
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
    let late: Res
    try {
      const pending = priya.post('/api/ask', { question: 'And who records them?', conversationId: x })
      await model.atModel
      expect((await remove(priya, x)).json).toEqual({ conversationId: x, deleted: 1 })
      model.release()
      late = await pending
    } finally {
      spy.mockRestore()
    }
    expect(late.status).toBe(200)
    expect(late.json.conversationId).toBe(x)

    const rows = await app.db.agentQuery.findMany({ where: { conversationId: x }, orderBy: { id: 'asc' } })
    expect(rows.map((row) => row.id)).toEqual([first.id, late.json.id])
    expect(rows[1].deletedAt).toEqual(rows[0].deletedAt)
    expect((await list(priya)).map((c) => c.id)).not.toContain(x)
    expect(await history(priya, x)).toEqual({ conversationId: x, turns: [], hidden: 0 })
    expect((await priya.post(`/api/answers/${late.json.id}/rate`, { helpful: true })).status).toBe(404)
    expect((await ask(priya, 'And how often are they due?', x)).answer.conversationId).not.toBe(x)
    expect((await remove(priya, x)).status).toBe(404)
  })

  it('deletes a turn stored while the delete’s first pass waited, which that pass could not see', async () => {
    const first = (await ask(dana, 'What does a check-in ask?')).answer
    const x = first.conversationId
    const model = heldModel()
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
    // Another session holds the first turn's row, so the delete's first pass waits on it with the turns it saw at its start.
    let locked!: () => void
    let unlock!: () => void
    const isLocked = new Promise<void>((r) => (locked = r))
    const unlocked = new Promise<void>((r) => (unlock = r))
    const waiting = async () => (await app.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE 'UPDATE%AgentQuery%'`)[0].n === 1
    let holder: Promise<unknown> | undefined
    let deleting: Promise<Res> | undefined
    let late: Res
    try {
      const pending = dana.post('/api/ask', { question: 'Who answers it?', conversationId: x })
      await model.atModel
      holder = app.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "AgentQuery" WHERE id = ${first.id} FOR UPDATE`
        locked()
        await unlocked
      })
      await isLocked
      deleting = remove(dana, x)
      await until(waiting, 'the delete waits on the held turn')
      // The answer stores its turn while the delete waits, and finds no deletion yet.
      model.release()
      late = await pending
      expect(late.status).toBe(200)
      expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: late.json.id } })).deletedAt).toBeNull()
    } finally {
      unlock()
      await holder
      spy.mockRestore()
    }
    expect((await deleting)!.json).toEqual({ conversationId: x, deleted: 2 })
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: late.json.id } })).deletedAt).toBeInstanceOf(Date)
    expect((await list(dana)).map((c) => c.id)).not.toContain(x)
    expect(await history(dana, x)).toEqual({ conversationId: x, turns: [], hidden: 0 })
  })

  it('takes away a review outcome sent while the conversation was being deleted', async () => {
    const a = (await ask(sam, 'Did weekly one-on-ones on Deposit Account Services help turnover?')).answer
    const item = await flag(sam, a.id)
    // The reviewer's outcome has read the turn, still there, and waits as it sends the notice; the asker deletes meanwhile.
    let reached!: () => void
    let release!: () => void
    const atNotice = new Promise<void>((r) => (reached = r))
    noticeHold = { reached, release: new Promise<void>((r) => (release = r)) }
    const reviewing = reviewer.post(`/api/review/${item.id}`, { action: 'confirm' })
    await atNotice
    expect((await remove(sam, a.conversationId)).json).toEqual({ conversationId: a.conversationId, deleted: 1 })
    release()
    expect((await reviewing).status).toBe(200)
    expect(await storedOutcomes(userId.sam, a.conversationId)).toBe(0)
    expect(await outcomes(sam, a.conversationId)).toEqual([])
  })

  it('takes at most 120 deletions a minute from one session, from a budget of its own; other sessions still delete (UX-22)', async () => {
    const flood = await app.as(EMAIL.hrbp)
    const unknown = '00000000-0000-4000-8000-000000000000'
    const statuses: number[] = []
    for (let i = 0; i < 120; i++) statuses.push((await remove(flood, unknown)).status)
    expect(statuses).toEqual(Array(120).fill(404))
    const over = await remove(flood, unknown)
    expect(over.status).toBe(429)
    expect(over.json).toEqual({ error: 'Too many requests in a minute. Wait a moment and try again.', code: 'RATE_LIMITED' })
    // Ask's reads keep their own budget, and every demo viewer shares the one account (D35), so the limit is each
    // session's, never the account's.
    expect((await flood.get('/api/ask/conversations')).status).toBe(200)
    expect((await remove(await app.as(EMAIL.hrbp), unknown)).status).toBe(404)
  })
})

describe('D171 a review of a deleted answer', () => {
  const CORRECTION = 'This result is learning about the intervention, not about the manager, and the team decides what to do next.'
  /** What the AI adds when the question is asked again, so the fresh answer has words of its own. */
  const AFRESH = 'Talk it over with the team before the next check-in.'

  /** Asks again once the first answer's conversation is deleted: no stored answer is served (FR-19), and the AI words it anew. */
  async function askAfresh(client: Client, question: string, first: Turn) {
    script = reworded(AFRESH)
    try {
      const fresh = (await ask(client, question)).answer
      expect(fresh).toMatchObject({ fromCache: false, explanation: `${AFRESH} ${first.explanation}`, explanationSource: 'ai', checkStatus: 'passed' })
      const [was, now] = await Promise.all([first.id, fresh.id].map((id) => app.db.agentQuery.findUniqueOrThrow({ where: { id } })))
      expect(now.cacheKey).toBe(was.cacheKey)
      return fresh
    } finally {
      script = defaultScript
    }
  }

  for (const [action, outcome, q] of [
    ['retract', 'retraction', 'Did the weekly team huddle on Deposit Account Services make a difference?'],
    ['correct', 'correction', 'Did weekly one-on-ones on Mortgage Servicing make a difference?'],
  ] as const) {
    it(`gives a ${outcome} to the reviewed answer alone, never to a fresh answer to the same question asked after its conversation was deleted (FR-19, FR-23)`, async () => {
      const a = (await ask(sam, q)).answer
      const item = await flag(sam, a.id)
      expect((await remove(sam, a.conversationId)).status).toBe(200)
      const fresh = await askAfresh(sam, q, a)

      expect((await reviewer.post(`/api/review/${item.id}`, action === 'correct' ? { action, explanation: CORRECTION } : { action })).status).toBe(200)
      // The reviewed answer takes the outcome, in the query log reviewers keep (FR-23); the fresh one, which no reviewer
      // read, stays as the AI wrote it.
      expect(await app.db.agentQuery.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject(action === 'correct' ? { correctedExplanation: CORRECTION, retracted: false } : { correctedExplanation: null, retracted: true })
      expect(await app.db.agentQuery.findUniqueOrThrow({ where: { id: fresh.id } })).toMatchObject({ correctedExplanation: null, retracted: false })
      expect((await history(sam, fresh.conversationId)).turns).toEqual([expect.objectContaining({ id: fresh.id, retracted: false, explanation: fresh.explanation, explanationSource: 'ai' })])
      // Nor does a notice lead the asker there: they hold no copy of the reviewed answer.
      expect(await storedOutcomes(userId.sam, a.conversationId)).toBe(0)
      expect(await storedOutcomes(userId.sam, fresh.conversationId)).toBe(0)
    })
  }

  it('never gives a deleted answer’s correction to a fresh answer to the same question, on screen or to Loopy (D172)', async () => {
    const q = 'Did workload rebalancing on Card Fraud Detection make a difference?'
    const a = (await ask(dana, q)).answer
    const item = await flag(dana, a.id)
    expect((await reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: CORRECTION })).status).toBe(200)
    expect((await remove(dana, a.conversationId)).status).toBe(200)
    const fresh = await askAfresh(dana, q, a)

    const reopened = await history(dana, fresh.conversationId)
    expect(reopened.turns).toEqual([expect.objectContaining({ id: fresh.id, explanation: fresh.explanation, explanationSource: 'ai' })])
    expect(JSON.stringify(reopened)).not.toContain(CORRECTION)
    // Its follow-up gives Loopy the fresh answer as the AI wrote it.
    const follow = await ask(dana, 'And how complete was it?', fresh.conversationId)
    const context = contextOf(follow.calls, 'And how complete was it?')
    expect(context.map((m) => m.role)).toEqual(['system', 'user', 'user', 'assistant', 'user'])
    expect(context[3].content).toContain(fresh.explanation)
    expect(sentToModel(follow.calls)).not.toContain(CORRECTION)
  })

  it('tells the asker of an outcome on a deleted answer at the copy of it they still have, which took the outcome too (FR-22)', async () => {
    const q = 'Did coaching on Home Equity Lending make a difference?'
    const original = (await ask(jordan, q)).answer
    const copy = (await ask(jordan, q)).answer
    expect(copy).toMatchObject({ fromCache: true, explanation: original.explanation })
    const [x, y] = [original.conversationId, copy.conversationId]
    expect(y).not.toBe(x)
    const item = await flag(jordan, original.id)
    expect((await remove(jordan, x)).status).toBe(200)
    const before = await app.db.notification.findMany({ where: { userId: userId.jordan, kind: 'review' }, select: { id: true } })

    expect((await reviewer.post(`/api/review/${item.id}`, { action: 'retract' })).status).toBe(200)
    expect((await history(jordan, y)).turns).toEqual([expect.objectContaining({ id: copy.id, retracted: true, explanation: null })])
    // One notice, naming the copy's turn, which the bell lists for the account that holds every role (R-16).
    const sent = await app.db.notification.findMany({ where: { userId: userId.jordan, kind: 'review', id: { notIn: before.map((n) => n.id) } } })
    expect(sent).toEqual([expect.objectContaining({ text: `A reviewer retracted it: "${q}"`, link: `/ask?c=${y}&turn=${copy.id}` })])
    expect((await outcomes(jordan, y)).map((n) => n.link)).toEqual([`/ask?c=${y}&turn=${copy.id}`])
    expect(await outcomes(jordan, x)).toEqual([])
  })

  it('takes away an outcome sent to the copy while the copy’s conversation was being deleted', async () => {
    const q = 'Did weekly one-on-ones on Deposit Account Services make a difference to turnover?'
    const original = (await ask(sam, q)).answer
    const copy = (await ask(sam, q)).answer
    expect(copy.fromCache).toBe(true)
    const item = await flag(sam, original.id)
    expect((await remove(sam, original.conversationId)).status).toBe(200)
    // The outcome has found the copy, still there, and waits as it sends the notice; the asker deletes the copy's
    // conversation meanwhile.
    let reached!: () => void
    let release!: () => void
    const atNotice = new Promise<void>((r) => (reached = r))
    noticeHold = { reached, release: new Promise<void>((r) => (release = r)) }
    const reviewing = reviewer.post(`/api/review/${item.id}`, { action: 'confirm' })
    await atNotice
    expect((await remove(sam, copy.conversationId)).json).toEqual({ conversationId: copy.conversationId, deleted: 1 })
    release()
    expect((await reviewing).status).toBe(200)
    expect(await storedOutcomes(userId.sam, copy.conversationId)).toBe(0)
    expect(await outcomes(sam, copy.conversationId)).toEqual([])
  })
})

// ---------------------------------------------------------------- D172 and FR-19

describe('D172 each conversation stands alone', () => {
  it('gives a new conversation nothing from an earlier one, and a follow-up its own conversation’s earlier turn', async () => {
    const qa = 'Did the work-schedule redesign on Overdraft Services lower absenteeism?'
    const a = (await ask(jordan, qa)).answer
    const fresh = await ask(jordan, 'What else should I know about it?')
    expect(fresh.answer.conversationId).not.toBe(a.conversationId)
    expect(contextOf(fresh.calls, 'What else should I know about it?').map((m) => m.role)).toEqual(['system', 'user', 'user'])
    const everything = JSON.stringify(fresh.calls.map((r) => r.messages))
    expect(everything).not.toContain(qa)
    expect(everything).not.toContain(a.explanation)

    const follow = await ask(jordan, 'What else should I know about that one?', a.conversationId)
    expect(follow.answer.conversationId).toBe(a.conversationId)
    const inA = contextOf(follow.calls, 'What else should I know about that one?')
    expect(inA.map((m) => m.role)).toEqual(['system', 'user', 'user', 'assistant', 'user'])
    expect(inA[2].content).toBe(qa)
    expect(inA[3].content).toContain(a.explanation)
    expect(sentToModel(follow.calls)).not.toContain('What else should I know about it?')
  })

  it('serves the same question in a new conversation from storage while the first exists, and answers it afresh once that one is deleted (FR-19)', async () => {
    const q = 'Did coaching help Consumer Lending?'
    const a = await ask(jordan, q)
    expect(a.answer.fromCache).toBe(false)
    expect(a.calls.length).toBeGreaterThan(0)
    const copy = await ask(jordan, q)
    expect(copy.calls).toHaveLength(0)
    expect(copy.answer).toMatchObject({ fromCache: true, explanation: a.answer.explanation, verdicts: a.answer.verdicts })
    expect(copy.answer.conversationId).not.toBe(a.answer.conversationId)

    expect((await remove(jordan, a.answer.conversationId)).status).toBe(200)
    const fresh = await ask(jordan, q)
    expect(fresh.calls.filter(isAgentTurn).length).toBeGreaterThan(0)
    expect(fresh.answer).toMatchObject({ fromCache: false, verdicts: a.answer.verdicts })
    // The copy's conversation keeps its turn, and the fresh answer is the one served from now on.
    expect((await history(jordan, copy.answer.conversationId)).turns.map((t) => [t.question, t.fromCache])).toEqual([[q, true]])
    const third = await ask(jordan, q)
    expect(third.calls).toHaveLength(0)
    expect(third.answer).toMatchObject({ fromCache: true, explanation: fresh.answer.explanation })
  })
})

// ---------------------------------------------------------------- D173

describe('D173 Loopy decides first whether a question needs the data', () => {
  it('answers a greeting with one model call and no tools: a general answer with an empty restatement', async () => {
    const hello = 'Hello! I’m Loopy. I can tell you whether a meaningful change followed an intervention on your teams, how complete it was, and what has worked for similar teams.'
    script = (req, n) => (isAgentTurn(req) ? reply([toolCall('final_answer', final({ answer_type: 'general', restatement: '', explanation: hello }))]) : defaultScript(req, n))
    const { answer, calls } = await ask(jordan, 'Hello Loopy, what can you help me with?')
    expect(calls).toHaveLength(1)
    expect(calls[0].tools?.map((t) => t.function.name)).toContain('final_answer')
    expect(answer).toMatchObject({ answerType: 'general', restatement: '', explanation: hello, explanationSource: 'ai', checkStatus: 'passed', fromCache: false, verdicts: [], trend: null, playbook: null, summary: null, decline: null, clarifyingQuestion: null })
    const row = await app.db.agentQuery.findUniqueOrThrow({ where: { id: answer.id } })
    expect(row).toMatchObject({ answerType: 'general', toolsCalled: '[]', checkStatus: 'passed', checkNotes: null })
    expect(await app.db.reviewItem.findUnique({ where: { queryId: answer.id } })).toBeNull()
  })
})
