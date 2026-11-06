// Verdict bar labels (UX-18): a count shows wherever its digits fit, and a narrow chart (a phone) gives the category
// names a narrower column, so short segments keep their counts, but only while every name still fits its own row. A line
// chart's "After quarters" label stays whole inside the chart and clear of the Start line, however narrow its band (E2E-11).
import { describe, expect, it } from 'vitest'
import { afterLabelBox, LABEL_COLUMN, labelColumn, labelLines, segmentLabelFits } from '../../src/lib/chartLabels'

/** The demo menu, as Playbook and the leadership summary label their bars. */
const MENU = ['Weekly one-on-ones', 'Recognition routine', 'Coaching', 'Workload rebalancing', 'Work-schedule redesign']
/** The chart heights each screen passes (PlaybookPage, LeadershipSummaryPage, and Ask's AskChat). */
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

describe('the "After quarters" label', () => {
  // Measured in Chromium: the chart's width and where the band and the Start line fall, at 1440 and 320 px.
  it('wraps to a band wide enough for its words and ends 5 px inside it, as before', () => {
    // IL-1042 at 1440 px: the band starts at the Start line and ends where the plot does, 16 px from the chart's edge.
    expect(afterLabelBox({ x: 531, width: 243 }, 531, 790)).toEqual({ x: 536, width: 253, wrap: 233, gap: 20 })
  })

  it('takes room up to 5 px past the Start line when the band is narrower than a word, never past the chart', () => {
    // IL-1055 at 320 px: one quarter's band (27 px), two quarters after the Start line. The label used to be 17 px wide,
    // and "quarters" ran past the chart's edge.
    const box = afterLabelBox({ x: 179, width: 27 }, 152, 222)!
    expect(box.x).toBe(157)
    expect(box.x + box.width).toBeLessThanOrEqual(222)
    // "quarters" is 44 px at 12 px: room for it and the gap to the chart's edge, so it still ends 5 px inside the band.
    expect(box.width).toBeGreaterThanOrEqual(44 + box.gap)
    expect(box.wrap).toBe(17)
  })

  it("names a band of one quarter, which shades nothing, from the Start line to the chart's edge", () => {
    // IL-1004 at 1440 px: the band is the last quarter alone, one quarter after the Start line.
    expect(afterLabelBox({ x: 774, width: 0 }, 628, 790)).toEqual({ x: 633, width: 156, wrap: 0, gap: 20 })
  })

  it("is left out when the Start line is the band's right edge, where nothing is after it to name", () => {
    // IL-1068: the start's own quarter is the only one after it.
    expect(afterLabelBox({ x: 774, width: 0 }, 774, 790)).toBeNull()
    expect(afterLabelBox({ x: 206, width: 0 }, 206, 222)).toBeNull()
  })

  it('starts at the band when there is no Start line', () => {
    expect(afterLabelBox({ x: 100, width: 80 }, undefined, 300)).toEqual({ x: 105, width: 194, wrap: 70, gap: 124 })
  })
})
