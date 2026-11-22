// QA fixes in the rules engine and the panel (November 6, 2026): a verdict is final once its fourth after quarter
// arrives, reportable or not, and says how many it used (home-5), counting the quarters its lines use (engine-1); a stop
// saved after the final verdict never stretches an intervention into later quarters (home-4); a result whose check-ins
// have ended never offers recording as a change (engine-2); and no weekly point shows a week, or a week of a quarter,
// below the privacy minimum (teams-4), while the rules, which never read weekly points, give the same results.
import { describe, expect, it } from 'vitest'
import { Engine } from '../../server/analysis/engine'
import { falseStartTest } from '../../server/analysis/falseStart'
import { Panel } from '../../server/analysis/panel'
import { weekTrend } from '../../server/analysis/reports'
import type { RawCheckIn, RawIntervention } from '../../server/analysis/types'
import { rawFromCsv } from '../../server/data/load'
import { addDays } from '../../shared/dates'
import { PRIVACY_MIN } from '../../shared/domain'

const PREPARED = ['2026Q4', '2027Q1', '2027Q2', '2027Q3']
/** The original data, then each prepared quarter added in turn. */
const engines = [0, 1, 2, 3, 4].map((n) => new Engine(rawFromCsv(PREPARED.slice(0, n))))
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** ISO dates of every "Month D, YYYY" in a sentence. */
const datesIn = (text: string) =>
  [...text.matchAll(/\b([A-Z][a-z]+) (\d{1,2}), (\d{4})\b/g)].filter((m) => MONTHS.includes(m[1])).map((m) => `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`)

describe('a verdict is final once its fourth after quarter arrives (home-5, PRD Section 7)', () => {
  for (const e of engines) {
    describe(`on ${e.currentDate}`, () => {
      it('makes Merchant Services’s verdicts final, with the reason saying three of four were reportable', () => {
        for (const id of ['IL-0932', 'IL-0942']) {
          const a = e.assess(id)
          expect([a.state, a.plan.after.length, a.lines.map((l) => l.quartersUsed)], id).toEqual(['verdict', 4, [3, 3]])
          expect(a.isFinal, id).toBe(true)
          expect(a.confidenceReasons, id).toContain('Fewer than four after quarters (three of four reportable)')
          expect(a.confidenceReasons.join(' '), id).not.toContain('so far')
        }
      })

      it('says how many after quarters a verdict used, not how many arrived', () => {
        expect(e.assess('IL-0942').explanation).toContain('improved more than at 15 similar teams over three after quarters')
        for (const iv of e.interventions.values()) {
          const a = e.assess(iv.id)
          const over = a.explanation.match(/over (\w+) after quarters?\b/)
          if (a.state === 'verdict' && over) expect(over[1], iv.id).toBe(['no', 'one', 'two', 'three', 'four'][a.lines[0].quartersUsed])
        }
      })

      it('never promises a final verdict on a date that has passed, and says "so far" only while after quarters can still arrive', () => {
        for (const iv of e.interventions.values()) {
          const a = e.assess(iv.id)
          if (a.state === 'verdict' && !a.isFinal) {
            expect(a.plan.after.length, iv.id).toBeLessThan(4)
            expect(a.finalVerdictDate! > e.currentDate, iv.id).toBe(true)
          }
          for (const s of a.showYourWork.whatWouldChange) for (const d of datesIn(s)) expect(d > e.currentDate, `${iv.id}: ${s}`).toBe(true)
          if (a.confidenceReasons.some((r) => r.includes('so far'))) expect(a.plan.after.length, iv.id).toBeLessThan(4)
          if (a.isFinal) expect(a.showYourWork.whatWouldChange.join(' '), iv.id).not.toContain('gives the final verdict')
        }
      })
    })
  }

  it('keeps "so far" for a verdict whose after quarters are still arriving (IL-1042, three of four)', () => {
    const a = engines[0].assess('IL-1042')
    expect([a.isFinal, a.plan.after.length]).toEqual([false, 3])
    expect(a.confidenceReasons).toContain('Fewer than four after quarters (three of four so far)')
    expect(a.showYourWork.whatWouldChange).toContain('The fourth after quarter, which gives the final verdict on January 1, 2027.')
  })
})

describe('a verdict counts the after quarters its lines use, as the chart note and Ask do (engine-1)', () => {
  // Coaching for Merchant Services logged on October 26, 2026, each check-in recorded Done as planned when due. Q1 2027 is
  // reportable, but its same-season baseline quarter, Q1 2026, had under half the team answering, so it has no pair.
  const iv: RawIntervention = { id: 'IL-team-gg', teamId: 'GG', type: 'Coaching', otherName: null, playbookCategory: 'Coaching', focusItem: 'Q01', outcome: 'absenteeism', startDate: '2026-09-28', loggedDate: '2026-10-26', owner: 'Manager', checkInWeeks: 4, stoppedDate: null, assessedFocusItem: 'Q01', assessedOutcome: 'absenteeism', assessedStartDate: '2026-09-28', loggedDuringUse: true }
  const assess = (e: Engine) => {
    const checkIns: RawCheckIn[] = []
    for (let due = '2026-10-26', k = 1; due <= e.currentDate; due = addDays(due, 28), k++) checkIns.push({ interventionId: iv.id, number: k, dueDate: due, recordedDate: due, response: 'Done as planned' })
    return e.assessHypothetical(iv, checkIns)
  }

  it('says "over one after quarter" when one is used, while the confidence reason still counts the reportable ones', () => {
    for (const [n, arrived, used, over, reason] of [
      [2, 2, 1, 'over one after quarter.', 'Fewer than four after quarters (two of four so far)'],
      [3, 3, 2, 'over two after quarters.', 'Fewer than four after quarters (three of four so far)'],
      [4, 4, 3, 'over three after quarters.', null],
    ] as const) {
      const e = engines[n]
      const a = assess(e)
      expect([a.state, a.plan.after.length, a.lines.map((l) => l.quartersUsed)], e.currentDate).toEqual(['verdict', arrived, [used, used]])
      expect(a.explanation, e.currentDate).toContain(`Merchant Services's Q01 Know What's Expected and absenteeism moved no more than at 9 similar teams ${over}`)
      // Every reportable after quarter counts toward the evidence minimum (PRD Section 7), paired or not.
      expect(a.confidenceReasons.filter((r) => r.startsWith('Fewer than four')), e.currentDate).toEqual(reason ? [reason] : [])
    }
  })
})

describe('a not-carried-out result once its check-ins have ended (engine-2, client-a-2, home-3)', () => {
  const RECORDING = 'Completing the intervention as planned and recording check-ins.'
  const ended = (e: Engine, id: string) => e.endDate(e.interventions.get(id)!) <= e.currentDate

  it('offers nothing for IL-0928, whose check-ins ended on April 1, 2026, and keeps its explanation and next step', () => {
    const a = engines[0].assess('IL-0928')
    expect([a.state, ended(engines[0], 'IL-0928')]).toEqual(['not-carried-out', true])
    expect(a.showYourWork.whatWouldChange).toEqual([])
    // Re-planning stays possible, so the explanation and the PRD next step stay.
    expect(a.explanation).toContain('Completing or re-planning it comes first.')
    expect(a.nextStep).toBe('Adjust: complete or re-plan before assessing')
  })

  it('offers recording for IL-0987 while its check-ins are open, and nothing once they end (April 1, 2027)', () => {
    const open = engines[0].assess('IL-0987')
    expect([open.state, ended(engines[0], 'IL-0987')]).toEqual(['not-carried-out', false])
    expect(open.showYourWork.whatWouldChange).toEqual([RECORDING])
    const closed = engines[2].assess('IL-0987')
    expect([closed.state, ended(engines[2], 'IL-0987')]).toEqual(['not-carried-out', true])
    expect(closed.showYourWork.whatWouldChange).toEqual([])
  })

  for (const e of engines) {
    it(`on ${e.currentDate}, offers recording to no result whose check-ins have ended, and keeps it for open ones`, () => {
      let closed = 0
      for (const iv of e.interventions.values()) {
        const a = e.assess(iv.id)
        if (ended(e, iv.id)) {
          closed++
          expect(a.showYourWork.whatWouldChange.filter((s) => /recording/i.test(s)), iv.id).toEqual([])
        } else if (a.state === 'not-carried-out') expect(a.showYourWork.whatWouldChange, iv.id).toEqual([RECORDING])
      }
      expect(closed).toBeGreaterThan(0)
    })
  }
})

describe('a stop saved after the final verdict (home-4)', () => {
  it('ends the intervention when its final verdict arrived, so it overlaps nothing later', () => {
    const base = engines[0]
    const raw = rawFromCsv()
    // IL-0922's check-ins ended when its fourth after quarter arrived; a stop on today's date was possible before home-4.
    const late = new Engine({ ...raw, interventions: raw.interventions.map((iv) => (iv.id === 'IL-0922' ? { ...iv, stoppedDate: raw.currentDate } : iv)) })
    const final = base.endDate(base.interventions.get('IL-0922')!)
    expect(final < raw.currentDate).toBe(true)
    expect(late.endDate(late.interventions.get('IL-0922')!)).toBe(final)
    expect(late.assess('IL-0985').overlapIds).toEqual(base.assess('IL-0985').overlapIds)
    expect(late.assess('IL-0985').confidenceReasons).toEqual(base.assess('IL-0985').confidenceReasons)
    // A stop before the final verdict still ends it on the stop date.
    const early = new Engine({ ...raw, interventions: raw.interventions.map((iv) => (iv.id === 'IL-1042' ? { ...iv, stoppedDate: '2026-09-01' } : iv)) })
    expect(early.endDate(early.interventions.get('IL-1042')!)).toBe('2026-09-01')
  })
})

describe('weekly points follow the privacy minimum per week and per quarter (teams-4, PRD Section 9, D26)', () => {
  const NONE = { members: null, leavers: null, hires: null, absenteeism: null, productivity: null, csat: null, workCompleted: null }

  it('shows no weekly figure for Account Takeover Response’s two weeks of 3 members, and keeps the weeks around them', () => {
    const points = new Map(engines[0].panel.weeks('U').map((w) => [w.weekStart, w]))
    for (const week of ['2024-02-05', '2024-02-12']) expect(points.get(week), week).toMatchObject({ weekStart: week, ...NONE })
    expect(points.get('2024-01-29')!.members).toBeGreaterThanOrEqual(PRIVACY_MIN)
    expect(points.get('2024-01-29')!.absenteeism).not.toBeNull()
    expect(points.get('2024-02-19')!.productivity).not.toBeNull()
    for (const m of ['absenteeism', 'productivity', 'csat', 'workCompleted', 'members'] as const) {
      const trend = new Map(weekTrend(engines[0], 'U', m).map((p) => [p.period, p.value]))
      expect([trend.get('2024-02-05'), trend.get('2024-02-12')], m).toEqual([null, null])
    }
    expect(weekTrend(engines[0], 'U', 'members').every((p) => p.value === null || p.value >= PRIVACY_MIN)).toBe(true)
  })

  it('blanks exactly the weeks under 4 members and the weeks of loaded quarters that average under 4, on every team and quarter', () => {
    for (const e of engines) {
      const rawWeek = new Map(e.raw.weeks.map((w) => [`${w.teamId}|${w.weekStart}`, w]))
      for (const t of e.raw.teams) {
        for (const p of e.panel.weeks(t.id)) {
          const w = rawWeek.get(`${t.id}|${p.weekStart}`)!
          // A quarter not loaded yet (the current one) has no cell, so only its weeks' own headcounts count.
          const hidden = w.headcount < PRIVACY_MIN || (e.panel.cell(t.id, p.quarterId)?.members ?? PRIVACY_MIN) < PRIVACY_MIN
          if (hidden) expect(p, `${e.currentDate} ${t.id} ${p.weekStart}`).toMatchObject(NONE)
          else expect(p.members, `${e.currentDate} ${t.id} ${p.weekStart}`).toBe(w.headcount)
        }
      }
    }
  })

  it('hides a hidden quarter’s weeks even when the team averages 4 or more over its history', () => {
    const raw = rawFromCsv()
    // Scam Recovery with one more member from 2026: its history now averages 4 or more, while 2025Q4 still averages under 4.
    const panel = new Panel({ ...raw, weeks: raw.weeks.map((w) => (w.teamId === 'LL' && w.quarterId >= '2026Q1' ? { ...w, headcount: w.headcount + 1 } : w)) })
    expect(panel.cell('LL', '2025Q4')!.members!).toBeLessThan(PRIVACY_MIN)
    const points = panel.weeks('LL')
    const q4 = points.filter((p) => p.quarterId === '2025Q4')
    expect(q4.length).toBeGreaterThan(0)
    for (const p of q4) expect(p, p.weekStart).toMatchObject(NONE)
    expect(points.some((p) => p.quarterId === '2026Q1' && p.absenteeism !== null)).toBe(true)
    // A team below the minimum over its whole history still has no weekly points at all (Identity Theft Response).
    expect(panel.weeks('K')).toEqual([])
  })

  it('leaves every result the same: the rules and the false-start test never read weekly points', () => {
    const e = new Engine(rawFromCsv())
    e.panel.weeks = () => {
      throw new Error('the rules read a weekly point')
    }
    const results = [...e.interventions.keys()].map((id) => {
      const a = e.assess(id)
      for (const l of a.lines) e.chart(id, l.measure)
      return a
    })
    expect(results).toEqual([...engines[0].interventions.keys()].map((id) => engines[0].assess(id)))
    expect(falseStartTest(e)).toEqual(falseStartTest(engines[0]))
  })
})
