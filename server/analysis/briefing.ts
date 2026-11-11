// Rules-only Loopy cards (F7): pure functions over the engine and the scope, so they need no model call, spend nothing,
// add no query-log row and work while Ask is paused. Their own sentences are in shared/briefing.ts. Teams are listed by
// name, never ranked (FR-13).
import { canOpen, HOME_PATH } from '../../shared/access'
import type { BriefingResult, CheckInRowDto, ClosesDto, KickoffDto, MovedDto, PortfolioDto, RulesResult, TeamBriefDto } from '../../shared/api'
import { byAttentionKind, type AttentionKind } from '../../shared/attention'
import { BRIEF_TEXT, byAgendaDue, checkInStarter, CLOSES_TEXT, KICKOFF_TEXT, loggingText, MOVED_TEXT, PORTFOLIO_TEXT } from '../../shared/briefing'
import { quarterById } from '../../shared/calendar'
import { daysBetween, formatLongDate, quarterOf } from '../../shared/dates'
import { LOCK_DAYS, type Role } from '../../shared/domain'
import { nextStepLinks } from '../../shared/links'
import type { InterventionSummary } from '../../shared/types'
import { LIMITED_NOTE, moded, modedResult, type Modes } from '../agent/history'
import { readCheckIn } from '../agent/readRequest'
import { clockDates } from './checkins'
import { cautionFlag, requiredAfter, type Engine } from './engine'
import { dashboard, interventionList, summaryFacts } from './reports'

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

/** One result after the reviewer modes, with the links its next step offers the role (A2), built from those, never the next step's words. */
function rulesResult(engine: Engine, r: InterventionSummary, modes: Modes, role: Role, loggable: Set<string>, teams: number): RulesResult {
  const iv = engine.interventions.get(r.id)!
  const shown = moded(r.assessment, modes)
  const links = nextStepLinks(
    shown,
    { id: r.id, type: iv.type, otherName: iv.otherName, focusItem: iv.focusItem, outcome: iv.outcome, teamFunction: engine.teams.get(r.teamId)!.function, open: r.status === 'Active' && r.checkInsOpen },
    { role, canLog: canOpen(role, 'log') && (iv.type === 'Other' || loggable.has(iv.type)), teams },
  )
  return { interventionId: r.id, typeLabel: r.typeLabel, teamId: r.teamId, teamName: r.teamName, stateLabel: shown.stateLabel, label: shown.label ?? null, tier: shown.tier, confidence: shown.confidence ?? null, nextStep: shown.nextStep, nextStepReason: shown.nextStepReason, links }
}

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
    const { nextStepReason: _, ...shown } = rulesResult(engine, r, modes, role, loggable, teamIds.size)
    // FR-14: a verdict shown comes with its focus item's discussion questions, on the entry's page.
    if (shown.label) shown.links.push({ kind: 'discussion', text: 'Discussion questions', to: `/interventions/${r.id}` })
    out.push({ why, ...shown })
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
export function nextQuarterForecast(engine: Engine, teamIds: Set<string>, next: ClosesDto['next'], due: CheckInRowDto[], role?: Role): ClosesDto {
  if (!next) return { next: null, items: [], notes: [] }
  const today = engine.currentDate
  const rows = interventionList(engine, teamIds)
  const byDate = (x: { date: string; team: string }, y: { date: string; team: string }) => x.date.localeCompare(y.date) || byName(x.team, y.team)
  // Due by today, so every check-in comes before the add's date and the entries it ends.
  const checkIns = due
    .filter((c) => c.dueDate <= today && !c.lateIfNow)
    .map((c) => ({ date: c.dueDate, team: c.intervention.teamName, text: CLOSES_TEXT.checkIn(c.intervention.typeLabel, c.intervention.teamName, formatLongDate(c.dueDate)), link: `/check-ins?intervention=${c.intervention.id}` }))
    .sort(byDate)
  const endings = rows.filter((r) => r.checkInsOpen && r.assessment.plan.allAfter[3] === next.id).map((r) => ({ date: next.arrives, team: r.teamName, text: CLOSES_TEXT.ending(r.typeLabel, r.teamName, r.id, next.label), link: `/interventions/${r.id}` }))
  // An HR business partner's teams can owe dozens, so two or more of a kind become one count with one link (S6b).
  const kind = (list: typeof checkIns, text: string, link: string) => (role === 'hrbp' && list.length > 1 ? [{ date: list[0].date, text, link }] : list)
  const items = [...kind(checkIns, CLOSES_TEXT.checkIns(checkIns.length), '/check-ins'), ...kind(endings, CLOSES_TEXT.endings(endings.length, next.label), '/interventions')]
  // Undo refuses once check-ins ended (a stop or the final verdict), as on the write route.
  const undoable = rows.some((r) => r.checkInsOpen && engine.checkIns(r.id).some((c) => c.recordedDate === today && c.recordedInApp))
  const locking = rows.some((r) => r.status === 'Active' && daysBetween(r.loggedDate, today) <= LOCK_DAYS && daysBetween(r.loggedDate, next.arrives) > LOCK_DAYS)
  return { next, items: items.map(({ date, text, link }) => ({ date, text, link })), notes: [...(undoable ? [CLOSES_TEXT.undo] : []), ...(locking ? [CLOSES_TEXT.lock] : [])] }
}

/**
 * One team's review brief (E1), in the order of Gallup's two review questions: each active entry's completion with its
 * check-ins open to record now, then every entry's result, its next step and FR-14's paragraphs for its assessed focus
 * item. It is a page, so results follow the pause only, as the entry's own page does (applyModes); limiting answers to
 * descriptions is for Loopy's answers. One team, so no totals, shares or comparisons; below the privacy minimum the
 * engine's results carry no figure, and the note says only states and dates show. In Loopy (P6's scene) both modes
 * apply, as they do to its answers.
 */
export function teamBrief(engine: Engine, teamId: string, modes: Modes, role: Role, loggable: Set<string>, teams: number, due: CheckInRowDto[], discussionOf: (item: string) => TeamBriefDto['results'][number]['discussion'], inLoopy = false) {
  const rows = interventionList(engine, new Set([teamId]))
  const team = engine.teams.get(teamId)!
  const suppressed = engine.panel.belowMinimum(teamId)
  const page = inLoopy ? modes : { pauseVerdicts: modes.pauseVerdicts, limitToDescriptions: false }
  const results = rows.map((r) => ({
    ...rulesResult(engine, r, page, role, loggable, teams),
    earliestVerdictDate: r.assessment.earliestVerdictDate ?? null,
    finalVerdictDate: r.assessment.finalVerdictDate ?? null,
    discussion: discussionOf(engine.interventions.get(r.id)!.assessedFocusItem),
  }))
  return {
    team: { id: teamId, name: team.name, suppressed },
    completion: rows.filter((r) => r.status === 'Active').map((r) => ({ interventionId: r.id, typeLabel: r.typeLabel, completion: r.assessment.completion, nextDue: r.nextDue, due: due.filter((c) => c.intervention.id === r.id), link: `/check-ins?intervention=${r.id}` })),
    results,
    notes: [...(suppressed ? [BRIEF_TEXT.privacy(team.name)] : []), ...(inLoopy && modes.limitToDescriptions ? [LIMITED_NOTE] : [])],
    link: `/interventions?team=${teamId}&view=review`,
  }
}

/** Section 7's next steps in its table's order (PRD Section 7), the decision view's group order: never by size or result. */
export const NEXT_STEP_ORDER = [
  'Discontinue, as the team chose',
  'No verdict possible; discuss in team reviews',
  'Adjust: complete or re-plan before assessing',
  'Record the missing check-in',
  'Continue until a verdict is possible',
  'Adjust how it is done, and discuss with the team',
  'Expand to similar teams, or continue',
  'Continue and re-check at the next team review',
  'Adjust how it is done, or discontinue',
  'Adjust or discontinue, and discuss with the team',
]

/**
 * The HR business partner's decision view (G1): each type as leadership summaries put it for their units, then every
 * in-scope result under its next step, groups in Section 7's order and teams by name inside each, each with its reason
 * and links. While a reviewer mode is on nothing is grouped, as summaries wait and answers stay descriptive (FR-24).
 */
export function portfolio(engine: Engine, teamIds: Set<string>, unitIds: Set<string>, quarterId: string, modes: Modes, loggable: Set<string>, menuTypes: readonly string[]): PortfolioDto {
  if (modes.pauseVerdicts || modes.limitToDescriptions) return { paused: true, note: modes.pauseVerdicts ? PORTFOLIO_TEXT.paused : PORTFOLIO_TEXT.limited, types: [], groups: [] }
  const types = summaryFacts(engine, unitIds, quarterId, menuTypes).byType.flatMap((t) => (t.recommendation ? [{ type: t.type, recommendation: t.recommendation, reason: PORTFOLIO_TEXT.reasons[t.recommendation] }] : []))
  const groups = new Map<string, RulesResult[]>()
  for (const r of interventionList(engine, teamIds)) {
    const shown = rulesResult(engine, r, modes, 'hrbp', loggable, teamIds.size)
    groups.set(shown.nextStep, [...(groups.get(shown.nextStep) ?? []), shown])
  }
  return { paused: false, note: null, types, groups: [...groups].sort(([a], [b]) => NEXT_STEP_ORDER.indexOf(a) - NEXT_STEP_ORDER.indexOf(b)).map(([nextStep, results]) => ({ nextStep, results })) }
}

/** A result kept as history (E4), as resultSnapshot stores it. */
type Snapshot = { interventionId: string; state: string; stateLabel: string; label: string | null; tier: number; confidence: string | null; reasons: unknown; isFinal: boolean }

/**
 * What moved when the newest quarter arrived (E4): each in-scope entry's result just before the add against its result
 * now, both after the reviewer modes, in team-name order. Tier, confidence and caution flags are compared only between
 * two verdicts. A team below the privacy minimum is left out: an earlier verdict beside its result now would show a result
 * every view excludes. Entries logged since the add have nothing to compare.
 */
export function whatMoved(engine: Engine, teamIds: Set<string>, snapshots: Snapshot[], modes: Modes): MovedDto[] {
  const before = new Map(snapshots.map((x) => [x.interventionId, x]))
  const out: MovedDto[] = []
  for (const r of interventionList(engine, teamIds)) {
    const was = before.get(r.id)
    if (!was || engine.panel.belowMinimum(r.teamId)) continue
    const then = modedResult({ ...was, flags: (was.reasons as string[]).map(cautionFlag) }, modes)
    const now = moded(r.assessment, modes)
    const flags = now.confidenceReasons.map(cautionFlag)
    const both = !!then.label && !!now.label
    const changes = [
      ...(then.stateLabel !== now.stateLabel ? [MOVED_TEXT.state(then.stateLabel, now.stateLabel)] : []),
      ...(both && then.tier !== now.tier ? [MOVED_TEXT.tier(then.tier, now.tier)] : []),
      ...(both && then.confidence !== now.confidence ? [MOVED_TEXT.confidence(then.confidence!, now.confidence!)] : []),
      ...(!was.isFinal && r.assessment.isFinal ? [MOVED_TEXT.final] : []),
      ...(both ? then.flags.filter((f) => !flags.includes(f)).map(MOVED_TEXT.flagGone) : []),
      ...(both ? flags.filter((f) => !then.flags.includes(f)).map(MOVED_TEXT.flagNew) : []),
    ]
    if (changes.length) out.push({ interventionId: r.id, typeLabel: r.typeLabel, teamId: r.teamId, teamName: r.teamName, changes })
  }
  return out
}
