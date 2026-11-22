// Chart tables (R-17): each table holds exactly the values its chart plots, formatted as its tooltips show them, with
// "Not reportable" where the chart has a gap below the privacy minimum, and no totals.
import { describe, expect, it } from 'vitest'
import type { InterventionChart } from '../../shared/types'
import { beforeAfterTable, chartValue, trendTable, verdictTable } from '../../src/lib/chartTables'
import { formatNumber } from '../../src/lib/format'

const chart: InterventionChart = {
  measure: 'turnover',
  name: 'Voluntary turnover',
  role: 'Intended outcome',
  // Every kind of quarter the drawing shows, the start marked at the skipped one; a null is a gap below the privacy minimum.
  points: [
    { quarter: '2025Q2', label: "Q2 '25", phase: 'Baseline', team: 21.04, comparison: 19.46 },
    { quarter: '2025Q3', label: "Q3 '25", phase: 'Baseline', team: null, comparison: 18.02 },
    { quarter: '2025Q4', label: "Q4 '25", phase: 'Skipped', team: 20.5, comparison: 18.4 },
    { quarter: '2026Q1', label: "Q1 '26", phase: 'After', team: 12.21, comparison: null },
    { quarter: '2026Q2', label: "Q2 '26", phase: 'Later', team: 11.96, comparison: 17.5 },
  ],
  baselineAverage: 21.04,
  startQuarter: "Q4 '25",
  hasComparison: true,
  decimals: 1,
  unitSuffix: '%',
}

describe('chart tables (R-17)', () => {
  it('format a value as the tooltip does, and a gap as "Not reportable"', () => {
    expect(chartValue(4.512, 2)).toBe('4.51')
    expect(chartValue(18.02, 1, '%')).toBe('18.0%')
    expect(chartValue(0, 0)).toBe('0')
    for (const gap of [null, undefined, 'x']) expect(chartValue(gap, 1, '%')).toBe('Not reportable')
  })

  it('separate thousands, as in the weekly work-completed chart, and give a negative the minus sign of ranges (UX-15)', () => {
    expect(chartValue(4405, 0)).toBe('4,405')
    expect(chartValue(12345.678, 1, '%')).toBe('12,345.7%')
    expect(trendTable({ label: 'Mortgage Servicing Work completed by week', seriesLabel: 'Mortgage Servicing', data: [{ label: '10-12', value: 4405 }], decimals: 0, suffix: '' }).rows).toEqual([{ header: '10-12', cells: ['4,405'] }])
    expect(formatNumber(-1.5, 1)).toBe('−1.5')
    expect(formatNumber(-0, 2)).toBe('0.00')
    expect(formatNumber(1234.5, 2)).toBe('1,234.50')
    expect(formatNumber(1234567, 0)).toBe('1,234,567')
    // The digits are toFixed's, as on every other screen: Intl.NumberFormat would round these two up.
    expect(formatNumber(4.425, 2)).toBe('4.42')
    expect(chartValue(1.005, 2)).toBe('1.00')
  })

  it('give a before/after chart one row per plotted quarter, with similar teams only when the chart draws them', () => {
    const t = beforeAfterTable(chart, 'Mortgage Servicing')
    expect(t.caption).toBe("Voluntary turnover by quarter, Mortgage Servicing and similar teams (combined average). The start is marked at Q4 '25. Baseline average 21.0%.")
    expect(t.columns).toEqual(['Quarter', 'Period', 'Mortgage Servicing', 'Similar teams'])
    expect(t.rows).toEqual([
      { header: "Q2 '25", cells: ['Baseline', '21.0%', '19.5%'] },
      { header: "Q3 '25", cells: ['Baseline', 'Not reportable', '18.0%'] },
      { header: "Q4 '25", cells: ['Skipped', '20.5%', '18.4%'] },
      { header: "Q1 '26", cells: ['After quarter', '12.2%', 'Not reportable'] },
      { header: "Q2 '26", cells: ['Later, not used', '12.0%', '17.5%'] },
    ])
    const own = beforeAfterTable({ ...chart, hasComparison: false, baselineAverage: null, points: chart.points.map((p) => ({ ...p, comparison: null })) }, 'Mortgage Servicing')
    expect(own.caption).toBe("Voluntary turnover by quarter, Mortgage Servicing. The start is marked at Q4 '25.")
    expect(own.columns).toEqual(['Quarter', 'Period', 'Mortgage Servicing'])
    expect(own.rows.every((r) => r.cells.length === 2)).toBe(true)
  })

  it('say where the start falls when no quarter after it has arrived, as the drawing then marks none', () => {
    const early = beforeAfterTable({ ...chart, points: chart.points.slice(0, 2), startQuarter: "Q4 '25" }, 'Mortgage Servicing')
    expect(early.caption).toBe("Voluntary turnover by quarter, Mortgage Servicing and similar teams (combined average). Started in Q4 '25, after the last quarter shown. Baseline average 21.0%.")
    expect(early.rows.map((r) => r.header)).toEqual(["Q2 '25", "Q3 '25"])
  })

  it('never give a cell or row the text "Start" alone, which names the drawing’s start line', () => {
    const t = beforeAfterTable(chart, 'Mortgage Servicing')
    expect([...t.columns, ...t.rows.flatMap((r) => [r.header, ...r.cells])]).not.toContain('Start')
  })

  it('give a trend one row per period, gaps included, and a company column only when there is one', () => {
    expect(
      trendTable({ label: 'Scam Recovery Engagement score by quarter', seriesLabel: 'Scam Recovery', data: [{ label: "Q1 '26", value: 3.912 }, { label: "Q2 '26", value: null }], decimals: 2, suffix: '' }),
    ).toEqual({
      caption: 'Scam Recovery Engagement score by quarter',
      columns: ['Period', 'Scam Recovery'],
      rows: [
        { header: "Q1 '26", cells: ['3.91'] },
        { header: "Q2 '26", cells: ['Not reportable'] },
      ],
    })
    expect(trendTable({ label: 'x', seriesLabel: 'Mortgage Servicing', data: [{ label: "Q1 '26", value: 4, company: 3.5 }], decimals: 1, suffix: '' }).columns).toEqual(['Period', 'Mortgage Servicing', 'Company average'])
    expect(trendTable({ label: 'x', seriesLabel: 'Mortgage Servicing', data: [{ label: "Q1 '26", value: 4, company: null }], decimals: 1, suffix: '' }).columns).toEqual(['Period', 'Mortgage Servicing'])
  })

  it('give verdict bars one row per bar and one column per label, with no totals', () => {
    expect(verdictTable('Verdict counts by type · Customer service', [{ name: 'Coaching', 'Meaningful improvement': 2, 'No meaningful change': 3, 'Mixed result': 0, Decline: 1 }])).toEqual({
      caption: 'Verdict counts by type · Customer service',
      columns: ['Intervention type', 'Meaningful improvement', 'No meaningful change', 'Mixed result', 'Decline'],
      rows: [{ header: 'Coaching', cells: ['2', '3', '0', '1'] }],
    })
    expect(verdictTable('Verdicts by intervention type', []).rows).toEqual([])
  })
})
