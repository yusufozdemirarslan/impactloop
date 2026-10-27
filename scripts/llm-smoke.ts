// LLM smoke test: npm run llm:smoke  (prints model, latency and a short reply; never the key)
import { AzureLlm, LlmError } from '../server/agent/llm'
import { config, loadEnv } from '../server/env'

loadEnv()
const llm = new AzureLlm(config())
const model = process.argv[2]
try {
  const r = await llm.chat({ messages: [{ role: 'user', content: 'Reply with exactly: ImpactLoop smoke test OK' }], maxTokens: 400, model })
  console.log(`model:   ${r.model}`)
  console.log(`latency: ${r.latencyMs} ms`)
  console.log(`reply:   ${(r.content ?? '').trim().slice(0, 120)}`)
} catch (e) {
  const err = e as LlmError
  console.error(`LLM smoke test failed (${err.kind ?? 'error'}): ${err.message}`)
  if (err.kind === 'auth') console.error('Check GW_AZURE_OPENAI_KEY in .env; the key may be invalid or expired.')
  if (err.kind === 'config') console.error('Set AZURE_OPENAI_ENDPOINT and GW_AZURE_OPENAI_KEY in .env.')
  process.exit(1)
}
