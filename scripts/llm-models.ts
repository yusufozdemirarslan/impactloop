// Lists the chat deployments the key can use: npm run llm:models
// Deployment names come from the access guide (docs/api/ in tag v1-live); each is probed with a tiny request.
import { AzureLlm } from '../server/agent/llm'
import { config, loadEnv } from '../server/env'

loadEnv()
const cfg = config()
const llm = new AzureLlm(cfg)
const DEPLOYMENTS = ['gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'gpt-5-pro']
console.log(`endpoint: ${cfg.azureEndpoint}`)
for (const model of DEPLOYMENTS) {
  try {
    const r = await llm.chat({ messages: [{ role: 'user', content: 'Reply with: ok' }], maxTokens: 300, model })
    console.log(`  ${model.padEnd(13)} available  ${String(r.latencyMs).padStart(6)} ms  ${model === 'gpt-5-pro' ? '(Responses API)' : '(Chat Completions)'}`)
  } catch (e) {
    console.log(`  ${model.padEnd(13)} unavailable: ${(e as Error).message.slice(0, 80)}`)
  }
}
console.log(`configured: LLM_MODEL=${cfg.model}, LLM_FALLBACK_MODEL=${cfg.fallbackModel}`)
