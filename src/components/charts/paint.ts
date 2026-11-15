import type { VerdictThemeColor } from '../../../shared/verdictPaint'

// Colors come only from theme tokens (src/styles/theme.css, valued by the brand package's impactloop.css). Each var() is
// written out in full: Tailwind emits a theme variable only when a scanned file names it.
export const C = {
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
export const PAINT: Record<VerdictThemeColor, string> = {
  canvas: 'var(--color-canvas)',
  ink: 'var(--color-ink)',
  'chart-improve': 'var(--color-chart-improve)',
  'chart-neutral': 'var(--color-chart-neutral)',
  'chart-neutral-edge': 'var(--color-chart-neutral-edge)',
  'chart-mixed': 'var(--color-chart-mixed)',
  'chart-decline': 'var(--color-chart-decline)',
}
