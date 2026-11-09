// Rules-only Loopy's own sentences (F7, C1, A5): built by code from the engine's results, never by the model, and
// checked against the banned causal phrases in tests/unit/briefing.test.ts, since the content check reads only src/.
import type { CheckInRowDto } from './api'

/** The agenda's order of due check-ins (C1, S4-2): overdue first, then by team name and due date; the server and Loopy share it. */
export const byAgendaDue = (a: CheckInRowDto, b: CheckInRowDto) =>
  Number(b.overdue) - Number(a.overdue) || a.intervention.teamName.localeCompare(b.intervention.teamName, 'en', { numeric: true }) || a.dueDate.localeCompare(b.dueDate) || a.id - b.id

/** Home's logging count (FR-13) as the agenda says it, in Home's words. */
export const loggingText = (logged: number, teams: number, survey: string) => `${logged} / ${teams} teams with an intervention logged since the ${survey} survey`

/** The newest quarter has no leadership summary of this HR business partner's yet (FR-12). */
export const summaryMissingText = (quarter: string) => `No leadership summary for ${quarter} yet.`

/** On a reopened answer whose result card no longer matches the rules' current result (A5), as the ended-mode notes say it (D177). */
export const RESULT_CHANGED_NOTE = 'The result has changed since this answer was given. Ask again for the current result.'
