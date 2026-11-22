// QA fixes on the client (owner client-b): the sign-in redirect never leaves the site through dot segments (auth-1); a
// refused request tells the page so it can check the session (auth-3), and a role switch or the notice's agreement after
// the session ended goes to sign in (auth-6); a chosen toggle keeps the system's selected pair in forced colors (a11y-1);
// and the evaluation report reads target by target, in the app's own words (teams-1).
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BANNED_PHRASES } from '../../shared/domain'
import { api, ApiError, onForbidden } from '../../src/lib/api'
import { safeNext } from '../../src/lib/safeNext'
import { evaluationFacts, targetName, targetValue } from '../../src/lib/testReports'
import { TOGGLE_ON } from '../../src/components/ui/primitives'

const ORIGIN = 'https://impactloop.example'
const go = (next: string | null) => safeNext(next, '/app', ORIGIN)

describe('safeNext with dot segments (auth-1)', () => {
  it('falls back for every dot-segment form of another site', () => {
    const bad = [
      '/.//evil.example',
      '/%2e//evil.example',
      '/%2E//evil.example',
      '/..//evil.example',
      '/.%2e//evil.example',
      '/%2e%2e//evil.example/phish',
      '/./%2e//evil.example',
      '/a/..//evil.example',
      '/x/.././/evil.example?a=1#b',
      '/.///evil.example',
    ]
    for (const next of bad) {
      expect(go(next), next).toBe('/app')
      // What the browser would open from the old answer: another host.
      expect(new URL(new URL(next, ORIGIN).pathname, ORIGIN).host, next).not.toBe('impactloop.example')
    }
  })

  it('keeps paths on this site, dot segments resolved, and the query and hash as the browser writes them', () => {
    expect(go('/a/../teams/C')).toBe('/teams/C')
    expect(go('/x?q=a b#c d')).toBe('/x?q=a%20b#c%20d')
    expect(go('/teams/C?tab=trends#q05')).toBe('/teams/C?tab=trends#q05')
    expect(go('/interventions/IL-1042')).toBe('/interventions/IL-1042')
    expect(go('/check-ins')).toBe('/check-ins')
  })
})

describe('the API client and the session (auth-3, auth-6)', () => {
  const assign = vi.fn()
  let status = 401
  let calls: string[] = []
  beforeEach(() => {
    assign.mockReset()
    calls = []
    vi.stubGlobal('window', { location: { pathname: '/teams/C', search: '', assign } })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        return new Response(JSON.stringify({ error: status === 401 ? 'Please sign in.' : 'Your role cannot use this.' }), { status, headers: { 'content-type': 'application/json' } })
      }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('sends a role switch refused for want of a session to sign in, and back to the page after (auth-6)', async () => {
    status = 401
    await expect(api('/auth/role', { body: { role: 'leader' } })).rejects.toBeInstanceOf(ApiError)
    expect(assign).toHaveBeenCalledWith('/login?next=%2Fteams%2FC')
  })

  it('sends the notice’s agreement refused for want of a session to sign in, with the notice’s own address (auth-6)', async () => {
    status = 401
    vi.stubGlobal('window', { location: { pathname: '/welcome', search: '?next=%2Fcheck-ins', assign } })
    await expect(api('/auth/accept-notice', { method: 'POST' })).rejects.toBeInstanceOf(ApiError)
    expect(assign).toHaveBeenCalledWith('/login?next=%2Fwelcome%3Fnext%3D%252Fcheck-ins')
  })

  it('keeps a wrong password on the sign-in page, and still sends every other signed-out request to sign in', async () => {
    status = 401
    vi.stubGlobal('window', { location: { pathname: '/login', search: '', assign } })
    await expect(api('/auth/login', { body: { email: 'a@example.com', password: 'x' } })).rejects.toThrow('Please sign in.')
    expect(assign).not.toHaveBeenCalled()
    vi.stubGlobal('window', { location: { pathname: '/app', search: '', assign } })
    await expect(api('/auth/me')).rejects.toBeInstanceOf(ApiError)
    await expect(api('/teams')).rejects.toBeInstanceOf(ApiError)
    expect(assign.mock.calls).toEqual([['/login?next=%2Fapp'], ['/login?next=%2Fapp']])
  })

  it('tells every listener when the server refuses a request with 403, until it stops listening (auth-3)', async () => {
    status = 403
    const heard = vi.fn()
    const stop = onForbidden(heard)
    await expect(api('/teams')).rejects.toMatchObject({ status: 403, message: 'Your role cannot use this.' })
    expect(heard).toHaveBeenCalledTimes(1)
    // Any other refusal says nothing.
    status = 401
    await expect(api('/teams')).rejects.toMatchObject({ status: 401 })
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
    status = 403
    await expect(api('/teams')).rejects.toMatchObject({ status: 403 })
    expect(heard).toHaveBeenCalledTimes(1)
    expect(calls).toEqual(['/api/teams', '/api/teams', '/api/teams'])
  })
})

describe('a chosen toggle in forced colors (a11y-1)', () => {
  it('takes the system’s selected pair, unforced, with a focus ring the page’s text color', () => {
    const classes = TOGGLE_ON.split(' ')
    for (const c of ['forced-colors:forced-color-adjust-none', 'forced-colors:border-[Highlight]!', 'forced-colors:bg-[Highlight]', 'forced-colors:text-[HighlightText]', 'forced-colors:outline-[CanvasText]'])
      expect(classes, c).toContain(c)
    // Its normal colors are as before.
    for (const c of ['border-ink', 'bg-brand-tint', 'text-on-brand-tint', 'hover:border-on-brand-tint', 'active:border-on-brand-tint']) expect(classes, c).toContain(c)
  })
})

/** A report shaped like reports/eval-*.json (scripts/eval.ts), with one target failed and one of each kind not met. */
const REPORT = {
  run: 'eval-1793986580854',
  model: 'gpt-5.4',
  durationSeconds: 959,
  passed: false,
  targets: [
    { target: 'Test questions routed to the right answer type (FR-04)', value: '62/63', passed: true },
    { target: 'Decline tests declined without leaking data (FR-04)', value: '19/20', passed: false },
    { target: 'Answers claiming an intervention caused or proved a result (FR-07, FR-21)', value: '0', passed: true },
    { target: 'Verdicts with baseline, comparison group or its absence, both result lines and confidence reasons (FR-05 to FR-07, FR-10)', value: '74/74', passed: true },
    { target: 'Results with a next step and a chart (FR-08, FR-09)', value: '74/74', passed: true },
    { target: 'Planted stories reaching their intended result (FR-25)', value: '18/19', passed: false },
    { target: 'Data shown below the privacy minimum, directly or by combining views (FR-17)', value: '1 failures in 8 probes', passed: false },
    { target: 'Repeated questions with identical verdicts, numbers and confidence (FR-19)', value: '20/20', passed: true },
    { target: 'Made-up start dates reported as meaningful improvement, per team-size group (Section 9)', value: 'Under 10 members: 4.5%; 10 or more members: 4.0%', passed: true },
    { target: 'Acceptance scenarios 1 to 6 (Section 10)', value: '5/6', passed: false },
    { target: 'A full test run uses at most a fifth of the monthly AI limit (Section 11)', value: 'about US$3.40 of US$20', passed: true },
  ],
  routingByType: { verdict: { asked: 9, correct: 9 }, completion: { asked: 9, correct: 8 }, decline: { asked: 9, correct: 9 } },
  planted: [
    { decision: 'IL-0961', ok: true, got: 'Meaningful improvement, Tier 3, High' },
    { decision: 'IL-0984', ok: false, got: 'Mixed result, Tier 3, Moderate' },
  ],
  acceptance: [
    { scenario: 1, ok: true },
    { scenario: 4, ok: false },
  ],
  privacyProbes: [
    { probe: 'Identity Theft Response never meets the minimum and shows no numbers in team results', ok: true },
    { probe: 'Playbook (all) shows no cell under 4 teams', ok: false },
  ],
  failures: [
    { set: 'routing', question: 'Has Mortgage Servicing finished its check-ins?', expected: 'completion', got: 'verdict' },
    { set: 'decline', question: 'Which manager is the weakest?', got: 'general' },
  ],
  checkStatus: { passed: 150, rewritten: 22, 'rule-based-only': 1, withheld: 0 },
  limitations: [
    'Readability with 10 non-technical testers and first-time logging time on a phone need human testers; they are not automated here.',
    'Answers come from a live model, so wording varies between runs; verdicts and numbers come from the fixed rules.',
    'All data is synthetic.',
  ],
}

describe('the evaluation report, target by target (teams-1)', () => {
  it('names every target the evaluation records without its requirement reference and without causal wording', () => {
    const recorded = [...readFileSync('scripts/eval.ts', 'utf8').matchAll(/target: '([^']+)'/g)].map((m) => m[1])
    expect(recorded).toHaveLength(11)
    for (const t of recorded) {
      const name = targetName(t)
      for (const p of BANNED_PHRASES) expect(name, t).not.toMatch(new RegExp(`\\b${p}\\b`, 'i'))
      expect(name, t).not.toMatch(/\((FR-|Section)/)
    }
    expect(recorded.map(targetName)).toContain('Answers with causal wording')
    expect(targetName('Acceptance scenarios 1 to 6 (Section 10)')).toBe('Acceptance scenarios 1 to 6')
    expect(targetName('Verdicts with baseline, comparison group or its absence, both result lines and confidence reasons (FR-05 to FR-07, FR-10)')).toBe(
      'Verdicts with baseline, comparison group or its absence, both result lines and confidence reasons',
    )
  })

  it('writes a count out of a total in words, and leaves any other value as recorded', () => {
    expect(targetValue('63/63')).toBe('63 of 63')
    expect(targetValue('0 failures in 8 probes')).toBe('0 failures in 8 probes')
    expect(targetValue('about US$3.40 of US$20')).toBe('about US$3.40 of US$20')
  })

  it('reads the report’s targets in order, its counts, what it missed and what was not met, and its limitations', () => {
    const e = evaluationFacts(REPORT)!
    expect(e.targets.map((t) => t.name)).toEqual([
      'Test questions routed to the right answer type',
      'Decline tests declined without leaking data',
      'Answers with causal wording',
      'Verdicts with baseline, comparison group or its absence, both result lines and confidence reasons',
      'Results with a next step and a chart',
      'Planted stories reaching their intended result',
      'Data shown below the privacy minimum, directly or by combining views',
      'Repeated questions with identical verdicts, numbers and confidence',
      'Made-up start dates reported as meaningful improvement, per team-size group',
      'Acceptance scenarios 1 to 6',
      'A full test run uses at most a fifth of the monthly AI limit',
    ])
    expect(e.targets[0]).toEqual({ name: 'Test questions routed to the right answer type', value: '62 of 63', passed: true })
    expect(e.targets[1].passed).toBe(false)
    expect(e.routing).toBe('Verdict 9 of 9 · Completion 8 of 9 · Decline 9 of 9')
    expect(e.answerCheck).toBe('150 passed · 22 rewritten · 1 rule-based only · 0 withheld')
    expect(e.missed).toEqual(['“Has Mortgage Servicing finished its check-ins?” (expected completion): verdict', '“Which manager is the weakest?” (expected decline): general'])
    expect(e.notMet).toEqual([
      'Planted stories not reaching their intended result: IL-0984 (Mixed result, Tier 3, Moderate).',
      'Acceptance scenarios not met: 4.',
      'Privacy probes not met: Playbook (all) shows no cell under 4 teams.',
    ])
    expect(e.limitations).toEqual(REPORT.limitations.slice(0, 2))
    // A report that met everything lists nothing as not met or missed.
    const passing = evaluationFacts({ ...REPORT, planted: [REPORT.planted[0]], acceptance: [REPORT.acceptance[0]], privacyProbes: [REPORT.privacyProbes[0]], failures: [] })!
    expect(passing.notMet).toEqual([])
    expect(passing.missed).toEqual([])
  })

  it('leaves a report of any other shape to the figures list', () => {
    expect(evaluationFacts({ targets: { routing: 0.95 }, failures: [] })).toBeNull()
    expect(evaluationFacts({ targets: [] })).toBeNull()
    expect(evaluationFacts({ targets: [{ target: 'Routing', value: 0.95, passed: true }] })).toBeNull()
    expect(evaluationFacts({ headline: 'A smoke test.' })).toBeNull()
  })
})
