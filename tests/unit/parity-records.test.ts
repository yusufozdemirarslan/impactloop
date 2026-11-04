// Checks on the parity records that need no browser (tests/parity/records.ts): which axe rules got worse, the guard on
// Administration's real-clock sign-in date, when a run records, and the Playwright runs npm run parity:rerecord makes,
// matched the way Playwright matches a filter (a case-insensitive pattern tested against "project file title"); and the
// AI service the parity server sees (tests/parity/server-env.ts).
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AzureLlm } from '../../server/agent/llm'
import { config } from '../../server/env'
import { axeUpdate, fixedViolations, literalSignInDates, newViolations, recording, rerecordEnv, rerecordRuns, type Violation } from '../../tests/parity/records'
import { PARITY_SERVER_ENV, unreachedModel } from '../../tests/parity/server-env'

const ARIA = new URL('../parity/baseline/aria/', import.meta.url)
const SCREENS = ['hrbp-home', 'hrbp-ask', 'hrbp-ask-verdict', 'hrbp-ask-decline', 'hrbp-log', 'hrbp-log-problems', 'hrbp-menu', 'admin-menu', 'admin-admin', 'hrbp-intervention-IL-1042']
const rule = (id: string, nodes: number): Violation => ({ id, impact: 'serious', nodes, targets: Array.from({ length: nodes }, (_, i) => `#n${i}`) })

/** The tests a run's filter selects among `titles` ("project file title"), as Playwright's --grep does. */
function selected(grep: string | undefined, titles: string[]) {
  if (!grep) return titles
  const re = new RegExp(grep, 'gi')
  return titles.filter((t) => {
    re.lastIndex = 0
    return re.test(t)
  })
}
const screenTitles = (project: string) => SCREENS.map((k) => `${project} screens.spec.ts ${k}`)
const NOTICE_TITLES = ['notice notice.spec.ts desktop sign-in page and data-use notice (desktop)', 'notice notice.spec.ts phone sign-in page and data-use notice (phone)']

describe('axe against a record', () => {
  it('reports a rule with more failing elements than recorded, and a rule the record did not have', () => {
    const before = [rule('label-content-name-mismatch', 1), rule('target-size', 2)]
    expect(newViolations([rule('label-content-name-mismatch', 1), rule('target-size', 3)], before).map((v) => v.id)).toEqual(['target-size'])
    expect(newViolations([rule('label-content-name-mismatch', 1), rule('color-contrast', 1)], before).map((v) => v.id)).toEqual(['color-contrast'])
    expect(newViolations([rule('target-size', 1)], before)).toEqual([])
  })

  it('reports a rule with fewer failing elements than recorded, or none, so the record comes down with the fix (ratchet)', () => {
    const before = [rule('label-content-name-mismatch', 1), rule('target-size', 10)]
    expect(fixedViolations([rule('label-content-name-mismatch', 1)], before)).toEqual([{ id: 'target-size', recorded: 10, now: 0 }])
    expect(fixedViolations([rule('label-content-name-mismatch', 1), rule('target-size', 4)], before)).toEqual([{ id: 'target-size', recorded: 10, now: 4 }])
    expect(fixedViolations([], before)).toEqual([
      { id: 'label-content-name-mismatch', recorded: 1, now: 0 },
      { id: 'target-size', recorded: 10, now: 0 },
    ])
  })

  it('passes a screen whose counts match its record, even when the failing elements moved', () => {
    const before = [rule('label-content-name-mismatch', 1)]
    const moved = [{ ...rule('label-content-name-mismatch', 1), targets: ['.pl-1'] }]
    expect(newViolations(moved, before)).toEqual([])
    expect(fixedViolations(moved, before)).toEqual([])
    // A rule that got worse is newViolations' to report, not the ratchet's.
    expect(fixedViolations([rule('label-content-name-mismatch', 2)], before)).toEqual([])
  })

  it('lets a re-record lower or keep an axe count, never raise one (D63)', () => {
    const before = [rule('label-content-name-mismatch', 1), rule('target-size', 10)]
    const better = [{ ...rule('label-content-name-mismatch', 1), targets: ['.pl-1'] }, rule('target-size', 2)]
    expect(axeUpdate(better, before)).toEqual({ write: better, worse: [] })
    expect(axeUpdate([], before)).toEqual({ write: [], worse: [] })
    // A rule with more failing elements, or one the record did not have, keeps the committed record and is named.
    const worse = [rule('label-content-name-mismatch', 2), rule('target-size', 1)]
    expect(axeUpdate(worse, before)).toEqual({ write: undefined, worse: [worse[0]] })
    expect(axeUpdate([...before, rule('color-contrast', 3)], before)).toEqual({ write: undefined, worse: [rule('color-contrast', 3)] })
    // A screen recorded for the first time gets its results as they are.
    expect(axeUpdate(worse, undefined)).toEqual({ write: worse, worse: [] })
  })
})

describe("Administration's sign-in date in a record", () => {
  const row = (when: string) => `      - row "Jordan Ellery (you) jordan.ellery@example.com Last sign-in ${when} Every role":\n`

  it('passes the pattern the committed records use, the app date, and an account that never signed in', () => {
    expect(literalSignInDates(readFileSync(new URL('admin-admin-desktop.yml', ARIA), 'utf8'))).toEqual([])
    expect(literalSignInDates(row('Oct 26, 2026'))).toEqual([])
    expect(literalSignInDates('        - cell "Alex Rivers alex.rivers@example.com Never signed in"\n')).toEqual([])
  })

  it('fails any other date, such as one from the real clock', () => {
    expect(literalSignInDates(row('Nov 1, 2026') + row('Dec 14, 2026'))).toEqual(['Nov 1, 2026', 'Dec 14, 2026'])
  })

  it('finds no literal sign-in date in any committed record', () => {
    const found = readdirSync(ARIA).flatMap((f) => literalSignInDates(readFileSync(new URL(f, ARIA), 'utf8')).map((d) => `${f}: ${d}`))
    expect(found).toEqual([])
  })
})

describe('the re-record command', () => {
  it('is the only way a parity run records: a PARITY_UPDATE left in a shell compares (npm run test:parity)', () => {
    expect(recording({})).toBe(false)
    expect(recording({ PARITY_UPDATE: '1' })).toBe(false)
    expect(recording({ PARITY_RERECORD: '1' })).toBe(false)
    expect(recording(rerecordEnv({ PATH: 'bin' }))).toBe(true)
    expect(rerecordEnv({ PATH: 'bin' })).toEqual({ PATH: 'bin', PARITY_UPDATE: '1', PARITY_RERECORD: '1' })
  })

  it('refuses an empty list and a screen it does not know', () => {
    expect(() => rerecordRuns([], SCREENS)).toThrow(/Name the screens to re-record/)
    expect(() => rerecordRuns(['hrbp-home', 'hrbp-homes', 'ask'], SCREENS)).toThrow(/No screen called hrbp-homes, ask\./)
  })

  it('re-records a screen at both sizes, and no screen whose key merely starts the same way', () => {
    const [run, ...more] = rerecordRuns(['hrbp-ask', 'hrbp-log'], SCREENS)
    expect(more).toEqual([])
    expect(run.projects).toEqual(['desktop', 'phone'])
    expect(run.records).toEqual(['hrbp-ask-desktop', 'hrbp-ask-phone', 'hrbp-log-desktop', 'hrbp-log-phone'])
    const titles = [...screenTitles('desktop'), ...screenTitles('phone')]
    expect(selected(run.grep, titles)).toEqual(['desktop screens.spec.ts hrbp-ask', 'desktop screens.spec.ts hrbp-log', 'phone screens.spec.ts hrbp-ask', 'phone screens.spec.ts hrbp-log'])
    // Playwright may also prefix the root suite's empty title.
    expect(selected(run.grep, [' desktop screens.spec.ts hrbp-ask', ' desktop screens.spec.ts hrbp-ask-verdict'])).toEqual([' desktop screens.spec.ts hrbp-ask'])
  })

  it('re-records one size when the key names a record, without repeating a record named twice', () => {
    const [run] = rerecordRuns(['admin-admin-phone', 'hrbp-menu', 'hrbp-menu-desktop'], SCREENS)
    expect(run.projects).toEqual(['desktop', 'phone'])
    expect(run.records).toEqual(['admin-admin-phone', 'hrbp-menu-desktop', 'hrbp-menu-phone'])
    expect(selected(run.grep, [...screenTitles('desktop'), ...screenTitles('phone')])).toEqual(['desktop screens.spec.ts hrbp-menu', 'phone screens.spec.ts hrbp-menu', 'phone screens.spec.ts admin-admin'])
  })

  it('runs the notice project only for the sign-in page and the data-use notice, on its own and first', () => {
    const runs = rerecordRuns(['hrbp-home', 'welcome-phone'], SCREENS)
    expect(runs.map((r) => r.projects)).toEqual([['notice'], ['desktop', 'phone']])
    expect(runs[0].records).toEqual(['login-phone', 'welcome-phone'])
    expect(selected(runs[0].grep, NOTICE_TITLES)).toEqual([NOTICE_TITLES[1]])
    const [both] = rerecordRuns(['login'], SCREENS)
    expect(both).toEqual({ projects: ['notice'], grep: undefined, records: ['login-desktop', 'welcome-desktop', 'login-phone', 'welcome-phone'] })
  })
})

describe('the AI service the parity server sees (B17)', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is configured by the server’s own environment, whatever .env names, so Ask opens with no pause, and is never reached', () => {
    // The server reads .env only for what its environment leaves unset (server/env.ts), so start with neither set.
    vi.stubEnv('AZURE_OPENAI_ENDPOINT', undefined)
    vi.stubEnv('GW_AZURE_OPENAI_KEY', undefined)
    for (const [name, value] of Object.entries(PARITY_SERVER_ENV)) vi.stubEnv(name, value)
    const cfg = config()
    expect(new AzureLlm(cfg).available()).toBe(true)
    expect(new URL(cfg.azureEndpoint).hostname).toBe('parity-never-calls-the-model.invalid')
    expect(cfg.azureKey).toBe('dummy-key-parity-never-calls-the-model')
    // The design-review screenshots' server gets one of its own, as unreachable.
    expect(unreachedModel('design-review')).toEqual({ GW_AZURE_OPENAI_KEY: 'dummy-key-design-review-never-calls-the-model', AZURE_OPENAI_ENDPOINT: 'https://design-review-never-calls-the-model.invalid' })
  })
})
