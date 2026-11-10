// Check-in timing (FR-03, FR-16). A check-in at most seven days late is on time. When a quarter is
// added the synthetic clock jumps, so check-ins that became due with that jump are on time if they
// are recorded in the app before the next quarter is added.
import { quarterById } from '../../shared/calendar'
import { daysBetween } from '../../shared/dates'
import { LATE_DAYS } from '../../shared/domain'
import { CURRENT_DATE, PREPARED_QUARTERS } from '../data/generator'

let clock: string[] | null = null

/** The synthetic clock: the starting date, then each prepared quarter's arrival. */
export function clockDates() {
  clock ??= [CURRENT_DATE, ...PREPARED_QUARTERS.map((q) => quarterById(q)!.arrives)]
  return clock
}

export function isLate(dueDate: string, recordedDate: string, recordedInApp = false) {
  if (daysBetween(dueDate, recordedDate) <= LATE_DAYS) return false
  if (!recordedInApp) return true
  const dates = clockDates()
  const i = dates.indexOf(recordedDate)
  return !(i > 0 && dueDate > dates[i - 1])
}
