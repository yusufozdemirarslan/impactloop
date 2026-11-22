// The AI request limits (server/ratelimit.ts; AI_RATE_LIMIT_PER_MINUTE and AI_RATE_LIMIT_PER_DAY, 20 and 300 by default):
// per signed-in session (Q11b, D70: demo visitors share one account), shared by Ask, the Log form's AI fill and a
// leadership summary's wording, and counted in the
// RateLimit table, so every server instance of the deployment shares one count. Low limits come in through startApp's cfg;
// the scripted model stands in for Azure, so no real model is called.
//
// Most requests here are probes the limits count but that stop before any model call: a question or description too
// short to use (400), or a summary for a quarter whose data has not arrived (400). A 429 is the limit; a 400 got past it.
// A summary is never refused: over a limit it is made with its rule-based wording and no model call (server/ratelimit.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EMAIL, password, startApp, type Client, type Res } from '../helpers/app'
import { defaultScript, FakeLlm, reply, type Script } from '../helpers/fake-llm'
import { serveInstance } from '../helpers/instance'

const MINUTE_QUESTIONS = { error: 'Too many questions in a minute. Wait a moment and ask again.', code: 'RATE_LIMITED' }

const askProbe = (c: Client) => c.post('/api/ask', { question: '?' })
const fillProbe = (c: Client) => c.post('/api/interventions/parse', { description: 'short' })
const summaryProbe = (c: Client) => c.post('/api/summaries', { quarterId: '1999Q1' })
const passed = (r: Res) => expect(r.status, r.text).toBe(400)

/** The AI fill's form, filled from a description by the scripted model. */
const FORM = { type: 'Coaching', other_name: null, team_ids: ['C'], start_date: null, focus_item: null, intended_outcome: null, owner: null, check_in_weeks: null }
const script: Script = (req, n) => (req.jsonSchema?.name === 'log_form' ? reply([], JSON.stringify(FORM)) : defaultScript(req, n))

const retryAfter = (r: Res) => Number(r.headers.get('retry-after'))

describe('the minute limit', () => {
  let app: Awaited<ReturnType<typeof startApp>>
  let llm: FakeLlm
  let hrbp: Client
  let manager: Client
  beforeAll(async () => {
    llm = new FakeLlm(script)
    app = await startApp({ llm, cfg: { aiRateLimitPerMinute: 3, aiRateLimitPerDay: 300 } })
    hrbp = await app.as(EMAIL.hrbp)
    manager = await app.as(EMAIL.manager)
  })
  afterAll(async () => app?.close())
  // Each test starts with no counts.
  beforeEach(async () => {
    await app.db.rateLimit.deleteMany()
  })

  it('answers three questions a minute and refuses the fourth with 429, RATE_LIMITED and Retry-After, before any model call', async () => {
    for (const question of ['What is ImpactLoop?', 'How do check-ins work?', 'What does the Q12 survey measure?']) {
      const r = await hrbp.post('/api/ask', { question })
      expect(r.status, r.text).toBe(200)
    }
    const calls = llm.calls.length
    const refused = await hrbp.post('/api/ask', { question: 'And one question more?' })
    expect(refused.status).toBe(429)
    expect(refused.json).toEqual(MINUTE_QUESTIONS)
    expect(retryAfter(refused)).toBeGreaterThan(0)
    expect(retryAfter(refused)).toBeLessThanOrEqual(60)
    expect(llm.calls.length).toBe(calls)
  })

  it('counts the Log form’s AI fill with Ask, and the fill keeps Ask’s message', async () => {
    expect((await hrbp.post('/api/ask', { question: 'What is ImpactLoop?' })).status).toBe(200)
    const filled = await hrbp.post('/api/interventions/parse', { description: 'Weekly coaching sessions for Mortgage Servicing, starting next Monday.' })
    expect(filled.status, filled.text).toBe(200)
    expect(filled.json.fields).toMatchObject({ type: 'Coaching', team_ids: ['C'] })
    passed(await askProbe(hrbp))
    const refused = await fillProbe(hrbp)
    expect(refused.status).toBe(429)
    expect(refused.json).toEqual(MINUTE_QUESTIONS)
    expect((await askProbe(hrbp)).json).toEqual(MINUTE_QUESTIONS)
  })

  it('counts a Loopy logging description with Ask, and never a date pick, which calls no model (B1)', async () => {
    const logProbe = () => hrbp.post('/api/ask/log-request', { text: 'short' })
    const pickProbe = () => hrbp.post('/api/ask/log-request', { pick: '00000000-0000-4000-8000-000000000000', startDate: '2026-10-26' })
    passed(await askProbe(hrbp))
    passed(await logProbe())
    // A pick past its time is 410 whatever the count, and adds nothing to it.
    for (let i = 0; i < 3; i++) expect((await pickProbe()).status).toBe(410)
    passed(await askProbe(hrbp))
    const refused = await logProbe()
    expect(refused.status).toBe(429)
    expect(refused.json).toEqual(MINUTE_QUESTIONS)
    expect((await pickProbe()).status).toBe(410)
  })

  it('neither counts nor refuses a logging sentence fixed rules read whole, which calls no model (N1)', async () => {
    const read = () => hrbp.post('/api/ask/log-request', { text: 'Coaching for Mortgage Servicing from November 20.' })
    const calls = llm.calls.length
    for (const r of [await read(), await read()]) {
      expect(r.status, r.text).toBe(201)
      expect(r.json.readBy).toBe('rules')
    }
    for (let i = 0; i < 3; i++) passed(await askProbe(hrbp))
    expect((await askProbe(hrbp)).json).toEqual(MINUTE_QUESTIONS)
    expect((await read()).status).toBe(201)
    expect(llm.calls.length).toBe(calls)
    // A sentence the rules do not read whole goes to the fill, which the limit refuses.
    expect((await hrbp.post('/api/ask/log-request', { text: 'Coaching for Mortgage Servicing from November 20, as agreed.' })).json).toEqual(MINUTE_QUESTIONS)
  })

  it('counts a leadership summary’s request too, and over the limit makes the summary with its rule-based wording and no model call', async () => {
    const summary = await hrbp.post('/api/summaries', {})
    expect(summary.status, summary.text).toBe(201)
    passed(await askProbe(hrbp))
    passed(await fillProbe(hrbp))
    // The limit is reached: Ask is refused, while a summary is still made, without calling the model.
    expect((await askProbe(hrbp)).json).toEqual(MINUTE_QUESTIONS)
    const calls = llm.calls.length
    const over = await hrbp.post('/api/summaries', {})
    expect(over.status, over.text).toBe(201)
    expect(llm.calls.length).toBe(calls)
    expect(Object.keys(over.json.wording).sort()).toEqual(['caveats', 'closing', 'intro', 'results'])
    expect((await askProbe(hrbp)).json).toEqual(MINUTE_QUESTIONS)
  })

  it('counts each account on its own', async () => {
    for (let i = 0; i < 3; i++) passed(await askProbe(hrbp))
    expect((await askProbe(hrbp)).status).toBe(429)
    passed(await askProbe(manager))
    passed(await fillProbe(manager))
  })

  it('counts each session on its own: two visitors signed in to one account do not use up each other’s (Q11b)', async () => {
    const visitor = await app.as(EMAIL.hrbp)
    for (let i = 0; i < 3; i++) passed(await askProbe(hrbp))
    expect((await askProbe(hrbp)).json).toEqual(MINUTE_QUESTIONS)
    for (let i = 0; i < 3; i++) passed(await (i % 2 ? fillProbe : askProbe)(visitor))
    expect((await fillProbe(visitor)).json).toEqual(MINUTE_QUESTIONS)
    // One count per session for each limit.
    expect((await app.db.rateLimit.findMany({ where: { key: { startsWith: 'ai-minute:' } } })).map((r) => r.hits).sort()).toEqual([4, 4])
  })

  it('lets exactly the limit through when requests arrive together', async () => {
    const statuses = (await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? fillProbe(hrbp) : askProbe(hrbp))))).map((r) => r.status).sort()
    expect(statuses).toEqual([400, 400, 400, 429, 429, 429, 429, 429])
    const rows = await app.db.rateLimit.findMany({ where: { key: { startsWith: 'ai-minute:' } } })
    expect(rows.map((r) => r.hits)).toEqual([8])
  })

  it('starts a new count once the minute is over', async () => {
    for (let i = 0; i < 3; i++) passed(await fillProbe(hrbp))
    expect((await fillProbe(hrbp)).status).toBe(429)
    // The window ends: as it would a minute later.
    await app.db.rateLimit.updateMany({ where: { key: { startsWith: 'ai-minute:' } }, data: { resetAt: new Date(Date.now() - 1000) } })
    passed(await fillProbe(hrbp))
    const minute = await app.db.rateLimit.findFirstOrThrow({ where: { key: { startsWith: 'ai-minute:' } } })
    expect(minute.hits).toBe(1)
    expect(minute.resetAt.getTime()).toBeGreaterThan(Date.now() + 50_000)
  })

  it('shares one count between two server instances on the same database, as serverless instances do', async () => {
    const other = await serveInstance(app.databaseUrl, app.services.cfg, { llm: new FakeLlm(script) })
    try {
      // The session is in the database too, so the second instance knows the account.
      const there = other.client(hrbp.cookie)
      expect((await there.get('/api/auth/me')).json.user.email).toBe(EMAIL.hrbp)
      passed(await askProbe(hrbp))
      passed(await askProbe(there))
      passed(await fillProbe(hrbp))
      const refused = await fillProbe(there)
      expect(refused.status).toBe(429)
      expect(refused.json).toEqual(MINUTE_QUESTIONS)
      expect((await askProbe(hrbp)).status).toBe(429)
      // A summary over the limit is still counted, and goes on without the model.
      passed(await summaryProbe(there))
      expect((await app.db.rateLimit.findMany({ where: { key: { startsWith: 'ai-minute:' } } })).map((r) => r.hits)).toEqual([6])
    } finally {
      await other.close()
    }
  })

  it('never counts a request that is not signed in, has not accepted the notice, or comes from a role that cannot ask', async () => {
    const visitor = app.client()
    for (const probe of [askProbe, fillProbe, summaryProbe]) {
      const r = await probe(visitor)
      expect(r.status).toBe(401)
      expect(r.json.error).toBe('Please sign in.')
    }
    const reviewer = await app.as(EMAIL.reviewer)
    expect((await askProbe(reviewer)).status).toBe(403)
    expect((await fillProbe(reviewer)).status).toBe(403)
    const leader = await app.as(EMAIL.leader)
    expect((await summaryProbe(leader)).status).toBe(403)
    const unaccepted = app.client()
    await unaccepted.login(EMAIL.managerD, password(EMAIL.managerD), false)
    expect((await askProbe(unaccepted)).status).toBe(428)
    expect(await app.db.rateLimit.count()).toBe(0)
  })

  it('counts Loopy’s card requests per session in the database, which every instance shares (Q11b)', async () => {
    expect((await hrbp.get('/api/ask/actions')).status).toBe(200)
    expect((await hrbp.post('/api/ask/actions', {})).status).toBe(400)
    expect((await (await app.as(EMAIL.hrbp)).get('/api/ask/actions')).status).toBe(200)
    expect((await app.db.rateLimit.findMany({ where: { key: { startsWith: 'ask-actions:' } } })).map((r) => r.hits).sort()).toEqual([1, 2])
  })

  it('keys each count by a hash, never by an email, a name, a user id or a session id', async () => {
    passed(await askProbe(hrbp))
    passed(await fillProbe(manager))
    const rows = await app.db.rateLimit.findMany()
    // A minute's and a day's count for each of the two sessions, and the day's ceiling of each of the two accounts.
    expect(rows).toHaveLength(6)
    const users = await app.db.user.findMany({ where: { email: { in: [EMAIL.hrbp, EMAIL.manager] } } })
    expect(users).toHaveLength(2)
    const sessions = [hrbp, manager].map((c) => decodeURIComponent(c.cookie.slice('impactloop.sid='.length)).slice(2).split('.')[0])
    for (const { key } of rows) {
      // The limit's name and 40 hex digits: no room for an email, a name, a plain id or a session id.
      expect(key).toMatch(/^ai-(minute|day|account-day):[0-9a-f]{40}$/)
      for (const u of users) {
        expect(key).not.toContain(u.email)
        expect(key).not.toContain(u.email.split('@')[0])
        expect(key).not.toContain(`user-${u.id}`)
      }
      for (const sid of sessions) expect(key).not.toContain(sid)
    }
    // Two sessions and two accounts, a key of its own for each limit.
    expect(new Set(rows.map((r) => r.key)).size).toBe(6)
    expect(rows.filter((r) => r.key.startsWith('ai-minute:')).map((r) => r.hits)).toEqual([1, 1])
  })
})

describe('the day limit', () => {
  let app: Awaited<ReturnType<typeof startApp>>
  let hrbp: Client
  beforeAll(async () => {
    app = await startApp({ cfg: { aiRateLimitPerMinute: 100, aiRateLimitPerDay: 2 } })
    hrbp = await app.as(EMAIL.hrbp)
  })
  afterAll(async () => app?.close())

  // The day's own code (N2); the message names the session, whose count it is (Q11b).
  const dayMessage = (hours: string) => ({ error: `This session has reached its limit of 2 AI requests a day. Try again in ${hours}.`, code: 'DAY_LIMIT' })
  const dayHits = async () => (await app.db.rateLimit.findMany({ where: { key: { startsWith: 'ai-day:' } }, orderBy: { key: 'asc' } })).map((r) => r.hits)
  const dayEndsIn = (ms: number) => app.db.rateLimit.updateMany({ where: { key: { startsWith: 'ai-day:' } }, data: { resetAt: new Date(Date.now() + ms) } })

  it('refuses the third AI request of the day on every AI route, naming the limit and the hours left', async () => {
    passed(await askProbe(hrbp))
    passed(await summaryProbe(hrbp))
    const refused = await fillProbe(hrbp)
    expect(refused.status).toBe(429)
    expect(refused.json).toEqual(dayMessage('about 24 hours'))
    expect(retryAfter(refused)).toBeGreaterThan(23 * 3600)
    expect(retryAfter(refused)).toBeLessThanOrEqual(24 * 3600)
    // A summary is never refused: it goes on without the model.
    passed(await summaryProbe(hrbp))
    expect((await askProbe(hrbp)).json).toEqual(dayMessage('about 24 hours'))
  })

  it('pauses Ask as it opens once the day is used, read from the stored count without adding to it (N2)', async () => {
    const before = await dayHits()
    expect((await hrbp.get('/api/ai/status')).json).toEqual({ paused: true, reason: 'day' })
    expect(await dayHits()).toEqual(before)
    // Another account has its own day, and so has another session of this account (Q11b).
    expect((await (await app.as(EMAIL.hrbp2)).get('/api/ai/status')).json).toEqual({ paused: false, reason: null })
    const visitor = await app.as(EMAIL.hrbp)
    expect((await visitor.get('/api/ai/status')).json).toEqual({ paused: false, reason: null })
    passed(await askProbe(visitor))
  })

  it('names the hours left as the day goes on, and counts afresh once it is over', async () => {
    await dayEndsIn(3.5 * 3_600_000)
    expect((await askProbe(hrbp)).json).toEqual(dayMessage('about 4 hours'))
    await dayEndsIn(30 * 60_000)
    const soon = await askProbe(hrbp)
    expect(soon.json).toEqual(dayMessage('about an hour'))
    expect(retryAfter(soon)).toBeGreaterThan(29 * 60)
    expect(retryAfter(soon)).toBeLessThanOrEqual(30 * 60)
    await dayEndsIn(-1000)
    expect((await hrbp.get('/api/ai/status')).json).toEqual({ paused: false, reason: null })
    passed(await askProbe(hrbp))
    expect((await app.db.rateLimit.findFirstOrThrow({ where: { key: { startsWith: 'ai-day:' } } })).hits).toBe(1)
  })

  it('leaves another account its own day', async () => {
    const manager = await app.as(EMAIL.manager)
    passed(await askProbe(manager))
    passed(await fillProbe(manager))
    expect((await askProbe(manager)).status).toBe(429)
  })
})

describe('an account’s day ceiling (Q11b)', () => {
  let app: Awaited<ReturnType<typeof startApp>>
  beforeAll(async () => {
    app = await startApp({ cfg: { aiRateLimitPerMinute: 100, aiRateLimitPerDay: 1 } })
  })
  afterAll(async () => app?.close())

  it('stops an account at three sessions’ day, so signing in again and again cannot run past it; another account keeps its own', async () => {
    // Each sign-in is a new session with a day of its own: three get their one request each.
    for (let i = 0; i < 3; i++) passed(await askProbe(await app.as(EMAIL.hrbp)))
    const refused = await askProbe(await app.as(EMAIL.hrbp))
    expect(refused.status).toBe(429)
    expect(refused.json).toEqual({ error: 'This account has reached its limit of 3 AI requests a day. Try again in about 24 hours.', code: 'DAY_LIMIT' })
    // A summary is never refused: over the ceiling it goes on without the model.
    passed(await summaryProbe(await app.as(EMAIL.hrbp)))
    passed(await askProbe(await app.as(EMAIL.manager)))
  })
})
