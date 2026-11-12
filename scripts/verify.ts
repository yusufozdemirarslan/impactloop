// One-command verification: npm test (fast) or npm run verify:full (everything, Chromium and Firefox).
import { spawnSync } from 'node:child_process'
import { freemem } from 'node:os'
import { LOCAL_PG_PORT } from '../server/env'
import { databaseName, maskUrl } from './db-admin'
import { isLocalCluster } from './local-db'
import { screenChanges } from './screen-changes'
import { recordVariablesIn, stepEnv } from './step-env'
import { envFile, ownDatabases, VERIFY_DATABASE_DEFAULT } from './test-databases'

const full = process.argv.includes('full')

// Low free memory stops Playwright workers and long runs, so a low reading prints the run checklist (a warning, never a
// failure).
const LOW_MEMORY_GB = 4
const freeGb = freemem() / 1024 ** 3
if (freeGb < LOW_MEMORY_GB) {
  console.warn(
    [
      `\nOnly ${freeGb.toFixed(1)} GB of memory is free (under ${LOW_MEMORY_GB} GB), so browser steps may stop with "worker process exited unexpectedly". Before a long run:`,
      '  - close Chrome and Edge, and stop the VS Code Playwright test server;',
      '  - keep the dev server stopped until you want to use the app (npm run dev);',
      '  - run one check at a time: never parity, end-to-end and the eval together;',
      '  - check free memory in PowerShell: (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB',
    ].join('\n'),
  )
}

// A PARITY_UPDATE left in the shell after a manual parity run would make the parity step re-record every screen and pass:
// every step runs without the record variables (scripts/step-env.ts), and this says so.
const leftOver = recordVariablesIn(process.env)
if (leftOver.length) {
  const one = leftOver.length === 1
  console.warn(
    `\n${leftOver.join(' and ')} ${one ? 'is' : 'are'} set in this shell. Every step runs without ${one ? 'it' : 'them'}, so parity compares and never re-records (npm run parity:rerecord re-records, D63). Clear ${one ? 'it' : 'them'} in PowerShell: ${leftOver.map((v) => `Remove-Item Env:${v}`).join('; ')}`,
  )
}

// The reset step checks that a database still seeds as a local install's does, on a scratch database on the local
// cluster (impactloop_verify). It never touches the database DATABASE_URL names (impactloop by default), which holds the
// developer's own data. VERIFY_DATABASE_URL, in the environment or .env, picks another scratch database on the cluster.
const fromFile = envFile()
const scratch = process.env.VERIFY_DATABASE_URL?.trim() || fromFile.VERIFY_DATABASE_URL?.trim() || VERIFY_DATABASE_DEFAULT
let scratchName = ''
try {
  scratchName = databaseName(scratch)
} catch {
  // Not a URL: refused below.
}
if (!scratchName || !isLocalCluster(scratch) || ownDatabases([process.env.DATABASE_URL, fromFile.DATABASE_URL]).has(scratchName)) {
  console.error(`VERIFY_DATABASE_URL must name a scratch database on the local cluster (127.0.0.1:${LOCAL_PG_PORT}), never the database DATABASE_URL names or impactloop; it names ${maskUrl(scratch)}.`)
  process.exit(1)
}

/** A step: its label, its command, and any environment it needs on top of this process's. */
type Step = [label: string, cmd: string, env?: Record<string, string>]
const steps: Step[] = [
  // The reset, the integration, live, end-to-end and parity tests and the evaluation run on the local cluster's databases;
  // once started it keeps running (npm run db:stop stops it).
  ['Start the local PostgreSQL cluster', 'npx tsx scripts/local-db.ts start'],
  [`Reset a scratch database (${scratchName} on the local cluster)`, 'npm run reset-db', { DATABASE_URL: scratch }],
  ['Type check', 'npm run typecheck'],
  ['Content check (no mock data, placeholders or causal wording)', 'npm run lint:content'],
  ['Data determinism and planted stories', 'npm run data:verify'],
  ['Unit tests', 'npx vitest run --project unit'],
  ['Integration tests', 'npx vitest run --project integration'],
  full ? ['Live model tests (smoke and every ground-truth question)', 'npx vitest run --project live'] : ['Live model (smoke and one question)', 'npx vitest run --project live -t "configured model|IL-1042"'],
  // The end-to-end tests that ask the live model are tagged @live: npm run test:e2e leaves them out.
  full ? ['End-to-end, Chromium and Firefox (with the live-model questions)', 'npm run test:e2e:full'] : ['End-to-end, Chromium (no live-model questions)', 'npm run test:e2e'],
]

// Parity (CLAUDE.md rule 4) runs in the full check, and in the fast check when a file that can change a screen differs
// from main, committed or not (scripts/screen-changes.ts lists those paths). When git cannot tell, it runs.
let parity: { run: boolean; why: string }
if (full) parity = { run: true, why: 'the full check always runs it' }
else {
  const changed = screenChanges()
  if (changed === null) parity = { run: true, why: 'git could not compare this tree with main' }
  else if (changed.length) parity = { run: true, why: `${changed.length} ${changed.length === 1 ? 'file' : 'files'} that can change a screen differ from main (${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ', …' : ''})` }
  else parity = { run: false, why: 'no file that can change a screen differs from main' }
}
if (parity.run) steps.push(['Parity (ARIA, controls and axe on every screen)', 'npm run test:parity'])
// `no-eval` leaves out the paid FR-25 run when the month's AI budget cannot cover it; the summary says so.
const noEval = full && process.argv.includes('no-eval')
if (full && !noEval) steps.push(['Evaluation suite (FR-25)', 'npm run eval'])
console.log(`\nParity ${parity.run ? 'runs' : 'is skipped'}: ${parity.why}.`)

const results: { step: string; ok: boolean; seconds: number }[] = []
for (const [step, cmd, env] of steps) {
  console.log(`\n=== ${step}: ${cmd}`)
  const started = Date.now()
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit', env: stepEnv(process.env, env) })
  results.push({ step, ok: r.status === 0, seconds: Math.round((Date.now() - started) / 1000) })
  if (r.status !== 0) console.log(`--- ${step} FAILED`)
}
console.log(`\nverify${full ? ' full' : ''} summary`)
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.step} (${r.seconds} s)`)
if (!parity.run) console.log(`  SKIP  Parity (${parity.why})`)
if (noEval) console.log('  SKIP  Evaluation suite (FR-25): left out with no-eval for the AI budget')
const ok = results.every((r) => r.ok)
console.log(ok ? 'All checks passed.' : 'Some checks failed.')
process.exit(ok ? 0 : 1)
