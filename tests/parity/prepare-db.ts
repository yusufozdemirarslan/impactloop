// Database for the parity suite and the design-review screenshots: a fresh seed plus the demo account's stored Ask
// conversations (fixtures/ask-conversations.json, saved from an end-to-end run), so every screen, Ask included, renders
// from local data with no model call. It is built from scratch on every run (a few seconds) rather than copied from a
// kept seed, so it always follows the current migrations, seed code, data and reference files, and a re-record
// (npm run parity:rerecord) never records stale data. Usage: npx tsx tests/parity/prepare-db.ts db/<target>.db
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createDb } from '../../server/db'
import { DEMO_ACCOUNTS } from '../../server/services/accounts'

/** An AgentQuery row as SQLite stored it (booleans as 0 or 1), without its user. */
interface StoredTurn {
  id: number
  conversationId: string
  question: string
  answerType: string
  answer: string
  model: string | null
  toolsCalled: string
  latencyMs: number
  cacheKey: string
  fromCache: number
  checkStatus: string
  checkNotes: string | null
  retracted: number
  correctedExplanation: string | null
  createdAt: string
}

const target = process.argv[2]
if (!target || !/^db\/[\w-]+\.db$/.test(target) || target === 'db/impactloop.db') {
  console.error('Usage: npx tsx tests/parity/prepare-db.ts db/<scratch>.db (never db/impactloop.db)')
  process.exit(1)
}

// reset-db wipes the target and seeds it; APP_ENV=development seeds the demo account and the approved example summary,
// as a local install has.
const reset = spawnSync('npx tsx scripts/reset-db.ts', { shell: true, stdio: 'inherit', env: { ...process.env, DATABASE_URL: `file:./${target}`, APP_ENV: 'development' } })
if (reset.status !== 0) process.exit(1)
const db = createDb(`file:./${target}`)
const demo = await db.user.findFirstOrThrow({ where: { email: DEMO_ACCOUNTS[0].email } })
const turns = JSON.parse(readFileSync(new URL('./fixtures/ask-conversations.json', import.meta.url), 'utf8')) as StoredTurn[]
for (const t of turns) {
  await db.agentQuery.create({ data: { ...t, userId: demo.id, fromCache: Boolean(t.fromCache), retracted: Boolean(t.retracted), createdAt: new Date(t.createdAt) } })
}
await db.$disconnect()
console.log(`Built ${target}: seed plus ${turns.length} stored Ask answers for the demo account.`)
