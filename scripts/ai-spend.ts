// Real AI spending on this computer, by month: npm run ai:spend [ledger file]
// Every call the app's meter makes through the real Azure client is logged in reports/ai-spend.jsonl, whichever database
// metered it: the app, the end-to-end and live tests, and the eval. Figures are estimates at the configured token prices,
// not the Azure bill; the smoke and model-listing scripts (npm run llm:*) are not metered.
import { existsSync, readFileSync } from 'node:fs'
import { SPEND_LEDGER, spendByMonth } from '../server/agent/metered'

const file = process.argv[2] ?? SPEND_LEDGER
if (!existsSync(file)) {
  console.log(`No AI spending logged yet (${file} does not exist).`)
  process.exit(0)
}
const months = spendByMonth(readFileSync(file, 'utf8').split('\n'))
const usd = (n: number) => `US$${n.toFixed(2)}`
const calls = (n: number) => `${n} ${n === 1 ? 'call' : 'calls'}`
console.log(`AI spending by month, from ${file} (estimates, not a bill):`)
for (const m of months) {
  const envs = Object.entries(m.byEnv)
    .sort((a, b) => b[1] - a[1])
    .map(([env, v]) => `${env} ${usd(v)}`)
    .join(', ')
  console.log(`  ${m.month}  ${usd(m.usd).padStart(9)}  ${calls(m.calls).padStart(11)}  (${envs})`)
}
const total = months.reduce((t, m) => ({ usd: t.usd + m.usd, calls: t.calls + m.calls }), { usd: 0, calls: 0 })
console.log(`Total: ${usd(total.usd)} over ${calls(total.calls)}.`)
