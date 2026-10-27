import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { InterventionChart, VerdictLabel } from '../../types'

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

export function LineKey({ comparison = true, baseline = true, teamLabel = 'Team', comparisonLabel = 'Similar teams (combined average)' }: { comparison?: boolean; baseline?: boolean; teamLabel?: string; comparisonLabel?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-ink-soft">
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

const fmt = (v: unknown, d: number, suffix: string) => (typeof v === 'number' ? `${v.toFixed(d)}${suffix}` : 'Not reportable')

/** FR-09: headline measure by quarter, with start date, baseline average and (Tier 3) the comparison group. */
export function BeforeAfterChart({ chart, height = 260, teamLabel }: { chart: InterventionChart; height?: number; teamLabel: string }) {
  const after = chart.points.filter((p) => p.phase === 'After')
  const vals = chart.points.flatMap((p) => [p.team, p.comparison]).filter((v): v is number => typeof v === 'number')
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const pad = (hi - lo) * 0.25 || 1
  return (
    <figure>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <figcaption className="text-sm font-semibold text-ink">{chart.name} by quarter</figcaption>
        <LineKey comparison={chart.hasComparison} teamLabel={teamLabel} />
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chart.points} margin={{ top: 18, right: 16, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            {after.length > 0 && <ReferenceArea x1={after[0].label} x2={after[after.length - 1].label} fill={C.tint} fillOpacity={1} ifOverflow="extendDomain" label={{ value: 'After quarters', position: 'insideTopRight', fill: C.muted, fontSize: 11 }} />}
            <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: C.grid }} />
            <YAxis
              // Every measure here is a rate, score or index, so the axis never runs below zero.
              domain={[Math.max(0, Math.floor((lo - pad) * 10) / 10), Math.ceil((hi + pad) * 10) / 10]}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={44}
              tickFormatter={(v: number) => `${v.toFixed(chart.decimals === 2 ? 1 : 0)}${chart.unitSuffix}`}
            />
            {chart.baselineAverage !== null && <ReferenceLine y={chart.baselineAverage} stroke={C.baseline} strokeDasharray="1 3" strokeLinecap="round" strokeWidth={1.5} />}
            {chart.startQuarter && (
              <ReferenceLine x={chart.startQuarter} stroke={C.ink} strokeWidth={1} label={{ value: 'Start', position: 'top', fill: C.ink, fontSize: 11, fontWeight: 600 }} />
            )}
            <Tooltip
              contentStyle={{ border: `1px solid ${C.grid}`, borderRadius: 2, fontSize: 12 }}
              formatter={(v, name) => [fmt(v, chart.decimals, chart.unitSuffix), name === 'team' ? teamLabel : 'Similar teams']}
            />
            {chart.hasComparison && (
              <Line type="linear" dataKey="comparison" stroke={C.comparison} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls />
            )}
            <Line type="linear" dataKey="team" stroke={C.team} strokeWidth={2.5} dot={{ r: 3.5, fill: C.team, strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

/** Small trend line for team results and answers. */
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
  const hasCompany = data.some((d) => typeof d.company === 'number')
  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={C.grid} vertical={false} />
          <XAxis dataKey="label" tick={{ ...axisTick, fontSize: 11 }} tickLine={false} axisLine={{ stroke: C.grid }} interval="preserveStartEnd" minTickGap={18} />
          <YAxis domain={[Math.max(0, lo - pad), hi + pad]} hide />
          <Tooltip contentStyle={{ border: `1px solid ${C.grid}`, borderRadius: 2, fontSize: 12 }} formatter={(v, n) => [fmt(v, decimals, suffix), n === 'value' ? seriesLabel : 'Company average']} />
          {hasCompany && <Line dataKey="company" stroke={C.comparison} strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
          <Line dataKey="value" stroke={C.team} strokeWidth={2.25} dot={{ r: 2.5, fill: C.team, strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export const VERDICT_COLORS: Record<VerdictLabel, string> = {
  'Meaningful improvement': 'var(--color-chart-improve)',
  'No meaningful change': 'var(--color-chart-neutral)',
  'Mixed result': 'var(--color-chart-mixed)',
  Decline: 'var(--color-chart-decline)',
}

export function VerdictKey({ labels }: { labels: VerdictLabel[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-soft">
      {labels.map((l) => (
        <span key={l} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[1px]" style={{ background: VERDICT_COLORS[l] }} aria-hidden />
          {l}
        </span>
      ))}
    </div>
  )
}

/** Verdict counts by intervention type (playbook answers and the leadership summary). */
export function VerdictBars({ data, height = 220 }: { data: ({ name: string } & Record<VerdictLabel, number | null>)[]; height?: number }) {
  const labels = Object.keys(VERDICT_COLORS) as VerdictLabel[]
  return (
    <div>
      <VerdictKey labels={labels} />
      <div style={{ height }} className="mt-2">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }} barCategoryGap={10}>
            <CartesianGrid stroke={C.grid} horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={{ stroke: C.grid }} />
            <YAxis type="category" dataKey="name" width={160} tick={{ ...axisTick, fill: C.ink }} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: C.tint }} contentStyle={{ border: `1px solid ${C.grid}`, borderRadius: 2, fontSize: 12 }} />
            {labels.map((l) => (
              <Bar key={l} dataKey={l} stackId="v" fill={VERDICT_COLORS[l]} stroke={C.canvas} strokeWidth={1} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
