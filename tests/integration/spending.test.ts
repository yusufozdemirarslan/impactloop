// AI spending limit (PRD Section 11): spending is estimated from token counts per calendar month,
// administrators are alerted at 50% and 80%, and at the limit Ask and the AI fill pause while every
// other screen keeps its rule-based results. Scripted model only; no live AI calls.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spendMonth } from '../../server/agent/metered'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm, defaultScript } from '../helpers/fake-llm'

// Each scripted call reports 20,000 input and 2,000 output tokens: US$0.08 at the default prices.
const llm = new FakeLlm((req, n) => ({ ...defaultScript(req, n), usage: { input: 20_000, output: 2_000 } }))
let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let admin: Client
const month = spendMonth()
const QUESTION = 'Did weekly one-on-ones on Mortgage Servicing reduce turnover?'

const spend = async () => (await app.db.aiSpend.findUnique({ where: { month } }))?.usd ?? 0
const setSpend = (usd: number) => app.db.aiSpend.upsert({ where: { month }, update: { usd }, create: { month, usd } })
/** The alerts as the administrator receives them (every account holding the role gets each one). */
const alerts = async () => (await app.db.notification.findMany({ where: { kind: 'ai-spend', user: { email: EMAIL.admin } }, orderBy: { id: 'asc' } })).map((n) => n.text)

beforeAll(async () => {
  // The limit as AI_MONTHLY_LIMIT_USD would set it; by default there is none (D195, tested below).
  app = await startApp({ llm, cfg: { aiMonthlyLimitUsd: 100 } })
  hrbp = await app.as(EMAIL.hrbp)
  admin = await app.as(EMAIL.admin)
})
afterAll(async () => app?.close())

describe('PRD Section 11 AI spending limit', () => {
  it('adds each answer’s estimated cost to this month’s total', async () => {
    const before = await spend()
    const r = await hrbp.post('/api/ask', { question: QUESTION })
    expect(r.status).toBe(200)
    const calls = llm.calls.length
    expect(calls).toBeGreaterThan(0)
    expect(await spend()).toBeCloseTo(before + calls * 0.08, 6)
    const data = (await admin.get('/api/admin/data')).json
    expect(data.ai).toMatchObject({ month, limitUsd: 100, paused: false })
    expect(data.ai.spentUsd).toBeCloseTo(calls * 0.08, 6)
  })

  it('alerts administrators once at 50% and once at 80% of the limit', async () => {
    await setSpend(49.99)
    expect((await hrbp.post('/api/ask', { question: 'Did coaching on Consumer Lending make a difference?' })).status).toBe(200)
    await setSpend(79.99)
    expect((await hrbp.post('/api/ask', { question: 'Did the recognition routine on Credit Card Services work?' })).status).toBe(200)
    expect((await hrbp.post('/api/ask', { question: 'Did the work-schedule redesign on Small Business Banking work?' })).status).toBe(200)
    expect(await alerts()).toEqual(['AI spending reached 50% of this month\'s US$100 limit.', 'AI spending reached 80% of this month\'s US$100 limit.'])
    // Every account holding the administrator role: the administrator and the all-roles demo account (D35).
    const adminId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.admin } })).id
    const allRolesId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id
    expect(new Set((await app.db.notification.findMany({ where: { kind: 'ai-spend' } })).map((n) => n.userId))).toEqual(new Set([adminId, allRolesId]))
    // The month is the real one, but the bell dates the alert on the app's clock, like every notice (UX-04).
    const { currentDate } = await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })
    for (const n of await app.db.notification.findMany({ where: { kind: 'ai-spend' } })) expect(n.createdAt.toISOString().slice(0, 10)).toBe(currentDate)
  })

  it('pauses Ask and the AI fill at the limit, while every other screen keeps working', async () => {
    // Drafting a summary's wording is a single AI call; it crosses the limit.
    await setSpend(99.95)
    expect((await hrbp.post('/api/summaries', {})).status).toBe(201)
    expect(await spend()).toBeGreaterThanOrEqual(100)
    expect((await alerts()).at(-1)).toMatch(/reached this month's US\$100 limit\. Ask is paused/)

    const calls = llm.calls.length
    const paused = await hrbp.post('/api/ask', { question: 'Did coaching on Home Equity Lending make a difference?' })
    expect(paused.status).toBe(503)
    expect(paused.json).toMatchObject({ code: 'AI_UNAVAILABLE' })
    expect(paused.json.error).toMatch(/spending limit is reached/)
    const fill = await hrbp.post('/api/interventions/parse', { description: 'Mortgage Servicing started weekly one-on-ones last Monday to improve turnover.' })
    expect(fill.status).toBe(503)
    expect(fill.json.error).toMatch(/spending limit/)
    expect(llm.calls.length).toBe(calls)

    for (const path of ['/api/dashboard', '/api/interventions/IL-1042', '/api/playbook', '/api/teams/C']) expect((await hrbp.get(path)).status, path).toBe(200)
    // Leadership summaries fall back to the rule-based wording.
    const summary = await hrbp.post('/api/summaries', {})
    expect(summary.status).toBe(201)
    expect(summary.json.wording.intro).toMatch(/^This summary covers interventions started by the end of/)
    expect(llm.calls.length).toBe(calls)
    expect((await admin.get('/api/admin/data')).json.ai.paused).toBe(true)
  })

  it('resumes when a new month starts (the total is per calendar month)', async () => {
    await app.db.aiSpend.update({ where: { month }, data: { month: '2000-01' } })
    expect((await hrbp.post('/api/ask', { question: 'Did coaching on Home Equity Lending make a difference?' })).status).toBe(200)
  })
})

describe('no monthly limit by default (D195)', () => {
  it('meters spending but never pauses Ask, and Administration says no limit is set', async () => {
    const open = await startApp({ llm })
    try {
      await open.db.aiSpend.upsert({ where: { month }, update: { usd: 1_000_000 }, create: { month, usd: 1_000_000 } })
      const asker = await open.as(EMAIL.hrbp)
      expect((await asker.get('/api/ai/status')).json).toEqual({ paused: false, reason: null })
      expect((await asker.post('/api/ask', { question: QUESTION })).status).toBe(200)
      const data = (await (await open.as(EMAIL.admin)).get('/api/admin/data')).json
      expect(data.ai).toMatchObject({ month, limitUsd: null, paused: false })
      expect(await open.db.notification.count({ where: { kind: 'ai-spend' } })).toBe(0)
    } finally {
      await open.close()
    }
  })
})
