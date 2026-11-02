// npm run typecheck (tsc -b) checks every TypeScript file the repo tracks: each one is in the include list of a project
// that tsconfig.json references, so a script folder outside them (as design-review/ was) cannot skip the type check.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const json = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as { include?: string[]; references?: { path: string }[] }
const escape = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')

/** A tsconfig include entry as a test on a repo path: a folder holds everything under it, and * and ** match as in TypeScript. */
function covers(include: string) {
  const glob = include.replace(/^\.\//, '')
  if (!glob.includes('*')) return (file: string) => file === glob || file.startsWith(`${glob}/`)
  const re = new RegExp(`^${glob.split('**/').map((part) => part.split('*').map(escape).join('[^/]*')).join('(?:.*/)?')}$`)
  return (file: string) => re.test(file)
}

describe('the type check', () => {
  it('covers every TypeScript file in the repo', () => {
    const includes = (json('tsconfig.json').references ?? []).flatMap((r) => json(r.path).include ?? []).map(covers)
    const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx', '*.mts', '*.cts'], { encoding: 'utf8' }).split('\n').filter(Boolean)
    expect(files).toContain('design-review/shoot.ts')
    expect(files.filter((file) => !includes.some((test) => test(file)))).toEqual([])
  })
})
