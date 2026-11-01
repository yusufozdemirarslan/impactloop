// When the fast check runs parity: a file that can change a screen differs from main, committed on the branch or
// changed in the working tree; docs alone, or a file touched without a change, never trigger it. Each case runs git in a
// throwaway repository that ignores this computer's git settings.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screenChanges } from '../../scripts/screen-changes'

let repo: string
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
const write = (file: string, text: string) => {
  mkdirSync(dirname(join(repo, file)), { recursive: true })
  writeFileSync(join(repo, file), text)
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'impactloop-screens-'))
  // An empty global config and no system config: no signing, hooks or line-ending rules from this computer.
  writeFileSync(`${repo}.gitconfig`, '')
  vi.stubEnv('GIT_CONFIG_GLOBAL', `${repo}.gitconfig`)
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Screen check')
  git('config', 'user.email', 'screen-check@example.com')
  write('src/App.tsx', 'export const app = 1\n')
  write('docs/notes.md', '# Notes\n')
  git('add', '.')
  git('commit', '-q', '-m', 'start')
  git('switch', '-q', '-c', 'work')
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(`${repo}.gitconfig`, { force: true })
  rmSync(repo, { recursive: true, force: true })
})

describe('parity in the fast check', () => {
  it('is skipped when only docs differ from main, committed or not, and for a file touched without a change', () => {
    write('docs/notes.md', '# Notes\n\nMore notes.\n')
    git('commit', '-q', '-a', '-m', 'docs')
    write('docs/new.md', 'A new page.\n')
    utimesSync(join(repo, 'src/App.tsx'), new Date(), new Date(Date.now() + 60_000))
    expect(screenChanges('main', repo)).toEqual([])
  })

  it('runs for a screen file edited, staged, new or committed since the branch left main', () => {
    write('src/App.tsx', 'export const app = 2\n')
    expect(screenChanges('main', repo)).toEqual(['src/App.tsx'])
    git('commit', '-q', '-a', '-m', 'app')
    expect(screenChanges('main', repo)).toEqual(['src/App.tsx'])
    write('server/routes/new.ts', 'export {}\n')
    write('package.json', '{}\n')
    git('add', 'package.json')
    expect(screenChanges('main', repo)).toEqual(['package.json', 'server/routes/new.ts', 'src/App.tsx'])
  })

  it('cannot tell without the base branch, so parity runs', () => {
    expect(screenChanges('no-such-branch', repo)).toBeNull()
  })
})
