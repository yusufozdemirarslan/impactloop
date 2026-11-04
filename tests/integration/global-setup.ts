// Builds the seeded template database once, on the local cluster; each test file works on its own copy (tests/helpers/app.ts).
// The template is rebuilt only when what it is built from changes: a fingerprint of those files is kept as its comment.
import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { poolUrl } from '../../server/pg-url'
import { databaseComment, databaseExists, dropDatabase, listDatabases, setDatabaseComment, withDatabase } from '../../scripts/db-admin'
import { start } from '../../scripts/local-db'
import { copyMadeAt, LEFTOVER_AGE_MS, TEMPLATE_URL } from '../../scripts/test-databases'

/** Everything the seeded template is built from: data files, migrations and schema, the seed and contract code, the reset. */
const INPUTS = ['data', 'db/migrations', 'db/schema.prisma', 'server/services', 'server/data', 'scripts/reset-db.ts']
/** The seed profile the template is built with; part of the fingerprint, so changing it rebuilds the template. */
const PROFILE = 'test'

function walk(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path]
  return readdirSync(path, { withFileTypes: true }).flatMap((e) => walk(join(path, e.name)))
}

/** A hash of every input file's path and content (content, not times: a checkout touches every file it writes). */
function fingerprint() {
  const h = createHash('sha256').update(`impactloop test template v1, ${PROFILE} profile\n`)
  for (const f of INPUTS.flatMap((p) => walk(p)).map((f) => f.replace(/\\/g, '/')).sort()) h.update(`${f}\n`).update(readFileSync(f)).update('\n')
  return `inputs ${h.digest('hex')}`
}

/** Runs fn holding a lock on the cluster, so two test runs started together never build the template at once. */
async function exclusively(fn: () => Promise<void>) {
  const c = new pg.Client({ connectionString: poolUrl(withDatabase(TEMPLATE_URL, 'postgres')) })
  await c.connect()
  try {
    await c.query("SELECT pg_advisory_lock(hashtext('impactloop_test_template'))")
    await fn()
  } finally {
    await c.end()
  }
}

export default async function setup() {
  await start()
  // Only copies a stopped run left behind: a run in progress made its copies within the last few minutes.
  const stale = Date.now() - LEFTOVER_AGE_MS
  for (const name of await listDatabases(TEMPLATE_URL, 'impactloop_')) {
    const made = copyMadeAt(name)
    if (made !== null && made < stale) await dropDatabase(withDatabase(TEMPLATE_URL, name)).catch(() => undefined)
  }
  await exclusively(async () => {
    const want = fingerprint()
    if ((await databaseExists(TEMPLATE_URL)) && (await databaseComment(TEMPLATE_URL)) === want) return
    // reset-db drops the template and seeds it afresh, then disconnects, so no session is left on it to stop a copy.
    execSync('npx tsx scripts/reset-db.ts', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: TEMPLATE_URL, APP_ENV: 'test', SEED_PROFILE: PROFILE } })
    await setDatabaseComment(TEMPLATE_URL, want)
  })
}
