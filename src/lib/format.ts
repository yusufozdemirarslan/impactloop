// Display formatting. Numbers are computed on the server; the UI only formats them.
import { formatShortDate } from '../../shared/dates'

export { formatDate, formatShortDate } from '../../shared/dates'
export { andList, formatChange } from '../../shared/format'

export function formatRange(low: number, high: number, decimals: number) {
  const f = (v: number) => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(decimals)}`
  return `${f(low)} to ${f(high)}`
}

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`)

export const quarterLabel = (id: string) => id.replace(/^(\d{4})Q(\d)$/, 'Q$2 $1')

/** "1 team", "3 teams"; pass the plural when it is not the word plus "s". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A timestamp's day, short ("Oct 26, 2026"); empty when there is none. */
export const shortDay = (iso: string | null | undefined) => (iso ? formatShortDate(iso.slice(0, 10)) : '')

/** Lower-cases a leading capital for use mid-sentence; codes and acronyms such as "Q00" or "HR" stay as they are. */
export const midSentence = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)
