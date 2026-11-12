// Loopy's card kinds and a log card's fields as fixed lists (I4, I6): metric events and the reviewers' view carry these
// values only, never words, ids or names (D47). The registry (server/agent/actions.ts) holds exactly these kinds.

export const ACTION_KINDS = ['check-in.record', 'log', 'summary.request', 'categorize', 'correct', 'stop.undo', 'summary.wording', 'reminder.resend', 'menu.add'] as const
export type ActionKindId = (typeof ACTION_KINDS)[number]

/** Each kind as the reviewers' view names its cards. */
export const ACTION_KIND_LABELS: Record<ActionKindId, string> = {
  'check-in.record': 'Check-in',
  log: 'Log',
  'summary.request': 'Leadership summary request',
  categorize: 'Category for an Other entry',
  correct: 'Correction',
  'stop.undo': 'Undo of a stop',
  'summary.wording': 'Leadership summary wording',
  'reminder.resend': 'Reminders sent again',
  'menu.add': 'Menu option from an Other entry',
}

/** A log card's fields that Loopy may read from the asker's words (I3), by the name its gate and change history use, with the card's label. */
export const CARD_FIELDS = { startDate: 'Start date', focusItem: 'Focus item', outcome: 'Intended outcome', owner: 'Owner', checkInWeeks: 'Check-ins', otherName: 'Name' } as const
export type CardField = keyof typeof CARD_FIELDS

/** I6: what was wrong with a cancelled card, one optional tap. */
export const CANCEL_REASONS = ['team', 'intervention', 'date', 'other'] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]
export const CANCEL_REASON_LABELS: Record<CancelReason, string> = { team: 'Team', intervention: 'Intervention', date: 'Date', other: 'Something else' }

/** I5: while reviewers pause Loopy's actions, the server's refusal and a card still on screen say this. */
export const ACTIONS_PAUSED = 'Reviewers have paused Loopy’s actions, so Loopy cannot prepare or save changes for now. Every page still works.'

/** Every logging reply's note: the words went nowhere. A starter's tap, which describes nothing, shows it without this (X5). */
export const NOT_STORED_NOTE = 'Your description was not stored.'
