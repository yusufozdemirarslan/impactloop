// Wipes the local database and reseeds it identically: npm run reset-db
import { spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { createDb } from '../server/db'
import { loadEnv } from '../server/env'
import { seedAccounts } from '../server/services/accounts'
import { seedExampleSummary, seedOriginalData, seedReference } from '../server/services/seed'

loadEnv()
const url = process.env.DATABASE_URL ?? 'file:./db/impactloop.db'
const file = url.replace(/^file:/, '')
for (const f of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f)

const migrate = spawnSync('npx prisma migrate deploy', { shell: true, stdio: 'pipe', env: { ...process.env, DATABASE_URL: url } })
if (migrate.status !== 0) {
  console.error(migrate.stdout.toString(), migrate.stderr.toString())
  process.exit(1)
}

const db = createDb(url)
const started = Date.now()
await seedReference(db)
const counts = await seedOriginalData(db)
const accounts = await seedAccounts(db)
const summaries = await seedExampleSummary(db)
await db.$disconnect()
console.log(`Database ${file} reset in ${Date.now() - started} ms: ${counts.weeks} team-weeks, ${counts.surveys} surveys, ${counts.interventions} interventions, ${counts.checkIns} check-ins, ${accounts} ${accounts === 1 ? 'account' : 'accounts'}${summaries ? ', 1 approved leadership summary' : ''}.`)
