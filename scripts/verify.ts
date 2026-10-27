// One-command verification: npm test (fast) or npm run verify:full (everything, Chromium and Firefox).
import { spawnSync } from 'node:child_process'

const full = process.argv.includes('full')
const steps: [string, string][] = [
  ['Reset database', 'npm run reset-db'],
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
for (const [step, cmd] of steps) {
  console.log(`\n=== ${step}: ${cmd}`)
  const started = Date.now()
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit' })
  results.push({ step, ok: r.status === 0, seconds: Math.round((Date.now() - started) / 1000) })
  if (r.status !== 0) console.log(`--- ${step} FAILED`)
}
console.log(`\nverify${full ? ' full' : ''} summary`)
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.step} (${r.seconds} s)`)
const ok = results.every((r) => r.ok)
console.log(ok ? 'All checks passed.' : 'Some checks failed.')
process.exit(ok ? 0 : 1)
