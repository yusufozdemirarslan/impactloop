// A plan note and a progress note for the team (E5): built by code from the stored entries and check-ins, with no model
// call, for the manager to copy and share. Actions, owner roles ("Manager" or "Team member") and dates only: no result,
// label, lateness, link or person's name, and the focus item by its id alone, since Gallup's text stays in the app until
// the owner says Section 11 covers copied text. Each ends with the synthetic-data notice (FR-26). The banned-phrase test
// is in tests/unit/team-note.test.ts, since the content check reads only src/.
import { formatDate, formatLongDate } from './dates'
import { SYNTHETIC_NOTICE } from './domain'

export interface NoteAction {
  typeLabel: string
  owner: string
  startDate: string
  /** The next check-in due from the stored rows, or null once check-ins end. */
  nextDue: string | null
}

/** The team's plan for one focus item: its actions by start date, then the next check-in of any of them. */
export function teamNote(team: string, focusItem: string, actions: NoteAction[]) {
  const starts = [...new Set(actions.map((a) => a.startDate))].sort()
  const plan = starts.map((s) => `From ${formatLongDate(s)}: ${actions.filter((a) => a.startDate === s).map((a) => `${a.typeLabel}, owner ${a.owner}`).join('; ')}.`)
  const next = actions.flatMap((a) => (a.nextDue ? [a.nextDue] : [])).sort()[0]
  return [`${team}’s plan: focus item ${focusItem}.`, ...plan, ...(next ? [`Next check-in: ${formatLongDate(next)}.`] : []), SYNTHETIC_NOTICE].join(' ')
}

export interface ProgressAction extends NoteAction {
  /** The answers recorded so far, as the team gave them. */
  recorded: { dueDate: string; response: string }[]
}

/** How the plan is going: each action's latest recorded answer and its next check-in. */
export function progressNote(team: string, actions: ProgressAction[]) {
  const lines = actions.map((a) => {
    const last = [...a.recorded].sort((x, y) => x.dueDate.localeCompare(y.dueDate)).at(-1)
    const said = last ? `check-in of ${formatDate(last.dueDate)} recorded as ${last.response}` : 'no check-in recorded yet'
    return `${a.typeLabel}, since ${formatLongDate(a.startDate)}: ${said}${a.nextDue ? `; next check-in ${formatLongDate(a.nextDue)}` : ''}.`
  })
  return [`${team}’s progress.`, ...lines, SYNTHETIC_NOTICE].join(' ')
}
