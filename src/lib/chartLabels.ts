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
