// Re-records the parity records of the screens an approved change touches (D62, D63), and no others:
//   npm run parity:rerecord -- <screen keys>      e.g. npm run parity:rerecord -- hrbp-menu manager-home-desktop
// A key is a screen in support.ts (both sizes) or one record (hrbp-menu-phone); login and welcome are the notice
// project's records. Each run is Playwright with the record variables set (records.ts, rerecordEnv), filtered to those
// tests and without project dependencies, on a freshly seeded parity database. A screen with more axe violations than its record keeps that
// record and fails, since axe counts may only go down. It then prints which records changed. Review that diff, check
// that npm run test:parity passes, and commit the records on their own: test(parity): re-record <screens> for <ID>.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { rerecordEnv, rerecordRuns, type Run } from './records'
import { SCREENS } from './support'

const keys = process.argv.slice(2)
let runs: Run[]
try {
  runs = rerecordRuns(keys, SCREENS.map((s) => s.key))
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}

// Playwright's own CLI through node, so the filter reaches it as one argument with no shell quoting.
const cli = createRequire(import.meta.url).resolve('@playwright/test/cli')
const config = fileURLToPath(new URL('./playwright.config.ts', import.meta.url))
let failed = false
for (const run of runs) {
  console.log(`\n=== Re-recording ${run.records.join(', ')}`)
  if (run.projects.includes('notice')) console.log('    (one notice test per size records both the sign-in page and the data-use notice)')
  const args = ['test', '-c', config, ...run.projects.map((p) => `--project=${p}`), '--no-deps', ...(run.grep ? ['-g', run.grep] : [])]
  const r = spawnSync(process.execPath, [cli, ...args], { stdio: 'inherit', env: rerecordEnv(process.env) })
  if (r.status !== 0) failed = true
}

// Against the committed records, staged or not.
const git = (...args: string[]) => spawnSync('git', args, { encoding: 'utf8' }).stdout?.trim() ?? ''
const changed = git('diff', '--stat', 'HEAD', '--', 'tests/parity/baseline')
const added = git('ls-files', '--others', '--exclude-standard', '--', 'tests/parity/baseline')
console.log('\nChanged records (git diff --stat HEAD -- tests/parity/baseline):')
console.log(changed || '  none: the re-recorded screens match their records')
if (added) console.log(`New records:\n${added}`)
if (failed) {
  // Playwright's summary above names the failed tests; the other records of the run were re-recorded.
  console.error('\nThe re-record reported errors above (failed tests, or a server that did not start): fix them before using these records.')
  process.exit(1)
}
if (changed || added) {
  console.log(
    [
      '\nNext:',
      '  1. Review git diff HEAD -- tests/parity/baseline: every change must come from the approved change.',
      '  2. npm run test:parity must pass.',
      '  3. Commit the records on their own, after the code: test(parity): re-record <screens> for <ID>, listing every changed record (D63).',
    ].join('\n'),
  )
}
