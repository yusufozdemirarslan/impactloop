// QA follow-ups by the lead (November 6, 2026), through the real app with a scripted model (never the live one): a
// reviewer's correction of a summary answer faces the same started-count check as the model's wording (loopy-2), a
// result whose check-ins have ended promises no verdict (home-3), and a retraction closes the open items on every copy of
// the answer (govern-3). Then, by the review owner, from the review of those: two reviews of copies of one answer sent at
// once (review-1), a flag sent while a copy of its answer is retracted (review-3, cross-3), and a correction checked
// against the summaries the answer read, whatever their quarter and the answer's type (review-2).
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { RETRACTED_NO_FLAG, REVIEWED_MEANWHILE } from '../../server/routes/review'
import { startedInQuarterNote } from '../../server/agent/check'
import type { LlmRequest } from '../../server/agent/llm'
import type { Db } from '../../server/db'
import { EMAIL, startApp, type Client, type Res } from '../helpers/app'
import { FakeLlm, final, reply, toolCall, type Script } from '../helpers/fake-llm'

type ModelSummary = { quarterLabel: string; interventionsStartedByQuarterEnd: number; teamsWithInterventionsStartedByQuarterEnd: number }
/** Which quarter's summary the scripted model reads (null: the latest), and the type of answer it gives. */
type Asked = { quarter: string | null; answerType: 'summary' | 'general' }
/** The latest quarter's summary in a summary answer, unless a test asks for another (review-2). */
const LATEST_SUMMARY: Asked = { quarter: null, answerType: 'summary' }

let asked = LATEST_SUMMARY
let read: ModelSummary | null = null
/** Reads a leadership summary (`asked`), then answers in words that pass the check: the counts run to the quarter's end. */
const script: Script = (req: LlmRequest) => {
  if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (req.jsonSchema) return reply([], '{}')
  if (!req.tools?.length) return reply([], null)
  const tool = req.messages.find((m) => m.role === 'tool')
  if (!tool) return reply([toolCall('get_leadership_summary', { quarter: asked.quarter })])
  read = JSON.parse(tool.content!) as ModelSummary
  const explanation = `By the end of ${read.quarterLabel}, ${read.interventionsStartedByQuarterEnd} interventions had started on ${read.teamsWithInterventionsStartedByQuarterEnd} teams.`
  return reply([toolCall('final_answer', final({ answer_type: asked.answerType, restatement: 'You asked for a leadership summary.', explanation }))])
}
const llm = new FakeLlm((req) => script(req, 0))
let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let reviewer: Client

beforeAll(async () => {
  app = await startApp({ llm })
  hrbp = await app.as(EMAIL.hrbp)
  reviewer = await app.as(EMAIL.reviewer)
})
afterAll(async () => app?.close())

describe('loopy-2 a reviewer’s correction of a summary answer', () => {
  it('is refused when it puts the started counts inside the quarter, and accepted when they run to its end', async () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
    let id: number
    try {
      const r = await hrbp.post('/api/ask', { question: 'Summarize the latest quarter for the steering committee.' })
      expect(r.status, JSON.stringify(r.json)).toBe(200)
      expect(r.json).toMatchObject({ answerType: 'summary', checkStatus: 'passed', explanationSource: 'ai' })
      id = r.json.id
    } finally {
      spy.mockRestore()
    }
    expect((await hrbp.post(`/api/answers/${id}/flag`, { reason: 'Checking a correction.' })).status).toBe(200)
    const item = await app.db.reviewItem.findUniqueOrThrow({ where: { queryId: id } })
    const m = read!
    const inQuarter = `In ${m.quarterLabel}, ${m.interventionsStartedByQuarterEnd} interventions started on ${m.teamsWithInterventionsStartedByQuarterEnd} teams.`
    const refused = await reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: inQuarter })
    expect(refused.status).toBe(400)
    expect(refused.json.error).toContain(startedInQuarterNote(m.interventionsStartedByQuarterEnd, m.quarterLabel))
    expect((await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe('Open')

    const byTheEnd = `By the end of ${m.quarterLabel}, ${m.interventionsStartedByQuarterEnd} interventions had started on ${m.teamsWithInterventionsStartedByQuarterEnd} teams, as the summary counts them.`
    const accepted = await reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: byTheEnd })
    expect(accepted.status, JSON.stringify(accepted.json)).toBe(200)
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id } })).correctedExplanation).toBe(byTheEnd)
  })
})

describe('home-3 a result whose completion is unknown once its check-ins have ended', () => {
  const assessment = async (c: Client, id: string) => (await c.get(`/api/interventions/${id}`)).json.intervention.assessment
  it('says no verdict will be reached and offers no recording, while one with open check-ins still does', async () => {
    for (const id of ['IL-0902', 'IL-0908', 'IL-0910', 'IL-0922']) {
      const a = await assessment(hrbp, id)
      expect(a.state, id).toBe('completion-unknown')
      expect(a.explanation, id).toBe('A check-in is missing for an after quarter, so completion is unknown. Check-ins have ended, so no verdict will be reached.')
      expect(a.missing.join(' '), id).toMatch(/^No check-in recorded in .+\. Check-ins have ended, so no verdict will be reached\.$/)
      expect(a.showYourWork.whatWouldChange, id).toEqual([])
    }
    const open = await assessment(await app.as(EMAIL.manager), 'IL-1050')
    expect(open.state).toBe('completion-unknown')
    expect(open.explanation).toBe('A check-in is missing for an after quarter, so completion is unknown. Once it is recorded, ImpactLoop reassesses this intervention.')
    expect(open.missing.join(' ')).toMatch(/A verdict is possible once it is recorded\.$/)
    expect(open.showYourWork.whatWouldChange).toEqual(['Recording the missing check-ins.'])
  })
})

describe('govern-3 a retraction and the open items on copies of the same answer', () => {
  const answer = JSON.stringify({ answerType: 'general', restatement: 'You asked how teams are compared.', explanation: 'ImpactLoop compares a team with similar teams that ran nothing aimed at the same item or outcome.', explanationSource: 'ai', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', model: 'fake-model', synthetic: true, allowedNumbers: [], allowedTeams: [] })
  /** An answer and a copy served from storage in another conversation (same key and text, FR-19), each flagged by its asker. */
  async function flaggedPair(question: string) {
    const userId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id
    const cacheKey = `qa-lead ${randomUUID()}`
    const plant = () => app.db.agentQuery.create({ data: { userId, conversationId: randomUUID(), question, answerType: 'general', answer, model: 'fake-model', toolsCalled: '[]', latencyMs: 1, cacheKey, checkStatus: 'passed' } })
    const pair = [await plant(), await plant()]
    for (const q of pair) expect((await hrbp.post(`/api/answers/${q.id}/flag`, { reason: 'Checking copies.' })).status).toBe(200)
    const items = await Promise.all(pair.map((q) => app.db.reviewItem.findUniqueOrThrow({ where: { queryId: q.id } })))
    return { pair, items, userId }
  }
  const notices = (userId: number, q: { id: number; conversationId: string }) => app.db.notification.count({ where: { userId, kind: 'review', link: `/ask?c=${q.conversationId}&turn=${q.id}` } })
  const audits = (q: { id: number }) => app.db.auditLog.count({ where: { action: 'review retract', target: String(q.id) } })

  it('retracts them too and tells each asker, so none can be confirmed or corrected afterwards', async () => {
    const { pair, items, userId } = await flaggedPair('QA lead: how are teams compared?')
    const r = await reviewer.post(`/api/review/${items[0].id}`, { action: 'retract', note: 'Out of date.' })
    expect(r.status).toBe(200)
    for (const [k, item] of items.entries()) {
      expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } }), String(k)).toMatchObject({ status: 'Retracted', reviewNote: 'Out of date.' })
      expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: pair[k].id } })).retracted, String(k)).toBe(true)
      expect(await notices(userId, pair[k]), String(k)).toBe(1)
      expect(await audits(pair[k]), String(k)).toBe(1)
    }
    for (const action of ['confirm', 'correct', 'retract']) {
      const late = await reviewer.post(`/api/review/${items[1].id}`, { action, explanation: 'ImpactLoop compares teams with similar teams.' })
      expect(late.status, action).toBe(409)
      expect(late.json, action).toEqual({ error: REVIEWED_MEANWHILE })
    }
    expect(await notices(userId, pair[1])).toBe(1)
  })

  it('leaves them open after a confirmation, as their flags may give other reasons', async () => {
    const { pair, items, userId } = await flaggedPair('QA lead: what is a comparison group?')
    expect((await reviewer.post(`/api/review/${items[0].id}`, { action: 'confirm' })).status).toBe(200)
    expect((await app.db.reviewItem.findUniqueOrThrow({ where: { id: items[1].id } })).status).toBe('Open')
    expect(await notices(userId, pair[0])).toBe(1)
    expect(await notices(userId, pair[1])).toBe(0)
  })
})

// ---------------------------------------------------------------- review-1 and review-3, by the review owner

/** What a flag gets (FR-22). */
const FLAG_THANKS = 'Thanks. A reviewer will look at this answer within three working days, and you will see the outcome in your notices.'
/** A general answer as Ask stores it, planted with no model call. */
const PLANTED = JSON.stringify({ answerType: 'general', restatement: 'You asked how check-ins work.', explanation: 'A check-in records whether the intervention ran as planned in the weeks since the last one.', explanationSource: 'ai', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', model: 'fake-model', synthetic: true, allowedNumbers: [], allowedTeams: [] })

/** An answer and `n - 1` copies of it served from storage in other conversations (same key and text, FR-19), unflagged. */
async function copies(question: string, n: number) {
  const userId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id
  const cacheKey = `qa-review ${randomUUID()}`
  const rows = []
  for (let i = 0; i < n; i++) rows.push(await app.db.agentQuery.create({ data: { userId, conversationId: randomUUID(), question, answerType: 'general', answer: PLANTED, model: 'fake-model', toolsCalled: '[]', latencyMs: 1, cacheKey, checkStatus: 'passed' } }))
  return rows
}
/** The asker flags an answer; its review item. */
async function flagged(q: { id: number }) {
  expect((await hrbp.post(`/api/answers/${q.id}/flag`, { reason: 'Checking copies at once.' })).status).toBe(200)
  return app.db.reviewItem.findUniqueOrThrow({ where: { queryId: q.id } })
}
/** The review outcomes the asker was told of for one turn, oldest first. */
const outcomes = async (q: { id: number; userId: number; conversationId: string }) =>
  (await app.db.notification.findMany({ where: { userId: q.userId, kind: 'review', link: `/ask?c=${q.conversationId}&turn=${q.id}` }, orderBy: { id: 'asc' }, select: { text: true } })).map((n) => n.text)
/** The notices reviewers were sent of flags on answers to one question. */
const flagNotices = (question: string) => app.db.notification.count({ where: { kind: 'flag', text: { contains: question } } })
/** The sessions on this test's database that wait on a lock in a statement on `table`. */
const waitingOn = async (table: string) =>
  (await app.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE ${`%"${table}"%`}`)[0].n

async function until(check: () => Promise<boolean>, what: string) {
  for (let i = 0; i < 400; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error(`Timed out waiting until ${what}.`)
}

/**
 * Holds rows from another session, as a request still in flight would: `lock` runs in a transaction of its own, which
 * stays open until the returned release is called.
 */
async function hold(lock: (tx: Pick<Db, '$queryRaw'>) => Promise<unknown>) {
  let held!: () => void
  let release!: () => void
  const isHeld = new Promise<void>((r) => (held = r))
  const released = new Promise<void>((r) => (release = r))
  const done = app.db.$transaction(
    async (tx) => {
      await lock(tx)
      held()
      await released
    },
    { timeout: 60_000 },
  )
  await Promise.race([isHeld, done])
  return async () => {
    release()
    await done
  }
}

/** A request sent now and awaited later, and whether its response has come. */
function sent(request: Promise<Res>) {
  let done = false
  const response = request.finally(() => (done = true))
  return {
    response,
    get done() {
      return done
    },
  }
}

describe('review-1 two reviews of copies of one answer sent at once', () => {
  it('lets the first decide both copies and refuses the second as reviewed meanwhile, never a server error', async () => {
    const question = 'QA review: who reads the review queue?'
    const pair = await copies(question, 2)
    const items = [await flagged(pair[0]), await flagged(pair[1])]
    // Another session holds both copies' rows, so each review stops at its first statement on them: the two overlap there.
    const release = await hold((tx) => tx.$queryRaw`SELECT id FROM "AgentQuery" WHERE id IN (${pair[0].id}, ${pair[1].id}) FOR NO KEY UPDATE`)
    let first!: Promise<Res>
    let second!: Promise<Res>
    try {
      first = reviewer.post(`/api/review/${items[0].id}`, { action: 'retract', note: 'First.' })
      await until(async () => (await waitingOn('AgentQuery')) >= 1, 'the first review waits on the copies')
      second = reviewer.post(`/api/review/${items[1].id}`, { action: 'retract', note: 'Second.' })
      await until(async () => (await waitingOn('AgentQuery')) >= 2, 'both reviews wait on the copies')
    } finally {
      await release()
    }
    const both = await Promise.all([first, second])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect(both.find((r) => r.status === 409)!.json).toEqual({ error: REVIEWED_MEANWHILE })
    for (const [k, item] of items.entries()) {
      expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } }), String(k)).toMatchObject({ status: 'Retracted', reviewNote: 'First.' })
      expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: pair[k].id } })).retracted, String(k)).toBe(true)
      expect(await outcomes(pair[k]), String(k)).toEqual([`A reviewer retracted it: "${question}" Note: First.`])
      expect(await app.db.auditLog.count({ where: { action: 'review retract', target: String(pair[k].id) } }), String(k)).toBe(1)
    }
  })

  it('lets a retraction decide both copies before a correction of one sent at once, which is refused, never a server error', async () => {
    const question = 'QA review: who corrects an answer?'
    const pair = await copies(question, 2)
    const items = [await flagged(pair[0]), await flagged(pair[1])]
    // As above, so the correction overlaps the retraction: a correction takes the copies' rows first too (review-1).
    const release = await hold((tx) => tx.$queryRaw`SELECT id FROM "AgentQuery" WHERE id IN (${pair[0].id}, ${pair[1].id}) FOR NO KEY UPDATE`)
    let retraction!: Promise<Res>
    let correction!: Promise<Res>
    try {
      retraction = reviewer.post(`/api/review/${items[0].id}`, { action: 'retract', note: 'First.' })
      await until(async () => (await waitingOn('AgentQuery')) >= 1, 'the retraction waits on the copies')
      correction = reviewer.post(`/api/review/${items[1].id}`, { action: 'correct', explanation: 'A check-in records whether the intervention ran as planned since the one before it.' })
      await until(async () => (await waitingOn('AgentQuery')) >= 2, 'both reviews wait on the copies')
    } finally {
      await release()
    }
    const [r, c] = await Promise.all([retraction, correction])
    // The first to wait goes first, and its retraction closes the other copy's item, so the correction finds it reviewed.
    expect(r).toMatchObject({ status: 200, json: { status: 'Retracted' } })
    expect(c).toMatchObject({ status: 409, json: { error: REVIEWED_MEANWHILE } })
    for (const [k, item] of items.entries()) {
      expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } }), String(k)).toMatchObject({ status: 'Retracted', reviewNote: 'First.' })
      expect(await app.db.agentQuery.findUniqueOrThrow({ where: { id: pair[k].id } }), String(k)).toMatchObject({ retracted: true, correctedExplanation: null })
      expect(await outcomes(pair[k]), String(k)).toEqual([`A reviewer retracted it: "${question}" Note: First.`])
    }
  })
})

describe('review-3 a flag sent while a copy of its answer is retracted', () => {
  /** Each item reviewed again from a queue opened before the retraction, which still offers Confirm: refused. */
  async function staleConfirms(items: { id: number }[]) {
    for (const item of items) expect(await reviewer.post(`/api/review/${item.id}`, { action: 'confirm' }), String(item.id)).toMatchObject({ status: 409, json: { error: REVIEWED_MEANWHILE } })
  }

  it('lets a first flag of a copy finish first, then the retraction closes the copy’s new item and tells its asker', async () => {
    const question = 'QA review: how often are check-ins due?'
    const [a, b] = await copies(question, 2)
    const itemA = await flagged(a)
    // The asker has rated b, so b's feedback row is there for another session to hold: b's flag stops at it, after its
    // retracted check.
    expect((await hrbp.post(`/api/answers/${b.id}/rate`, { helpful: false })).status).toBe(200)
    const before = await flagNotices(question)
    const release = await hold((tx) => tx.$queryRaw`SELECT id FROM "AnswerFeedback" WHERE "queryId" = ${b.id} FOR UPDATE`)
    let flag!: ReturnType<typeof sent>
    let retraction!: ReturnType<typeof sent>
    try {
      flag = sent(hrbp.post(`/api/answers/${b.id}/flag`, { reason: 'Flagging the copy.' }))
      await until(async () => (await waitingOn('AnswerFeedback')) >= 1, 'the flag waits on its feedback row')
      retraction = sent(reviewer.post(`/api/review/${itemA.id}`, { action: 'retract', note: 'Withdrawn.' }))
      await until(async () => retraction.done || (await waitingOn('AgentQuery')) >= 1, 'the retraction has returned or waits on the copies')
    } finally {
      await release()
    }
    const [f, r] = await Promise.all([flag.response, retraction.response])
    // The flag holds b's row from its check to its writes, so the retraction comes after it and closes its item too.
    expect(f).toMatchObject({ status: 200, json: { flagged: true, message: FLAG_THANKS } })
    expect(r).toMatchObject({ status: 200, json: { status: 'Retracted' } })
    const itemB = await app.db.reviewItem.findUniqueOrThrow({ where: { queryId: b.id } })
    expect(itemB).toMatchObject({ status: 'Retracted', reason: 'Flagged', reviewNote: 'Withdrawn.' })
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: b.id } })).retracted).toBe(true)
    expect(await flagNotices(question)).toBe(before + (await app.services.roleHolders('reviewer')).length)
    await staleConfirms([itemA, itemB])
    for (const q of [a, b]) expect(await outcomes(q), String(q.id)).toEqual([`A reviewer retracted it: "${question}" Note: Withdrawn.`])
  })

  it('lets a flag of the answer being retracted finish first, so its item ends retracted, never reopened', async () => {
    const question = 'QA review: what does a check-in ask?'
    const [a] = await copies(question, 1)
    const item = await flagged(a)
    const before = await flagNotices(question)
    // The flag from the asker's older tab stops at the feedback row its first flag left, after its retracted check.
    const release = await hold((tx) => tx.$queryRaw`SELECT id FROM "AnswerFeedback" WHERE "queryId" = ${a.id} FOR UPDATE`)
    let flag!: ReturnType<typeof sent>
    let retraction!: ReturnType<typeof sent>
    try {
      flag = sent(hrbp.post(`/api/answers/${a.id}/flag`, { reason: 'Flagging it again from an older tab.' }))
      await until(async () => (await waitingOn('AnswerFeedback')) >= 1, 'the flag waits on its feedback row')
      retraction = sent(reviewer.post(`/api/review/${item.id}`, { action: 'retract', note: 'Withdrawn.' }))
      await until(async () => retraction.done || (await waitingOn('AgentQuery')) >= 1, 'the retraction has returned or waits on the answer')
    } finally {
      await release()
    }
    const [f, r] = await Promise.all([flag.response, retraction.response])
    expect(f).toMatchObject({ status: 200, json: { flagged: true, message: FLAG_THANKS } })
    expect(r).toMatchObject({ status: 200, json: { status: 'Retracted' } })
    expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ status: 'Retracted', reason: 'Flagged', reviewNote: 'Withdrawn.' })
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: a.id } })).retracted).toBe(true)
    // It already waited as Flagged, so reviewers heard nothing new.
    expect(await flagNotices(question)).toBe(before)
    await staleConfirms([item])
    expect(await outcomes(a)).toEqual([`A reviewer retracted it: "${question}" Note: Withdrawn.`])
  })

  it('refuses a first flag of a copy that waited while another copy was retracted, and writes nothing for it', async () => {
    const question = 'QA review: who records a check-in?'
    const [a, b] = await copies(question, 2)
    const itemA = await flagged(a)
    const before = await flagNotices(question)
    // Another session holds a's item, so the retraction stops at it, holding the copies' rows it took first.
    const release = await hold((tx) => tx.$queryRaw`SELECT id FROM "ReviewItem" WHERE id = ${itemA.id} FOR UPDATE`)
    let retraction!: ReturnType<typeof sent>
    let flag!: ReturnType<typeof sent>
    try {
      retraction = sent(reviewer.post(`/api/review/${itemA.id}`, { action: 'retract', note: 'Withdrawn.' }))
      await until(async () => (await waitingOn('ReviewItem')) >= 1, 'the retraction waits on its item')
      flag = sent(hrbp.post(`/api/answers/${b.id}/flag`, { reason: 'Flagging the copy.' }))
      await until(async () => flag.done || (await waitingOn('AgentQuery')) >= 1, 'the flag has returned or waits on the copy')
    } finally {
      await release()
    }
    const [r, f] = await Promise.all([retraction.response, flag.response])
    expect(r).toMatchObject({ status: 200, json: { status: 'Retracted' } })
    expect(f).toMatchObject({ status: 409, json: { error: RETRACTED_NO_FLAG } })
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: b.id } })).retracted).toBe(true)
    expect(await app.db.reviewItem.findUnique({ where: { queryId: b.id } })).toBeNull()
    expect(await app.db.answerFeedback.count({ where: { queryId: b.id } })).toBe(0)
    expect(await flagNotices(question)).toBe(before)
    await staleConfirms([itemA])
    expect(await outcomes(a)).toEqual([`A reviewer retracted it: "${question}" Note: Withdrawn.`])
    expect(await outcomes(b)).toEqual([])
  })

  it('still notifies reviewers once when two flags of one answer wait on its row together (UX-12)', async () => {
    const question = 'QA review: what happens to a flagged answer?'
    const [a] = await copies(question, 1)
    // Another session holds the answer's row, so both flags stop at their first statement on it, side by side.
    const release = await hold((tx) => tx.$queryRaw`SELECT id FROM "AgentQuery" WHERE id = ${a.id} FOR NO KEY UPDATE`)
    let both!: Promise<Res[]>
    try {
      both = Promise.all(['The range is wide.', 'And the group is small.'].map((reason) => hrbp.post(`/api/answers/${a.id}/flag`, { reason })))
      await until(async () => (await waitingOn('AgentQuery')) >= 2, 'both flags wait on the answer')
    } finally {
      await release()
    }
    for (const r of await both) expect(r).toMatchObject({ status: 200, json: { flagged: true, message: FLAG_THANKS } })
    expect(await app.db.reviewItem.findMany({ where: { queryId: a.id }, select: { status: true, reason: true } })).toEqual([{ status: 'Open', reason: 'Flagged' }])
    expect(await flagNotices(question)).toBe((await app.services.roleHolders('reviewer')).length)
    expect(['The range is wide.', 'And the group is small.']).toContain((await app.db.answerFeedback.findFirstOrThrow({ where: { queryId: a.id } })).flagReason)
  })
})

// ---------------------------------------------------------------- review-2, by the review owner

describe('review-2 a reviewer’s correction and the summaries the answer read', () => {
  /** Asks with the scripted model reading the summary `how` names and answering as it says, then flags the answer. */
  async function flaggedAnswer(question: string, how: Asked) {
    asked = how
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
    let r: Res
    try {
      r = await hrbp.post('/api/ask', { question })
    } finally {
      spy.mockRestore()
      asked = LATEST_SUMMARY
    }
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    expect(r.json).toMatchObject({ answerType: how.answerType, checkStatus: 'passed', explanationSource: 'ai', fromCache: false })
    expect((await hrbp.post(`/api/answers/${r.json.id}/flag`, { reason: 'Checking a correction.' })).status).toBe(200)
    return { answer: r, m: read!, item: await app.db.reviewItem.findUniqueOrThrow({ where: { queryId: r.json.id } }) }
  }
  /**
   * The stored answer keeps the started counts it was checked against, while no response that carries the answer holds
   * them: Ask's, a copy's served from storage, its conversation's history, the review queue, and the reviews (`more`).
   */
  async function expectCountsKeptForReviewersOnly(question: string, answer: Res, counts: unknown, more: Res[]) {
    expect(JSON.parse((await app.db.agentQuery.findUniqueOrThrow({ where: { id: answer.json.id } })).answer).summaryCounts).toEqual(counts)
    const copy = await hrbp.post('/api/ask', { question })
    expect(copy.json).toMatchObject({ fromCache: true, answerType: answer.json.answerType })
    const history = await hrbp.get(`/api/ask/history?conversationId=${answer.json.conversationId}`)
    expect(history.json.turns.map((t: { id: number }) => t.id)).toEqual([answer.json.id])
    const queue = await reviewer.get('/api/review')
    expect(queue.json.items.some((i: { query: { id: number } }) => i.query.id === answer.json.id)).toBe(true)
    for (const r of [answer, copy, history, queue, ...more]) expect(r.text).not.toContain('summaryCounts')
  }

  it('refuses one that puts the started counts inside the quarter a summary answer read, not its card’s', async () => {
    const question = 'Summarize Q2 2026 for the steering committee.'
    const { answer, m, item } = await flaggedAnswer(question, { quarter: '2026Q2', answerType: 'summary' })
    expect(m.quarterLabel).toBe('Q2 2026')
    // The card is the quarter the model read (D198), and the correction is checked against that summary's counts.
    expect(answer.json.summary.facts.quarterLabel).toBe('Q2 2026')
    const started = m.interventionsStartedByQuarterEnd
    const refused = await reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: `In Q2 2026, ${started} interventions started on ${m.teamsWithInterventionsStartedByQuarterEnd} teams.` })
    expect(refused.status).toBe(400)
    expect(refused.json.error).toContain(startedInQuarterNote(started, 'Q2 2026'))
    expect((await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe('Open')
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: answer.json.id } })).correctedExplanation).toBeNull()
    // Counts that run to the quarter's end pass.
    const byTheEnd = `By the end of Q2 2026, ${started} interventions had started on ${m.teamsWithInterventionsStartedByQuarterEnd} teams, as the summary counts them.`
    const accepted = await reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: byTheEnd })
    expect(accepted.status, JSON.stringify(accepted.json)).toBe(200)
    await expectCountsKeptForReviewersOnly(question, answer, [{ quarterLabel: 'Q2 2026', counts: expect.arrayContaining([started, m.teamsWithInterventionsStartedByQuarterEnd]) }], [refused, accepted])
  })

  it('refuses one that puts them inside the quarter of a summary a general answer read, which has no card', async () => {
    const question = 'How many interventions have started on my teams so far?'
    const { answer, m, item } = await flaggedAnswer(question, { quarter: null, answerType: 'general' })
    expect(answer.json.summary).toBeNull()
    const started = m.interventionsStartedByQuarterEnd
    const refused = await reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: `In ${m.quarterLabel}, ${started} interventions started on ${m.teamsWithInterventionsStartedByQuarterEnd} teams.` })
    expect(refused.status).toBe(400)
    expect(refused.json.error).toContain(startedInQuarterNote(started, m.quarterLabel))
    expect((await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe('Open')
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: answer.json.id } })).correctedExplanation).toBeNull()
    await expectCountsKeptForReviewersOnly(question, answer, [{ quarterLabel: m.quarterLabel, counts: expect.arrayContaining([started, m.teamsWithInterventionsStartedByQuarterEnd]) }], [refused])
  })
})
