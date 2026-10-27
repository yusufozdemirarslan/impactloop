// Builds the seeded template database once; each test file works on its own copy.
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

const TEMPLATE = 'db/test-template.db'

function newestInput() {
  // Everything the seeded template is built from: data files, migrations, the seed and contract code.
  const files = ['data', 'db/migrations', 'server/services', 'server/data'].flatMap((d) => walk(d))
  return Math.max(...files.map((f) => statSync(f).mtimeMs))
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
}

export default function setup() {
  // Only leftovers from earlier runs: a run in progress keeps its files open, and they are younger than this.
  const stale = Date.now() - 6 * 3_600_000
  for (const f of readdirSync('db').filter((f) => /^test-[0-9a-f]{8}\.db/.test(f))) {
    try {
      if (statSync(join('db', f)).mtimeMs < stale) rmSync(join('db', f), { force: true })
    } catch {
      // Still open elsewhere; a later run removes it.
    }
  }
  if (existsSync(TEMPLATE) && statSync(TEMPLATE).mtimeMs > newestInput()) return
  execSync('npx tsx scripts/reset-db.ts', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: `file:./${TEMPLATE}`, APP_ENV: 'test' } })
}
