// Plain-language validation messages. The schema library's own messages are technical
// ("Invalid option: expected one of ..."), so each form field gets a sentence of its own.
import type { ZodError } from 'zod'

const FIELD: Record<string, string> = {
  teamIds: 'Choose at least one team from your list.',
  unitIds: 'Choose units from the list.',
  type: 'Choose an intervention from the menu, or Other.',
  otherName: 'Give the "Other" entry a short name of 2 to 60 characters.',
  focusItem: 'Choose a focus item from the list.',
  outcome: 'Choose an intended outcome from the list.',
  startDate: 'Use a valid start date.',
  owner: 'Choose Manager or Team member as the owner.',
  checkInWeeks: 'Check-ins are every 2 to 8 weeks.',
  name: 'Give a name of 2 to 80 letters.',
  email: 'Use a valid email address.',
  role: 'Choose one of the five roles.',
  description: 'Add a short description of 5 to 300 characters.',
  definitionOfDone: 'Add a definition of done of 5 to 300 characters.',
  status: 'Choose Active or Retired.',
}

const TECHNICAL = /^(Invalid|Too (small|big)|Expected|Required|Unrecognized)/i

/** The first problem in plain words: a message written for the rule, else one for the field, else the fallback. */
export function plainError(error: ZodError, fallback: string, fields: Record<string, string> = {}) {
  const issue = error.issues[0]
  if (!issue) return fallback
  if (issue.message && !TECHNICAL.test(issue.message)) return issue.message
  const field = String(issue.path[0] ?? '')
  return fields[field] ?? FIELD[field] ?? fallback
}
