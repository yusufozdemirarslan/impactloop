// The rules' lines about an entry's dates (H1): the correction route's lock note, the Correct panel's 30-day line and the
// Log form's line after Save. Fixed sentences that state a rule and what follows, never a better date; checked against
// the banned causal phrases in tests/unit/briefing.test.ts.
import { daysBetween } from './dates'
import { LOCK_DAYS, LOG_CAUTION_DAYS, LOG_LIMIT_DAYS } from './domain'

/** A correction saved after the lock (FR-03): the values the assessment keeps, by name, and whether new measures show as exploratory. */
export const lockNote = (kept: string[], exploratory: boolean) =>
  `Logged more than ${LOCK_DAYS} days ago, so the assessment still uses the original ${kept.join(' and ')}${exploratory ? '; the new measures appear as exploratory' : ''}.`

/** Before the lock, a start more than LOG_LIMIT_DAYS before the entry was logged fails reliable history for good (PRD Section 7). */
export const START_TOO_EARLY = `This start is more than ${LOG_LIMIT_DAYS} days before the entry was logged, so the result would stay descriptive permanently, with no verdict date.`

/** What the Correct panel says about a new start date before Save; nothing once the lock keeps the assessed start. */
export function correctionWarnings(iv: { loggedDate: string; startDate: string }, startDate: string, currentDate: string): string[] {
  const locked = daysBetween(iv.loggedDate, currentDate) > LOCK_DAYS
  return !locked && startDate !== iv.startDate && daysBetween(startDate, iv.loggedDate) > LOG_LIMIT_DAYS ? [START_TOO_EARLY] : []
}

/** After Save: logged more than LOG_CAUTION_DAYS after the start, a verdict's caution flag (PRD Section 7); past LOG_LIMIT_DAYS the reason says no verdict comes. */
export function loggedLateNote(startDate: string, loggedDate: string) {
  const days = daysBetween(startDate, loggedDate)
  return days > LOG_CAUTION_DAYS && days <= LOG_LIMIT_DAYS ? `Logged ${days} days after the start: if a verdict comes, its confidence is one level lower.` : null
}
