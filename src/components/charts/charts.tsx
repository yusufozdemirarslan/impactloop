import { Fragment, memo, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  ZIndexLayer,
  DefaultZIndexes,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  useChartWidth,
  useXAxisScale,
  type LabelProps,
} from 'recharts'
import type { InterventionChart, VerdictLabel } from '../../types'
import { beforeAfterTable, chartValue, trendTable, verdictTable, type ChartTableData } from '../../lib/chartTables'
import { afterLabelBox, CHAR_WIDTH, LABEL_INSET, labelColumn, segmentLabelFits } from '../../lib/chartLabels'
import { formatNumber } from '../../lib/format'
import { VERDICT_LABELS } from '../../../shared/domain'
import { VERDICT_PAINT, type VerdictThemeColor } from '../../../shared/verdictPaint'

// Colors come only from theme tokens (src/styles/theme.css, valued by the brand package's impactloop.css). Each var() is
// written out in full: Tailwind emits a theme variable only when a scanned file names it.
const C = {
  team: 'var(--color-chart-team)',
  comparison: 'var(--color-chart-comparison)',
  baseline: 'var(--color-chart-baseline)',
  grid: 'var(--color-chart-grid)',
  ink: 'var(--color-ink)',
  muted: 'var(--color-muted)',
  tint: 'var(--color-brand-tint)',
  canvas: 'var(--color-canvas)',
}

/** The theme colors a verdict's segment can use (shared/verdictPaint.ts), each named in full for the same reason. */
const PAINT: Record<VerdictThemeColor, string> = {
  canvas: 'var(--color-canvas)',
  ink: 'var(--color-ink)',
  'chart-improve': 'var(--color-chart-improve)',
  'chart-neutral': 'var(--color-chart-neutral)',
  'chart-neutral-edge': 'var(--color-chart-neutral-edge)',
  'chart-mixed': 'var(--color-chart-mixed)',
  'chart-decline': 'var(--color-chart-decline)',
}

/** Tooltips: Recharts colors each row in its series color, which can be pale (No meaningful change), so rows are ink. */
const TOOLTIP = { contentStyle: { border: `1px solid ${C.grid}`, borderRadius: 2, fontSize: 12, backgroundColor: C.canvas }, itemStyle: { color: C.ink } }
/** A line chart's hover line in the gridlines' color: Recharts' own default (#ccc) is outside the brand palette (D169). */
const LINE_CURSOR = { stroke: C.grid, strokeWidth: 1, fill: 'none' }

const axisTick = { fill: C.muted, fontSize: 12 }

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
/** 'After quarters' in the shaded band's top right, wrapping to the band so it never crosses the Start line; drawn above the
 *  gridlines. Wrapped labels are HTML in a foreignObject, so the browser wraps them in the real font: Recharts' own word
 *  measuring can read a stale 16 px style in Chrome and keeps those widths for the session. A band too narrow for a word
 *  lends the label room up to the Start line and the chart's edge, so the chart never cuts it off (afterLabelBox, E2E-11). */
function AfterQuartersLabel({ viewBox, start }: LabelProps & { start: string | null }) {
  const scale = useXAxisScale()
  const chartWidth = useChartWidth()
  const v = viewBox as { x: number; y: number; width: number } | undefined
  const startX = start ? scale?.(start) : undefined
  const box = v && chartWidth ? afterLabelBox(v, typeof startX === 'number' ? startX : undefined, chartWidth) : null
  if (!v || !box) return null
  return (
    <ZIndexLayer zIndex={DefaultZIndexes.label}>
      <foreignObject x={box.x} y={v.y + 5} width={box.width} height={32} className="overflow-visible">
        {/* The label as wide as the band (at least its longer word), then the room to the chart's edge, which gives way first. */}
        <div className="flex justify-end">
          <p className="shrink-0 text-right text-xs leading-tight text-muted" style={{ width: box.wrap, minWidth: 'min-content' }}>
            After quarters
          </p>
          <span style={{ flexBasis: box.gap }} />
        </div>
      </foreignObject>
    </ZIndexLayer>
  )
}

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

/** Explains the line styles to sighted readers; the chart's table names each series for screen readers. */
export function LineKey({ comparison = true, baseline = true, teamLabel = 'Team', comparisonLabel = 'Similar teams, combined average' }: { comparison?: boolean; baseline?: boolean; teamLabel?: string; comparisonLabel?: string }) {
  return (
    <div aria-hidden className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-soft">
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
  const after = chart.points.filter((p) => p.phase === 'After')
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
      <div aria-hidden className="tabular">
        <ResponsiveContainer width="100%" height={height}>
          <LineChart accessibilityLayer={false} data={chart.points} margin={{ top: 18, right: 16, bottom: 4, left: 0 }}>
            {/* The after-start band sits under the grid lines. Both use Recharts' own layers, since any other z-index adds an SVG group. */}
            <CartesianGrid stroke={C.grid} vertical={false} zIndex={DefaultZIndexes.barBackground} />
            {after.length > 0 && (
              <ReferenceArea
                x1={after[0].label}
                x2={after[after.length - 1].label}
                fill={C.tint}
                fillOpacity={1}
                ifOverflow="extendDomain"
                zIndex={DefaultZIndexes.grid}
                label={<AfterQuartersLabel start={chart.startQuarter} />}
              />
            )}
            <XAxis dataKey="label" tick={axisTick} tickMargin={8} tickLine={false} axisLine={{ stroke: C.grid }} />
            <YAxis
              // Every measure here is a rate, score or index, so the axis never runs below zero.
              domain={[ticks[0], ticks[ticks.length - 1]]}
              ticks={ticks}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={44}
              tickFormatter={(v: number) => `${formatNumber(v, places)}${chart.unitSuffix}`}
            />
            {chart.baselineAverage !== null && <ReferenceLine y={chart.baselineAverage} stroke={C.baseline} strokeDasharray="1 3" strokeLinecap="round" strokeWidth={1.5} />}
            {chart.startQuarter && (
              <ReferenceLine x={chart.startQuarter} stroke={C.ink} strokeWidth={1} label={{ value: 'Start', position: 'top', fill: C.ink, fontSize: 12, fontWeight: 600 }} />
            )}
            <Tooltip
              isAnimationActive={false}
              cursor={LINE_CURSOR}
              {...TOOLTIP}
              formatter={(v, name) => [chartValue(v, chart.decimals, chart.unitSuffix), name === 'team' ? teamLabel : 'Similar teams']}
            />
            {chart.hasComparison && (
              <Line type="linear" dataKey="comparison" stroke={C.comparison} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls />
            )}
            <Line type="linear" dataKey="team" stroke={C.team} strokeWidth={2.5} dot={{ r: 3.5, fill: C.team, strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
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
      <div aria-hidden className="tabular">
        <ResponsiveContainer width="100%" height={height}>
          <LineChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" tick={axisTick} tickMargin={8} tickLine={false} axisLine={{ stroke: C.baseline }} interval="preserveStartEnd" minTickGap={18} />
            {/* A labeled scale, so the gridlines carry values and a small change is not mistaken for a large one. */}
            <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} interval={0} tick={axisTick} tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `${formatNumber(v, places)}${suffix}`} />
            <Tooltip isAnimationActive={false} cursor={LINE_CURSOR} {...TOOLTIP} formatter={(v, n) => [chartValue(v, decimals, suffix), n === 'value' ? seriesLabel : 'Company average']} />
            {hasCompany && <Line dataKey="company" stroke={C.comparison} strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
            <Line dataKey="value" stroke={C.team} strokeWidth={2.25} dot={{ r: 2.5, fill: C.team, strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ChartTable table={trendTable({ label, seriesLabel, data, decimals, suffix })} />
    </div>
  )
})

/** Each verdict's bar color (shared/verdictPaint.ts): teal, pale gray, purple and red. */
export const VERDICT_COLORS = Object.fromEntries(VERDICT_LABELS.map((l) => [l, PAINT[VERDICT_PAINT[l].fill]])) as Record<VerdictLabel, string>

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

/**
 * A category label flush left under the legend, as on Gallup News, wrapping inside the label column. Lines break between
 * words, never at a word's own hyphen ("Weekly / one-on-ones", not "Weekly one-on- / ones"); a word wider than the
 * column may still break where the browser can.
 */
function CategoryTick({ y, payload, labelWidth }: { y?: number; payload?: { value: string }; labelWidth: number }) {
  if (y === undefined) return null
  // Centred on its bar and wrapped by the browser, as the band label above.
  return (
    <foreignObject x={0} y={y - 18} width={labelWidth} height={36} className="overflow-visible">
      <div className="flex h-full items-center text-xs leading-tight text-ink">
        <span>
          {(payload?.value ?? '').split(' ').map((word, i) => (
            <Fragment key={i}>
              {i > 0 && ' '}
              <span className={word.length * CHAR_WIDTH <= labelWidth ? 'whitespace-nowrap' : undefined}>{word}</span>
            </Fragment>
          ))}
        </span>
      </div>
    </foreignObject>
  )
}

/** A count centered in its bar segment, wherever its digits fit; a narrower segment shows none (the table has every count). */
const segmentLabel = (fill: string) =>
  function SegmentLabel({ x, y, width, height, value }: LabelProps) {
    const [left, top, w, h] = [x, y, width, height].map(Number)
    if (!value || !segmentLabelFits(Number(value), w)) return null
    return (
      <text x={left + w / 2} y={top + h / 2} fill={fill} fontSize={12} fontWeight={600} textAnchor="middle" dominantBaseline="central">
        {value}
      </text>
    )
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
      <div aria-hidden className="tabular @container">
        <VerdictKey labels={labels} />
        {/* Its height is fixed, as in BeforeAfterChart (B18). */}
        <div ref={box} className="mt-2">
          <ResponsiveContainer width="100%" height={height}>
            {/* Gallup News bars: no gridlines or value axis; each segment carries its count. */}
            <BarChart accessibilityLayer={false} data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }} barCategoryGap={10}>
              <XAxis type="number" allowDecimals={false} hide domain={[0, 'dataMax']} />
              <YAxis type="category" dataKey="name" width={column} tick={<CategoryTick labelWidth={column - LABEL_INSET} />} tickLine={false} axisLine={false} />
              <Tooltip isAnimationActive={false} cursor={{ fill: C.tint }} {...TOOLTIP} />
              {labels.map((l) => (
                <Bar key={l} dataKey={l} stackId="v" maxBarSize={24} fill={PAINT[VERDICT_PAINT[l].fill]} stroke={PAINT[VERDICT_PAINT[l].edge]} strokeWidth={1} isAnimationActive={false}>
                  <LabelList dataKey={l} content={segmentLabel(PAINT[VERDICT_PAINT[l].label])} />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <ChartTable table={verdictTable(label, data)} />
    </div>
  )
})
