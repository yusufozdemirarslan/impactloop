// Rating and flagging answers, with a notice to reviewers for each new flag (FR-22, R-16); the review queue with
// confirm, correct and retract, and the random 1-in-10 spot-check (FR-23); the risk register, reviewer modes and
// playbook withdrawal (FR-24).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Db } from '../../server/db'
import { ROLE_LABELS } from '../../shared/domain'
import { EMAIL, addAccount, startApp, type Client } from '../helpers/app'
import { twoArrivals } from '../helpers/barrier'
import { FakeLlm } from '../helpers/fake-llm'

type Who = 'hrbp' | 'hrbp2' | 'manager' | 'leader' | 'reviewer' | 'admin'

let app: Awaited<ReturnType<typeof startApp>>
const c = {} as Record<Who, Client>
const userId = {} as Record<Who, number>
// Ask allows each user 20 questions a minute, so two more HR business partners for the same units share the asking.
let hrbpB: Client
let hrbpC: Client

/** The organization's current date is Monday 2026-10-26; three working days later (FR-23). */
const DUE = '2026-10-29'

/** Armed only inside the flag race test: each flag's first review-item query waits here until the other flag's arrives. */
let answerRead: ReturnType<typeof twoArrivals> | null = null

/** Adds a one-role HR business partner to the test database and signs it in. */
async function addHrbp(name: string, email: string) {
  const a = await addAccount(app.db, { name, email, role: 'hrbp', unitIds: ['ashford', 'bellmont'] })
  const client = app.client()
  await client.login(a.email, a.password)
  return client
}

beforeAll(async () => {
  app = await startApp({
    llm: new FakeLlm(),
    wrapDb: (db) =>
      db.$extends({
        query: {
          // A flag reads its answer before it takes the answer's row (review-3), so two flags held there both reach the
          // lock, and the one that waits for it finds the answer already flagged.
          agentQuery: {
            async findUnique({ args, query }) {
              await answerRead?.arrive()
              return query(args)
            },
          },
        },
      }) as unknown as Db,
  })
  for (const k of ['hrbp', 'hrbp2', 'manager', 'leader', 'reviewer', 'admin'] as const) {
    c[k] = await app.as(EMAIL[k])
    userId[k] = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL[k] } })).id
  }
  hrbpB = await addHrbp('Alex Brightwater', 'alex.brightwater@example.com')
  hrbpC = await addHrbp('Robin Castellan', 'robin.castellan@example.com')
})
afterAll(async () => app?.close())

/** Asks through POST /api/ask with the 1-in-10 spot-check draw fixed: 0.99 draws no spot-check, 0.05 draws one. */
async function ask(client: Client, question: string, draw = 0.99) {
  const spy = vi.spyOn(Math, 'random').mockReturnValue(draw)
  try {
    const r = await client.post('/api/ask', { question })
    expect(r.status).toBe(200)
    return r.json
  } finally {
    spy.mockRestore()
  }
}

const reviewItem = (queryId: number) => app.db.reviewItem.findUnique({ where: { queryId } })
const storedQuery = (id: number) => app.db.agentQuery.findUniqueOrThrow({ where: { id } })
const audits = (action: string, target?: string) => app.db.auditLog.findMany({ where: { action, ...(target === undefined ? {} : { target }) } })

async function notices(client: Client, kind: string): Promise<{ kind: string; text: string; link: string | null }[]> {
  const r = await client.get('/api/notifications')
  expect(r.status).toBe(200)
  return r.json.notifications.filter((n: { kind: string }) => n.kind === kind)
}

async function flag(client: Client, queryId: number, reason = 'The answer looks overstated to me.') {
  const r = await client.post(`/api/answers/${queryId}/flag`, { reason })
  expect(r.status).toBe(200)
  expect(r.json.flagged).toBe(true)
  return (await reviewItem(queryId))!
}

const queued = async (itemId: number) => (await c.reviewer.get('/api/review')).json.items.find((i: { id: number }) => i.id === itemId)

/** Three working days (Monday to Friday) after an ISO date, computed independently of the server. */
function threeWorkingDaysAfter(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`)
  for (let left = 3; left > 0; ) {
    d.setUTCDate(d.getUTCDate() + 1)
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) left--
  }
  return d.toISOString().slice(0, 10)
}

describe('FR-22 rate or flag answers', () => {
  it('lets only the person who asked rate an answer helpful or not helpful', async () => {
    const a = await ask(c.hrbp, 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?')
    expect(a.verdicts[0]).toMatchObject({ interventionId: 'IL-1042', assessment: { label: 'Meaningful improvement', tier: 3, confidence: 'Moderate' } })

    const up = await c.hrbp.post(`/api/answers/${a.id}/rate`, { helpful: true })
    expect(up.status).toBe(200)
    expect(up.json).toEqual({ rating: 'helpful' })
    const down = await c.hrbp.post(`/api/answers/${a.id}/rate`, { helpful: false })
    expect(down.status).toBe(200)
    expect(down.json).toEqual({ rating: 'not-helpful' })

    // Another asker cannot rate it, even a manager whose teams include Mortgage Servicing; roles without Ask cannot either.
    for (const other of [c.manager, c.hrbp2]) expect([403, 404]).toContain((await other.post(`/api/answers/${a.id}/rate`, { helpful: true })).status)
    for (const role of [c.reviewer, c.leader, c.admin]) expect((await role.post(`/api/answers/${a.id}/rate`, { helpful: true })).status).toBe(403)
    expect((await c.hrbp.post(`/api/answers/${a.id}/rate`, { helpful: 'yes' })).status).toBe(400)
    expect((await c.hrbp.post(`/api/answers/${a.id}/rate`, {})).status).toBe(400)
    expect((await c.hrbp.post('/api/answers/999999/rate', { helpful: true })).status).toBe(404)

    const rows = await app.db.answerFeedback.findMany({ where: { queryId: a.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ userId: userId.hrbp, rating: 'not-helpful', flagReason: null })
  })

  it('turns a flag with a reason into a Flagged review item due three working days later, and audits it', async () => {
    const a = await ask(c.hrbp, 'Is the recognition routine on Credit Card Services working?')
    expect(await reviewItem(a.id)).toBeNull()

    expect((await c.hrbp.post(`/api/answers/${a.id}/flag`, { reason: 'no' })).status).toBe(400)
    expect((await c.hrbp.post(`/api/answers/${a.id}/flag`, {})).status).toBe(400)
    for (const other of [c.manager, c.hrbp2]) expect([403, 404]).toContain((await other.post(`/api/answers/${a.id}/flag`, { reason: 'Not my answer to flag.' })).status)
    expect((await c.reviewer.post(`/api/answers/${a.id}/flag`, { reason: 'Reviewers do not flag.' })).status).toBe(403)
    expect(await reviewItem(a.id)).toBeNull()

    const reason = 'The productivity change looks overstated.'
    const item = await flag(c.hrbp, a.id, reason)
    expect(item).toMatchObject({ reason: 'Flagged', status: 'Open', dueBy: DUE, reviewerId: null, reviewedAt: null })
    expect((await app.db.answerFeedback.findFirstOrThrow({ where: { queryId: a.id } })).flagReason).toBe(reason)
    const log = await audits('flag answer', String(a.id))
    expect(log).toHaveLength(1)
    expect(log[0].userId).toBe(userId.hrbp)
    expect(JSON.parse(log[0].detail!)).toEqual({ reason })

    // Flagging again updates the same item and reason rather than adding a second item.
    const again = await flag(c.hrbp, a.id, 'Also, the comparison group is unclear.')
    expect(again.id).toBe(item.id)
    expect(await app.db.reviewItem.count({ where: { queryId: a.id } })).toBe(1)
    expect((await app.db.answerFeedback.findFirstOrThrow({ where: { queryId: a.id } })).flagReason).toBe('Also, the comparison group is unclear.')
  })

  it('turns an existing spot-check item into a Flagged one instead of adding a second item', async () => {
    const a = await ask(c.hrbp, 'Absenteeism fell on Small Business Banking after the work-schedule redesign. Did the redesign do that?', 0.05)
    expect(a.verdicts[0].assessment).toMatchObject({ interventionId: 'IL-1044', label: 'No meaningful change', matchedSimilarTeams: true })
    const spot = await reviewItem(a.id)
    expect(spot).toMatchObject({ reason: 'Random spot-check', status: 'Open', dueBy: DUE })

    const item = await flag(c.hrbp, a.id)
    expect(item).toMatchObject({ id: spot!.id, reason: 'Flagged', status: 'Open', dueBy: DUE })
    expect(await app.db.reviewItem.count({ where: { queryId: a.id } })).toBe(1)
  })

  it('tells every reviewer in the app about a new flag, once while the answer waits (R-16)', async () => {
    const count = async () => (await notices(c.reviewer, 'flag')).length
    const q = 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?'
    const a = await ask(hrbpB, q)
    const before = await count()
    await flag(hrbpB, a.id, 'The comparison group looks too small.')
    const shown = await notices(c.reviewer, 'flag')
    expect(shown).toHaveLength(before + 1)
    expect(shown[0]).toMatchObject({ link: '/review', text: `An answer was flagged for review, due October 29, 2026: "${q}"` })
    // A second flag on the same waiting answer updates its reason without a second notice.
    await flag(hrbpB, a.id, 'And the range is wide.')
    expect(await count()).toBe(before + 1)
    // A spot-check that becomes a flag is news to reviewers.
    const spot = await ask(hrbpB, 'Did coaching help Consumer Lending?', 0.05)
    expect(await reviewItem(spot.id)).toMatchObject({ reason: 'Random spot-check' })
    await flag(hrbpB, spot.id)
    expect(await count()).toBe(before + 2)
    // Only reviewers see flag notices: not the asker or other roles (the all-roles account, acting as HR business
    // partner here, sees them only as Reviewer: single-account.test.ts).
    for (const who of [hrbpB, c.hrbp, c.hrbp2, c.manager, c.leader, c.admin]) expect(await notices(who, 'flag')).toEqual([])
  })

  it('notifies reviewers once when two flags on one answer arrive together, and again once a review closes it (UX-12)', async () => {
    const q = 'Did weekly one-on-ones on Mortgage Servicing help, as far as the data shows?'
    const a = await ask(hrbpC, q)
    // Each account holding the reviewer role gets one notice per flag that puts the answer in the queue.
    const reviewers = (await app.services.roleHolders('reviewer')).length
    expect(reviewers).toBeGreaterThan(0)
    const flagNotices = () => app.db.notification.count({ where: { kind: 'flag', text: { contains: q } } })
    // Both flags wait at their read of the answer until the other has arrived, so they run side by side from there: a
    // check that reads the item and then writes it, with nothing to make them take turns, lets both find it unflagged.
    const barrier = twoArrivals()
    answerRead = barrier
    let both
    try {
      both = await Promise.all([hrbpC.post(`/api/answers/${a.id}/flag`, { reason: 'The comparison group looks too small.' }), hrbpC.post(`/api/answers/${a.id}/flag`, { reason: 'And the range is wide.' })])
    } finally {
      answerRead = null
    }
    expect(barrier.met).toBe(true)
    expect(both.map((r) => r.status)).toEqual([200, 200])
    expect(await app.db.reviewItem.count({ where: { queryId: a.id } })).toBe(1)
    const item = (await reviewItem(a.id))!
    expect(item).toMatchObject({ reason: 'Flagged', status: 'Open', dueBy: DUE })
    expect(await flagNotices()).toBe(reviewers)

    // Once a reviewer has confirmed the answer, a new flag puts it back in the queue, and that is news again.
    expect((await c.reviewer.post(`/api/review/${item.id}`, { action: 'confirm' })).status).toBe(200)
    expect(await flag(hrbpC, a.id, 'Still overstated after the review.')).toMatchObject({ id: item.id, reason: 'Flagged', status: 'Open', dueBy: DUE })
    expect(await flagNotices()).toBe(2 * reviewers)
  })
})

describe('FR-23 human review and spot-checks', () => {
  it('queues a random 1 in 10 of other answers as spot-checks, due three working days later', async () => {
    const drawn = await ask(c.hrbp, 'Did coaching help Consumer Lending?', 0.05)
    expect(await reviewItem(drawn.id)).toMatchObject({ reason: 'Random spot-check', status: 'Open', dueBy: DUE })
    const edge = await ask(c.hrbp, 'Did the recognition routine on Student Loan Servicing make a difference?', 0.099)
    expect(await reviewItem(edge.id)).toMatchObject({ reason: 'Random spot-check' })
    const notDrawn = await ask(c.hrbp, 'Did the work-schedule redesign on Overdraft Services lower absenteeism?', 0.1)
    expect(await reviewItem(notDrawn.id)).toBeNull()
    const farOff = await ask(c.hrbp, 'Did the recognition routine on Fraud Claims help?', 0.5)
    expect(await reviewItem(farOff.id)).toBeNull()
  })

  it('shows reviewers every queued answer with its question, verdict summary, check status and flag reason', async () => {
    const q = 'Did the work-schedule redesign on Investment Services reduce absenteeism?'
    const a = await ask(c.hrbp, q)
    const item = await flag(c.hrbp, a.id, 'Is this really High confidence?')

    const r = await c.reviewer.get('/api/review')
    expect(r.status).toBe(200)
    expect(r.json.items).toHaveLength(await app.db.reviewItem.count())
    const listed = r.json.items.find((i: { id: number }) => i.id === item.id)
    expect(listed).toMatchObject({
      reason: 'Flagged',
      status: 'Open',
      dueBy: DUE,
      reviewNote: null,
      reviewedAt: null,
      query: {
        id: a.id,
        question: q,
        askerRole: 'hrbp',
        answerType: 'verdict',
        checkStatus: 'passed',
        explanation: a.explanation,
        flagReason: 'Is this really High confidence?',
        model: 'fake-model',
        retracted: false,
        verdicts: [{ interventionId: 'IL-0961', teamName: 'Investment Services', stateLabel: 'Meaningful improvement', tier: 3, confidence: 'High' }],
      },
    })
    expect(listed.receivedAt).toEqual(expect.any(String))

    for (const role of [c.hrbp, c.manager, c.leader, c.admin]) {
      expect((await role.get('/api/review')).status).toBe(403)
      expect((await role.post(`/api/review/${item.id}`, { action: 'confirm' })).status).toBe(403)
    }
  })

  it('confirms an answer, tells the asker in the app and writes the review to the audit log', async () => {
    const a = await ask(c.hrbp, 'Did the recognition routine on Premier Client Services improve productivity?')
    const item = await flag(c.hrbp, a.id)
    const before = (await notices(c.hrbp, 'review')).length
    // The flagged answer as Ask reopens it, where the review notice leads (FR-22): flagged, with no outcome yet.
    const turn = async () => (await c.hrbp.get(`/api/ask/history?conversationId=${a.conversationId}`)).json.turns[0]
    expect(await turn()).toMatchObject({ id: a.id, flagged: true, review: null })

    expect((await c.reviewer.post(`/api/review/${item.id}`, { action: 'approve' })).status).toBe(400)
    expect((await c.reviewer.post('/api/review/999999', { action: 'confirm' })).status).toBe(404)
    const r = await c.reviewer.post(`/api/review/${item.id}`, { action: 'confirm', note: 'Matches the rule-based result.' })
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ status: 'Confirmed' })

    const done = (await reviewItem(a.id))!
    expect(done).toMatchObject({ status: 'Confirmed', reviewerId: userId.reviewer, reviewNote: 'Matches the rule-based result.' })
    expect(done.reviewedAt).toBeInstanceOf(Date)
    // Received and reviewed on the app's clock (D23), like the due date, so neither reads later than the other.
    const today = (await c.hrbp.get('/api/meta')).json.currentDate
    expect(done.receivedAt.toISOString().slice(0, 10)).toBe(today)
    expect(done.reviewedAt!.toISOString().slice(0, 10)).toBe(today)
    expect(done.dueBy > today).toBe(true)
    expect(await queued(item.id)).toMatchObject({ status: 'Confirmed', reviewNote: 'Matches the rule-based result.', reviewedAt: expect.any(String) })

    const after = await notices(c.hrbp, 'review')
    expect(after).toHaveLength(before + 1)
    // It opens the conversation and names the reviewed turn, so the bell lists it only where that turn may be reopened.
    expect(after[0].link).toBe(`/ask?c=${a.conversationId}&turn=${a.id}`)
    const log = await audits('review confirm', String(a.id))
    expect(log).toHaveLength(1)
    expect(log[0].userId).toBe(userId.reviewer)
    // The answer itself now shows the outcome and the note the notice gave (B16).
    expect(await turn()).toMatchObject({ id: a.id, flagged: true, review: { status: 'Confirmed', note: 'Matches the rule-based result.' } })
  })

  it('stamps each review after those already made that app day, so the reviewed list keeps its order', async () => {
    const today = (await c.hrbp.get('/api/meta')).json.currentDate
    const first = await flag(c.hrbp, (await ask(c.hrbp, 'Did coaching on Consumer Lending make a difference?')).id)
    expect((await c.reviewer.post(`/api/review/${first.id}`, { action: 'confirm' })).status).toBe(200)
    // As if that review had been made late one evening, and the next one early the following real day.
    const late = new Date(`${today}T23:59:00.000Z`)
    await app.db.reviewItem.update({ where: { id: first.id }, data: { reviewedAt: late } })
    const second = await flag(c.hrbp, (await ask(c.hrbp, 'Did coaching on Home Equity Lending make a difference?')).id)
    expect((await c.reviewer.post(`/api/review/${second.id}`, { action: 'confirm' })).status).toBe(200)
    const stamp = (await app.db.reviewItem.findUniqueOrThrow({ where: { id: second.id } })).reviewedAt!
    expect(stamp.getTime()).toBeGreaterThan(late.getTime())
    expect(stamp.toISOString().slice(0, 10)).toBe(today)
  })

  it('accepts a correction only if it passes the answer check, and later stored answers show it', async () => {
    const q = 'Did workload rebalancing on Card Fraud Detection work?'
    const a = await ask(hrbpB, q)
    expect(a.verdicts[0].assessment).toMatchObject({ interventionId: 'IL-0984', label: 'Decline', tier: 3, confidence: 'Moderate' })
    const strange = 63.8
    const storedAnswer = JSON.parse((await app.db.agentQuery.findUniqueOrThrow({ where: { id: a.id } })).answer)
    expect(storedAnswer.allowedNumbers.some((n: number) => Math.abs(Math.abs(n) - strange) < 1)).toBe(false)
    const item = await flag(hrbpB, a.id)
    const before = (await notices(hrbpB, 'review')).length
    const correct = (explanation?: string) => c.reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation })

    for (const bad of [
      'Workload rebalancing caused the decline on Card Fraud Detection.', // banned causal wording
      'Card Fraud Detection declined while Digital Wallet Support improved over the same quarters.', // a team outside this answer
      `Card Fraud Detection's voluntary turnover rose ${strange} points against similar teams.`, // a number not in the analysis
      'Too short', // not an explanation
      undefined,
    ]) {
      const r = await correct(bad)
      expect(r.status, String(bad)).toBe(400)
    }
    expect(await reviewItem(a.id)).toMatchObject({ status: 'Open' })
    expect((await storedQuery(a.id)).correctedExplanation).toBeNull()

    const fixed = "Card Fraud Detection's Q03 and voluntary turnover moved in an unfavorable direction compared with similar teams. Confidence is Moderate. This is learning about the intervention, not about the manager."
    const ok = await correct(fixed)
    expect(ok.status).toBe(200)
    expect(ok.json).toEqual({ status: 'Corrected' })
    expect((await storedQuery(a.id)).correctedExplanation).toBe(fixed)
    expect(await notices(hrbpB, 'review')).toHaveLength(before + 1)
    expect(await audits('review correct', String(a.id))).toHaveLength(1)

    // Later stored answers show the correction: the conversation history, the same question again, and the queue.
    const history = await hrbpB.get(`/api/ask/history?conversationId=${a.conversationId}`)
    expect(history.json.turns).toHaveLength(1)
    expect(history.json.turns[0].explanation).toBe(fixed)
    expect(history.json.turns[0]).toMatchObject({ explanationSource: 'reviewer', flagged: true, review: { status: 'Corrected', note: null } })
    const again = await ask(hrbpB, q)
    expect(again.fromCache).toBe(true)
    expect(again.explanation).toBe(fixed)
    expect(again.explanationSource).toBe('reviewer')
    // A copy served after the correction reopens corrected too.
    expect((await hrbpB.get(`/api/ask/history?conversationId=${again.conversationId}`)).json.turns[0].explanation).toBe(fixed)
    expect(again.verdicts).toEqual(a.verdicts)
    expect(await queued(item.id)).toMatchObject({ status: 'Corrected', query: { explanation: fixed } })
  })

  it('rejects a correction that contradicts the result: a team said to improve, or a change said to go the other way (B07)', async () => {
    const a = await ask(hrbpB, 'Is the recognition routine on Credit Card Services making a difference?')
    expect(a.verdicts[0].assessment).toMatchObject({ interventionId: 'IL-1043', label: 'No meaningful change', tier: 3, confidence: 'Moderate' })
    const item = await flag(hrbpB, a.id)
    const correct = (explanation: string) => c.reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation })
    for (const [bad, problem] of [
      ['Credit Card Services improved.', 'Says Credit Card Services improved, but its result is No meaningful change.'],
      ["Credit Card Services's productivity fell 0.6 pts compared with similar teams.", 'Says productivity fell, but the analysis shows it rose (+0.6 pts).'],
    ]) {
      const r = await correct(bad)
      expect(r.status, bad).toBe(400)
      expect(r.json.error).toBe(`The correction did not pass the answer check: ${problem}`)
    }
    expect(await reviewItem(a.id)).toMatchObject({ status: 'Open' })
    expect((await storedQuery(a.id)).correctedExplanation).toBeNull()
    const fixed = "Credit Card Services's Q04 Recognition or Praise and productivity moved no more than at similar teams. Confidence is Moderate."
    expect((await correct(fixed)).status).toBe(200)
    expect((await storedQuery(a.id)).correctedExplanation).toBe(fixed)
  })

  it('rejects a correction that states a label or confidence the analysis does not give', async () => {
    const a = await ask(hrbpB, 'Is the recognition routine on Dispute Resolution working?')
    expect(a.verdicts[0].assessment).toMatchObject({ interventionId: 'IL-1047', label: 'Meaningful improvement', tier: 2, confidence: 'Low' })
    const item = await flag(hrbpB, a.id)
    // FR-21's fixed checks include "label, tier, confidence ... correct"; this contradicts both.
    const r = await c.reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: "Dispute Resolution's result is No meaningful change, with High confidence." })
    expect(r.status).toBe(400)
    expect((await storedQuery(a.id)).correctedExplanation).toBeNull()
  })

  it('retracts an answer so it is never served again, and tells the asker', async () => {
    const q = 'Did workload rebalancing on Account Opening reduce turnover?'
    const a = await ask(hrbpB, q)
    const item = await flag(hrbpB, a.id)
    const before = (await notices(hrbpB, 'review')).length

    const r = await c.reviewer.post(`/api/review/${item.id}`, { action: 'retract', note: 'The wording was misleading.' })
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ status: 'Retracted' })
    expect((await storedQuery(a.id)).retracted).toBe(true)
    // The queue keeps the question and the review, never the withdrawn answer (UX-01, K1): the account that asked may
    // hold the Reviewer role too (D35).
    const listed = await queued(item.id)
    expect(listed).toMatchObject({ status: 'Retracted', reviewNote: 'The wording was misleading.', query: { question: q, retracted: true, explanation: null, restatement: null, verdicts: [], checkNotes: [] } })
    expect(JSON.stringify(listed)).not.toContain(a.explanation)
    expect(JSON.stringify(listed)).not.toContain(a.restatement)
    expect((await hrbpB.get(`/api/ask/history?conversationId=${a.conversationId}`)).json.turns[0].retracted).toBe(true)
    expect(await notices(hrbpB, 'review')).toHaveLength(before + 1)
    expect(await audits('review retract', String(a.id))).toHaveLength(1)

    const again = await ask(hrbpB, q)
    expect(again.fromCache).toBe(false)
    expect(again.id).not.toBe(a.id)
  })

  it('stops serving a retracted answer even when the reviewer retracted the copy that was served from storage', async () => {
    const q = 'How is coaching on Mobile App Support going so far?'
    const first = await ask(hrbpB, q)
    const copy = await ask(hrbpB, q)
    expect(copy.fromCache).toBe(true)
    expect(copy.explanation).toBe(first.explanation)
    const item = await flag(hrbpB, copy.id)
    expect((await c.reviewer.post(`/api/review/${item.id}`, { action: 'retract' })).json).toEqual({ status: 'Retracted' })

    // The asker saw and flagged the copy; the retracted answer must not come back from storage.
    const again = await ask(hrbpB, q)
    expect(again.fromCache).toBe(false)
  })

  it('shows a correction made to the copy that was served from storage when the question is asked again', async () => {
    const q = 'Has the peer buddy program on Online Banking Support made a difference?'
    await ask(hrbpB, q)
    const copy = await ask(hrbpB, q)
    expect(copy.fromCache).toBe(true)
    const item = await flag(hrbpB, copy.id)
    const fixed = "Online Banking Support's peer buddy program has too few after quarters for a verdict. Here is what has changed so far, shown with ranges and no label."
    expect((await c.reviewer.post(`/api/review/${item.id}`, { action: 'correct', explanation: fixed })).status).toBe(200)

    const again = await ask(hrbpB, q)
    expect(again.explanation).toBe(fixed)
  })
})

const PRD_RISKS = [
  'Logging effort limits adoption',
  'Thin data on small teams',
  'Results over-interpreted as proof',
  'Synthetic data seen as unrealistic',
  'Privacy breach or lost employee trust, including a small team identified across quarters',
  'Inconsistent or invented answers',
  'Results used to rate managers, inviting score-chasing or unlogged failures',
  'Biased comparisons',
  'Gallup content altered or used beyond permission',
  'AI outage or spending limit reached',
  'Interventions logged during use show no planted effect',
]
const LEVELS = ['Low', 'Medium', 'High']
const ISO = /^\d{4}-\d{2}-\d{2}$/

describe('FR-24 risk register', () => {
  it('holds the 11 risks of PRD Section 12, each with every field', async () => {
    const r = await c.reviewer.get('/api/risks')
    expect(r.status).toBe(200)
    expect(r.json.risks.map((x: { description: string }) => x.description)).toEqual(PRD_RISKS)
    expect(r.json.risks.map((x: { id: string }) => x.id)).toEqual(PRD_RISKS.map((_, i) => `R-${String(i + 1).padStart(2, '0')}`))
    for (const risk of r.json.risks) {
      for (const field of ['description', 'harmed', 'signal', 'correction']) expect(risk[field], `${risk.id} ${field}`).toMatch(/\S{3,}/)
      expect(LEVELS).toContain(risk.likelihood)
      expect(LEVELS).toContain(risk.harm)
      expect(Object.values(ROLE_LABELS)).toContain(risk.owner)
      expect(risk.lastTest).toMatch(ISO)
      expect(['Monitored', 'Correction active', 'Closed']).toContain(risk.status)
      expect(risk.reviewDate).toMatch(ISO)
    }
  })

  it('lets a reviewer update likelihood, status and review date, and audits the change', async () => {
    const body = { likelihood: 'High', status: 'Correction active', reviewDate: '2026-11-30' }
    const r = await c.reviewer.patch('/api/risks/R-03', body)
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ id: 'R-03', ...body, updatedById: userId.reviewer })
    const listed = (await c.reviewer.get('/api/risks')).json.risks.find((x: { id: string }) => x.id === 'R-03')
    expect(listed).toMatchObject({ ...body, description: PRD_RISKS[2], harm: 'High', lastTest: expect.stringMatching(ISO) })
    const log = await audits('update risk', 'R-03')
    expect(log).toHaveLength(1)
    expect(log[0].userId).toBe(userId.reviewer)
    expect(JSON.parse(log[0].detail!)).toEqual(body)
  })

  it('rejects invalid values and unknown risks, and is closed to every other role', async () => {
    for (const body of [{ likelihood: 'Severe' }, { harm: 'low' }, { status: 'Ignored' }, { reviewDate: '30/11/2026' }]) expect((await c.reviewer.patch('/api/risks/R-01', body)).status).toBe(400)
    expect((await c.reviewer.patch('/api/risks/R-99', { likelihood: 'Low' })).status).toBe(404)
    for (const role of [c.hrbp, c.manager, c.leader, c.admin]) {
      expect((await role.get('/api/risks')).status).toBe(403)
      expect((await role.patch('/api/risks/R-01', { likelihood: 'Low' })).status).toBe(403)
    }
    expect((await c.reviewer.get('/api/risks')).json.risks[0]).toMatchObject({ id: 'R-01', likelihood: 'Medium', status: 'Monitored' })
  })

  it('refuses a correction test after the current date, a review before the last test and dates that do not exist (B11)', async () => {
    const risk = async () => (await c.reviewer.get('/api/risks')).json.risks.find((x: { id: string }) => x.id === 'R-02')
    const before = await risk()
    expect(before).toMatchObject({ lastTest: '2026-10-20', reviewDate: '2026-12-15' })
    const cases: [Record<string, string>, string][] = [
      [{ lastTest: '2027-05-01', reviewDate: '2027-06-30' }, 'The last correction test cannot be after the current date (October 26, 2026).'],
      [{ lastTest: '2026-10-27' }, 'The last correction test cannot be after the current date (October 26, 2026).'],
      [{ lastTest: '2026-10-20', reviewDate: '2026-01-01' }, 'The review date cannot be before the last correction test.'],
      [{ reviewDate: '2026-10-19' }, 'The review date cannot be before the last correction test.'],
      [{ lastTest: '2026-12-16' }, 'The last correction test cannot be after the current date (October 26, 2026).'],
    ]
    for (const [body, error] of cases) {
      const r = await c.reviewer.patch('/api/risks/R-02', body)
      expect(r.status, JSON.stringify(body)).toBe(400)
      expect(r.json.error, JSON.stringify(body)).toBe(error)
    }
    for (const body of [{ lastTest: '2026-02-31' }, { reviewDate: '2026-13-01' }]) expect((await c.reviewer.patch('/api/risks/R-02', body)).status, JSON.stringify(body)).toBe(400)
    expect(await risk()).toEqual(before)
    // A test on the current date, reviewed the same day, is fine.
    const ok = await c.reviewer.patch('/api/risks/R-02', { lastTest: '2026-10-26', reviewDate: '2026-10-26' })
    expect(ok.status).toBe(200)
    expect(ok.json).toMatchObject({ lastTest: '2026-10-26', reviewDate: '2026-10-26' })
  })
})

describe('FR-24 reviewer modes', () => {
  const modes = (body: object) => c.reviewer.patch('/api/reviewer-modes', body)

  it('pauses verdicts: IL-1042 comes back descriptive with no label, tier 1 and no confidence, until turned off', async () => {
    const rev = (await c.hrbp.get('/api/meta')).json.dataRevision
    const logged = (await audits('set reviewer modes')).length
    const on = await modes({ pauseVerdicts: true })
    expect(on.status).toBe(200)
    expect(on.json).toEqual({ pauseVerdicts: true, limitToDescriptions: false, pauseActions: false })
    try {
      expect((await c.hrbp.get('/api/meta')).json.modes).toEqual({ pauseVerdicts: true, limitToDescriptions: false, pauseActions: false })
      const r = await c.hrbp.get('/api/interventions/IL-1042')
      expect(r.status).toBe(200)
      const a = r.json.intervention.assessment
      expect(a).toMatchObject({ paused: true, tier: 1, confidenceReasons: [], stateLabel: 'Verdicts paused by reviewers' })
      expect(a.label).toBeUndefined()
      expect(a.confidence).toBeUndefined()
      // Changes keep their ranges but carry no meaning; nothing in the screen's data gives the verdict away.
      expect(a.lines).toHaveLength(2)
      for (const l of a.lines) expect(l).toMatchObject({ meaningful: false, low: expect.any(Number), high: expect.any(Number) })
      expect(JSON.stringify(r.json)).not.toMatch(/Meaningful improvement|Expand to similar teams/)

      const listed = (await c.hrbp.get('/api/interventions')).json.interventions.find((x: { id: string }) => x.id === 'IL-1042')
      expect(listed.assessment).toMatchObject({ paused: true, tier: 1 })
      expect(listed.assessment.label).toBeUndefined()
      const asked = await ask(hrbpC, 'Did the one-on-ones on Mortgage Servicing make a difference?')
      expect(asked.verdicts[0].assessment).toMatchObject({ paused: true, tier: 1, stateLabel: 'Verdicts paused by reviewers' })
      expect(asked.verdicts[0].assessment.label).toBeUndefined()
    } finally {
      expect((await modes({ pauseVerdicts: false })).json).toEqual({ pauseVerdicts: false, limitToDescriptions: false, pauseActions: false })
    }
    const back = (await c.hrbp.get('/api/interventions/IL-1042')).json.intervention.assessment
    expect(back).toMatchObject({ label: 'Meaningful improvement', tier: 3, confidence: 'Moderate', stateLabel: 'Meaningful improvement' })
    expect(back.paused).toBeUndefined()
    expect((await c.hrbp.get('/api/meta')).json.dataRevision).toBeGreaterThan(rev)
    expect(await audits('set reviewer modes')).toHaveLength(logged + 2)
  })

  it('keeps paused verdicts off the dashboard too: no label, tier or improvement count', async () => {
    await modes({ pauseVerdicts: true })
    try {
      const d = await c.hrbp.get('/api/dashboard')
      expect(d.status).toBe(200)
      for (const x of d.json.recent) expect(x.assessment.label).toBeUndefined()
      const row = d.json.rows.find((x: { team: { id: string } }) => x.team.id === 'C')
      expect(row.latest).toMatchObject({ id: 'IL-1042', label: null, stateLabel: 'Verdicts paused by reviewers' })
      // The tier is part of a verdict (PRD glossary), and the improvement count is a count of verdict labels.
      expect.soft(row.latest.tier, 'paused row tier').toBe(1)
      expect.soft(d.json.kpis.improvements ?? 0, 'improvement count while paused').toBe(0)
    } finally {
      await modes({ pauseVerdicts: false })
    }
  })

  it('limits new Ask answers to descriptions, then gives verdicts again when turned off', async () => {
    const q = 'Did weekly one-on-ones on Mortgage Servicing lower turnover?'
    const before = await ask(hrbpC, q)
    expect(before.verdicts[0].assessment).toMatchObject({ label: 'Meaningful improvement', tier: 3 })
    expect((await modes({ limitToDescriptions: true, pauseActions: false })).json).toEqual({ pauseVerdicts: false, limitToDescriptions: true, pauseActions: false })
    try {
      const limited = await ask(hrbpC, q)
      expect(limited.fromCache).toBe(false)
      const a = limited.verdicts[0].assessment
      expect(a).toMatchObject({ interventionId: 'IL-1042', tier: 1, stateLabel: 'Descriptive only: reviewers limited answers to descriptions' })
      expect(a.label).toBeUndefined()
      expect(a.confidence).toBeUndefined()
      expect(a.lines.length).toBeGreaterThan(0)
      expect(limited.notes.length).toBeGreaterThan(0)
      expect(JSON.stringify(limited.verdicts)).not.toMatch(/Meaningful improvement|Expand to similar teams/)
    } finally {
      await modes({ limitToDescriptions: false })
    }
    const after = await ask(hrbpC, q)
    expect(after.fromCache).toBe(false)
    expect(after.verdicts[0].assessment).toMatchObject({ label: 'Meaningful improvement', tier: 3, confidence: 'Moderate' })
  })

  it('lets only reviewers set modes, and only to on or off', async () => {
    for (const role of [c.hrbp, c.manager, c.leader, c.admin]) expect((await role.patch('/api/reviewer-modes', { pauseVerdicts: true })).status).toBe(403)
    expect((await modes({ pauseVerdicts: 'yes' })).status).toBe(400)
    expect((await c.hrbp.get('/api/meta')).json.modes).toEqual({ pauseVerdicts: false, limitToDescriptions: false, pauseActions: false })
  })
})

describe('FR-24 playbook withdrawal', () => {
  type Cell = { type: string; function: string; teams: number; suppressed: boolean; withdrawn: boolean; counts: Record<string, number>; tier3: number; tier2: number; overlaps: number }
  const isCoachingCs = (x: Cell) => x.type === 'Coaching' && x.function === 'Customer service'

  it('hides a withdrawn type and function cell in the playbook, and restores it when the withdrawal is deleted', async () => {
    const original: Cell[] = (await c.hrbp.get('/api/playbook')).json.cells
    const shown = original.find(isCoachingCs)!
    expect(shown).toMatchObject({ suppressed: false, withdrawn: false })
    expect(shown.teams).toBeGreaterThanOrEqual(4)

    const reason = 'Checking an overstated coaching result.'
    const w = await c.reviewer.post('/api/playbook/withdrawals', { type: 'Coaching', function: 'Customer service', reason })
    expect(w.status).toBe(201)
    expect(w.json).toMatchObject({ type: 'Coaching', function: 'Customer service', reason, withdrawnById: userId.reviewer })
    for (const viewer of [c.hrbp, c.manager, c.reviewer]) {
      const cells: Cell[] = (await viewer.get('/api/playbook')).json.cells
      const cell = cells.find(isCoachingCs)!
      expect(cell).toMatchObject({ suppressed: true, withdrawn: true, teams: 0, tier3: 0, tier2: 0, overlaps: 0 })
      expect(Object.values(cell.counts).every((n) => n === 0)).toBe(true)
      expect(cells.filter((x) => !isCoachingCs(x))).toEqual(original.filter((x) => !isCoachingCs(x)))
    }
    // Others see which entry is withdrawn; only reviewers see why.
    expect((await c.hrbp.get('/api/playbook')).json.withdrawals).toEqual([{ type: 'Coaching', function: 'Customer service' }])
    expect((await c.reviewer.get('/api/playbook')).json.withdrawals).toEqual([expect.objectContaining({ id: w.json.id, reason })])
    expect(await audits('withdraw playbook entry')).toHaveLength(1)

    const del = await c.reviewer.delete(`/api/playbook/withdrawals/${w.json.id}`)
    expect(del.status).toBe(204)
    const restored = (await c.hrbp.get('/api/playbook')).json
    expect(restored.cells).toEqual(original)
    expect(restored.withdrawals).toEqual([])
    expect(await audits('restore playbook entry')).toHaveLength(1)
    expect((await c.reviewer.delete(`/api/playbook/withdrawals/${w.json.id}`)).status).toBe(404)
  })

  it('lets only reviewers withdraw or restore entries, with a known function and a reason', async () => {
    const body = { type: 'Coaching', function: 'Customer service', reason: 'Not allowed for this role.' }
    for (const role of [c.hrbp, c.manager, c.leader, c.admin]) {
      expect((await role.post('/api/playbook/withdrawals', body)).status).toBe(403)
      expect((await role.delete('/api/playbook/withdrawals/1')).status).toBe(403)
    }
    expect((await c.reviewer.post('/api/playbook/withdrawals', { ...body, function: 'Back office' })).status).toBe(400)
    expect((await c.reviewer.post('/api/playbook/withdrawals', { type: 'Coaching', function: 'Customer service' })).status).toBe(400)
    expect(await app.db.playbookWithdrawal.count()).toBe(0)
  })
})

// These tests add a quarter to move the current date, so they run last.
describe('FR-23 due dates after the current date moves', () => {
  async function addQuarter() {
    const r = await c.admin.post('/api/admin/quarters/next')
    expect(r.status).toBe(200)
    return r.json.currentDate as string
  }

  it('dates a flag raised after a quarter is added three working days from the new current date', async () => {
    const a = await ask(hrbpC, 'Did the work-schedule redesign on Wealth Advisory reduce absenteeism?')
    expect(await reviewItem(a.id)).toBeNull()
    const today = await addQuarter()
    expect(await flag(hrbpC, a.id)).toMatchObject({ reason: 'Flagged', status: 'Open', dueBy: threeWorkingDaysAfter(today) })
  })

  it('also resets the due date when a later flag turns an older spot-check item into a Flagged one', async () => {
    const a = await ask(hrbpC, 'Has coaching on Home Equity Lending made a difference yet?', 0.05)
    const asked = (await hrbpC.get('/api/meta')).json.currentDate
    expect(await reviewItem(a.id)).toMatchObject({ reason: 'Random spot-check', dueBy: threeWorkingDaysAfter(asked) })
    const today = await addQuarter()
    expect(today > asked).toBe(true)
    expect(await flag(hrbpC, a.id)).toMatchObject({ reason: 'Flagged', status: 'Open', dueBy: threeWorkingDaysAfter(today) })
  })
})
