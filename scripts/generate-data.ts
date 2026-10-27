// Regenerates every synthetic data file from the fixed seed: npm run data:generate
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { buildFiles } from '../server/data/export'
import { SEED, generate } from '../server/data/generator'

const started = Date.now()
const ds = generate()
const files = buildFiles(ds)
for (const [path, content] of files) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
console.log(`Seed ${SEED}: wrote ${files.size} files in ${Date.now() - started} ms`)
console.log(`  ${ds.teams.length} teams, ${ds.weeks.length} team-weeks, ${ds.surveys.length} team-quarter surveys, ${ds.interventions.length} interventions, ${ds.checkIns.length} check-ins`)
console.log('Run npm run data:verify to check determinism and the planted stories, then npm run reset-db to load it.')
