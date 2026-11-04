// Prepares end-to-end runs: a fresh end-to-end database on the local cluster and a production build (servers start after
// this). The database is seeded as tests are (APP_ENV=test, SEED_PROFILE=test): the demo account and the one-role test
// accounts, no example summary.
import { execSync } from 'node:child_process'
import { E2E_DATABASE_URL } from './test-databases'

const run = (cmd: string, env: Record<string, string> = {}) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } })
run('npx tsx scripts/reset-db.ts', { DATABASE_URL: E2E_DATABASE_URL, APP_ENV: 'test', SEED_PROFILE: 'test' })
run('npx vite build --logLevel warn')
