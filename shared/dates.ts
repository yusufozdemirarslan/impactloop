// Date helpers. Business dates are ISO "YYYY-MM-DD" strings handled in UTC. A timestamp a screen shows is shown as its
// UTC day, which is the app day: those timestamps are stamped on the app's clock (server/services/clock.ts, UX-04). Test
// reports keep the real clock, so they show the UTC day they ran.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`)
export const toIso = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(iso: string, days: number) {
  const d = toDate(iso)
  d.setUTCDate(d.getUTCDate() + days)
  return toIso(d)
}

export const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000)

export function formatDate(iso: string) {
  const d = toDate(iso)
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}

export function formatShortDate(iso: string) {
  const d = toDate(iso)
  return `${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}

/** Calendar quarter id ("2026Q1") that contains a date. */
export function quarterOf(iso: string) {
  const d = toDate(iso)
  return `${d.getUTCFullYear()}Q${Math.floor(d.getUTCMonth() / 3) + 1}`
}

/** Monday of the week containing a date. */
export function mondayOf(iso: string) {
  const dow = (toDate(iso).getUTCDay() + 6) % 7
  return addDays(iso, -dow)
}

/** A week belongs to the quarter that contains its Thursday. */
export const weekQuarter = (weekStart: string) => quarterOf(addDays(weekStart, 3))

/** Adds working days (Monday to Friday). */
export function addWorkingDays(iso: string, days: number) {
  let d = iso
  let left = days
  while (left > 0) {
    d = addDays(d, 1)
    const dow = toDate(d).getUTCDay()
    if (dow !== 0 && dow !== 6) left--
  }
  return d
}

export const isIsoDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toDate(s).getTime()) && toIso(toDate(s)) === s
