// One-command setup: npm run setup
// install -> .env (if missing) -> Prisma client -> migrate and seed (if no database) -> browsers for tests.
// Plain Node with no dependencies, so it runs before npm install.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'

const run = (cmd) => {
  console.log(`\n> ${cmd}`)
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit' })
  if (r.status !== 0) {
    console.error(`Setup stopped: "${cmd}" failed.`)
    process.exit(r.status ?? 1)
  }
}

run('npm install --no-audit --no-fund')

if (!existsSync('.env')) {
  copyFileSync('.env.example', '.env')
  const text = readFileSync('.env', 'utf8').replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET=${randomBytes(32).toString('hex')}`)
  writeFileSync('.env', text)
  console.log('\nCreated .env from .env.example. Set GW_AZURE_OPENAI_KEY in .env to enable the Ask feature.')
}

run('npx prisma generate')
const env = readFileSync('.env', 'utf8')
const dbUrl = (env.match(/^DATABASE_URL=(.*)$/m)?.[1] ?? 'file:./db/impactloop.db').trim()
if (existsSync(dbUrl.replace(/^file:/, ''))) {
  run('npx prisma migrate deploy')
  console.log('\nExisting database kept. Run "npm run reset-db" to wipe and reseed it.')
} else {
  run('npx tsx scripts/reset-db.ts')
}
run('npx playwright install chromium firefox')
console.log('\nSetup complete. Start the app with "npm run dev" and open http://localhost:3000. Accounts are in ACCOUNTS.md.')
