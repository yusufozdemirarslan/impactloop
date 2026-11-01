import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  Text,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type LabelProps,
} from 'recharts'
import type { InterventionChart, VerdictLabel } from '../../types'
import { beforeAfterTable, chartValue, trendTable, verdictTable, type ChartTableData } from '../../lib/chartTables'

// Colors come only from theme tokens (src/styles/theme.css).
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

const axisTick = { fill: C.muted, fontSize: 12 }

/** Round, evenly spaced ticks covering [from, to] (steps of 1, 2, 2.5 or 5 times a power of ten), as on Gallup News; never below zero. */
function niceTicks(lowest: number, to: number) {
  const from = Math.max(0, lowest)
  const span = to - from || 1
  const magnitude = 10 ** Math.floor(Math.log10(span / 4))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= span / 4)!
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

/** Explains the line styles to sighted readers; the chart's table names each series for screen readers. */
export function LineKey({ comparison = true, baseline = true, teamLabel = 'Team', comparisonLabel = 'Similar teams (combined average)' }: { comparison?: boolean; baseline?: boolean; teamLabel?: string; comparisonLabel?: string }) {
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
        <span className="text-base font-bold text-ink">{chart.name} by quarter</span>
        <LineKey comparison={chart.hasComparison} teamLabel={teamLabel} />
      </figcaption>
      {/* The drawing is for sighted readers and takes no focus; the table below gives the same numbers (R-17). */}
      <div style={{ height }} aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart accessibilityLayer={false} data={chart.points} margin={{ top: 18, right: 16, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            {after.length > 0 && <ReferenceArea x1={after[0].label} x2={after[after.length - 1].label} fill={C.tint} fillOpacity={1} ifOverflow="extendDomain" label={{ value: 'After quarters', position: 'insideTopRight', fill: C.muted, fontSize: 12 }} />}
            <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: C.grid }} />
            <YAxis
              // Every measure here is a rate, score or index, so the axis never runs below zero.
              domain={[ticks[0], ticks[ticks.length - 1]]}
              ticks={ticks}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={44}
              tickFormatter={(v: number) => `${v.toFixed(places)}${chart.unitSuffix}`}
            />
            {chart.baselineAverage !== null && <ReferenceLine y={chart.baselineAverage} stroke={C.baseline} strokeDasharray="1 3" strokeLinecap="round" strokeWidth={1.5} />}
            {chart.startQuarter && (
              <ReferenceLine x={chart.startQuarter} stroke={C.ink} strokeWidth={1} label={{ value: 'Start', position: 'top', fill: C.ink, fontSize: 12, fontWeight: 600 }} />
            )}
            <Tooltip
              contentStyle={{ border: `1px solid ${C.grid}`, borderRadius: 2, fontSize: 12 }}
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

/** Small trend line for team results, answers and the leadership summary; `label` captions its table. */
export function TrendChart({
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
  const ticks = niceTicks(lo - pad, hi + pad)
  const places = Math.max(...ticks.map(decimalsOf))
  const hasCompany = data.some((d) => typeof d.company === 'number')
  return (
    <div>
      {/* The drawing is for sighted readers and takes no focus; the table gives the same numbers, gaps included (R-17). */}
      <div style={{ height }} aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: C.baseline }} interval="preserveStartEnd" minTickGap={18} />
            {/* A labeled scale, so the gridlines carry values and a small change is not mistaken for a large one. */}
            <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tick={axisTick} tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `${v.toFixed(places)}${suffix}`} />
            <Tooltip contentStyle={{ border: `1px solid ${C.grid}`, borderRadius: 2, fontSize: 12 }} formatter={(v, n) => [chartValue(v, decimals, suffix), n === 'value' ? seriesLabel : 'Company average']} />
            {hasCompany && <Line dataKey="company" stroke={C.comparison} strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
            <Line dataKey="value" stroke={C.team} strokeWidth={2.25} dot={{ r: 2.5, fill: C.team, strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ChartTable table={trendTable({ label, seriesLabel, data, decimals, suffix })} />
    </div>
  )
}

export const VERDICT_COLORS: Record<VerdictLabel, string> = {
  'Meaningful improvement': 'var(--color-chart-improve)',
  'No meaningful change': 'var(--color-chart-neutral)',
  'Mixed result': 'var(--color-chart-mixed)',
  Decline: 'var(--color-chart-decline)',
}

/** Label color inside each verdict's bar: white on green and red, black on orange and gray (each at least 4.5:1). */
const VERDICT_LABEL_INK: Record<VerdictLabel, string> = {
  'Meaningful improvement': C.canvas,
  'No meaningful change': C.ink,
  'Mixed result': C.ink,
  Decline: C.canvas,
}

/** A category label flush left under the legend, as on Gallup News, wrapping inside the label column. */
function CategoryTick({ y, payload }: { y?: number; payload?: { value: string } }) {
  return (
    <Text x={0} y={y} width={152} textAnchor="start" verticalAnchor="middle" fill={C.ink} fontSize={12}>
      {payload?.value}
    </Text>
  )
}

/** A count centered in its bar segment; a segment too narrow for the number shows none (the table has every count). */
const segmentLabel = (fill: string) =>
  function SegmentLabel({ x, y, width, height, value }: LabelProps) {
    const [left, top, w, h] = [x, y, width, height].map(Number)
    if (!value || w < 18) return null
    return (
      <text x={left + w / 2} y={top + h / 2} fill={fill} fontSize={12} fontWeight={600} textAnchor="middle" dominantBaseline="central">
        {value}
      </text>
    )
  }

export function VerdictKey({ labels }: { labels: VerdictLabel[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
      {labels.map((l) => (
        <span key={l} className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3" style={{ background: VERDICT_COLORS[l] }} aria-hidden />
          {l}
        </span>
      ))}
    </div>
  )
}

/** Verdict counts by intervention type (playbook, playbook answers and the leadership summary); `label` captions its table. */
export function VerdictBars({ data, height = 220, label }: { data: ({ name: string } & Record<VerdictLabel, number | null>)[]; height?: number; label: string }) {
  const labels = Object.keys(VERDICT_COLORS) as VerdictLabel[]
  return (
    <div>
      {/* The key and the drawing are for sighted readers; the table gives the same counts, one row per bar (R-17). */}
      <div aria-hidden>
        <VerdictKey labels={labels} />
        <div style={{ height }} className="mt-2">
          <ResponsiveContainer width="100%" height="100%">
            {/* Gallup News bars: no gridlines or value axis; each segment carries its count. */}
            <BarChart accessibilityLayer={false} data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }} barCategoryGap={10}>
              <XAxis type="number" allowDecimals={false} hide domain={[0, 'dataMax']} />
              <YAxis type="category" dataKey="name" width={160} tick={<CategoryTick />} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ fill: C.tint }} contentStyle={{ border: `1px solid ${C.grid}`, borderRadius: 2, fontSize: 12 }} />
              {labels.map((l) => (
                <Bar key={l} dataKey={l} stackId="v" fill={VERDICT_COLORS[l]} stroke={C.canvas} strokeWidth={1} isAnimationActive={false}>
                  <LabelList dataKey={l} content={segmentLabel(VERDICT_LABEL_INK[l])} />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <ChartTable table={verdictTable(label, data)} />
    </div>
  )
}
