// Content gate: no mock data folder, no leftover markers or placeholder copy in the app and server.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MARKERS = /\b(TODO|FIXME|XXX|TBD|lorem ipsum|coming soon|demo only|not implemented)\b/i
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.(ts|tsx|css|html)$/.test(f) ? [join(dir, f)] : []))

const problems: string[] = []
if (existsSync('src/data')) problems.push('src/data exists: screens must read the API, not bundled mock data.')
for (const f of [...files('src'), ...files('server'), ...files('shared'), 'index.html']) {
  readFileSync(f, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (MARKERS.test(line)) problems.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`)
      if (f.startsWith('src') && /\bmock(ed|s)?\b/i.test(line)) problems.push(`${f}:${i + 1}: mock data reference`)
    })
}
for (const p of problems) console.log(p)
console.log(problems.length ? `${problems.length} content problems.` : 'Content check passed: no mock data, markers or placeholder copy.')
process.exit(problems.length ? 1 : 0)
