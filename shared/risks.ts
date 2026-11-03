// The risk register's date rules (FR-24, B11): a correction test has happened by the app's current date, and the review
// comes no earlier than the last test. The server enforces them and the risk editor shows them at their fields, from
// this one rule, so the two never say different things.
import { formatDate } from './dates'

export interface RiskDates {
  lastTest: string
  reviewDate: string
}

/**
 * What is wrong with a risk's dates once edited (`next`, both valid dates), by field. Only a date that changes is checked,
 * so a risk whose dates a reset left past the current date can still have its other fields edited.
 */
export function riskDateProblems(next: RiskDates, before: RiskDates, currentDate: string): { lastTest: string | null; reviewDate: string | null } {
  const changed = next.lastTest !== before.lastTest || next.reviewDate !== before.reviewDate
  return {
    lastTest: next.lastTest !== before.lastTest && next.lastTest > currentDate ? `The last correction test cannot be after the current date (${formatDate(currentDate)}).` : null,
    reviewDate: changed && next.reviewDate < next.lastTest ? 'The review date cannot be before the last correction test.' : null,
  }
}
