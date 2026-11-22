// The AI request deadline on the three AI routes (AI_REQUEST_DEADLINE_MS, 270 s on Vercel; aiDeadline in
// server/routes/ask.ts and summaries.ts): with the Azure client and an AI service that never answers, each request ends at
// its deadline with the answer it gives any AI timeout, not after LLM_TIMEOUT_MS (60 s here) followed by a retry and the
// fallback model, which would outlast the 60 s test timeout. fetch is stubbed for the AI service's address only (a
// .invalid host, with a made-up key), so the test's own requests to the app pass through and no real model is called.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ASK_PAUSED, FILL_PAUSED } from '../../shared/ai'
import { AzureLlm } from '../../server/agent/llm'
import { config } from '../../server/env'
import { templateWording } from '../../server/routes/summaries'
import { EMAIL, startApp, type Client } from '../helpers/app'

const AI = 'https://ai.example.invalid'
const DEADLINE_MS = 6_000
const realFetch = globalThis.fetch
let aiCalls = 0

/** The AI service: it answers nothing, and a call ends only when the client aborts it, as a real fetch does. */
function silentAi(init?: RequestInit) {
  aiCalls += 1
  return new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal
    if (!signal) return reject(new Error('The client sent no abort signal.'))
    if (signal.aborted) return reject(signal.reason)
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

async function timed<T>(fn: () => Promise<T>) {
  const started = Date.now()
  const value = await fn()
  return { value, ms: Date.now() - started }
}

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
beforeAll(async () => {
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => (String(input instanceof Request ? input.url : input).startsWith(AI) ? silentAi(init) : realFetch(input, init)))
  const llm = new AzureLlm({ ...config(), azureEndpoint: AI, azureKey: 'test-key-not-real', model: 'primary-model', fallbackModel: 'fallback-model', llmTimeoutMs: 60_000 })
  app = await startApp({ llm, cfg: { aiRequestDeadlineMs: DEADLINE_MS } })
  hrbp = await app.as(EMAIL.hrbp)
  // Built before any clock starts, so each request spends its deadline waiting on the model.
  await app.services.data.engine()
  await app.services.data.engineAsOf('2026Q3')
})
afterAll(async () => {
  await app?.close()
  vi.unstubAllGlobals()
})

describe('the AI request deadline on the AI routes', () => {
  it('ends the Log form’s AI fill at the deadline, saying the AI is unavailable', { timeout: 30_000 }, async () => {
    aiCalls = 0
    const { value: r, ms } = await timed(() => hrbp.post('/api/interventions/parse', { description: 'Weekly coaching sessions for Mortgage Servicing, starting next Monday.' }))
    expect(r.status).toBe(503)
    expect(r.json).toEqual({ error: FILL_PAUSED.down, code: 'AI_UNAVAILABLE' })
    // One call, which ran until the deadline: no retry and no fallback model after it.
    expect(aiCalls).toBe(1)
    expect(ms).toBeGreaterThanOrEqual(DEADLINE_MS - 1_000)
    expect(ms).toBeLessThan(DEADLINE_MS + 4_000)
  })

  it('ends a question at the deadline: Ask says the AI is unavailable, and its audit row names a timeout', { timeout: 30_000 }, async () => {
    aiCalls = 0
    const { value: r, ms } = await timed(() => hrbp.post('/api/ask', { question: 'What is ImpactLoop?' }))
    expect(r.status).toBe(503)
    expect(r.json).toEqual({ error: ASK_PAUSED.down, code: 'AI_UNAVAILABLE' })
    expect(aiCalls).toBe(1)
    expect(ms).toBeLessThan(DEADLINE_MS + 4_000)
    const audit = await app.db.auditLog.findFirstOrThrow({ where: { action: 'ask failed' }, orderBy: { id: 'desc' } })
    expect(JSON.parse(audit.detail!)).toMatchObject({ kind: 'timeout' })
  })

  it('ends a leadership summary’s wording at the deadline and keeps the rule-based wording', { timeout: 30_000 }, async () => {
    aiCalls = 0
    const { value: r, ms } = await timed(() => hrbp.post('/api/summaries', {}))
    expect(r.status, r.text).toBe(201)
    expect(r.json.wording).toEqual(templateWording(r.json.facts))
    expect(aiCalls).toBe(1)
    expect(ms).toBeLessThan(DEADLINE_MS + 4_000)
  })
})
