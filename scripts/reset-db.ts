// Wipes a database and reseeds it identically: npm run reset-db
// DATABASE_URL picks the database (.env names the local one). On the local cluster the database is dropped and created
// afresh, so ids start at 1 again as a new SQLite file's did. A database on another server (the deployed Neon database) is
// only ever reset on purpose: pass --remote, and the schema is emptied in place, then migrated and seeded, over the
// direct connection (DATABASE_URL_UNPOOLED when set, as Neon's pooler cannot hold the migration's lock).
// SEED_PROFILE (or APP_ENV) picks the accounts and example content, as in server/env.ts.
import { spawnSync } from 'node:child_process'
import { createDb } from '../server/db'
import { LOCAL_DATABASE_URL, loadEnv, seedProfileOf } from '../server/env'
import { seedAccounts } from '../server/services/accounts'
import { seedExampleSummary, seedOriginalData, seedReference } from '../server/services/seed'
import { createDatabase, databaseName, dropDatabase, maskUrl, resetSchema } from './db-admin'
import { ensureLocalDatabase, isLocalCluster } from './local-db'

loadEnv()
const remote = process.argv.includes('--remote')
const url = (remote && process.env.DATABASE_URL_UNPOOLED) || process.env.DATABASE_URL || LOCAL_DATABASE_URL
const local = isLocalCluster(url)
if (!local && !remote) {
  console.error(`DATABASE_URL names ${maskUrl(url)}, which is not the local cluster. reset-db wipes everything in it, so it only resets another server's database when you add --remote.`)
  process.exit(1)
}

const started = Date.now()
if (local) {
  await ensureLocalDatabase(url)
  await dropDatabase(url)
  await createDatabase(url)
} else {
  await resetSchema(url)
}

// Migrate exactly this database: the Prisma config prefers DATABASE_URL_UNPOOLED, so it is pinned to the same URL.
const migrate = spawnSync('npx prisma migrate deploy', { shell: true, stdio: 'pipe', env: { ...process.env, DATABASE_URL: url, DATABASE_URL_UNPOOLED: url } })
if (migrate.status !== 0) {
  console.error(migrate.stdout.toString(), migrate.stderr.toString())
  process.exit(1)
}

// seedAccounts reads APP_ENV when it runs; the profile decides it, here only, for this seeding process.
const profile = seedProfileOf()
process.env.APP_ENV = profile
const db = createDb(url)
await seedReference(db)
const counts = await seedOriginalData(db)
const accounts = await seedAccounts(db)
const summaries = await seedExampleSummary(db, profile)
await db.$disconnect()
const where = local ? `${databaseName(url)} on the local cluster` : maskUrl(url)
console.log(`Database ${where} reset in ${Date.now() - started} ms: ${counts.weeks} team-weeks, ${counts.surveys} surveys, ${counts.interventions} interventions, ${counts.checkIns} check-ins, ${accounts} ${accounts === 1 ? 'account' : 'accounts'}${summaries ? ', 1 approved leadership summary' : ''}.`)
