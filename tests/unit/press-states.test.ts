// Press states (UX-17, DESIGN.md "Press"): touch screens never hover, and Tailwind applies hover: only on devices that can,
// so every class list in the app that changes something on hover also says what a press shows.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []))

/** The variants of each utility in a class list ("not-disabled:hover:bg-canvas" has not-disabled and hover). */
const variants = (classes: string) => classes.split(/\s+/).map((c) => c.split(':').slice(0, -1))

/** Class lists with a hover style and no active one. Removing an underline on hover changes nothing to press, so it needs no twin. */
function hoverWithoutPress(source: string) {
  const lists = [...source.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3])
  return lists.filter((list) => {
    const hover = list.split(/\s+/).some((c) => c.split(':').slice(0, -1).includes('hover') && !c.endsWith('hover:no-underline'))
    return hover && !variants(list).some((v) => v.includes('active'))
  })
}

describe('press states', () => {
  it('finds a hover style with no press twin', () => {
    expect(hoverWithoutPress(`<tr className="align-top hover:bg-surface">`)).toEqual(['align-top hover:bg-surface'])
    expect(hoverWithoutPress(`cx('rounded-sm border', on ? 'bg-brand-tint' : 'border-line-strong not-disabled:hover:border-ink-soft')`)).toEqual(['border-line-strong not-disabled:hover:border-ink-soft'])
  })

  it('accepts a twin that shows a different change, and an underline removed on hover', () => {
    expect(hoverWithoutPress(`'bg-brand not-disabled:hover:bg-canvas active:bg-surface'`)).toEqual([])
    expect(hoverWithoutPress(`'text-ink no-underline hover:no-underline'`)).toEqual([])
    expect(hoverWithoutPress(`'group-hover:text-ink'`)).toEqual([])
  })

  it('gives every hover style in the app a press twin', () => {
    const missing = files('src').flatMap((f) => hoverWithoutPress(readFileSync(f, 'utf8')).map((list) => `${f}: ${list}`))
    expect(missing).toEqual([])
  })

  it('gives every hover style on the landing page a press twin', () => {
    expect(hoverWithoutPress(readFileSync('landing.html', 'utf8'))).toEqual([])
  })
})
