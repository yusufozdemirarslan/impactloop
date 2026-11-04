// Chooses LLM_MODEL by test (npm run llm:choose [-- --write]): six ground-truth questions through the
// two strongest deployments; the more accurate model wins, the faster one on a tie.
import { readFileSync, writeFileSync } from 'node:fs'
import { ask } from '../server/agent/agent'
import { AzureLlm, type LlmClient, type LlmRequest } from '../server/agent/llm'
import { loadAuthUser } from '../server/auth'
import { createDb } from '../server/db'
import { config, loadEnv } from '../server/env'
import { Services } from '../server/services'
import { databaseExists, dropDatabase, withDatabase } from './db-admin'
import { start } from './local-db'
import { copyTemplate, TEMPLATE_URL } from './test-databases'

loadEnv()
const cfg = config()
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const CANDIDATES = args.length ? args : ['gpt-5.4', 'gpt-5-pro']
const IDS = ['IL-1042', 'IL-1043', 'IL-1044', 'IL-0984', 'IL-1051', 'IL-1077']
const truth = JSON.parse(readFileSync('data/ground_truth.json', 'utf8'))
const cases = IDS.map((id) => truth.decisions.find((d: { decision: string }) => d.decision === id))

class FixedModel implements LlmClient {
  constructor(
    private inner: AzureLlm,
    readonly primary: string,
  ) {}
  readonly fallback = ''
  available() {
    return this.inner.available()
  }
  chat(req: LlmRequest) {
    return this.inner.chat({ ...req, model: this.primary })
  }
}

await start()
if (!(await databaseExists(TEMPLATE_URL))) {
  console.error('Run the integration tests once (npm run test:integration) to build the seeded template database on the local cluster first.')
  process.exit(1)
}

const results: { model: string; correct: number; avgMs: number; rows: string[] }[] = []
for (const model of CANDIDATES) {
  // Each model gets its own copy of the seeded test database on the local cluster, dropped once it is done (and first,
  // should a stopped run have left one under the same name).
  const name = `impactloop_choose_${model.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`.slice(0, 63)
  await dropDatabase(withDatabase(TEMPLATE_URL, name))
  const url = await copyTemplate(name)
  const db = createDb(url)
  const s = new Services(db, cfg, new FixedModel(new AzureLlm(cfg), model))
  const hrbp = (await db.user.findUnique({ where: { email: 'jordan.ellery@example.com' } }))!
  await db.user.update({ where: { id: hrbp.id }, data: { noticeAcceptedAt: new Date() } })
  const user = (await loadAuthUser(db, hrbp.id))!
  let correct = 0
  let total = 0
  const rows: string[] = []
  for (const c of cases) {
    const started = Date.now()
    let ok = false
    let got = ''
    try {
      const a = await ask(s, user, c.question)
      const v = a.verdicts.find((x: { interventionId: string }) => x.interventionId === c.decision)
      const st = v?.assessment
      ok = !!st && st.state === c.expected_state && (st.label ?? st.stateLabel) === c.expected_verdict && st.tier === c.expected_tier && (st.confidence ?? null) === c.expected_confidence && a.checkStatus !== 'withheld'
      got = st ? `${st.label ?? st.stateLabel}, Tier ${st.tier}${st.confidence ? `, ${st.confidence}` : ''} (${a.answerType}, ${a.checkStatus})` : `no verdict for ${c.decision} (${a.answerType})`
    } catch (e) {
      got = `error: ${(e as Error).message.slice(0, 80)}`
    }
    const ms = Date.now() - started
    total += ms
    if (ok) correct++
    rows.push(`  ${ok ? 'ok  ' : 'MISS'} ${c.decision} ${String(ms).padStart(7)} ms  ${got}`)
    console.log(`${model} ${rows[rows.length - 1]}`)
  }
  results.push({ model, correct, avgMs: Math.round(total / cases.length), rows })
  await db.$disconnect()
  await dropDatabase(url)
}

console.log('\nModel        correct  avg latency')
for (const r of results) console.log(`${r.model.padEnd(12)} ${r.correct}/${cases.length}      ${r.avgMs} ms`)
const winner = [...results].sort((a, b) => b.correct - a.correct || a.avgMs - b.avgMs)[0]
const fallback = winner.model === 'gpt-5.4' ? 'gpt-5' : 'gpt-5.4'
console.log(`\nWinner: ${winner.model} (${winner.correct}/${cases.length} correct, ${winner.avgMs} ms average). Fallback: ${fallback}.`)
if (process.argv.includes('--write')) {
  const env = readFileSync('.env', 'utf8')
  const set = (text: string, key: string, value: string) => (new RegExp(`^${key}=.*$`, 'm').test(text) ? text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`) : `${text.trimEnd()}\n${key}=${value}\n`)
  writeFileSync('.env', set(set(env, 'LLM_MODEL', winner.model), 'LLM_FALLBACK_MODEL', fallback))
  console.log('Updated LLM_MODEL and LLM_FALLBACK_MODEL in .env.')
}
