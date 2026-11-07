// Runs a test command and prints a short version of its output (filter-tests.mjs sends test commands here).
// Usage: node run-filtered.mjs <command in base64>
// Output of 100 lines or fewer prints in full. Longer output prints each failure with 10 lines of context and the final
// summary, capped at 200 lines, and ends with how many lines were hidden and where the full log is. The exit code is
// the command's own. The command runs in the shell Claude Code's Bash tool uses (Git Bash on Windows).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FULL = 100
const CAP = 200
const CONTEXT = 10
const SUMMARY = 15
// A failure line from npm, Vitest, Playwright, tsc or scripts/verify.ts; lines that start with a pass mark never count.
const FAILURE = /\bFAIL(ED)?\b|\bfailed\b|[✗✘×]|\b\w*Error\b:|\berror TS\d+|npm ERR!|npm error|^\s+\d+\) /
const PASS = /^\s*(✓|√|ok\b)/
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g

function shell() {
  if (process.platform !== 'win32') return process.env.SHELL || '/bin/sh'
  // Git Bash sets SHELL to a POSIX path such as /usr/bin/bash; cygpath turns it into a Windows path.
  if (process.env.SHELL) {
    const r = spawnSync('cygpath', ['-w', process.env.SHELL], { encoding: 'utf8' })
    const path = r.status === 0 ? r.stdout.trim() : ''
    if (path && existsSync(path)) return path
  }
  return true // cmd.exe
}

export function shorten(lines, status) {
  if (lines.length <= FULL) return { shown: lines, hidden: 0 }
  const plain = lines.map((line) => line.replace(ANSI, ''))
  const summaryStart = Math.max(0, lines.length - SUMMARY)
  const hits = []
  for (let i = 0; i < summaryStart; i++) if (FAILURE.test(plain[i]) && !PASS.test(plain[i])) hits.push(i)
  // A failed command with no recognizable failure line: show the end, where the error usually is.
  if (!hits.length && status !== 0) for (let i = Math.max(0, summaryStart - 45); i < summaryStart; i++) hits.push(i)
  const ranges = []
  for (const i of hits) {
    const from = Math.max(0, i - CONTEXT)
    const to = Math.min(summaryStart - 1, i + CONTEXT)
    const last = ranges.at(-1)
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to)
    else ranges.push([from, to])
  }
  const budget = CAP - SUMMARY - 1
  const shown = []
  let kept = 0
  for (const [from, to] of ranges) {
    if (shown.length >= budget) break
    if (from > 0 && shown.at(-1) !== '…') shown.push('…')
    for (let i = from; i <= to && shown.length < budget; i++) {
      shown.push(lines[i])
      kept++
    }
  }
  if (summaryStart > 0 && shown.at(-1) !== '…') shown.push('…')
  shown.push(...lines.slice(summaryStart))
  kept += lines.length - summaryStart
  return { shown, hidden: lines.length - kept }
}

const encoded = process.argv[2]
if (!encoded) {
  process.stderr.write('Usage: node run-filtered.mjs <command in base64>\n')
  process.exit(2)
}
const command = Buffer.from(encoded, 'base64').toString('utf8')
const chunks = []
const child = spawn(command, { shell: shell(), stdio: ['ignore', 'pipe', 'pipe'] })
child.stdout.on('data', (chunk) => chunks.push(chunk))
child.stderr.on('data', (chunk) => chunks.push(chunk))
child.on('error', (error) => {
  process.stderr.write(`run-filtered: could not start the command: ${error.message}\n`)
  process.exit(1)
})
child.on('close', (code, signal) => {
  const status = code ?? (signal ? 1 : 0)
  const text = Buffer.concat(chunks).toString('utf8')
  const lines = text.split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  const { shown, hidden } = shorten(lines, status)
  let note = ''
  if (hidden > 0) {
    const log = join(tmpdir(), `claude-test-output-${Date.now()}.log`)
    try {
      writeFileSync(log, text)
      note = `\n[run-filtered] ${hidden} of ${lines.length} lines hidden; the full output is in ${log.replace(/\\/g, '/')}\n`
    } catch {
      note = `\n[run-filtered] ${hidden} of ${lines.length} lines hidden\n`
    }
  }
  process.stdout.write(`${shown.join('\n')}\n${note}`)
  process.exitCode = status
})
