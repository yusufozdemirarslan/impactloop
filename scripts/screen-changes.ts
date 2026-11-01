// Which files that can change what a screen shows differ from main: npm test runs the parity suite when any do
// (scripts/verify.ts). Server text and seeded data appear in the parity records too, and a package update can change how a
// chart draws, so the list goes beyond the front end.
import { spawnSync } from 'node:child_process'

export const SCREEN_INPUTS = ['src', 'shared', 'server', 'data', 'db/migrations', 'index.html', 'vite.config.ts', 'public', 'package.json', 'package-lock.json', 'tests/parity', 'scripts/reset-db.ts']

/**
 * Files under SCREEN_INPUTS that differ from `base`: committed since this branch left it, or changed in the working tree
 * (edited, staged or new). Null when git cannot tell, for example with no `base` branch.
 */
export function screenChanges(base = 'main', cwd = process.cwd()): string[] | null {
  const git = (...args: string[]) => {
    const r = spawnSync('git', [...args, '--', ...SCREEN_INPUTS], { cwd, encoding: 'utf8' })
    return r.status === 0 ? r.stdout.split('\n').map((l) => l.trim()).filter(Boolean) : null
  }
  const lists = [git('diff', '--name-only', `${base}...HEAD`), git('diff', '--name-only', 'HEAD'), git('ls-files', '--others', '--exclude-standard')]
  return lists.every((l) => l !== null) ? [...new Set(lists.flat() as string[])].sort() : null
}
