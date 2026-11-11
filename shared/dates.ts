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

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']

/** "Monday, November 2, 2026": a card names the weekday with the full date (F15). */
export const formatLongDate = (iso: string) => `${WEEKDAYS[(toDate(iso).getUTCDay() + 6) % 7].replace(/^./, (c) => c.toUpperCase())}, ${formatDate(iso)}`

export const MONTH_WORDS = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec'
/** Counts in words, each at its own index ("a" is one). */
export const COUNTS = ['a', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const COUNT = `\\d{1,2}|an|${COUNTS.join('|')}`
const DAY_OF_MONTH = '(\\d{1,2})(?:st|nd|rd|th)?'
const MONTH_DAY = `(?:${MONTH_WORDS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH_WORDS})(?:,?\\s+\\d{4})?`
const ON_WEEKDAY = `(?:(?:next|this|last|since|from|starting|beginning|on)\\s+)?(?:${WEEKDAYS.join('|')})`
/** The date phrases read below; a weekday in the plural ("on Mondays") is a routine, never a start. */
const PHRASE = new RegExp(
  `\\b(?:today|tomorrow|yesterday|(?:${COUNT})\\s+(?:day|week)s?\\s+from\\s+now|now|immediately|right\\s+away|${ON_WEEKDAY},?\\s+(?:${MONTH_DAY})|${ON_WEEKDAY}|(?:next|this|last)\\s+week|(?:${COUNT})\\s+(?:day|week)s?\\s+ago|in\\s+(?:${COUNT})\\s+(?:day|week)s?|${MONTH_DAY}|\\d{4}-\\d{2}-\\d{2})\\b`,
  'gi',
)

/** The date phrases in a sentence, in order, as written ("from Monday", "two weeks ago", "November 2"). */
export const datePhrasesIn = (text: string) => [...text.matchAll(PHRASE)].map((m) => m[0])

/** A month and day with no year: the nearest such date to today, a year either way. */
function nearest(month: number, day: number, today: string, year?: number) {
  const y = toDate(today).getUTCFullYear()
  const iso = (yy: number) => `${yy}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const candidates = (year ? [year] : [y - 1, y, y + 1]).map(iso).filter(isIsoDate)
  return candidates.sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b))).slice(0, 1)
}

/** A month's index (0 for January) from its name or its first three letters. */
export const monthOf = (word: string) => MONTH_WORDS.split('|').findIndex((m) => m.slice(0, 3) === word.slice(0, 3).toLowerCase())

/**
 * A date phrase read on the app's clock (F15): one date, both readings of an unclear phrase so the asker picks one, or
 * none for a phrase it cannot read. Weeks run Monday to Sunday. The rules, today being Monday, October 26, 2026:
 * - "next Monday" is the Monday of next week, November 2: on a Monday it never means today. "next Friday" said while that
 *   Friday is still ahead this week is unclear: October 30 or November 6.
 * - A weekday alone, or after on, from, starting or beginning, is the next such day; today's own weekday is unclear:
 *   today or a week from today. "this Friday" is the Friday of this week, "last Friday" the latest one before today,
 *   "since Monday" the latest one on or before today.
 * - "next week", "this week" and "last week" are that week's Monday; "two weeks ago", "in 3 days" and "two weeks from
 *   now" count from today; "now", "immediately" and "right away" are today; a month and day with no year is the nearest
 *   such date, a year either way, and with a weekday ("Monday, November 2") only if it falls on that day.
 */
export function resolveRelativeDate(phrase: string, today: string): string[] {
  const p = phrase.trim().toLowerCase().replace(/\s+/g, ' ')
  const t = (toDate(today).getUTCDay() + 6) % 7
  const monday = addDays(today, -t)
  // "a" and "an" are one.
  const count = (word: string) => (/^\d+$/.test(word) ? Number(word) : Math.max(1, COUNTS.indexOf(word)))
  if (p === 'today' || p === 'now' || p === 'immediately' || p === 'right away') return [today]
  if (p === 'tomorrow') return [addDays(today, 1)]
  if (p === 'yesterday') return [addDays(today, -1)]
  // "Monday, November 2" is the date, if it falls on that weekday; a weekday the date does not fall on is no reading.
  let m = new RegExp(`^(?:(?:next|this|last|since|from|starting|beginning|on) )?(${WEEKDAYS.join('|')}),? (.+)$`).exec(p)
  if (m) {
    const w = WEEKDAYS.indexOf(m[1])
    return resolveRelativeDate(m[2], today).filter((d) => (toDate(d).getUTCDay() + 6) % 7 === w)
  }
  m = new RegExp(`^(?:(next|this|last|since|from|starting|beginning|on) )?(${WEEKDAYS.join('|')})$`).exec(p)
  if (m) {
    const w = WEEKDAYS.indexOf(m[2])
    if (m[1] === 'next') return w > t ? [addDays(monday, w), addDays(monday, 7 + w)] : [addDays(monday, 7 + w)]
    if (m[1] === 'this') return [addDays(monday, w)]
    if (m[1] === 'last') return [addDays(today, -((t - w + 7) % 7 || 7))]
    if (m[1] === 'since') return [addDays(today, -((t - w + 7) % 7))]
    return w === t ? [today, addDays(today, 7)] : [addDays(today, (w - t + 7) % 7)]
  }
  if ((m = /^(next|this|last) week$/.exec(p))) return [addDays(monday, { next: 7, this: 0, last: -7 }[m[1] as 'next'])]
  if ((m = /^(\S+) (day|week)s? ago$/.exec(p))) return [addDays(today, -count(m[1]) * (m[2] === 'week' ? 7 : 1))]
  if ((m = /^in (\S+) (day|week)s?$/.exec(p)) || (m = /^(\S+) (day|week)s? from now$/.exec(p))) return [addDays(today, count(m[1]) * (m[2] === 'week' ? 7 : 1))]
  if ((m = new RegExp(`^(${MONTH_WORDS})\\.? ${DAY_OF_MONTH}(?:,? (\\d{4}))?$`).exec(p))) return nearest(monthOf(m[1]), Number(m[2]), today, m[3] ? Number(m[3]) : undefined)
  if ((m = new RegExp(`^${DAY_OF_MONTH} (?:of )?(${MONTH_WORDS})(?:,? (\\d{4}))?$`).exec(p))) return nearest(monthOf(m[2]), Number(m[1]), today, m[3] ? Number(m[3]) : undefined)
  return isIsoDate(p) ? [p] : []
}
