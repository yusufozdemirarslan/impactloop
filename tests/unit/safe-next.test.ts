// The sign-in redirect only ever leads to a path on this site (security review: open redirect).
import { describe, expect, it } from 'vitest'
import { safeNext } from '../../src/lib/safeNext'

const ORIGIN = 'https://impactloop.example'
const go = (next: string | null) => safeNext(next, '/', ORIGIN)

describe('safeNext', () => {
  it('keeps paths on this site, with their query and hash', () => {
    expect(go('/check-ins')).toBe('/check-ins')
    expect(go('/teams/C?tab=trends#q05')).toBe('/teams/C?tab=trends#q05')
    expect(go('/%5Cnot-a-host')).toBe('/%5Cnot-a-host')
  })

  it('falls back for anything that could lead to another site', () => {
    for (const bad of ['//evil.example', '/\\evil.example', '/\\/evil.example', '/\t/evil.example', '/\n/evil.example', 'https://evil.example/', 'evil.example', 'javascript:alert(1)', ' /x'])
      expect(go(bad), JSON.stringify(bad)).toBe('/')
  })

  it('never loops back to sign-in or the notice, and handles a missing value', () => {
    expect(go('/login?next=/x')).toBe('/')
    expect(go('/welcome')).toBe('/')
    expect(go('/Login')).toBe('/')
    expect(go('/WELCOME?next=/x')).toBe('/')
    expect(go(null)).toBe('/')
    expect(go('')).toBe('/')
  })
})
