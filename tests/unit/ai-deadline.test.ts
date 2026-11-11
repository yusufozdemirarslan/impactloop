// The AI request deadline (server/agent/llm.ts, AI_REQUEST_DEADLINE_MS, 270 s on Vercel): each model call gets at most the
// time the request has left and none starts in its last five seconds, so a slow AI service ends as an ordinary timeout
// inside the function's 300 s limit instead of LLM_TIMEOUT_MS, a retry and the fallback model one after another. No
// network: fetch is stubbed with a service that answers nothing until the client aborts the call, as a real fetch does.
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aiDeadline, AzureLlm, LlmError, withAiDeadline } from '../../server/agent/llm'
import { config } from '../../server/env'

const base = { ...config(), azureEndpoint: 'https://ai.example.invalid', azureKey: 'test-key-not-real', model: 'primary-model', fallbackModel: 'fallback-model' }
const question = { messages: [{ role: 'user' as const, content: 'Hi' }] }
const deploymentOf = (url: string) => /deployments\/([^/]+)\//.exec(url)?.[1] ?? url

/** Stubs fetch with a service that never answers: each call ends only when its signal aborts it. Returns the calls made. */
function silentService() {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      calls.push(deploymentOf(url))
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        if (!signal) return reject(new Error('The client sent no abort signal.'))
        if (signal.aborted) return reject(signal.reason)
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    }),
  )
  return calls
}

/** Stubs fetch with a service that fails every call at once with a server error. */
function failingService() {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(deploymentOf(url))
      return new Response(JSON.stringify({ error: { message: 'Service unavailable.' } }), { status: 503 })
    }),
  )
  return calls
}

async function timed<T>(fn: () => Promise<T>) {
  const started = Date.now()
  const result = await fn().then(
    (value) => ({ value, error: undefined as unknown }),
    (error: unknown) => ({ value: undefined, error }),
  )
  return { ...result, ms: Date.now() - started }
}

describe('the AI request deadline', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('ends a call the service never answers at the deadline, as a timeout, with no retry and no fallback call', { timeout: 20_000 }, async () => {
    const calls = silentService()
    const llm = new AzureLlm({ ...base, llmTimeoutMs: 45_000 })
    const r = await timed(() => withAiDeadline(5_500, () => llm.chat(question)))
    expect(r.error).toBeInstanceOf(LlmError)
    expect((r.error as LlmError).kind).toBe('timeout')
    expect(r.error).toMatchObject({ message: 'The AI service took too long to answer.' })
    expect(calls).toEqual(['primary-model'])
    // About the deadline: the call ran until it, and LLM_TIMEOUT_MS (45 s, then a retry and the fallback) never came into play.
    expect(r.ms).toBeGreaterThanOrEqual(5_400)
    expect(r.ms).toBeLessThan(8_000)
  })

  it('starts no call when less than five seconds are left', async () => {
    const calls = silentService()
    const r = await timed(() => withAiDeadline(4_000, () => new AzureLlm({ ...base, llmTimeoutMs: 45_000 }).chat(question)))
    expect((r.error as LlmError).kind).toBe('timeout')
    expect(calls).toEqual([])
    expect(r.ms).toBeLessThan(1_000)
  })

  it('never runs past a deadline it is set inside: a model call within an Ask request keeps to that request’s (G4)', async () => {
    const calls = silentService()
    const r = await timed(() => withAiDeadline(4_000, () => withAiDeadline(60_000, () => new AzureLlm({ ...base, llmTimeoutMs: 200 }).chat(question))))
    expect((r.error as LlmError).kind).toBe('timeout')
    expect(calls).toEqual([])
  })

  it('starts no retry, and no wait for one, that would fall in the last five seconds', async () => {
    const calls = failingService()
    const r = await timed(() => withAiDeadline(5_500, () => new AzureLlm({ ...base, llmTimeoutMs: 45_000 }).chat(question)))
    expect((r.error as LlmError).kind).toBe('server')
    // The primary model once, with no 800 ms wait for a retry (after it, the fallback would have had under five seconds and
    // never started); the fallback still had five seconds, so it was tried once.
    expect(calls).toEqual(['primary-model', 'fallback-model'])
    expect(r.ms).toBeLessThan(800)
  })

  it('is set per request by the aiDeadline middleware; with 0 the client times out, retries and falls back as before', { timeout: 20_000 }, async () => {
    const calls = silentService()
    const llm = new AzureLlm({ ...base, llmTimeoutMs: 200 })
    const through = (ms: number) => {
      let chat: Promise<unknown> | undefined
      aiDeadline(ms)({} as ExpressRequest, {} as ExpressResponse, () => {
        chat = llm.chat(question)
      })
      return chat!
    }
    // A 4 s deadline is under the five seconds a call needs, so the request's call never starts.
    await expect(through(4_000)).rejects.toMatchObject({ kind: 'timeout' })
    expect(calls).toEqual([])
    // No deadline: each model is tried twice, each try ending at LLM_TIMEOUT_MS (200 ms here).
    const r = await timed(() => through(0))
    expect((r.error as LlmError).kind).toBe('timeout')
    expect(calls).toEqual(['primary-model', 'primary-model', 'fallback-model', 'fallback-model'])
    expect(r.ms).toBeGreaterThanOrEqual(2_000)
  })
})
