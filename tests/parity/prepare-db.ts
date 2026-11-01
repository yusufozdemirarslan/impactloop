// Database for the parity suite and the design-review screenshots: a fresh seed plus the demo account's stored Ask
// conversations (fixtures/ask-conversations.json, saved from an end-to-end run), so every screen, Ask included, renders
// from local data with no model call. The seeded copy is built once (db/parity-golden.db); every run starts from a new
// copy of it, so every run sees the same data. Usage: npx tsx tests/parity/prepare-db.ts db/<target>.db
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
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

const GOLDEN = 'db/parity-golden.db'
const target = process.argv[2]
if (!target || !/^db\/[\w-]+\.db$/.test(target) || target === GOLDEN || target === 'db/impactloop.db') {
  console.error('Usage: npx tsx tests/parity/prepare-db.ts db/<scratch>.db (never the golden copy or db/impactloop.db)')
  process.exit(1)
}
const remove = (file: string) => {
  for (const f of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f)
}

if (!existsSync(GOLDEN)) {
  // APP_ENV=development seeds the demo account and the approved example summary, as a local install has.
  const reset = spawnSync('npx tsx scripts/reset-db.ts', { shell: true, stdio: 'inherit', env: { ...process.env, DATABASE_URL: `file:./${GOLDEN}`, APP_ENV: 'development' } })
  if (reset.status !== 0) {
    remove(GOLDEN)
    process.exit(1)
  }
  const db = createDb(`file:./${GOLDEN}`)
  const demo = await db.user.findFirstOrThrow({ where: { email: DEMO_ACCOUNTS[0].email } })
  const turns = JSON.parse(readFileSync(new URL('./fixtures/ask-conversations.json', import.meta.url), 'utf8')) as StoredTurn[]
  for (const t of turns) {
    await db.agentQuery.create({ data: { ...t, userId: demo.id, fromCache: Boolean(t.fromCache), retracted: Boolean(t.retracted), createdAt: new Date(t.createdAt) } })
  }
  await db.$disconnect()
  console.log(`Built ${GOLDEN}: seed plus ${turns.length} stored Ask answers for the demo account.`)
}
remove(target)
copyFileSync(GOLDEN, target)
console.log(`Copied ${GOLDEN} to ${target}.`)
