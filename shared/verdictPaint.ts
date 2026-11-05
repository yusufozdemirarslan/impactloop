// How each verdict is painted in a bar chart: the screen's charts (src/components/charts/charts.tsx), the downloaded
// leadership summary (server/routes/summaries.ts) and the contrast tests (tests/unit/brand.test.ts) read this one
// map. Colors are named by their theme token (a --color-<name> in src/styles/theme.css), never by value (D163).
import type { VerdictLabel } from './domain'

/** A --color-<name> in src/styles/theme.css that a verdict's segment uses. */
export type VerdictThemeColor = 'canvas' | 'ink' | 'chart-improve' | 'chart-neutral' | 'chart-neutral-edge' | 'chart-mixed' | 'chart-decline'

/**
 * Each verdict segment's fill, its 1 px edge and the count drawn on it. Segments are separated by white edges; the pale
 * gray of No meaningful change takes the control gray instead, so it shows on white (3.65:1). Counts are white on teal,
 * purple and red and ink on the pale gray, each 4.5:1 or more. The fills are teal, pale gray, purple and red rather than
 * an amber beside the red, so every two stay apart for color-blind readers as well (tests/unit/brand.test.ts).
 */
export const VERDICT_PAINT: Record<VerdictLabel, { fill: VerdictThemeColor; edge: VerdictThemeColor; label: VerdictThemeColor }> = {
  'Meaningful improvement': { fill: 'chart-improve', edge: 'canvas', label: 'canvas' },
  'No meaningful change': { fill: 'chart-neutral', edge: 'chart-neutral-edge', label: 'ink' },
  'Mixed result': { fill: 'chart-mixed', edge: 'canvas', label: 'canvas' },
  Decline: { fill: 'chart-decline', edge: 'canvas', label: 'canvas' },
}
