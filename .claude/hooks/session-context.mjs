// SessionStart hook (matcher "compact"): after a compaction, adds the hand-off notes and the working tree state back to
// Claude's context. Prints the first 40 lines of docs/HANDOFF.md when it exists and the first 30 lines of
// `git status --short`. Always exits 0, so it can never block a session.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd()
const out = []

try {
  const handoff = join(root, 'docs', 'HANDOFF.md')
  if (existsSync(handoff)) {
    out.push('docs/HANDOFF.md (first 40 lines):', ...readFileSync(handoff, 'utf8').split(/\r?\n/).slice(0, 40), '')
  }
} catch {
  // A missing or unreadable hand-off file is not an error.
}

try {
  const status = execFileSync('git', ['status', '--short'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split(/\r?\n/)
    .filter(Boolean)
  out.push(`git status --short (${status.length} ${status.length === 1 ? 'entry' : 'entries'}${status.length > 30 ? ', first 30' : ''}):`)
  out.push(...(status.length ? status.slice(0, 30) : ['(clean)']))
} catch {
  // Not a git repository, or git is missing: print nothing for this part.
}

if (out.length) process.stdout.write(`${out.join('\n')}\n`)
process.exit(0)
