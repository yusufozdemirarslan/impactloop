// Rules-only Loopy cards (F7): pure functions over the engine and the scope, so they need no model call, spend nothing,
// add no query-log row and work while Ask is paused. Their own sentences are in shared/briefing.ts. Teams are listed by
// name, never ranked (FR-13). The team brief joins in S6.
import { canOpen, HOME_PATH } from '../../shared/access'
import type { BriefingResult, CheckInRowDto, ClosesDto, KickoffDto } from '../../shared/api'
import { byAttentionKind, type AttentionKind } from '../../shared/attention'
import { byAgendaDue, checkInStarter, CLOSES_TEXT, KICKOFF_TEXT, loggingText } from '../../shared/briefing'
import { quarterById } from '../../shared/calendar'
import { daysBetween, formatLongDate, quarterOf } from '../../shared/dates'
import { LOCK_DAYS, type Role } from '../../shared/domain'
import { nextStepLinks } from '../../shared/links'
import { moded, type Modes } from '../agent/history'
import { readCheckIn } from '../agent/readRequest'
import { clockDates } from './checkins'
import { requiredAfter, type Engine } from './engine'
import { dashboard, interventionList } from './reports'

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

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

/**
 * N3 (a): up to three starters in Home's order (its overdue check-ins), each worded so the fixed rules read it and open
 * that entry's row; never an "Other" entry, whose name is someone's typed text (I2), and never one the reader would not
 * read whole over `menuTypes` (every option, as it reads them), which would go to the AI fill instead.
 */
export function checkInStarters(engine: Engine, attention: { kind: AttentionKind; interventionId: string }[], menuTypes: string[]) {
  const ivs = attention.filter((n) => n.kind === 'overdue').map((n) => engine.interventions.get(n.interventionId)!)
  const said = ivs.filter((iv) => iv.type !== 'Other').map((iv) => checkInStarter(iv.type, engine.teams.get(iv.teamId)!.name))
  return [...new Set(said.filter((s) => readCheckIn(s, menuTypes)))].slice(0, 3)
}

const WHY_ORDER: BriefingResult['why'][] = ['final', 'reached', 'unknown']

/**
 * The results the newest quarter moved on the asker's teams (C2), read live from the engine with no snapshot: its fourth
 * after quarter arrived (final, D178); its earliest verdict date came (never for a result that can get no verdict); or
 * this quarter is the only after quarter with no recorded check-in, so completion became unknown with it. A stopped entry
 * ended at its stop. Each shows its result after the reviewer modes, with the next step's links built from those (A2),
 * grouped by kind, in team-name order.
 */
export function quarterResults(engine: Engine, teamIds: Set<string>, quarterId: string, modes: Modes, role: Role, loggable: Set<string>): BriefingResult[] {
  const out: BriefingResult[] = []
  for (const r of interventionList(engine, teamIds)) {
    const a = r.assessment
    if (a.state === 'stopped') continue
    const iv = engine.interventions.get(r.id)!
    const recorded = engine.checkIns(r.id).filter((c) => c.recordedDate && c.response && c.recordedDate <= engine.currentDate)
    const gaps = a.plan.after.filter((q) => !recorded.some((c) => quarterOf(c.dueDate) === q))
    const why: BriefingResult['why'] | null =
      a.plan.after.length === 4 && a.plan.after[3] === quarterId
        ? 'final'
        : a.plan.allAfter[requiredAfter(iv.assessedFocusItem) - 1] === quarterId && a.state !== 'not-reportable' && a.state !== 'unreliable'
          ? 'reached'
          : a.state === 'completion-unknown' && gaps.length === 1 && gaps[0] === quarterId
            ? 'unknown'
            : null
    if (!why) continue
    const shown = moded(a, modes)
    const team = engine.teams.get(r.teamId)!
    const links = nextStepLinks(
      shown,
      { id: r.id, type: iv.type, otherName: iv.otherName, focusItem: iv.focusItem, outcome: iv.outcome, teamFunction: team.function, open: r.status === 'Active' && r.checkInsOpen },
      { role, canLog: canOpen(role, 'log') && (iv.type === 'Other' || loggable.has(iv.type)), teams: teamIds.size },
    )
    // FR-14: a verdict shown comes with its focus item's discussion questions, on the entry's page.
    if (shown.label) links.push({ kind: 'discussion', text: 'Discussion questions', to: `/interventions/${r.id}` })
    out.push({ why, interventionId: r.id, typeLabel: r.typeLabel, teamId: r.teamId, teamName: r.teamName, stateLabel: shown.stateLabel, label: shown.label ?? null, tier: shown.tier, confidence: shown.confidence ?? null, nextStep: shown.nextStep, links })
  }
  // A stable sort keeps the team-name order inside each kind.
  return out.sort((x, y) => WHY_ORDER.indexOf(x.why) - WHY_ORDER.indexOf(y.why))
}

/**
 * The due check-ins that came due with the newest quarter (C2): due after the clock's previous position and by today,
 * each with its own on-time state (isLate). With no add yet, since the quarter's data arrived.
 */
export function cameDue(engine: Engine, quarterId: string, due: CheckInRowDto[]) {
  const dates = clockDates()
  const i = dates.indexOf(engine.currentDate)
  const since = i > 0 ? dates[i - 1] : quarterById(quarterId)!.arrives
  return due.filter((c) => c.dueDate > since && c.dueDate <= engine.currentDate).sort(byAgendaDue)
}

/**
 * The State of the Team season kickoff (C5), only when the newest quarter is an annual survey: links to team results and
 * the playbook, the logging rules in one sentence, Home's logged-since-the-survey count, and Log links that carry only a
 * manager's own team. HR business partners get the count and Home's dashboard, never a list of teams. No suggestion.
 */
export function annualKickoff(engine: Engine, teamIds: Set<string>, role: Role, quarterId: string): KickoffDto | null {
  const q = quarterById(quarterId)!
  if (q.surveyKind !== 'Annual survey') return null
  const d = dashboard(engine, teamIds, role === 'hrbp')
  const teams = d.rows.map((r) => r.team)
  const hrbp = role === 'hrbp'
  return {
    text: KICKOFF_TEXT.arrived(q.label),
    links: [...(hrbp ? [{ text: 'Team results', to: '/teams' }] : teams.map((t) => ({ text: KICKOFF_TEXT.teamResults(t.name), to: `/teams/${t.id}` }))), { text: 'Playbook', to: '/playbook' }],
    rule: KICKOFF_TEXT.rule,
    logged: KICKOFF_TEXT.logged(d.kpis.loggedSinceAnnual, d.kpis.teams, d.latestAnnualSurvey),
    logLinks: hrbp ? [{ text: 'Intervention dashboard', to: `${HOME_PATH}#intervention-dashboard` }] : teams.map((t) => ({ text: KICKOFF_TEXT.logFor(t.name), to: `/log?team=${t.id}` })),
  }
}

/**
 * What the next quarter add closes (C6), as of today, mirroring the write routes' rules: due check-ins on time if recorded
 * now (isLate) and late after the add; open entries whose fourth after quarter arrives with it, when their check-ins end
 * and a stop is refused; answers recorded in the app today, undoable only on this date (D38); and entries whose
 * corrections still change what is assessed now (LOCK_DAYS) but no longer after the add. Never a predicted result.
 */
export function nextQuarterForecast(engine: Engine, teamIds: Set<string>, next: ClosesDto['next'], due: CheckInRowDto[]): ClosesDto {
  if (!next) return { next: null, items: [], notes: [] }
  const today = engine.currentDate
  const rows = interventionList(engine, teamIds)
  const items = [
    ...due.filter((c) => c.dueDate <= today && !c.lateIfNow).map((c) => ({ date: c.dueDate, team: c.intervention.teamName, text: CLOSES_TEXT.checkIn(c.intervention.typeLabel, c.intervention.teamName, formatLongDate(c.dueDate)), link: `/check-ins?intervention=${c.intervention.id}` })),
    ...rows.filter((r) => r.checkInsOpen && r.assessment.plan.allAfter[3] === next.id).map((r) => ({ date: next.arrives, team: r.teamName, text: CLOSES_TEXT.ending(r.typeLabel, r.teamName, r.id, next.label), link: `/interventions/${r.id}` })),
  ].sort((x, y) => x.date.localeCompare(y.date) || byName(x.team, y.team))
  // Undo refuses once check-ins ended (a stop or the final verdict), as on the write route.
  const undoable = rows.some((r) => r.checkInsOpen && engine.checkIns(r.id).some((c) => c.recordedDate === today && c.recordedInApp))
  const locking = rows.some((r) => r.status === 'Active' && daysBetween(r.loggedDate, today) <= LOCK_DAYS && daysBetween(r.loggedDate, next.arrives) > LOCK_DAYS)
  return { next, items: items.map(({ date, text, link }) => ({ date, text, link })), notes: [...(undoable ? [CLOSES_TEXT.undo] : []), ...(locking ? [CLOSES_TEXT.lock] : [])] }
}
