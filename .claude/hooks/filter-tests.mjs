// PreToolUse hook (matcher Bash): sends test commands through run-filtered.mjs so that long test output reaches Claude
// short. It rewrites only a command that is a single test run, with any arguments: `npm test`, `npm run test[:name]`,
// `npm run verify[:full]`, `npx vitest ...` or `npx playwright test ...`, with no unquoted shell operators. Anything
// else, including a piped test command (`npm test 2>&1 | tail -n 400` shows the raw output), passes through untouched.
// The rewritten command carries the original in base64 (no quoting problems in Git Bash) and repeats it as a comment.
// It returns updatedInput without a permissionDecision, so the normal permission flow still applies. On any error it
// prints nothing and exits 0, which leaves the command as it was.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const TEST_COMMAND = /^(npm\s+(test|t|run\s+(test|verify)(:[\w:-]+)?)|npx\s+(vitest|playwright\s+test))(\s|$)/

// True when the command has a shell operator outside quotes (a pipe, a list, a redirect, a subshell or a line break),
// or unbalanced quotes: such commands are left alone.
export function hasShellOperators(command) {
  let quote = null
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"') i++
      continue
    }
    if (c === '\\') {
      i++
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      continue
    }
    if ('|&;<>`\n\r'.includes(c) || (c === '$' && command[i + 1] === '(')) return true
  }
  return quote !== null
}

export function rewrite(command) {
  if (typeof command !== 'string') return null
  const trimmed = command.trim()
  if (!TEST_COMMAND.test(trimmed) || hasShellOperators(trimmed) || trimmed.includes('run-filtered.mjs')) return null
  const runner = join(dirname(fileURLToPath(import.meta.url)), 'run-filtered.mjs').replace(/\\/g, '/')
  return `node "${runner}" ${Buffer.from(trimmed, 'utf8').toString('base64')} # ${trimmed}`
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
  const command = input.tool_name === 'Bash' ? rewrite(input.tool_input?.command) : null
  if (command) {
    process.stdout.write(
      JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: { ...input.tool_input, command } } }),
    )
  }
} catch {
  // Never block or change a command because of a hook error.
}
process.exit(0)
