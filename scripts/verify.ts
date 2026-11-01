// One-command verification: npm test (fast) or npm run verify:full (everything, Chromium and Firefox).
import { spawnSync } from 'node:child_process'
import { freemem } from 'node:os'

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

// Step 1 checks that a database still seeds as a local install's does, on a scratch file. It never touches the database
// .env names (db/impactloop.db), which holds the developer's own data. VERIFY_DATABASE_URL picks another scratch file.
const scratch = process.env.VERIFY_DATABASE_URL ?? 'file:./db/verify-scratch.db'
if (/impactloop\.db$/.test(scratch)) {
  console.error(`VERIFY_DATABASE_URL must name a scratch database, never ${scratch}.`)
  process.exit(1)
}

// Parity (CLAUDE.md rule 4) runs in the full check, and in the fast check when a file that can change what a screen shows
// differs from main: committed since this branch left main, or changed in the working tree. Server text and seeded data
// appear in the parity records too, and a package update can change how a chart draws.
const SCREEN_INPUTS = ['src', 'shared', 'server', 'data', 'db/migrations', 'index.html', 'vite.config.ts', 'public', 'package.json', 'package-lock.json', 'tests/parity', 'scripts/reset-db.ts']

/** Files under SCREEN_INPUTS that differ from main, or null when git cannot tell (no git, or no main branch). */
function screenChanges(): string[] | null {
  const git = (...args: string[]) => {
    const r = spawnSync('git', [...args, '--', ...SCREEN_INPUTS], { encoding: 'utf8' })
    return r.status === 0 ? r.stdout.split('\n').map((l) => l.trim()).filter(Boolean) : null
  }
  const lists = [git('diff', '--name-only', 'main...HEAD'), git('diff', '--name-only', 'HEAD'), git('ls-files', '--others', '--exclude-standard')]
  return lists.every((l) => l !== null) ? [...new Set(lists.flat() as string[])] : null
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
  // The end-to-end tests that ask the live model are tagged @live: npm run test:e2e leaves them out.
  full ? ['End-to-end, Chromium and Firefox (with the live-model questions)', 'npm run test:e2e:full'] : ['End-to-end, Chromium (no live-model questions)', 'npm run test:e2e'],
]

let parity: { run: boolean; why: string }
if (full) parity = { run: true, why: 'the full check always runs it' }
else {
  const changed = screenChanges()
  if (changed === null) parity = { run: true, why: 'git could not compare this tree with main' }
  else if (changed.length) parity = { run: true, why: `${changed.length} ${changed.length === 1 ? 'file' : 'files'} that can change a screen differ from main (${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ', …' : ''})` }
  else parity = { run: false, why: 'no file that can change a screen differs from main' }
}
if (parity.run) steps.push(['Parity (ARIA, controls and axe on every screen)', 'npm run test:parity'])
if (full) steps.push(['Evaluation suite (FR-25)', 'npm run eval'])
console.log(`\nParity ${parity.run ? 'runs' : 'is skipped'}: ${parity.why}.`)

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
if (!parity.run) console.log(`  SKIP  Parity (${parity.why})`)
const ok = results.every((r) => r.ok)
console.log(ok ? 'All checks passed.' : 'Some checks failed.')
process.exit(ok ? 0 : 1)
