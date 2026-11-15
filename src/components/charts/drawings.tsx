// The chart drawings: the only code that uses Recharts, which with the d3 and Redux code under it is a third of the
// app's script. charts.tsx loads this file in a chunk of its own with the first chart (D197).
import { Fragment } from 'react'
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
import { chartValue } from '../../lib/chartTables'
import { afterLabelBox, CHAR_WIDTH, LABEL_INSET, segmentLabelFits } from '../../lib/chartLabels'
import { formatNumber } from '../../lib/format'
import { VERDICT_LABELS } from '../../../shared/domain'
import { VERDICT_PAINT } from '../../../shared/verdictPaint'
import { C, PAINT } from './paint'

/** Tooltips: Recharts colors each row in its series color, which can be pale (No meaningful change), so rows are ink. */
const TOOLTIP = { contentStyle: { border: `1px solid ${C.grid}`, borderRadius: 2, fontSize: 12, backgroundColor: C.canvas }, itemStyle: { color: C.ink } }
/** A line chart's hover line in the gridlines' color: Recharts' own default (#ccc) is outside the brand palette (D169). */
const LINE_CURSOR = { stroke: C.grid, strokeWidth: 1, fill: 'none' }

const axisTick = { fill: C.muted, fontSize: 12 }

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
        {/* The label as wide as the band (at least its longer word), then the room to the chart's edge, which gives way first.
            Forced colors would recolor its text (white in a dark theme) over the pale band; it keeps its own colors, as the
            drawing does (D197). */}
        <div className="flex justify-end forced-colors:forced-color-adjust-none">
          <p className="shrink-0 text-right text-xs leading-tight text-muted" style={{ width: box.wrap, minWidth: 'min-content' }}>
            After quarters
          </p>
          <span style={{ flexBasis: box.gap }} />
        </div>
      </foreignObject>
    </ZIndexLayer>
  )
}

/**
 * A category label flush left under the legend, as on Gallup News, wrapping inside the label column. Lines break between
 * words, never at a word's own hyphen ("Weekly / one-on-ones", not "Weekly one-on- / ones"); a word wider than the
 * column may still break where the browser can.
 */
function CategoryTick({ y, payload, labelWidth }: { y?: number; payload?: { value: string }; labelWidth: number }) {
  if (y === undefined) return null
  // Centred on its bar and wrapped by the browser, as the band label above; in forced colors it keeps its ink, as that label does.
  return (
    <foreignObject x={0} y={y - 18} width={labelWidth} height={36} className="overflow-visible">
      <div className="flex h-full items-center text-xs leading-tight text-ink forced-colors:forced-color-adjust-none">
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

/** BeforeAfterChart's drawing (FR-09). */
export function BeforeAfterDrawing({ chart, height, teamLabel, ticks, places }: { chart: InterventionChart; height: number; teamLabel: string; ticks: number[]; places: number }) {
  const after = chart.points.filter((p) => p.phase === 'After')
  return (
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
  )
}

/** TrendChart's drawing. */
export function TrendDrawing({
  data,
  height,
  decimals,
  suffix,
  seriesLabel,
  ticks,
  places,
  hasCompany,
}: {
  data: { label: string; value: number | null; company?: number | null }[]
  height: number
  decimals: number
  suffix: string
  seriesLabel: string
  ticks: number[]
  places: number
  hasCompany: boolean
}) {
  return (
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
  )
}

/** VerdictBars' drawing; `column` is the category labels' width (src/lib/chartLabels.ts). */
export function VerdictDrawing({ data, height, column }: { data: ({ name: string } & Record<VerdictLabel, number | null>)[]; height: number; column: number }) {
  const labels = VERDICT_LABELS
  return (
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
  )
}
