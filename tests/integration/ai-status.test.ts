// What Ask and the Log form hear as they open (B17, D140): GET /api/ai/status says whether the AI is paused, and why, as
// far as the server knows without calling the model: no key or endpoint, this month's spending limit, or the last call's
// outage (the AI service rejected our credentials or was unavailable), which the meter remembers for two minutes or until
// a call gets an answer, apart from a failure Ask passes over. Scripted models only; no live AI calls.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { LlmError, type LlmErrorKind, type LlmRequest } from '../../server/agent/llm'
import { FAILURE_MEMORY_MS, spendMonth } from '../../server/agent/metered'
import { ASK_PAUSED, FILL_PAUSED } from '../../shared/ai'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm, defaultScript, reply } from '../helpers/fake-llm'

/** What the fill's reply fills: one menu option on Mortgage Servicing. */
const FIELDS = { type: 'Weekly one-on-ones', other_name: null, team_ids: ['C'], start_date: null, focus_item: null, intended_outcome: null, owner: null, check_in_weeks: null }
const NOT_PAUSED = { paused: false, reason: null }

/** How the next model calls end: with a failure of this kind, or else with an answer. */
let failWith: LlmErrorKind | null = null
/** Which calls end so: every call, unless a test picks some. */
let failing: (req: LlmRequest) => boolean = () => true
/** Whether the AI review passes an explanation. */
let reviewPasses = true
const llm = new FakeLlm((req, n) => {
  if (failWith && failing(req)) throw new LlmError(failWith, `Scripted ${failWith} failure.`)
  if (req.jsonSchema?.name === 'review' && !reviewPasses) return reply([], JSON.stringify({ pass: false, issues: ['Overstates the result.'] }))
  return req.jsonSchema?.name === 'log_form' ? reply([], JSON.stringify(FIELDS)) : defaultScript(req, n)
})
let app: Awaited<ReturnType<typeof startApp>>
let manager: Client
let hrbp: Client

beforeAll(async () => {
  // A limit set as AI_MONTHLY_LIMIT_USD would set it; by default there is none (D195).
  app = await startApp({ llm, cfg: { aiMonthlyLimitUsd: 100 } })
  manager = await app.as(EMAIL.manager)
  hrbp = await app.as(EMAIL.hrbp)
})
afterEach(() => {
  failWith = null
  failing = () => true
  reviewPasses = true
  vi.restoreAllMocks()
})
afterAll(async () => app?.close())

/** The status as `c` reads it. */
async function status(c: Client) {
  const r = await c.get('/api/ai/status')
  expect(r.status).toBe(200)
  return r.json
}
/** One AI fill, which makes one model call. */
const fill = (c: Client) => c.post('/api/interventions/parse', { description: 'Weekly one-on-ones on Mortgage Servicing from next Monday, to help with turnover.' })

describe('B17 the AI’s status, read before anything is asked or described', () => {
  it('reports no pause while the AI service answers, says nothing else, and calls no model', async () => {
    const calls = llm.calls.length
    const r = await manager.get('/api/ai/status')
    expect(r.status).toBe(200)
    expect(r.json).toEqual(NOT_PAUSED)
    // No spending figure, message or anything else.
    expect(Object.keys(r.json)).toEqual(['paused', 'reason'])
    expect(llm.calls).toHaveLength(calls)
  })

  it('remembers a call the AI service refused for our credentials or could not answer, by the cause the fill gives, until a call gets an answer', async () => {
    // Every failure Ask and the fill call an outage, which reaches the meter after the client's retries and fallback model.
    for (const [kind, reason] of [['auth', 'auth'], ['rate', 'down'], ['timeout', 'down'], ['server', 'down'], ['network', 'down'], ['bad_request', 'down'], ['empty', 'down']] as const) {
      failWith = kind
      expect((await fill(manager)).json, kind).toEqual({ error: FILL_PAUSED[reason], code: 'AI_UNAVAILABLE' })
      const calls = llm.calls.length
      expect(await status(manager), kind).toEqual({ paused: true, reason })
      // Every signed-in reader hears it, with no model call.
      expect(await status(hrbp), kind).toEqual({ paused: true, reason })
      expect(llm.calls, kind).toHaveLength(calls)
      failWith = null
      expect((await fill(manager)).status, kind).toBe(200)
      expect(await status(manager), kind).toEqual(NOT_PAUSED)
    }
  })

  it('remembers the failure of any call: a question’s, as Ask words it, and a summary’s wording, which falls back to the rule-based one', async () => {
    failWith = 'server'
    expect((await hrbp.post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })).json).toEqual({ error: ASK_PAUSED.down, code: 'AI_UNAVAILABLE' })
    expect(await status(hrbp)).toEqual({ paused: true, reason: 'down' })
    failWith = 'auth'
    const summary = await hrbp.post('/api/summaries', {})
    expect(summary.status).toBe(201)
    expect(summary.json.wording.intro).toMatch(/^This summary covers interventions started by the end of/)
    expect(await status(hrbp)).toEqual({ paused: true, reason: 'auth' })
    failWith = null
    expect((await hrbp.post('/api/summaries', {})).status).toBe(201)
    expect(await status(hrbp)).toEqual(NOT_PAUSED)
  })

  it('keeps no outage from a call Ask passes over, its AI review or its rewrite, once the question is answered', async () => {
    // The AI review fails after the client's retries and fallback model: Ask shows the explanation the fixed checks passed.
    failWith = 'timeout'
    failing = (req) => req.jsonSchema?.name === 'review'
    const reviewed = await hrbp.post('/api/ask', { question: 'Have the weekly one-on-ones on Mortgage Servicing made a difference to turnover?' })
    expect(reviewed.status).toBe(200)
    expect(reviewed.json).toMatchObject({ checkStatus: 'passed', explanationSource: 'ai' })
    expect(await status(hrbp)).toEqual(NOT_PAUSED)
    // The review finds a problem and the rewrite fails: Ask shows the rule-based explanation.
    reviewPasses = false
    failing = (req) => !req.tools?.length && !req.jsonSchema
    const rewritten = await hrbp.post('/api/ask', { question: 'Did turnover on Mortgage Servicing fall after the weekly one-on-ones began?' })
    expect(rewritten.status).toBe(200)
    expect(rewritten.json).toMatchObject({ checkStatus: 'rule-based-only', explanationSource: 'rule-based' })
    expect(await status(hrbp)).toEqual(NOT_PAUSED)
    expect(await status(manager)).toEqual(NOT_PAUSED)
  })

  it('forgets an outage when the service answers at all, even when its safety filter refuses a description (no outage, D85)', async () => {
    failWith = 'timeout'
    await fill(hrbp)
    expect(await status(hrbp)).toEqual({ paused: true, reason: 'down' })
    failWith = 'filtered'
    expect((await fill(hrbp)).json).toEqual({ error: 'The AI could not fill the form. Fill it in directly.' })
    expect(await status(hrbp)).toEqual(NOT_PAUSED)
  })

  it('forgets an outage two minutes after the call, with no call since', async () => {
    expect(FAILURE_MEMORY_MS).toBe(120_000)
    failWith = 'auth'
    await fill(hrbp)
    failWith = null
    const failed = Date.now()
    const clock = vi.spyOn(Date, 'now')
    clock.mockReturnValue(failed + FAILURE_MEMORY_MS - 5_000)
    expect(await status(hrbp)).toEqual({ paused: true, reason: 'auth' })
    clock.mockReturnValue(failed + FAILURE_MEMORY_MS + 1_000)
    expect(await status(hrbp)).toEqual(NOT_PAUSED)
  })

  it('reports this month’s spending limit ahead of a remembered outage, and the outage again below the limit', async () => {
    const month = spendMonth()
    failWith = 'server'
    await fill(hrbp)
    failWith = null
    await app.db.aiSpend.upsert({ where: { month }, update: { usd: app.services.cfg.aiMonthlyLimitUsd }, create: { month, usd: app.services.cfg.aiMonthlyLimitUsd } })
    try {
      const calls = llm.calls.length
      expect(await status(hrbp)).toEqual({ paused: true, reason: 'limit' })
      // At the limit no call is made, so none can answer or fail.
      expect((await fill(hrbp)).json).toEqual({ error: FILL_PAUSED.limit, code: 'AI_UNAVAILABLE' })
      expect(llm.calls).toHaveLength(calls)
    } finally {
      await app.db.aiSpend.update({ where: { month }, data: { usd: 0 } })
    }
    expect(await status(hrbp)).toEqual({ paused: true, reason: 'down' })
  })

  it('reports the AI service as not configured to every signed-in role, and nothing to a signed-out reader', async () => {
    const offLlm = new FakeLlm(defaultScript, false)
    const off = await startApp({ llm: offLlm, cfg: { aiMonthlyLimitUsd: 100 } })
    try {
      for (const email of Object.values(EMAIL)) expect(await status(await off.as(email)), email).toEqual({ paused: true, reason: 'config' })
      expect((await off.client().get('/api/ai/status')).status).toBe(401)
      // At this month's spending limit as well, the limit comes first, in the status, a fill and a question alike.
      const month = spendMonth()
      await off.db.aiSpend.upsert({ where: { month }, update: { usd: off.services.cfg.aiMonthlyLimitUsd }, create: { month, usd: off.services.cfg.aiMonthlyLimitUsd } })
      const reader = await off.as(EMAIL.manager)
      expect(await status(reader)).toEqual({ paused: true, reason: 'limit' })
      expect((await fill(reader)).json).toEqual({ error: FILL_PAUSED.limit, code: 'AI_UNAVAILABLE' })
      expect((await reader.post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })).json).toEqual({ error: ASK_PAUSED.limit, code: 'AI_UNAVAILABLE' })
      expect(offLlm.calls).toHaveLength(0)
    } finally {
      await off.close()
    }
  })

  it('takes at most 120 reads a minute from one session, from a budget of its own; Ask’s reads and other sessions still read', async () => {
    const flood = await app.as(EMAIL.managerD)
    const statuses: number[] = []
    for (let i = 0; i < 120; i++) statuses.push((await flood.get('/api/ai/status')).status)
    expect(statuses).toEqual(Array(120).fill(200))
    const over = await flood.get('/api/ai/status')
    expect(over.status).toBe(429)
    expect(over.json).toEqual({ error: 'Too many requests in a minute. Wait a moment and try again.', code: 'RATE_LIMITED' })
    expect((await flood.get('/api/ask/suggestions')).status).toBe(200)
    expect((await (await app.as(EMAIL.managerD)).get('/api/ai/status')).status).toBe(200)
  })
})
