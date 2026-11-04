// Database for the parity suite and the design-review screenshots: a fresh seed plus the demo account's stored Ask
// conversations (fixtures/ask-conversations.json, saved from an end-to-end run), so every screen, Ask included, renders
// from local data with no model call. It is built from scratch on every run (a few seconds) rather than copied from a
// kept seed, so it always follows the current migrations, seed code, data and reference files, and a re-record
// (npm run parity:rerecord) never records stale data. It is a scratch database on the local cluster, never the one that
// holds the developer's own data. Usage: npx tsx tests/parity/prepare-db.ts <database name>   (e.g. impactloop_parity)
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createDb } from '../../server/db'
import { LOCAL_DATABASE_URL } from '../../server/env'
import { DEMO_ACCOUNTS } from '../../server/services/accounts'
import { databaseName, withDatabase } from '../../scripts/db-admin'
import { isLocalCluster } from '../../scripts/local-db'
import { envFile, ownDatabases } from '../../scripts/test-databases'

/** An AgentQuery row as the fixture stores it (saved from SQLite, so booleans as 0 or 1), without its user. */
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

// A database name on the local cluster, or a URL of one. Never the developer's own database: impactloop, or the one
// DATABASE_URL in .env names (the environment's DATABASE_URL is this run's own, as the parity server is given it).
const arg = process.argv[2] ?? ''
const target = /^[a-z][a-z0-9_]{0,62}$/.test(arg) ? withDatabase(LOCAL_DATABASE_URL, arg) : arg
let name = ''
try {
  name = databaseName(target)
} catch {
  // Not a URL: refused below.
}
if (!name || !isLocalCluster(target) || ownDatabases([envFile().DATABASE_URL]).has(name)) {
  console.error('Usage: npx tsx tests/parity/prepare-db.ts <scratch database on the local cluster>, e.g. impactloop_parity (never impactloop or the database .env names)')
  process.exit(1)
}

// reset-db wipes the target and seeds it; the development profile seeds the demo account and the approved example
// summary, as a local install has.
const reset = spawnSync('npx tsx scripts/reset-db.ts', { shell: true, stdio: 'inherit', env: { ...process.env, DATABASE_URL: target, APP_ENV: 'development', SEED_PROFILE: 'development' } })
if (reset.status !== 0) process.exit(1)
const db = createDb(target)
const demo = await db.user.findFirstOrThrow({ where: { email: DEMO_ACCOUNTS[0].email } })
const turns = JSON.parse(readFileSync(new URL('./fixtures/ask-conversations.json', import.meta.url), 'utf8')) as StoredTurn[]
for (const t of turns) {
  await db.agentQuery.create({ data: { ...t, userId: demo.id, fromCache: Boolean(t.fromCache), retracted: Boolean(t.retracted), createdAt: new Date(t.createdAt) } })
}
// The rows keep their stored ids, which PostgreSQL's id sequence does not count, so it moves past them: a question asked
// later gets the next id instead of one already taken.
await db.$queryRawUnsafe(`SELECT setval(pg_get_serial_sequence('"AgentQuery"', 'id'), (SELECT MAX(id) FROM "AgentQuery"))`)
await db.$disconnect()
console.log(`Built ${name} on the local cluster: seed plus ${turns.length} stored Ask answers for the demo account.`)
