// Every refusal a Loopy card can get, and the one thing to do next (F19). The server's sentence says what happened; a
// step says what to do, as a sentence with at most one control. Unit tests pin each entry (tests/unit/refusals.test.ts).
import { ROLE_LABELS, type ActionStatus, type Role } from '../types'
import { ApiError } from './api'

export interface NextStep {
  text: string
  /** retry: Try again repeats the same request. open: the sentence links to the record. again: only a new card can help. */
  action: 'retry' | 'open' | 'again' | null
  /** Where the refusal leaves a card that was being confirmed or cancelled; an Undo always leaves its receipt. */
  ended?: ActionStatus
}

const STEPS: Record<string, NextStep> = {
  ACTION_NOT_FOUND: { text: 'Ask again to get a new one.', action: 'again', ended: 'expired' },
  ACTION_EXPIRED: { text: 'Ask again to get a new one.', action: 'again', ended: 'expired' },
  ACTION_CHANGED: { text: 'Check the new values and ask again.', action: 'open', ended: 'failed' },
  ACTION_REFUSED: { text: 'Open the record to see it as it is now.', action: 'open', ended: 'failed' },
  ACTION_NOT_LATEST: { text: 'Undo the newest change to this record first.', action: null },
  ACTION_NO_UNDO: { text: 'Change it on its own page.', action: 'open' },
  // An Undo after a quarter add: the change stands, so its own page is where to change it (the server names the kind's).
  ACTION_UNDO_CLOSED: { text: 'Change it on its own page.', action: 'open' },
  // An Undo after Reset demo data: the change is gone, so the card says so in place of its receipt.
  ACTION_RESET: { text: 'Nothing more to do on this card.', action: null, ended: 'reset' },
  ACTION_ALREADY_DECIDED: { text: 'Nothing more to do on this card.', action: null },
  ACTION_RUNNING: { text: 'Wait a moment, then try again.', action: 'retry' },
  ACTION_FAILED: { text: 'Try again.', action: 'again', ended: 'failed' },
  ACTION_UNKNOWN: { text: 'Open the record to check.', action: 'open', ended: 'unknown' },
  ACTION_CAP: { text: 'Confirm or cancel one first.', action: 'retry' },
  ACTION_NO_CHANGE: { text: 'There is nothing to confirm.', action: null },
  ACTION_UNKNOWN_KIND: { text: 'Ask again, or make the change on its own page.', action: 'again' },
  ACTION_BAD_INPUT: { text: 'Ask again, or make the change on its own page.', action: 'again' },
  RATE_LIMITED: { text: 'Wait a moment, then try again.', action: 'retry' },
  // I5: the server sends the kind's own page as its next step, which replaces this text.
  ACTION_PAUSED: { text: 'Make the change on its own page.', action: 'open', ended: 'failed' },
}

export interface Refusal {
  message: string
  step: NextStep
  /** The entry the refusal names (a duplicate, or one the removal rules keep), which the step opens instead of the form (F19). */
  record?: string
}

/** A page's own way on after a record changed meanwhile, which a step that links to the record already says. */
const RELOAD = /\s*Reload the page to see [^.]* as it is now\.$/
/** The server's sentence with the step taken out, where the sentence already ends with it, or with a page's reload when the step links instead. */
const said = (message: string, step: NextStep) => (step.action === 'open' ? message.replace(RELOAD, '') : message).replace(step.text, '').trim() || message

/** `role`: the role this tab is in, which is the role its open cards were made in. */
export function refusalOf(e: unknown, role: Role): Refusal {
  if (!(e instanceof ApiError) || e.status === 0) return { message: 'The server could not be reached.', step: { text: 'Check your connection, then try again.', action: 'retry' } }
  const code = typeof e.body.code === 'string' ? e.body.code : ''
  const kindStep = typeof e.body.nextStep === 'string' ? e.body.nextStep : null
  if (code === 'ACTION_ROLE') return { message: e.message, step: { text: `The ${ROLE_LABELS[role]} role can act on it.`, action: null } }
  // A service's refusal at Confirm has already failed the row; any other 403 left it as it was.
  if (e.status === 403) return { message: e.message, step: { text: `An ${ROLE_LABELS.hrbp} or ${ROLE_LABELS.manager.toLowerCase()} who covers this team can act on it.`, action: null, ended: code === 'ACTION_REFUSED' ? 'failed' : undefined } }
  const step = STEPS[code] ?? (e.status >= 500 ? { text: 'Wait a moment, then try again.', action: 'retry' as const } : { text: 'Open the record to see it as it is now.', action: 'open' as const })
  // The kind's own sentence, when the server sends one, is the better link text. It comes with a service's refusal, which
  // fails a card at Confirm whatever its code (a log's DUPLICATE or OPTION_INACTIVE too), so Save is never offered again.
  const named = kindStep ? { ...step, text: kindStep, action: 'open' as const, ended: step.ended ?? ('failed' as const) } : step
  const record = typeof e.body.interventionId === 'string' ? e.body.interventionId : undefined
  return { message: said(e.message, named), step: named, ...(record ? { record } : {}) }
}
