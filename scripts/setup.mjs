// One-command setup: npm run setup
// install -> Prisma client -> .env (if missing) -> local PostgreSQL -> migrate (an existing database keeps its data) or
// create and seed it -> browsers for tests.
// Plain Node with no imports from the repo, so it runs before npm install has finished.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

/** The local cluster's default database (server/env.ts, LOCAL_DATABASE_URL). */
const LOCAL_DATABASE_URL = 'postgresql://postgres@127.0.0.1:54329/impactloop'
/** The group's Azure OpenAI sandbox; .env.example lists names only. */
const AZURE_ENDPOINT = 'https://gw-sb-09.openai.azure.com/'

const run = (cmd) => {
  console.log(`\n> ${cmd}`)
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit' })
  if (r.status !== 0) {
    console.error(`Setup stopped: "${cmd}" failed.`)
    process.exit(r.status ?? 1)
  }
}

run('npm install --no-audit --no-fund')
run('npx prisma generate')

if (!existsSync('.env')) {
  const text = readFileSync('.env.example', 'utf8')
    .replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET=${randomBytes(32).toString('hex')}`)
    .replace(/^AZURE_OPENAI_ENDPOINT=.*$/m, `AZURE_OPENAI_ENDPOINT=${AZURE_ENDPOINT}`)
  writeFileSync('.env', text)
  console.log('\nCreated .env from .env.example. Set GW_AZURE_OPENAI_KEY in .env to enable the Ask feature.')
}

// The database the app uses: DATABASE_URL from the environment, else from .env; blank means the local cluster's.
const fromFile = parseEnv(readFileSync('.env', 'utf8'))
const fromShell = process.env.DATABASE_URL?.trim()
const dbUrl = fromShell || fromFile.DATABASE_URL?.trim() || LOCAL_DATABASE_URL
if (dbUrl.startsWith('file:')) {
  const where = fromShell ? 'Your shell sets DATABASE_URL' : '.env still sets DATABASE_URL'
  const sqlite = dbUrl.replace(/^file:(\.\/)?/, '')
  console.error(
    [
      `\nSetup stopped: ${where} to a SQLite file (${dbUrl}), and ImpactLoop now runs on PostgreSQL, on a local cluster that setup starts.`,
      fromShell ? 'Clear it in PowerShell: Remove-Item Env:DATABASE_URL' : 'In .env, leave it blank for the local cluster:',
      ...(fromShell ? [] : ['  DATABASE_URL=', `or name the local database: DATABASE_URL=${LOCAL_DATABASE_URL}`]),
      'Then run npm run setup again, which creates and seeds a fresh database. To keep what the SQLite file holds instead, run these first:',
      '  npm run db:migrate',
      `  npx tsx scripts/import-sqlite.ts ${sqlite}`,
      'and npm run setup then keeps the imported data.',
    ].join('\n'),
  )
  process.exit(1)
}

run('npx tsx scripts/local-db.ts start')

/** Whether the database exists and has been migrated, so it holds data to keep. Never prints the URL, which can carry a password. */
async function migratedDatabase(url) {
  const { default: pg } = await import('pg')
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 15_000 })
  try {
    await client.connect()
  } catch (e) {
    // 3D000: no such database yet.
    if (e?.code === '3D000') return false
    console.error(`Setup stopped: the database DATABASE_URL names could not be reached (${e?.code ?? e?.message ?? e}).`)
    process.exit(1)
  }
  try {
    const r = await client.query("SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS migrated")
    return r.rows[0]?.migrated === true
  } finally {
    await client.end()
  }
}

if (await migratedDatabase(dbUrl)) {
  run('npx prisma migrate deploy')
  console.log('\nExisting database kept (only new migrations were applied). Run "npm run reset-db" to wipe and reseed it.')
} else {
  run('npx tsx scripts/reset-db.ts')
}
run('npx playwright install chromium firefox')
console.log('\nSetup complete. Start the app with "npm run dev" and open http://localhost:3000. Accounts are in ACCOUNTS.md.')
