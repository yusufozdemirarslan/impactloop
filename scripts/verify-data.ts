// Checks the committed synthetic data: npm run data:verify
// 1. Regenerating from the seed reproduces every file byte for byte.
// 2. Every planted story reaches its intended result (original data and after two added quarters).
// 3. The false-start test stays at or below 1 in 10 per team-size group.
import { existsSync, readFileSync } from 'node:fs'
import { Engine } from '../server/analysis/engine'
import { falseStartTest } from '../server/analysis/falseStart'
import { buildFiles } from '../server/data/export'
import { teamName } from '../server/data/org'
import { BASE_QUARTERS, CURRENT_DATE, FUTURE_DATE, generate, rawFromDataset } from '../server/data/generator'
import { verifyPlanted } from '../server/data/verify'

let failed = false
const ds = generate()
const files = buildFiles(ds)
const changed = [...files].filter(([path, content]) => !existsSync(path) || readFileSync(path, 'utf8') !== content).map(([p]) => p)
console.log(`deterministic: ${changed.length === 0 ? 'yes' : 'NO'} (${files.size} files compared)`)
if (changed.length) {
  failed = true
  console.log(`  differs: ${changed.slice(0, 10).join(', ')}${changed.length > 10 ? ' ...' : ''}`)
}

const checks = verifyPlanted(rawFromDataset(ds, BASE_QUARTERS, CURRENT_DATE), rawFromDataset(ds, [...BASE_QUARTERS, '2026Q4', '2027Q1'], FUTURE_DATE))
for (const c of checks) {
  const got = c.actual.state === 'verdict' ? `${c.actual.label}, Tier ${c.actual.tier}, ${c.actual.confidence}` : c.actual.state
  console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.id} ${teamName(c.teamId).padEnd(25)} ${c.when === 'original data' ? '' : '(after two added quarters) '}${got}${c.ok ? '' : ` -> ${c.problems.join('; ')}`}`)
}
const bad = checks.filter((c) => !c.ok).length
console.log(`planted stories: ${checks.length - bad} of ${checks.length} match`)
if (bad) failed = true

const fs = falseStartTest(new Engine(rawFromDataset(ds, BASE_QUARTERS, CURRENT_DATE)))
for (const g of fs.groups) console.log(`false-start ${g.group}: ${g.improvements} of ${g.assessed} (${(100 * g.rate).toFixed(1)}%) ${g.passed ? 'ok' : 'ABOVE 1 IN 10'}`)
if (!fs.passed) failed = true

console.log(failed ? 'data:verify FAILED' : 'data:verify passed')
process.exit(failed ? 1 : 0)
