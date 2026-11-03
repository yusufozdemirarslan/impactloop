// Room for the labels a verdict bar chart draws (DESIGN.md, Charts). The drawing shows a count or name only where it
// fits; the chart's screen-reader table always holds every count and name (R-17).

/** At 12 px, a digit or an average character of Archivo takes under 7 px; this allows 7. */
export const CHAR_WIDTH = 7

/** A count fits its bar segment when its digits and 2 px on each side do. */
export const segmentLabelFits = (value: number, width: number) => width >= String(value).length * CHAR_WIDTH + 4

/**
 * The category label column: 160 px, or 120 px in a chart narrower than 360 px (phones), so the bars keep room for
 * their counts. The approved desktop charts (370 px and wider) keep 160 px.
 */
export const LABEL_COLUMN = { wide: 160, narrow: 120 } as const
export const NARROW_CHART = 360
/** Each label sits in a box 8 px narrower than its column, in 12 px text on 15 px lines. */
export const LABEL_INSET = 8
const LABEL_LINE = 15

/**
 * Lines a category label takes in a box `width` px wide, wrapping between words (CategoryTick never breaks a word that
 * fits). It errs toward more lines; a word wider than the box fills as many lines as it needs.
 */
export function labelLines(text: string, width: number) {
  const perLine = Math.max(1, Math.floor(width / CHAR_WIDTH))
  let lines = 0
  let used = perLine
  for (const word of text.split(' ')) {
    if (used + 1 + word.length <= perLine) used += 1 + word.length
    else {
      lines += Math.max(1, Math.ceil(word.length / perLine))
      used = word.length % perLine || Math.min(word.length, perLine)
    }
  }
  return Math.max(1, lines)
}

/** "After quarters" sits 5 px inside the shaded band's top right. */
const AFTER_INSET = 5

/**
 * The box "After quarters" takes in a line chart `chartWidth` px wide, for an after-start band at `band.x` that is
 * `band.width` px wide and the Start line at `startX` (E2E-11). The label wraps to the band and ends 5 px inside its right
 * edge: `wrap` is its width, and `gap` the room from there to the chart's edge. The box runs from 5 px past the Start line
 * (or the band's left edge) to the chart's edge, so a band narrower than the label's longer word (one or two after
 * quarters on a phone; one alone shades nothing) lends it room, the gap giving way first: the label never crosses the
 * Start line, and the chart never cuts it off. With the Start line at the band's right edge, the start's own quarter is
 * the only one after it and there is no band to name, so the label is left out (null).
 */
export function afterLabelBox(band: { x: number; width: number }, startX: number | undefined, chartWidth: number) {
  const end = band.x + band.width
  if (startX !== undefined && startX >= end) return null
  const x = Math.min(band.x, startX ?? band.x) + AFTER_INSET
  const right = chartWidth - 1
  return { x, width: Math.max(0, right - x), wrap: Math.max(0, band.width - 2 * AFTER_INSET), gap: Math.max(0, right - (end - AFTER_INSET)) }
}

/**
 * The label column of a verdict bar chart `chartWidth` px wide and `height` px tall (its top 4 px a margin), with one row
 * per name. A narrow chart takes the narrow column only while every name still fits its own row, so a long name never
 * runs into its neighbours; 0 means not measured yet.
 */
export function labelColumn(chartWidth: number, height: number, names: string[]) {
  const row = (height - 4) / Math.max(1, names.length)
  const fits = names.every((n) => labelLines(n, LABEL_COLUMN.narrow - LABEL_INSET) * LABEL_LINE <= row)
  return chartWidth > 0 && chartWidth < NARROW_CHART && fits ? LABEL_COLUMN.narrow : LABEL_COLUMN.wide
}
