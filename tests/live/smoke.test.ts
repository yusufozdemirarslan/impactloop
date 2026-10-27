// Live model smoke test: the configured deployment answers (never prints the key).
import { describe, expect, it } from 'vitest'
import { AzureLlm } from '../../server/agent/llm'
import { config, loadEnv } from '../../server/env'

loadEnv()

describe('live model', () => {
  it('the configured model answers a short prompt', async () => {
    const cfg = config()
    expect(cfg.azureKey, 'GW_AZURE_OPENAI_KEY must be set in .env').not.toBe('')
    const r = await new AzureLlm(cfg).chat({ messages: [{ role: 'user', content: 'Reply with exactly: ImpactLoop smoke test OK' }], maxTokens: 400 })
    expect(r.model).toBe(cfg.model)
    expect(r.content ?? '').toMatch(/smoke test ok/i)
    expect(r.latencyMs).toBeLessThan(60_000)
  })
})
