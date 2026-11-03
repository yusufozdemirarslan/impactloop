// The numbers behind each chart, as a table for screen readers (R-17). Each table holds exactly the values its chart
// plots, formatted as the chart's tooltips show them, and nothing more: no totals, and a value below the privacy
// minimum stays "Not reportable", as the gap in the chart does.
import { VERDICT_LABELS, type VerdictLabel } from '../../shared/domain'
import type { ChartPoint, InterventionChart } from '../../shared/types'
import { formatNumber } from './format'

export interface ChartTableData {
  caption: string
  /** Column headers; the first heads the row labels. */
  columns: string[]
  rows: { header: string; cells: string[] }[]
}

/** A plotted value as the chart's tooltip shows it, with thousands separators ("4,405"). */
export const chartValue = (v: unknown, decimals: number, suffix = '') => (typeof v === 'number' ? `${formatNumber(v, decimals)}${suffix}` : 'Not reportable')

/** How each quarter on a before/after chart is used (the drawing's shading and start line). */
const PERIOD: Record<ChartPoint['phase'], string> = { Before: 'Before', Baseline: 'Baseline', Skipped: 'Skipped', After: 'After quarter', Later: 'Later, not used' }

/**
 * FR-09's before/after chart: the team and, at Tier 3, similar teams by quarter, with the baseline average. The caption
 * names the quarter the drawing marks as the start: the first skipped or after quarter, which is not always the start
 * date's quarter (a start after a quarter's survey closed is marked at a later one), or, before either arrives, the
 * start date's quarter. While that quarter is not shown yet, the drawing marks no start, and the caption says the start
 * comes after the last quarter shown.
 */
export function beforeAfterTable(chart: InterventionChart, teamLabel: string): ChartTableData {
  const v = (x: number | null) => chartValue(x, chart.decimals, chart.unitSuffix)
  const who = chart.hasComparison ? `${teamLabel} and similar teams (combined average)` : teamLabel
  const start = chart.points.some((p) => p.label === chart.startQuarter)
    ? ` The start is marked at ${chart.startQuarter}.`
    : ` Started in ${chart.startQuarter}, after the last quarter shown.`
  const baseline = chart.baselineAverage === null ? '' : ` Baseline average ${v(chart.baselineAverage)}.`
  return {
    caption: `${chart.name} by quarter, ${who}.${start}${baseline}`,
    columns: ['Quarter', 'Period', teamLabel, ...(chart.hasComparison ? ['Similar teams'] : [])],
    rows: chart.points.map((p) => ({ header: p.label, cells: [PERIOD[p.phase], v(p.team), ...(chart.hasComparison ? [v(p.comparison)] : [])] })),
  }
}

/** A trend line by quarter or week, with the company average only when the chart draws it. */
export function trendTable({
  label,
  seriesLabel,
  data,
  decimals,
  suffix,
}: {
  label: string
  seriesLabel: string
  data: { label: string; value: number | null; company?: number | null }[]
  decimals: number
  suffix: string
}): ChartTableData {
  const company = data.some((d) => typeof d.company === 'number')
  return {
    caption: label,
    columns: ['Period', seriesLabel, ...(company ? ['Company average'] : [])],
    rows: data.map((d) => ({ header: d.label, cells: [chartValue(d.value, decimals, suffix), ...(company ? [chartValue(d.company, decimals, suffix)] : [])] })),
  }
}

/** Verdict counts by intervention type: one row per bar, one column per verdict label. */
export function verdictTable(label: string, data: ({ name: string } & Record<VerdictLabel, number | null>)[]): ChartTableData {
  return {
    caption: label,
    columns: ['Intervention type', ...VERDICT_LABELS],
    rows: data.map((d) => ({ header: d.name, cells: VERDICT_LABELS.map((l) => chartValue(d[l], 0)) })),
  }
}
