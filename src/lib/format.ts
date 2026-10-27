// Display formatting. Numbers are computed on the server; the UI only formats them.
export { formatDate, formatShortDate } from '../../shared/dates'

export function formatChange(value: number, decimals: number, unit: string) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value).toFixed(decimals)}${unit ? ` ${unit}` : ''}`
}

export function formatRange(low: number, high: number, decimals: number) {
  const f = (v: number) => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(decimals)}`
  return `${f(low)} to ${f(high)}`
}

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`)

export const quarterLabel = (id: string) => id.replace(/^(\d{4})Q(\d)$/, 'Q$2 $1')
