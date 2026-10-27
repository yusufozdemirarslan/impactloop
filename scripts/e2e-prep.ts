// Prepares end-to-end runs: a fresh e2e database and a production build (servers start after this).
import { execSync } from 'node:child_process'

const run = (cmd: string, env: Record<string, string> = {}) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } })
run('npx tsx scripts/reset-db.ts', { DATABASE_URL: 'file:./db/e2e.db', APP_ENV: 'test' })
run('npx vite build --logLevel warn')
