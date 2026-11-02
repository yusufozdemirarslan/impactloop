// Verdict bar labels (UX-18): a count shows wherever its digits fit, and a narrow chart (a phone) gives the category
// names a narrower column, so short segments keep their counts, but only while every name still fits its own row.
import { describe, expect, it } from 'vitest'
import { LABEL_COLUMN, labelColumn, labelLines, segmentLabelFits } from '../../src/lib/chartLabels'

/** The demo menu, as Playbook and the leadership summary label their bars. */
const MENU = ['Weekly one-on-ones', 'Recognition routine', 'Coaching', 'Workload rebalancing', 'Work-schedule redesign']
/** The chart heights each screen passes (PlaybookPage, LeadershipSummaryPage, AskPage). */
const playbook = (n: number) => 34 + n * 37
const summary = (n: number) => n * 40 + 40
const ask = (n: number) => Math.max(140, n * 52)

describe('segment counts', () => {
  it('shows a one-digit count from 11 px and a two-digit count from 18 px', () => {
    expect(segmentLabelFits(1, 11)).toBe(true)
    expect(segmentLabelFits(1, 10.8)).toBe(false)
    expect(segmentLabelFits(12, 17.9)).toBe(false)
    expect(segmentLabelFits(12, 18)).toBe(true)
  })
})

describe('label lines', () => {
  it('wraps between words, keeping a word that fits whole', () => {
    expect(labelLines('Coaching', 112)).toBe(1)
    expect(labelLines('Weekly one-on-ones', 112)).toBe(2)
    expect(labelLines('Work-schedule redesign', 112)).toBe(2)
  })

  it('gives a word wider than the box every line it fills', () => {
    expect(labelLines('Interdepartmental-shadowing-and-mentoring', 112)).toBe(3)
    expect(labelLines('Peer Interdepartmental-shadowing-and-mentoring', 112)).toBe(4)
  })
})

describe('label column', () => {
  it('narrows on phones and keeps the approved desktop width', () => {
    // Widths measured at 390 and 1440 px: Playbook 292 and 370, the leadership summary 342 and 460.
    expect(labelColumn(292, playbook(5), MENU)).toBe(LABEL_COLUMN.narrow)
    expect(labelColumn(342, summary(5), MENU)).toBe(LABEL_COLUMN.narrow)
    expect(labelColumn(370, playbook(5), MENU)).toBe(LABEL_COLUMN.wide)
    expect(labelColumn(460, summary(5), MENU)).toBe(LABEL_COLUMN.wide)
  })

  it('keeps the wide column until the chart is measured', () => {
    expect(labelColumn(0, playbook(5), MENU)).toBe(LABEL_COLUMN.wide)
  })

  it('keeps the wide column when a long name would run into its neighbours', () => {
    // FR-01 allows 60 characters; four lines at 120 px would overflow Playbook's 43 px rows.
    const long = 'Cross-team peer feedback circles with rotating facilitators'
    expect(long.length).toBeLessThanOrEqual(60)
    expect(labelColumn(292, playbook(5), [...MENU.slice(0, 4), long])).toBe(LABEL_COLUMN.wide)
  })

  it('narrows an Ask playbook answer only while its type and function names fit their rows', () => {
    const short = ['Coaching · Customer service', 'Recognition routine · Customer service', 'Weekly one-on-ones · Customer service']
    expect(labelColumn(308, ask(3), short)).toBe(LABEL_COLUMN.narrow)
    const long = [...short, 'Work-schedule redesign · Card disputes and fraud', 'Workload rebalancing · Card disputes and fraud', 'Coaching · Card disputes and fraud']
    expect(labelColumn(308, ask(6), long)).toBe(LABEL_COLUMN.wide)
  })
})
