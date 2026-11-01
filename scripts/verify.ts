// One-command verification: npm test (fast) or npm run verify:full (everything, Chromium and Firefox).
import { spawnSync } from 'node:child_process'

const full = process.argv.includes('full')

// Step 1 checks that a database still seeds as a local install's does, on a scratch file. It never touches the database
// .env names (db/impactloop.db), which holds the developer's own data. VERIFY_DATABASE_URL picks another scratch file.
const scratch = process.env.VERIFY_DATABASE_URL ?? 'file:./db/verify-scratch.db'
if (/impactloop\.db$/.test(scratch)) {
  console.error(`VERIFY_DATABASE_URL must name a scratch database, never ${scratch}.`)
  process.exit(1)
}

/** A step: its label, its command, and any environment it needs on top of this process's. */
type Step = [label: string, cmd: string, env?: Record<string, string>]
const steps: Step[] = [
  [`Reset a scratch database (${scratch.replace(/^file:(\.\/)?/, '')})`, 'npm run reset-db', { DATABASE_URL: scratch }],
  ['Type check', 'npm run typecheck'],
  ['Content check (no mock data or placeholders)', 'npm run lint:content'],
  ['Data determinism and planted stories', 'npm run data:verify'],
  ['Unit tests', 'npx vitest run --project unit'],
  ['Integration tests', 'npx vitest run --project integration'],
  full ? ['Live model tests (smoke and every ground-truth question)', 'npx vitest run --project live'] : ['Live model (smoke and one question)', 'npx vitest run --project live -t "configured model|IL-1042"'],
  full ? ['End-to-end, Chromium and Firefox', 'npm run test:e2e:full'] : ['End-to-end, Chromium', 'npm run test:e2e'],
]
if (full) steps.push(['Evaluation suite (FR-25)', 'npm run eval'])

const results: { step: string; ok: boolean; seconds: number }[] = []
for (const [step, cmd, env] of steps) {
  console.log(`\n=== ${step}: ${cmd}`)
  const started = Date.now()
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit', env: { ...process.env, ...env } })
  results.push({ step, ok: r.status === 0, seconds: Math.round((Date.now() - started) / 1000) })
  if (r.status !== 0) console.log(`--- ${step} FAILED`)
}
console.log(`\nverify${full ? ' full' : ''} summary`)
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.step} (${r.seconds} s)`)
const ok = results.every((r) => r.ok)
console.log(ok ? 'All checks passed.' : 'Some checks failed.')
process.exit(ok ? 0 : 1)
