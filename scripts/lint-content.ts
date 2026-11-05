// Content gate: no mock data folder; no leftover markers or placeholder copy in the app, server, scripts or tests; and none
// of the banned causal phrases in the app's own text or on the landing page (CLAUDE.md rule 5: results only coincide with
// interventions).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { BANNED_PHRASES } from '../shared/domain'

const MARKERS = /\b(TODO|FIXME|XXX|HACK|TBD|lorem ipsum|coming soon|demo only|not implemented)\b/i
const CAUSAL = new RegExp(`\\b(${BANNED_PHRASES.join('|')})\\b`, 'i')
/** This file names the markers it looks for; only that line is skipped. */
const SELF = join('scripts', 'lint-content.ts')
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.(ts|tsx|mjs|css|html)$/.test(f) ? [join(dir, f)] : []))

const problems: string[] = []
if (existsSync('src/data')) problems.push('src/data exists: screens must read the API, not bundled mock data.')
/** Text read the way the app's own is: the landing page speaks for the product too. */
const PRODUCT_TEXT = (f: string) => f.startsWith('src') || f === 'landing.html'
for (const f of [...files('src'), ...files('server'), ...files('shared'), ...files('scripts'), ...files('tests'), 'index.html', 'landing.html']) {
  readFileSync(f, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (f === SELF && line.startsWith('const MARKERS')) return
      if (MARKERS.test(line)) problems.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`)
      if (!PRODUCT_TEXT(f)) return
      if (/\bmock(ed|s)?\b/i.test(line)) problems.push(`${f}:${i + 1}: mock data reference`)
      const causal = CAUSAL.exec(line)?.[1]
      if (causal) problems.push(`${f}:${i + 1}: causal wording "${causal}": say what coincided with what`)
    })
}
for (const p of problems) console.log(p)
console.log(problems.length ? `${problems.length} content problems.` : 'Content check passed: no mock data, markers, placeholder copy or causal wording.')
process.exit(problems.length ? 1 : 0)
