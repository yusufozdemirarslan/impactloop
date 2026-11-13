// Reports built from the engine: intervention rows, the dashboard (FR-13), team results (FR-15),
// the playbook (FR-11) and leadership-summary facts (FR-12). Minimums are applied here:
// playbook cells and summary figures need 4 teams, and no total reveals a hidden figure.
import { attentionReasons, type AttentionKind } from '../../shared/attention'
import { quarterById } from '../../shared/calendar'
import { formatShortDate } from '../../shared/dates'
import { FUNCTIONS, ITEM_META, MENU_TYPES, OUTCOMES, PLAYBOOK_MIN, Q12_ITEMS, VERDICT_LABELS, measureMeta, measureName, type FunctionName, type MeasureId, type VerdictLabel } from '../../shared/domain'
import type { InterventionSummary, TeamSummary, TrendPoint } from '../../shared/types'
import { isLate } from './checkins'
import { Engine, typeLabel } from './engine'
import { mean } from './stats'
import type { RawCheckIn, RawIntervention } from './types'

const lateOf = (c: RawCheckIn) => isLate(c.dueDate, c.recordedDate!, c.recordedInApp)

export function teamSummary(engine: Engine, teamId: string): TeamSummary {
  const t = engine.teams.get(teamId)!
  const members = engine.panel.averageMembers(teamId)
  const suppressed = engine.panel.belowMinimum(teamId)
  // Below the privacy minimum no number is shown, headcount included.
  return { id: t.id, name: t.name, unitId: t.unitId, unitName: t.unitName, departmentName: t.departmentName, function: t.function, members: suppressed ? null : Math.round(members || t.nominalHeadcount), suppressed }
}

export function checkInStats(engine: Engine, ivId: string) {
  const cs = engine.checkIns(ivId)
  const recorded = cs.filter((c) => c.recordedDate)
  const overdue = cs.filter((c) => !c.recordedDate && c.dueDate < engine.currentDate)
  const upcoming = cs.find((c) => !c.recordedDate && c.dueDate >= engine.currentDate)
  return { recorded, overdue, upcoming, late: recorded.filter(lateOf) }
}

export function interventionSummary(engine: Engine, iv: RawIntervention): InterventionSummary {
  const a = engine.assess(iv.id)
  const team = teamSummary(engine, iv.teamId)
  const stopped = !!iv.stoppedDate && iv.stoppedDate <= engine.currentDate
  const status = stopped ? 'Stopped' : a.isFinal ? 'Final verdict' : 'Active'
  // Check-ins end at a stop or when the final verdict's quarter arrives (FR-03).
  const checkInsOpen = !stopped && engine.endDate(iv) > engine.currentDate
  const ci = checkInStats(engine, iv.id)
  return {
    id: iv.id,
    teamId: iv.teamId,
    teamName: team.name,
    unitName: team.unitName,
    type: iv.type,
    typeLabel: typeLabel(iv),
    otherName: iv.otherName,
    categorized: iv.type !== 'Other' || !!iv.playbookCategory,
    playbookCategory: iv.type === 'Other' ? (iv.playbookCategory ?? null) : null,
    focusItem: iv.focusItem,
    outcome: iv.outcome as InterventionSummary['outcome'],
    startDate: iv.startDate,
    loggedDate: iv.loggedDate,
    owner: iv.owner,
    checkInWeeks: iv.checkInWeeks,
    status,
    loggedDuringUse: iv.loggedDuringUse,
    batchId: iv.batchId ?? null,
    checkInsOpen,
    overdue: checkInsOpen ? ci.overdue.length : 0,
    nextDue: checkInsOpen ? (ci.upcoming?.dueDate ?? null) : null,
    assessment: a,
  }
}

/** Interventions in scope, listed by team then start date (no ranking). */
export function interventionList(engine: Engine, teamIds: Set<string>) {
  return [...engine.interventions.values()]
    .filter((iv) => teamIds.has(iv.teamId))
    .map((iv) => interventionSummary(engine, iv))
    .sort((x, y) => x.teamName.localeCompare(y.teamName, 'en', { numeric: true }) || x.startDate.localeCompare(y.startDate))
}

const latestAnnual = (engine: Engine) => [...engine.panel.quarterIds].reverse().find((q) => quarterById(q)!.season === 4)!

/** Home's "Needs attention" item for one reason an intervention needs attention (shared/attention.ts): its words and link. */
function attentionItem(kind: AttentionKind, r: InterventionSummary, canCategorize: boolean) {
  switch (kind) {
    // The link opens Check-ins at this intervention's rows, marked, instead of the whole list. Only an intervention whose
    // completion is unknown waits on its check-ins for it (B01): one carried out, or not yet assessed, does not.
    case 'overdue':
      return {
        title: `${r.overdue} overdue check-in${r.overdue === 1 ? '' : 's'}`,
        text: `${r.typeLabel} on ${r.teamName}, started ${formatShortDate(r.startDate)}.${r.assessment.completion === 'Completion unknown' ? ' Completion stays unknown until it is recorded.' : ''}`,
        link: `/check-ins?intervention=${r.id}`,
      }
    case 'not-carried-out':
      return { title: 'Not carried out', text: `${r.typeLabel} on ${r.teamName} was mostly not done. Complete or re-plan it before assessing.`, link: `/interventions/${r.id}` }
    // Listed only while check-ins are open, since a missing check-in can be recorded only then (FR-03).
    case 'completion-unknown':
      return { title: 'Completion unknown', text: `${r.typeLabel} on ${r.teamName}. Record the missing check-in.`, link: `/interventions/${r.id}` }
    case 'uncategorized':
      return { title: 'Uncategorized “Other” entry', text: `${r.typeLabel} on ${r.teamName} can join the playbook once an HR business partner categorizes it.`, link: canCategorize ? `/menu?entry=${r.id}` : `/interventions/${r.id}` }
  }
}

// ---------------------------------------------------------------- dashboard (FR-13)
export function dashboard(engine: Engine, teamIds: Set<string>, canCategorize = true) {
  const rows = interventionList(engine, teamIds)
  const annual = latestAnnual(engine)
  const annualClose = quarterById(annual)!.surveyCloses
  const teams = [...teamIds].map((id) => teamSummary(engine, id)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
  const recordedAll = rows.flatMap((r) => checkInStats(engine, r.id).recorded)
  const lateAll = recordedAll.filter(lateOf)
  const teamRows = teams.map((team) => {
    const ivs = rows.filter((r) => r.teamId === team.id)
    const recorded = ivs.flatMap((r) => checkInStats(engine, r.id).recorded)
    const late = recorded.filter(lateOf)
    // The team's latest verdict (FR-13, B06): the most recently started intervention with a verdict, with that
    // intervention's completion. While none has a verdict, the most recently started one and its state.
    const newestFirst = [...ivs].sort((x, y) => y.startDate.localeCompare(x.startDate))
    const latest = newestFirst.find((r) => r.assessment.state === 'verdict') ?? newestFirst[0]
    return {
      team,
      interventions: ivs.map((r) => ({ id: r.id, typeLabel: r.typeLabel })),
      latest: latest ? { id: latest.id, typeLabel: latest.typeLabel, status: latest.status, completion: latest.assessment.completion, state: latest.assessment.state, stateLabel: latest.assessment.stateLabel, label: latest.assessment.label ?? null, tier: latest.assessment.tier } : null,
      loggedSinceAnnual: ivs.some((r) => r.loggedDate > annualClose),
      onTimeShare: recorded.length ? (recorded.length - late.length) / recorded.length : null,
      overdue: ivs.reduce((n, r) => n + r.overdue, 0),
    }
  })
  // One item for each reason an intervention needs attention, by the rule the Interventions tab uses too (UX-13).
  const notices = rows.flatMap((r) => attentionReasons(r).map((kind) => ({ kind, ...attentionItem(kind, r, canCategorize), interventionId: r.id })))
  // Home's Recent interventions: verdicts first, then the newest starts; four rows, a quick look (D193), not the privacy minimum.
  const recent = rows
    .filter((r) => r.status !== 'Stopped' && ['verdict', 'descriptive', 'not-reportable'].includes(r.assessment.state))
    .sort((x, y) => Number(y.assessment.state === 'verdict') - Number(x.assessment.state === 'verdict') || y.startDate.localeCompare(x.startDate))
    .slice(0, 4)
  return {
    latestQuarter: quarterById(engine.panel.quarterIds[engine.panel.quarterIds.length - 1])!.label,
    latestAnnualSurvey: quarterById(annual)!.label,
    kpis: {
      teams: teams.length,
      interventions: rows.length,
      active: rows.filter((r) => r.status === 'Active').length,
      verdicts: rows.filter((r) => r.assessment.state === 'verdict').length,
      improvements: rows.filter((r) => r.assessment.label === 'Meaningful improvement').length,
      onTimeShare: recordedAll.length ? (recordedAll.length - lateAll.length) / recordedAll.length : null,
      overdue: rows.reduce((n, r) => n + r.overdue, 0),
      loggedSinceAnnual: teamRows.filter((r) => r.loggedSinceAnnual).length,
    },
    rows: teamRows,
    notices,
    recent,
  }
}

/** The units of these ids that have teams, by name. */
const unitsOf = (engine: Engine, unitIds: Set<string>) =>
  [...new Map([...engine.teams.values()].filter((t) => unitIds.has(t.unitId)).map((t) => [t.unitId, t.unitName])).entries()].sort((a, b) => a[1].localeCompare(b[1]))

/**
 * One unit's follow-through as of a quarter's end (FR-12, FR-13): interventions started by then, leaving out those
 * logged during use (PRD Section 8), the check-ins recorded by then, and completion. Leader Home and the leadership
 * summary both read it, so the same unit and quarter show the same shares (B02). Each figure needs 4 teams behind it.
 */
export function unitFollowThrough(engine: Engine, unitId: string, quarterId: string) {
  const q = quarterById(quarterId)!
  const teamIds = new Set([...engine.teams.values()].filter((t) => t.unitId === unitId).map((t) => t.id))
  const rows = [...engine.interventions.values()].filter((iv) => teamIds.has(iv.teamId) && !iv.loggedDuringUse && iv.startDate <= q.lastDay).map((iv) => interventionSummary(engine, iv))
  const teams = new Set(rows.map((r) => r.teamId)).size
  const recorded = rows.flatMap((r) => checkInStats(engine, r.id).recorded.filter((c) => c.recordedDate! <= q.lastDay).map((c) => ({ c, teamId: r.teamId })))
  const late = recorded.filter((x) => lateOf(x.c)).length
  const assessed = rows.filter((r) => r.assessment.completion !== 'Not yet assessed' && r.status !== 'Stopped')
  const ok = teams >= PLAYBOOK_MIN
  // Each share is a figure: at least 4 teams must stand behind it.
  const enough = (ids: string[]) => new Set(ids).size >= PLAYBOOK_MIN
  return {
    unitTeams: teamIds.size,
    rows,
    teams: ok ? teams : null,
    onTimeShare: ok && enough(recorded.map((x) => x.teamId)) ? (recorded.length - late) / recorded.length : null,
    carriedOutShare: ok && enough(assessed.map((r) => r.teamId)) ? assessed.filter((r) => r.assessment.completion === 'Carried out').length / assessed.length : null,
  }
}

/**
 * Leader view: unit-level follow-through as of the latest loaded quarter, every figure covering at least 4 teams. It
 * gives no verdict count per unit: units split the teams, so a summary's headline count less the shown units' counts
 * would give a hidden unit's count (api-1).
 */
export function leaderDashboard(engine: Engine, unitIds: Set<string>) {
  const quarterId = engine.panel.quarterIds[engine.panel.quarterIds.length - 1]
  return {
    latestQuarter: quarterById(quarterId)!.label,
    units: unitsOf(engine, unitIds).map(([unitId, unitName]) => {
      const f = unitFollowThrough(engine, unitId, quarterId)
      return {
        unitId,
        unitName,
        teams: f.unitTeams,
        teamsWithInterventions: f.teams,
        onTimeShare: f.onTimeShare,
        carriedOutShare: f.carriedOutShare,
      }
    }),
  }
}

// ---------------------------------------------------------------- team results (FR-15)
export function quarterTrend(engine: Engine, teamId: string, m: MeasureId): TrendPoint[] {
  return engine.panel.quarterIds.map((q) => ({ period: q, label: quarterById(q)!.short, value: engine.panel.measure(teamId, q, m)?.value ?? null }))
}

export function weekTrend(engine: Engine, teamId: string, m: 'absenteeism' | 'productivity' | 'csat' | 'workCompleted' | 'members'): TrendPoint[] {
  return engine.panel.weeks(teamId).map((w) => ({ period: w.weekStart, label: w.weekStart.slice(5), value: m === 'members' ? w.members : (w[m] as number | null) }))
}

/** Company average over reportable teams (at least 4), so no hidden team can be derived. */
export function companyAverage(engine: Engine, m: MeasureId, q: string) {
  const vals = engine.raw.teams.map((t) => engine.panel.measure(t.id, q, m)?.value).filter((v): v is number => v !== undefined)
  return vals.length >= PLAYBOOK_MIN ? mean(vals) : null
}

export function teamResults(engine: Engine, teamId: string) {
  const team = teamSummary(engine, teamId)
  const qs = engine.panel.quarterIds
  const last = qs[qs.length - 1]
  const prev = qs[qs.length - 2]
  const annual = latestAnnual(engine)
  const v = (m: MeasureId, q: string) => (team.suppressed ? null : (engine.panel.measure(teamId, q, m)?.value ?? null))
  const items = Q12_ITEMS.map((id) => {
    const latest = v(id, last)
    const before = v(id, prev)
    return { id, name: ITEM_META[id].name, level: ITEM_META[id].level, foundation: ITEM_META[id].foundation, latest, change: latest !== null && before !== null ? latest - before : null, company: companyAverage(engine, id, last) }
  })
  const trends = Object.fromEntries(
    (['Q00', 'engagement', 'turnover', 'absenteeism', 'productivity', 'csat', 'response'] as MeasureId[]).map((m) => [m, team.suppressed ? [] : quarterTrend(engine, teamId, m).filter((p) => m !== 'Q00' || quarterById(p.period)!.season === 4)]),
  )
  return {
    team,
    latestQuarter: quarterById(last)!.label,
    previousQuarter: quarterById(prev)!.label,
    items,
    q00: { value: v('Q00', annual), company: companyAverage(engine, 'Q00', annual), quarter: quarterById(annual)!.label },
    engagement: { value: v('engagement', last), company: companyAverage(engine, 'engagement', last) },
    responseRate: v('response', last),
    outcomes: OUTCOMES.map((o) => ({ id: o.id, name: o.name, unit: o.unit, decimals: o.decimals, latest: v(o.id, last), company: companyAverage(engine, o.id, last) })),
    trends,
    weekly: team.suppressed ? null : { absenteeism: weekTrend(engine, teamId, 'absenteeism'), productivity: weekTrend(engine, teamId, 'productivity'), csat: weekTrend(engine, teamId, 'csat'), workCompleted: weekTrend(engine, teamId, 'workCompleted') },
    interventions: interventionList(engine, new Set([teamId])),
  }
}

// ---------------------------------------------------------------- playbook (FR-11)
export interface PlaybookCell {
  type: string
  function: FunctionName
  teams: number
  suppressed: boolean
  withdrawn: boolean
  counts: Record<VerdictLabel, number>
  tier3: number
  tier2: number
  overlaps: number
}

interface PlaybookRecord {
  type: string
  function: FunctionName
  outcome: string
  label: VerdictLabel
  tier: number
  overlap: boolean
  teamId: string
}

function playbookRecords(engine: Engine): PlaybookRecord[] {
  return [...engine.interventions.values()]
    .filter((iv) => !iv.loggedDuringUse && iv.playbookCategory)
    .map((iv) => ({ iv, a: engine.assess(iv.id) }))
    .filter(({ a }) => a.state === 'verdict')
    .map(({ iv, a }) => ({ type: iv.playbookCategory!, function: engine.teams.get(iv.teamId)!.function, outcome: iv.assessedOutcome, label: a.label!, tier: a.tier, overlap: a.overlapIds.length > 0, teamId: iv.teamId }))
}

/** Outcome views of a cell that can be shown. Each covers at least 4 teams, and whatever stays hidden
 * covers at least 4 teams too, so no hidden view can be derived by subtracting shown ones from the cell. */
function shownOutcomes(inCell: PlaybookRecord[]) {
  const teamsBy = new Map<string, Set<string>>()
  for (const r of inCell) {
    if (!teamsBy.has(r.outcome)) teamsBy.set(r.outcome, new Set())
    teamsBy.get(r.outcome)!.add(r.teamId)
  }
  const shown = new Set([...teamsBy].filter(([, t]) => t.size >= PLAYBOOK_MIN).map(([o]) => o))
  const hiddenTeams = () => new Set(inCell.filter((r) => !shown.has(r.outcome)).map((r) => r.teamId)).size
  while (shown.size && hiddenTeams() > 0 && hiddenTeams() < PLAYBOOK_MIN) {
    const smallest = [...shown].sort((a, b) => teamsBy.get(a)!.size - teamsBy.get(b)!.size || a.localeCompare(b))[0]
    shown.delete(smallest)
  }
  return shown
}

/** Menu types in menu order, then any other categories found in the records. */
const rowTypes = (types: readonly string[], found: string[]) => [...types, ...[...new Set(found)].filter((t) => !types.includes(t)).sort()]

/**
 * The playbook's row types (FR-11): menu types in menu order, retired ones included, then any other category found in
 * the records. A reviewer's withdrawal must name one of them (api-9).
 */
export const playbookTypes = (engine: Engine, types: readonly string[] = MENU_TYPES) => rowTypes(types, playbookRecords(engine).map((r) => r.type))

export function playbook(engine: Engine, outcome: string | undefined, withdrawn: { type: string; function: string }[], types: readonly string[] = MENU_TYPES) {
  const all = playbookRecords(engine)
  const filtered = !!outcome && outcome !== 'all'
  const cells: PlaybookCell[] = []
  for (const type of rowTypes(types, all.map((r) => r.type))) {
    for (const fn of FUNCTIONS) {
      const inCell = all.filter((r) => r.type === type && r.function === fn)
      const recs = filtered ? inCell.filter((r) => r.outcome === outcome) : inCell
      const teams = new Set(recs.map((r) => r.teamId)).size
      const isWithdrawn = withdrawn.some((w) => w.type === type && w.function === fn)
      const suppressed = isWithdrawn || teams < PLAYBOOK_MIN || (filtered && !shownOutcomes(inCell).has(outcome!))
      const zero = Object.fromEntries(VERDICT_LABELS.map((l) => [l, 0])) as Record<VerdictLabel, number>
      cells.push({
        type,
        function: fn,
        teams: suppressed ? 0 : teams,
        suppressed,
        withdrawn: isWithdrawn,
        counts: suppressed ? zero : (Object.fromEntries(VERDICT_LABELS.map((l) => [l, recs.filter((r) => r.label === l).length])) as Record<VerdictLabel, number>),
        tier3: suppressed ? 0 : recs.filter((r) => r.tier === 3).length,
        tier2: suppressed ? 0 : recs.filter((r) => r.tier === 2).length,
        overlaps: suppressed ? 0 : recs.filter((r) => r.overlap).length,
      })
    }
  }
  return cells
}

// ---------------------------------------------------------------- leadership summary facts (FR-12)
export type Recommendation = 'Consider expanding' | 'Review or retire' | 'Keep testing'

/** The teams a summary's started total counts beyond its shown follow-through rows: the hidden units' teams (api-10). */
const unitRest = (startedTeams: number, followThrough: { teams: number | null }[]) => startedTeams - followThrough.reduce((n, u) => n + (u.teams ?? 0), 0)

export function summaryFacts(engine: Engine, unitIds: Set<string>, quarterId: string, types: readonly string[] = MENU_TYPES) {
  const q = quarterById(quarterId)!
  const teamIds = new Set([...engine.teams.values()].filter((t) => unitIds.has(t.unitId)).map((t) => t.id))
  const rows = [...engine.interventions.values()].filter((iv) => teamIds.has(iv.teamId) && !iv.loggedDuringUse && iv.startDate <= q.lastDay).map((iv) => interventionSummary(engine, iv))
  const teamsWith = (pred: (r: InterventionSummary) => boolean) => new Set(rows.filter(pred).map((r) => r.teamId)).size
  const fig = (n: number) => (n >= PLAYBOOK_MIN ? n : null)

  const verdictCounts = VERDICT_LABELS.map((label) => ({ label, teams: fig(teamsWith((r) => r.assessment.label === label)) }))
  const completionStates = ['Carried out', 'Partly carried out', 'Not carried out', 'Completion unknown', 'Not yet assessed'] as const
  const completion = completionStates.map((c) => ({ label: c, teams: fig(teamsWith((r) => r.status !== 'Stopped' && r.assessment.completion === c)) }))

  const typeOf = (r: InterventionSummary) => (r.type === 'Other' ? engine.interventions.get(r.id)!.playbookCategory : r.type)
  // Only types with an intervention started by the quarter's end (B13): a menu option nobody has tried yet would
  // otherwise show as "Fewer than 4" teams, as if some had.
  const typeRows = rowTypes(types, rows.map(typeOf).filter((t): t is string => !!t))
    .map((type) => {
      const rs = rows.filter((r) => typeOf(r) === type)
      const verdicts = rs.filter((r) => r.assessment.state === 'verdict')
      return { type, rs, verdicts, teams: new Set(verdicts.map((r) => r.teamId)) }
    })
    .filter((t) => t.rs.length > 0)
  const rowOf = (type: string) => typeRows.find((t) => t.type === type)!
  const labelTeams = (type: string, label: VerdictLabel) => new Set(rowOf(type).verdicts.filter((r) => r.assessment.label === label).map((r) => r.teamId)).size
  const smallGroup = (n: number) => n > 0 && n < PLAYBOOK_MIN
  // Each of a type's verdict counts is a figure, on its row and in the chart (FR-12, B04), so it needs at least 4 teams:
  // a type shows its counts only when every one covers no team or at least 4. A count from 1 to 3 teams hides the
  // type's other counts and its total with it, so no subtraction reveals it.
  const shownTypes = new Set(typeRows.filter((t) => t.teams.size >= PLAYBOOK_MIN && VERDICT_LABELS.every((l) => !smallGroup(labelTeams(t.type, l)))).map((t) => t.type))
  // What stays hidden must cover no team or at least 4 as well: the hidden types together, and, for each verdict label
  // whose headline count shows, its teams that no shown type covers (uncategorized "Other" entries included), so
  // subtracting shown counts from a headline count never reveals a smaller group.
  const hiddenTypeTeams = () => new Set(typeRows.filter((t) => !shownTypes.has(t.type)).flatMap((t) => [...t.teams])).size
  const hiddenLabelTeams = (label: VerdictLabel) => {
    const covered = new Set(rows.filter((r) => r.assessment.label === label && shownTypes.has(typeOf(r) ?? '')).map((r) => r.teamId))
    return new Set(rows.filter((r) => r.assessment.label === label && !covered.has(r.teamId)).map((r) => r.teamId)).size
  }
  const sizeOf = (type: string) => rowOf(type).teams.size
  for (;;) {
    const label = VERDICT_LABELS.find((l) => verdictCounts.find((v) => v.label === l)!.teams !== null && smallGroup(hiddenLabelTeams(l)))
    if (!label && !smallGroup(hiddenTypeTeams())) break
    const candidates = [...shownTypes].filter((type) => !label || labelTeams(type, label) > 0)
    if (!candidates.length) break
    shownTypes.delete(candidates.sort((a, b) => sizeOf(a) - sizeOf(b) || a.localeCompare(b))[0])
  }
  const byType = typeRows.map(({ type, rs, verdicts, teams }) => {
    const verdictTeams = teams.size
    const qualifies = verdictTeams >= PLAYBOOK_MIN
    const shown = shownTypes.has(type)
    const expand = verdicts.filter((r) => r.assessment.expansionQualifies).length
    const nmc = verdicts.filter((r) => r.assessment.label === 'No meaningful change').length
    const hmDecline = verdicts.some((r) => r.assessment.label === 'Decline' && r.assessment.confidence !== 'Low')
    const hm = verdicts.filter((r) => r.assessment.confidence !== 'Low')
    let recommendation: Recommendation | null = null
    if (qualifies) {
      if (expand > nmc && !hmDecline) recommendation = 'Consider expanding'
      else if (hm.length > 0 && hm.every((r) => r.assessment.label === 'No meaningful change' || r.assessment.label === 'Decline')) recommendation = 'Review or retire'
      else recommendation = 'Keep testing'
    }
    const tier3 = verdicts.filter((r) => r.assessment.tier === 3)
    const byMeasure = new Map<string, { teams: Set<string>; values: number[] }>()
    for (const r of tier3) {
      const l = r.assessment.lines.find((x) => x.role === 'Intended outcome')
      if (!l) continue
      if (!byMeasure.has(l.measure)) byMeasure.set(l.measure, { teams: new Set(), values: [] })
      byMeasure.get(l.measure)!.teams.add(r.teamId)
      byMeasure.get(l.measure)!.values.push(l.estimate)
    }
    const main = [...byMeasure.entries()].sort((a, b) => b[1].teams.size - a[1].teams.size)[0]
    return {
      type,
      started: fig(new Set(rs.map((r) => r.teamId)).size),
      completedTeams: fig(new Set(rs.filter((r) => r.assessment.completion === 'Carried out').map((r) => r.teamId)).size),
      // The total goes with the counts: beside hidden counts it would let subtraction reveal them. Whether the type has
      // verdicts from at least 4 teams shows in its recommendation, which only such types get.
      verdictTeams: shown ? verdictTeams : null,
      counts: shown ? (Object.fromEntries(VERDICT_LABELS.map((l) => [l, verdicts.filter((r) => r.assessment.label === l).length])) as Record<VerdictLabel, number>) : null,
      // Tiers and confidence levels are no counts, so they show for every type with verdicts from at least 4 teams.
      tiers: qualifies ? [...new Set(verdicts.map((r) => r.assessment.tier))].sort() : [],
      confidences: qualifies ? [...new Set(verdicts.map((r) => r.assessment.confidence!))] : [],
      recommendation,
      outcomeChange:
        main && main[1].teams.size >= PLAYBOOK_MIN
          ? { measure: main[0], name: measureName(main[0]), value: mean(main[1].values), unit: measureMeta(main[0]).unit, teams: main[1].teams.size }
          : null,
    }
  })

  const units = unitsOf(engine, unitIds)
  const followThrough = units.map(([unitId, unitName]) => {
    const { teams, onTimeShare, carriedOutShare } = unitFollowThrough(engine, unitId, quarterId)
    return { unit: unitName, teams, onTimeShare, carriedOutShare }
  })
  // Units split the teams, so the teams that started anything, less the shown units' teams, are the hidden units' teams:
  // the started totals show only when that rest is none or at least 4 teams (PRD Section 9, api-10).
  const startedAll = teamsWith(() => true)
  const startedShown = startedAll >= PLAYBOOK_MIN && !smallGroup(unitRest(startedAll, followThrough))

  const turnoverByQuarter = engine.panel.quarterIds
    .filter((qid) => qid <= quarterId)
    .map((qid) => {
      const vals = [...teamIds].map((t) => engine.panel.measure(t, qid, 'turnover')?.value).filter((x): x is number => x !== undefined)
      return { quarter: qid, label: quarterById(qid)!.short, value: vals.length >= PLAYBOOK_MIN ? mean(vals) : null }
    })

  return {
    quarterId,
    quarterLabel: q.label,
    units: units.map(([, n]) => n),
    teamsCovered: teamIds.size,
    started: startedShown ? rows.length : null,
    startedTeams: startedShown ? startedAll : null,
    verdictCounts,
    completion,
    byType,
    followThrough,
    turnoverByQuarter,
    caveats: [
      'All figures come from synthetic data for a fictional organization.',
      'Results show what coincided with interventions; they are not proof that an intervention made the difference.',
      'Teams that chose an intervention may differ from teams that did not, and planning alone can bring a lift.',
      'Each figure covers at least 4 teams; smaller groups are not shown.',
    ],
  }
}

export type SummaryFacts = ReturnType<typeof summaryFacts>

/** The mark on summary facts stored since D127: each type's verdict counts follow B04's rule above (D87). */
const COUNTS_RULE = 2

/**
 * Summary facts as a summary stores them, marked as counted under B04's rule, so facts stored before it can be told
 * apart when they are read back. Only storage carries the mark: Ask's tool reads summaryFacts as they are.
 */
export const storeSummaryFacts = (f: SummaryFacts) => JSON.stringify({ ...f, countsRule: COUNTS_RULE })

/**
 * A stored summary's facts as they may leave the server, on screen and in the download, approved summaries included:
 * below the privacy minimum no number goes out, whatever is stored (D26). Facts stored since B04 pass as they are.
 * Facts stored before it show every type's verdict counts and its total once its verdicts come from 4 teams, and lack
 * what B04's rule reads, the teams behind each verdict label. Their counts are of interventions, which are teams only
 * where they add up to the type's teams with a verdict. So they keep a type's counts only where that proves each count
 * none or at least 4 teams, and for each verdict label whose headline count shows, the teams no shown type covers
 * provably none or at least 4 (no subtraction reveals fewer); otherwise no type keeps its counts or its total (D127).
 * Facts of either kind stored before api-10 may show the started totals beside a hidden unit's row with 1 to 3 teams
 * left over; read back, they lose both totals, as summaryFacts now leaves them out.
 */
export function readSummaryFacts(stored: string): SummaryFacts {
  const { countsRule, ...facts } = JSON.parse(stored) as SummaryFacts & { countsRule?: number }
  return withoutSmallRest(countsRule === COUNTS_RULE ? facts : underB04(facts))
}

/** The started totals go when, less the shown follow-through rows, they leave 1 to 3 teams: a hidden unit's (api-10). */
function withoutSmallRest(f: SummaryFacts): SummaryFacts {
  if (f.startedTeams === null) return f
  const rest = unitRest(f.startedTeams, f.followThrough)
  return rest > 0 && rest < PLAYBOOK_MIN ? { ...f, started: null, startedTeams: null } : f
}

/** Facts stored before B04, with each type's counts and total kept only as far as B04's rule allows (D127). */
function underB04(facts: SummaryFacts): SummaryFacts {
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
  const shown = facts.byType.flatMap((t) => (t.counts ? [{ counts: t.counts, teams: t.verdictTeams }] : []))
  const teamCounts = shown.every((t) => t.teams !== null && sum(VERDICT_LABELS.map((l) => t.counts[l])) === t.teams && VERDICT_LABELS.every((l) => t.counts[l] === 0 || t.counts[l] >= PLAYBOOK_MIN))
  const noSmallRest = facts.verdictCounts.every(({ label, teams }) => {
    if (teams === null) return true
    const each = shown.map((t) => t.counts[label])
    // The teams with this verdict that no shown type covers: at least the headline less every shown count, and none when
    // one shown type covers the headline's teams alone.
    return teams - sum(each) >= PLAYBOOK_MIN || Math.max(0, ...each) === teams
  })
  const keep = teamCounts && noSmallRest
  return { ...facts, byType: facts.byType.map((t) => (keep && t.counts ? t : { ...t, counts: null, verdictTeams: null })) }
}

