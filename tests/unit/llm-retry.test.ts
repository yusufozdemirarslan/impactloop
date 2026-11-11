// The AI client under load (PRD Section 11 risk "AI outage"): a rate limit waits as long as the service
// asks and retries, then falls back to the second model; an invalid key fails at once. No network: fetch is stubbed.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AzureLlm, LlmError } from '../../server/agent/llm'
import { config } from '../../server/env'

const cfg = { ...config(), azureEndpoint: 'https://ai.example.invalid', azureKey: 'test-key-not-real', model: 'primary-model', fallbackModel: 'fallback-model' }
const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: 'Hello.' } }], usage: { prompt_tokens: 10, completion_tokens: 2 } }), { status: 200 })
const limited = () => new Response(JSON.stringify({ error: { message: 'Rate limit reached.' } }), { status: 429, headers: { 'retry-after-ms': '5' } })
const deploymentOf = (url: string) => /deployments\/([^/]+)\//.exec(url)?.[1]

function stub(reply: (deployment: string, n: number) => Response) {
  const seen: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const d = deploymentOf(url)!
      seen.push(d)
      return reply(d, seen.length)
    }),
  )
  return seen
}

describe('AzureLlm retries', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('waits and retries a rate-limited call on the same model', async () => {
    const seen = stub((_d, n) => (n < 3 ? limited() : ok()))
    const r = await new AzureLlm(cfg).chat({ messages: [{ role: 'user', content: 'Hi' }] })
    expect(r).toMatchObject({ model: 'primary-model', content: 'Hello.' })
    expect(seen).toEqual(['primary-model', 'primary-model', 'primary-model'])
  })

  it('moves to the fallback model after four rate-limited tries', async () => {
    const seen = stub((d) => (d === 'primary-model' ? limited() : ok()))
    const r = await new AzureLlm(cfg).chat({ messages: [{ role: 'user', content: 'Hi' }] })
    expect(r.model).toBe('fallback-model')
    expect(seen.filter((d) => d === 'primary-model')).toHaveLength(4)
  }, 30_000)

  it('fails at once on an invalid key, with no retry and no fallback', async () => {
    const seen = stub(() => new Response(JSON.stringify({ error: { message: 'Access denied.' } }), { status: 401 }))
    const e = await new AzureLlm(cfg).chat({ messages: [{ role: 'user', content: 'Hi' }] }).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(LlmError)
    expect((e as LlmError).kind).toBe('auth')
    expect(seen).toEqual(['primary-model'])
  })

  it('asks a reply cut off at a lower output limit again once at the full limit, counting both calls (SP)', async () => {
    const bodies: { max_completion_tokens: number }[] = []
    const cut = { choices: [{ finish_reason: 'length', message: { content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'final_answer', arguments: '{"answer_type":"general","intervention_ids":["IL-0' } }] } }], usage: { prompt_tokens: 10, completion_tokens: 1200, prompt_tokens_details: { cached_tokens: 8 } } }
    const whole = { choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'b', type: 'function', function: { name: 'final_answer', arguments: '{}' } }] } }], usage: { prompt_tokens: 10, completion_tokens: 1300, prompt_tokens_details: { cached_tokens: 8 } } }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body))
        return new Response(JSON.stringify(bodies.length === 1 ? cut : whole), { status: 200 })
      }),
    )
    const r = await new AzureLlm(cfg).chat({ messages: [], maxTokens: 1200 })
    expect(bodies.map((b) => b.max_completion_tokens)).toEqual([1200, cfg.llmMaxOutputTokens])
    expect(r.toolCalls[0].function.arguments).toBe('{}')
    expect(r.usage).toEqual({ input: 20, output: 2500, cached: 16 })
    // All of a reply spent reasoning is no outage either: asked again, not called empty.
    bodies.length = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body))
        return bodies.length === 1 ? new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '' } }] }), { status: 200 }) : ok()
      }),
    )
    expect((await new AzureLlm(cfg).chat({ messages: [], maxTokens: 600 })).content).toBe('Hello.')
    expect(bodies).toHaveLength(2)
  })

  it('does not ask again a reply cut off at the full limit', async () => {
    const seen = stub(() => new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: 'Hello' } }] }), { status: 200 }))
    expect((await new AzureLlm(cfg).chat({ messages: [] })).content).toBe('Hello')
    expect(seen).toEqual(['primary-model'])
  })

  it('reports the prompt tokens served from the cache, when the service gives them', async () => {
    stub(() => new Response(JSON.stringify({ choices: [{ message: { content: 'Hello.' } }], usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 } } }), { status: 200 }))
    expect((await new AzureLlm(cfg).chat({ messages: [] })).usage).toEqual({ input: 10, output: 2, cached: 4 })
    stub(ok)
    expect((await new AzureLlm(cfg).chat({ messages: [] })).usage).toEqual({ input: 10, output: 2, cached: 0 })
  })
})
