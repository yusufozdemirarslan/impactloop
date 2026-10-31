// Success metrics (PRD Section 10, R-11): counts from first-party audit-log events, never shares. Activation counts
// sign-ins as an HR business partner or manager that opened a verdict; sign-ins from before measuring began, paused
// results and untimed saves are left out where they would mislead.
import { describe, expect, it } from 'vitest'
import { median, successMetrics } from '../../server/analysis/successMetrics'
import { CHECK_IN_RESPONSES } from '../../shared/domain'

/** An audit-log row as GET /api/success-metrics reads it; no detail is stored as null. */
const row = (action: string, detail: Record<string, unknown> | null = null) => ({ action, detail: detail === null ? null : JSON.stringify(detail) })

const [V1, V2, V3] = ['7f1c2a9e-0b1d-4c3e-8f5a-1b2c3d4e5f60', '2a9e7f1c-4c3e-4b1d-9f5a-3d4e5f601b2c', '9e7f1c2a-3e0b-4d1c-a5f8-5f601b2c3d4e']
/** One sign-in from before measuring began, then one visit each as HR business partner, manager and reviewer. */
const SIGN_INS = [row('sign-in'), row('sign-in', { visit: V1, role: 'hrbp' }), row('sign-in', { visit: V2, role: 'manager' }), row('sign-in', { visit: V3, role: 'reviewer' })]
const view = (visit: string | null, source: 'detail' | 'ask', label: string | null, seconds: number) => row('verdict_viewed', { source, state: 'verdict', label, tier: label ? 3 : 1, secondsSinceSignIn: seconds, visit })

describe('success metrics: activation', () => {
  it('counts sign-ins as an HR business partner or manager, not other roles or sign-ins with no visit key', () => {
    expect(successMetrics(SIGN_INS).activation.signIns).toBe(2)
    expect(successMetrics([row('sign-in')]).activation.signIns).toBe(0)
  })

  it('counts each sign-in that opened a labeled verdict once, and how many did so within 10 minutes', () => {
    const m = successMetrics([
      ...SIGN_INS,
      view(V1, 'detail', 'Meaningful improvement', 300),
      // Paused by reviewers: no label was shown, so it is not a verdict.
      view(V1, 'detail', null, 320),
      view(V2, 'ask', 'No meaningful change', 900),
      // No visit key (a session open before measuring began): a verdict opened, but no sign-in to credit.
      view(null, 'detail', 'Mixed result', 30),
    ])
    expect(m.activation).toEqual({ signIns: 2, openedVerdict: 2, within10Minutes: 1, verdictsOpened: 3, fromDetail: 2, fromAsk: 1, improvements: 1 })
  })

  it('times a sign-in by its first verdict, and leaves out sign-ins that started in another role', () => {
    const m = successMetrics([...SIGN_INS, view(V2, 'ask', 'Decline', 1200), view(V2, 'detail', 'Decline', 590), view(V3, 'detail', 'Meaningful improvement', 10)])
    expect(m.activation).toMatchObject({ signIns: 2, openedVerdict: 1, within10Minutes: 1, verdictsOpened: 3 })
  })
})

describe('success metrics: logging, check-ins, list filters and first run', () => {
  it('times saves by device, leaving untimed saves out of the median, and counts AI fills', () => {
    const save = (device: string | null, durationSeconds: number | null, aiFillUsed = false) => row('log_saved', { durationSeconds, teamCount: 1, device, aiFillUsed, visit: V1 })
    const m = successMetrics([save('phone', 100, true), save('phone', 140), save('desktop', 50), save('desktop', 70), save('desktop', null)])
    expect(m.logging).toEqual({
      saves: 5,
      withAiFill: 1,
      byDevice: [
        { device: 'phone', timed: 2, medianSeconds: 120, underTwoMinutes: 1 },
        { device: 'desktop', timed: 2, medianSeconds: 60, underTwoMinutes: 2 },
      ],
    })
  })

  it('counts check-in answers in their fixed order, with lateness, phones and undos', () => {
    const m = successMetrics([
      row('checkin_recorded', { response: 'Done as planned', late: true, device: 'desktop', visit: V2 }),
      row('checkin_recorded', { response: 'Done as planned', late: false, device: 'phone', visit: V2 }),
      row('checkin_recorded', { response: 'Partly done', late: false, device: null, visit: V2 }),
      row('checkin_undone', { response: 'Partly done', device: 'desktop', visit: V2 }),
    ])
    expect(m.checkIns).toEqual({ recorded: 3, responses: CHECK_IN_RESPONSES.map((response, i) => ({ response, count: [2, 1, 0][i] })), late: 1, onPhone: 1, undone: 1 })
  })

  it('counts list views, chosen results and team searches', () => {
    const list = (view: string, result: string, searched: boolean) => row('interventions_filtered', { view, result, type: 'all', searched, visit: V1 })
    const m = successMetrics([list('all', 'all', false), list('verdicts', 'Meaningful improvement', true), list('all', 'Decline', false)])
    expect(m.filters).toEqual({ listViews: 3, withResult: 2, improvements: 1, searched: 1 })
  })

  it('counts each first-run step once per visit, however often the card showed', () => {
    const step = (visit: string, s: string) => row('first_run_step', { step: s, visit })
    const m = successMetrics([step(V1, 'shown'), step(V1, 'shown'), step(V2, 'shown'), step(V1, 'verdict'), step(V2, 'dismissed')])
    expect(m.firstRun).toEqual([
      { step: 'shown', signIns: 2 },
      { step: 'verdict', signIns: 1 },
      { step: 'ask', signIns: 0 },
      { step: 'log', signIns: 0 },
      { step: 'dismissed', signIns: 1 },
    ])
  })
})

describe('success metrics: what counts as measured', () => {
  it('counts sign-ins with a visit key and the seven events, nothing else', () => {
    const rows = [...SIGN_INS, row('log intervention', { teamId: 'C', type: 'Coaching' }), row('record check-in', { number: 1 }), row('first_run_step', { step: 'shown', visit: V1 }), view(V1, 'detail', 'Decline', 5)]
    expect(successMetrics(rows).events).toBe(3 + 2)
  })

  it('reads zeros before anything is measured, with no shares or rates', () => {
    const m = successMetrics([])
    expect(m.events).toBe(0)
    expect(m.activation).toEqual({ signIns: 0, openedVerdict: 0, within10Minutes: 0, verdictsOpened: 0, fromDetail: 0, fromAsk: 0, improvements: 0 })
    expect(m.logging.byDevice.map((d) => d.medianSeconds)).toEqual([null, null])
    expect(JSON.stringify(m)).not.toMatch(/share|rate|percent/i)
  })

  it('ignores a detail that is not JSON, without throwing', () => {
    const m = successMetrics([
      { action: 'sign-in', detail: '{"visit": ' },
      { action: 'verdict_viewed', detail: 'not json' },
      { action: 'first_run_step', detail: '"shown"' },
      { action: 'log_saved', detail: '[120]' },
    ])
    expect(m.activation.signIns).toBe(0)
    expect(m.activation.verdictsOpened).toBe(0)
    expect(m.firstRun.every((s) => s.signIns === 0)).toBe(true)
    expect(m.logging).toMatchObject({ saves: 1, withAiFill: 0 })
    expect(m.logging.byDevice.every((d) => d.timed === 0)).toBe(true)
    // The three event rows are still measured rows; the unreadable sign-in has no visit key.
    expect(m.events).toBe(3)
  })
})

describe('median', () => {
  it('is the middle value in whole seconds, or null with nothing to time', () => {
    expect(median([])).toBeNull()
    expect(median([5])).toBe(5)
    expect(median([1, 2])).toBe(2) // 1.5, rounded
    expect(median([3, 1, 2])).toBe(2)
    expect(median([140, 100])).toBe(120)
  })
})
