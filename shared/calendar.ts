// The survey calendar (PRD Section 8): a December annual survey and March, June and
// September pulses, each open in the first two weeks of the quarter's last month.
import { addDays } from './dates'

export interface QuarterDef {
  id: string
  label: string
  short: string
  season: 1 | 2 | 3 | 4
  surveyKind: 'Annual survey' | 'Pulse survey'
  firstDay: string
  lastDay: string
  surveyOpens: string
  surveyCloses: string
  /** First day of the next quarter: when this quarter's data arrives. */
  arrives: string
}

const pad = (n: number) => String(n).padStart(2, '0')

export function quarterDef(year: number, season: 1 | 2 | 3 | 4): QuarterDef {
  const lastMonth = season * 3
  const nextYear = season === 4 ? year + 1 : year
  const nextMonth = season === 4 ? 1 : lastMonth + 1
  const arrives = `${nextYear}-${pad(nextMonth)}-01`
  return {
    id: `${year}Q${season}`,
    label: `Q${season} ${year}`,
    short: `Q${season} '${String(year).slice(2)}`,
    season,
    surveyKind: season === 4 ? 'Annual survey' : 'Pulse survey',
    firstDay: `${year}-${pad(lastMonth - 2)}-01`,
    lastDay: addDays(arrives, -1),
    surveyOpens: `${year}-${pad(lastMonth)}-01`,
    surveyCloses: `${year}-${pad(lastMonth)}-14`,
    arrives,
  }
}

export function parseQuarterId(id: string): { year: number; season: 1 | 2 | 3 | 4 } {
  const m = /^(\d{4})Q([1-4])$/.exec(id)
  if (!m) throw new Error(`Bad quarter id ${id}`)
  return { year: Number(m[1]), season: Number(m[2]) as 1 | 2 | 3 | 4 }
}

export function nextQuarterId(id: string) {
  const { year, season } = parseQuarterId(id)
  return season === 4 ? `${year + 1}Q1` : `${year}Q${season + 1}`
}

/** Quarters from `from` to `to`, inclusive. */
export function quarterRange(from: string, to: string): QuarterDef[] {
  const out: QuarterDef[] = []
  for (let id = from; ; id = nextQuarterId(id)) {
    const { year, season } = parseQuarterId(id)
    out.push(quarterDef(year, season))
    if (id === to) break
  }
  return out
}

/**
 * Every quarter the app knows: history from Q4 2023, prepared quarters and date arithmetic to Q1 2029, far enough that the
 * latest start the app accepts (90 days after the last prepared quarter's date) has its four after quarters (audit 11).
 */
export const CALENDAR_FIRST = '2023Q4'
export const CALENDAR_LAST = '2029Q1'
export const ALL_QUARTERS = quarterRange(CALENDAR_FIRST, CALENDAR_LAST)
export const quarterById = (id: string) => ALL_QUARTERS.find((q) => q.id === id)
/** A quarter as written: its id ("2025Q3"), label ("Q3 2025") or short form ("Q3 '25"), case and spacing aside (D198). */
export const quarterNamed = (text: string) => {
  const t = text.trim().replace(/\s+/g, ' ').replace(/’/g, "'").toLowerCase()
  return ALL_QUARTERS.find((q) => [q.id, q.label, q.short].some((x) => x.toLowerCase() === t))
}
