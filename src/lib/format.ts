// Display formatting. Numbers are computed on the server; the UI only formats them.
import { formatShortDate } from '../../shared/dates'
import { signedFixed } from '../../shared/format'

export { formatDate, formatShortDate } from '../../shared/dates'
export { andList, formatChange } from '../../shared/format'

/** A likely range, each end signed by its rounded figure ("−0.3 to +1.2"; an end that rounds to zero reads "0.0"). */
export function formatRange(low: number, high: number, decimals: number) {
  return `${signedFixed(low, decimals)} to ${signedFixed(high, decimals)}`
}

/**
 * A plotted value with thousands separators and fixed decimals ("4,405", "3.91"); a negative takes formatRange's minus
 * sign, unless it rounds to zero. The digits are toFixed's, as everywhere else in the app and on the server:
 * Intl.NumberFormat rounds a value such as 4.425 up where toFixed rounds it down, so the same score would read
 * differently on two screens.
 */
export function formatNumber(v: number, decimals: number) {
  const signed = signedFixed(v, decimals, false)
  const [whole, fraction] = signed.replace('−', '').split('.')
  return `${signed.startsWith('−') ? '−' : ''}${whole.replace(/\B(?=(\d{3})+$)/g, ',')}${fraction ? `.${fraction}` : ''}`
}

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`)

export const quarterLabel = (id: string) => id.replace(/^(\d{4})Q(\d)$/, 'Q$2 $1')

/** "1 team", "3 teams"; pass the plural when it is not the word plus "s". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "A", "A and B", "A, B and C". */
export const joinWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

/**
 * A timestamp's day, short ("Oct 26, 2026"); empty when there is none. Its UTC day is the app day: the timestamps the
 * screens show are stamped on the app's clock (server/services/clock.ts, UX-04). Test reports keep the real clock, so
 * the Data guide shows the UTC day each one ran.
 */
export const shortDay = (iso: string | null | undefined) => (iso ? formatShortDate(iso.slice(0, 10)) : '')

/** A rules result in one line: "Decline · Tier 2 · High confidence" for a verdict, otherwise its state ("Too early to judge"). */
export const resultLine = (r: { label: string | null; tier: number; confidence: string | null; stateLabel: string }) =>
  r.label ? [r.label, `Tier ${r.tier}`, r.confidence && `${r.confidence} confidence`].filter(Boolean).join(' · ') : r.stateLabel

/** Lower-cases a leading capital for use mid-sentence; codes and acronyms such as "Q00" or "HR" stay as they are. */
export const midSentence = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)
