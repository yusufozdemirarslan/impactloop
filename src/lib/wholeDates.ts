// Dates in text written on the server (notices, explanations, next steps, Show your work) stay on one line (CNT-16,
// UX-15): on narrow phones the browser would otherwise break "Jul 13," from "2026". Only the line breaking changes: the
// text, and so what assistive technology reads, stays exactly as written.
import { createElement, Fragment, type ReactNode } from 'react'

/** A date as shared/dates.ts writes it, short or long: "Jul 13, 2026", "July 13, 2026". */
const DATE = /\b((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?) \d{1,2}, \d{4})\b/

/** The text, with each date in a span that keeps it whole; text without a date comes back as it is. */
export function wholeDates(text: string): ReactNode {
  // Splitting on a pattern with one capturing group puts each date at an odd index.
  const parts = text.split(DATE)
  if (parts.length === 1) return text
  return createElement(Fragment, null, ...parts.map((part, i) => (i % 2 ? createElement('span', { className: 'whitespace-nowrap' }, part) : part)))
}
