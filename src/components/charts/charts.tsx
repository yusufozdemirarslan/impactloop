import { lazy, memo, Suspense, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { InterventionChart, VerdictLabel } from '../../types'
import { beforeAfterTable, trendTable, verdictTable, type ChartTableData } from '../../lib/chartTables'
import { labelColumn } from '../../lib/chartLabels'
import { VERDICT_LABELS } from '../../../shared/domain'
import { VERDICT_PAINT } from '../../../shared/verdictPaint'
import { C, PAINT } from './paint'

// Recharts loads with the first chart, in its own chunk (drawings.tsx, D197); meanwhile the drawing's box keeps its fixed
// height (B18), so nothing under it moves.
const loadDrawings = () => import('./drawings')
const BeforeAfterDrawing = lazy(() => loadDrawings().then((m) => ({ default: m.BeforeAfterDrawing })))
const TrendDrawing = lazy(() => loadDrawings().then((m) => ({ default: m.TrendDrawing })))
const VerdictDrawing = lazy(() => loadDrawings().then((m) => ({ default: m.VerdictDrawing })))
// Fetched once the page has loaded, so a chart rarely waits for it; a failure here is left to the chart that needs it.
window.addEventListener('load', () => void loadDrawings().catch(() => undefined), { once: true })

/** Round, evenly spaced ticks covering [from, to] (steps of 1, 2, 2.5 or 5 times a power of ten), as on Gallup News; never below zero. */
function niceTicks(lowest: number, to: number, parts = 4) {
  const from = Math.max(0, lowest)
  const span = to - from || 1
  const magnitude = 10 ** Math.floor(Math.log10(span / parts))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= span / parts)!
  const first = Math.max(0, Math.floor(from / step) * step)
  const last = Math.ceil(to / step) * step
  return Array.from({ length: Math.round((last - first) / step) + 1 }, (_, i) => +(first + i * step).toFixed(10))
}
const decimalsOf = (n: number) => (String(n).split('.')[1] ?? '').length

/** The numbers a chart plots, as a table only screen readers get (R-17). The clipped box keeps the table, which would otherwise size to its content, from widening the page. */
function ChartTable({ table }: { table: ChartTableData }) {
  return (
    <div className="sr-only">
      <table>
        <caption>{table.caption}</caption>
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={i} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i}>
              <th scope="row">{r.header}</th>
              {r.cells.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Explains the line styles to sighted readers; the chart's table names each series for screen readers. In forced colors
 * the key and every drawing keep their own colors on white, since the lines and bars keep theirs (D197).
 */
export function LineKey({ comparison = true, baseline = true, teamLabel = 'Team', comparisonLabel = 'Similar teams, combined average' }: { comparison?: boolean; baseline?: boolean; teamLabel?: string; comparisonLabel?: string }) {
  return (
    <div aria-hidden className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-soft forced-colors:bg-canvas forced-colors:forced-color-adjust-none">
      <span className="inline-flex items-center gap-2">
        <svg width="28" height="8" aria-hidden>
          <line x1="0" y1="4" x2="28" y2="4" stroke={C.team} strokeWidth="2.5" />
          <circle cx="14" cy="4" r="3" fill={C.team} />
        </svg>
        {teamLabel} (solid)
      </span>
      {comparison && (
        <span className="inline-flex items-center gap-2">
          <svg width="28" height="8" aria-hidden>
            <line x1="0" y1="4" x2="28" y2="4" stroke={C.comparison} strokeWidth="2" strokeDasharray="5 4" />
          </svg>
          {comparisonLabel} (dashed)
        </span>
      )}
      {baseline && (
        <span className="inline-flex items-center gap-2">
          <svg width="28" height="8" aria-hidden>
            <line x1="0" y1="4" x2="28" y2="4" stroke={C.baseline} strokeWidth="1.5" strokeDasharray="1 3" strokeLinecap="round" />
          </svg>
          Baseline average (dotted)
        </span>
      )}
    </div>
  )
}

/** FR-09: headline measure by quarter, with start date, baseline average and (Tier 3) the comparison group. */
export function BeforeAfterChart({ chart, height = 260, teamLabel }: { chart: InterventionChart; height?: number; teamLabel: string }) {
  const vals = chart.points.flatMap((p) => [p.team, p.comparison]).filter((v): v is number => typeof v === 'number')
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const pad = (hi - lo) * 0.25 || 1
  const ticks = niceTicks(lo - pad, hi + pad)
  const places = Math.max(...ticks.map(decimalsOf))
  return (
    <figure>
      {/* A direct child of the figure, so the figure is named by it (R-17). */}
      <figcaption className="mb-3 flex flex-col items-start gap-1.5">
        <span className="text-base font-bold text-ink @max-[40rem]/ask:text-sm">{chart.name} by quarter</span>
        <LineKey comparison={chart.hasComparison} teamLabel={teamLabel} />
      </figcaption>
      {/* The drawing is for sighted readers and takes no focus; the table below gives the same numbers (R-17). Its
          height is fixed, never measured, so a resize under print media, where the box's height follows the drawing,
          cannot read a height of 0 and leave the chart undrawn (B18). */}
      <div aria-hidden className="tabular forced-colors:bg-canvas forced-colors:forced-color-adjust-none">
        <Suspense fallback={<div style={{ height }} />}>
          <BeforeAfterDrawing chart={chart} height={height} teamLabel={teamLabel} ticks={ticks} places={places} />
        </Suspense>
      </div>
      <ChartTable table={beforeAfterTable(chart, teamLabel)} />
    </figure>
  )
}

/**
 * Small trend line for team results, answers and the leadership summary; `label` captions its table. Memoized, so it is
 * drawn again only when its props change, not while someone types nearby (UX-16).
 */
export const TrendChart = memo(function TrendChart({
  data,
  height = 120,
  decimals = 2,
  suffix = '',
  label,
  seriesLabel = 'Team',
}: {
  data: { label: string; value: number | null; company?: number | null }[]
  height?: number
  decimals?: number
  suffix?: string
  label: string
  seriesLabel?: string
}) {
  const vals = data.flatMap((d) => [d.value, d.company]).filter((v): v is number => typeof v === 'number')
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const pad = (hi - lo) * 0.2 || 0.5
  // A small tile has room for three to five gridlines. A share never runs past 100 %: its padding stops there, so a rate
  // near 90 % tops out at 100, not 150.
  const ticks = niceTicks(lo - pad, suffix === '%' && hi <= 100 ? Math.min(hi + pad, 100) : hi + pad, 3)
  const places = Math.max(...ticks.map(decimalsOf))
  const hasCompany = data.some((d) => typeof d.company === 'number')
  return (
    <div>
      {/* The drawing is for sighted readers and takes no focus; the table gives the same numbers, gaps included (R-17).
          Its height is fixed, as in BeforeAfterChart (B18). */}
      <div aria-hidden className="tabular forced-colors:bg-canvas forced-colors:forced-color-adjust-none">
        <Suspense fallback={<div style={{ height }} />}>
          <TrendDrawing data={data} height={height} decimals={decimals} suffix={suffix} seriesLabel={seriesLabel} ticks={ticks} places={places} hasCompany={hasCompany} />
        </Suspense>
      </div>
      <ChartTable table={trendTable({ label, seriesLabel, data, decimals, suffix })} />
    </div>
  )
})

/** An element's width, kept current as it resizes; 0 until it is measured (before the first paint). */
function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth)
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(el)
    return () => resized.disconnect()
  }, [ref])
  return width
}

export function VerdictKey({ labels }: { labels: VerdictLabel[] }) {
  return (
    // In a chart narrower than 32rem (the summary's columns, Playbook's rail, Ask), at most about two labels a row, so
    // four break two and two, never three and one; a wider chart keeps them on one row.
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft @max-lg:max-w-sm">
      {labels.map((l) => (
        <span key={l} className="inline-flex items-center gap-1.5">
          {/* The pale No meaningful change swatch takes its bar's slate edge; border-box keeps it 12 px, and a border prints. */}
          <span className="h-3 w-3" style={{ background: PAINT[VERDICT_PAINT[l].fill], border: VERDICT_PAINT[l].edge === 'canvas' ? undefined : `1px solid ${PAINT[VERDICT_PAINT[l].edge]}` }} aria-hidden />
          {l}
        </span>
      ))}
    </div>
  )
}

/**
 * Verdict counts by intervention type (playbook, playbook answers and the leadership summary); `label` captions its table.
 * Memoized, as TrendChart is.
 */
export const VerdictBars = memo(function VerdictBars({ data, height = 220, label }: { data: ({ name: string } & Record<VerdictLabel, number | null>)[]; height?: number; label: string }) {
  const labels = VERDICT_LABELS
  const box = useRef<HTMLDivElement>(null)
  const width = useWidth(box)
  // Phones get a narrower label column, so short segments keep room for their counts (src/lib/chartLabels.ts).
  const column = labelColumn(width, height, data.map((d) => d.name))
  return (
    <div>
      {/* The key and the drawing are for sighted readers; the table gives the same counts, one row per bar (R-17). */}
      <div aria-hidden className="tabular @container forced-colors:bg-canvas forced-colors:forced-color-adjust-none">
        <VerdictKey labels={labels} />
        {/* Its height is fixed, as in BeforeAfterChart (B18). */}
        <div ref={box} className="mt-2">
          <Suspense fallback={<div style={{ height }} />}>
            <VerdictDrawing data={data} height={height} column={column} />
          </Suspense>
        </div>
      </div>
      <ChartTable table={verdictTable(label, data)} />
    </div>
  )
})
