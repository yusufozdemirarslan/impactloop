// Rules-only Loopy cards (F7): pure functions over the engine and the scope, so they need no model call, spend nothing,
// add no query-log row and work while Ask is paused. Their own sentences are in shared/briefing.ts. Teams are listed by
// name, never ranked (FR-13). The quarter briefing and the team brief join in S6.
import { HOME_PATH } from '../../shared/access'
import type { CheckInRowDto } from '../../shared/api'
import { byAttentionKind } from '../../shared/attention'
import { byAgendaDue, loggingText } from '../../shared/briefing'
import type { Role } from '../../shared/domain'
import type { Engine } from './engine'
import { dashboard } from './reports'

/**
 * What needs the asker (C1): Home's "Needs attention" items from Home's own function, so the two never disagree, in
 * Home's order (by reason, then team name); the due check-in rows overdue first, then by team name and due date; and for
 * HR business partners Home's logging count, a count only, never a list of teams.
 */
export function agenda(engine: Engine, teamIds: Set<string>, role: Role, due: CheckInRowDto[]) {
  const d = dashboard(engine, teamIds, role === 'hrbp')
  return {
    attention: [...d.notices].sort(byAttentionKind),
    due: [...due].sort(byAgendaDue),
    logging: role === 'hrbp' ? { text: loggingText(d.kpis.loggedSinceAnnual, d.kpis.teams, d.latestAnnualSurvey), link: `${HOME_PATH}#intervention-dashboard` } : null,
  }
}
