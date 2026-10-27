// Data access for the UI. Every screen reads mock data only through these functions,
// so a real backend can replace them later. Role scope and the privacy minimum are
// applied here, before anything reaches a component.
import type {
  Assessment,
  ChartPoint,
  FunctionName,
  Intervention,
  InterventionType,
  ItemId,
  MeasureId,
  OutcomeId,
  PlaybookRecord,
  Role,
  Team,
  VerdictLabel,
} from '../types'
import { FUTURE_QUARTERS, ITEMS, ITEM_WORDING, MENU, ORG, OUTCOMES, QUARTERS, TEAMS, UNITS, USERS } from '../data/org'
import { INTERVENTIONS, checkInQuarter, isLate, isOverdue } from '../data/interventions'
import { COMPARISON, TEAM_DATA, quarterIndex } from '../data/series'
import { OTHER_UNIT_VERDICTS } from '../data/playbook'
import { REVIEW_QUEUE, RISKS } from '../data/review'
import { GALLUP_NOTICE, LIBRARY, REVIEW_QUESTIONS } from '../data/library'
import { ASK_SCRIPT } from '../data/ask'
export type { AskScriptItem } from '../data/ask'
import { assess, measureMeta, measureName, typeLabel } from './rules'
import { earliestVerdictDate as earliestFor, finalVerdictDate, planQuarters, quarterById } from './periods'

export { measureName, measureMeta, typeLabel }

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
const byName = (a: Team, b: Team) => a.name.localeCompare(b.name)

// ---------- Organization, users, reference ----------
export const getOrg = () => ORG
export const getUsers = () => USERS
export const getUser = (role: Role) => USERS.find((u) => u.role === role)!
export const getUnits = () => UNITS
export const getUnit = (id: string) => UNITS.find((u) => u.id === id)!
export const getItems = () => ITEMS
export const getItemWording = (id: ItemId) => ITEM_WORDING[id]
export const getOutcomes = () => OUTCOMES
export const getMenu = () => MENU
export const getQuarters = () => QUARTERS
export const getLatestQuarter = () => QUARTERS[QUARTERS.length - 1]
export const getNextQuarter = () => FUTURE_QUARTERS[0]
export const getLibrary = () => LIBRARY
export const getReviewQuestions = () => REVIEW_QUESTIONS
export const getGallupNotice = () => GALLUP_NOTICE
export const getReviewQueue = () => REVIEW_QUEUE
export const getRisks = () => RISKS
export const previewEarliestVerdict = (startDate: string, focus: ItemId) => earliestFor(startDate, focus)
export const previewFinalVerdict = (startDate: string) => finalVerdictDate(startDate)

// ---------- Teams ----------
export const getTeams = (role: Role) => {
  const ids = getUser(role).teamIds
  return TEAMS.filter((t) => ids.includes(t.id)).sort(byName)
}
export const getTeam = (id: string) => TEAMS.find((t) => t.id === id)
export const isSuppressed = (team: Team) => team.members < ORG.privacyMinimum

// ---------- Interventions ----------
export interface InterventionRow {
  iv: Intervention
  team: Team
  unitName: string
  typeLabel: string
  status: 'Active' | 'Stopped' | 'Final verdict'
  a: Assessment
  overdue: number
  nextDue?: string
}

const toRow = (iv: Intervention): InterventionRow => {
  const team = getTeam(iv.teamId)!
  const a = assess(iv)
  const status = iv.stoppedDate ? 'Stopped' : a.isFinal ? 'Final verdict' : 'Active'
  return {
    iv,
    team,
    unitName: getUnit(team.unitId).name,
    typeLabel: typeLabel(iv),
    status,
    a,
    overdue: status === 'Active' ? iv.checkIns.filter(isOverdue).length : 0,
    nextDue: status === 'Active' ? iv.checkIns.find((c) => !c.recorded && c.due >= ORG.currentDate)?.due : undefined,
  }
}

/** Interventions within the role's scope, listed by team then start date (no ranking). */
export const getInterventions = (role: Role) => {
  const ids = getUser(role).teamIds
  return INTERVENTIONS.filter((iv) => ids.includes(iv.teamId))
    .map(toRow)
    .sort((x, y) => x.team.name.localeCompare(y.team.name) || x.iv.startDate.localeCompare(y.iv.startDate))
}

export const getIntervention = (id: string) => {
  const iv = INTERVENTIONS.find((x) => x.id === id)
  return iv ? toRow(iv) : undefined
}

export const getTeamInterventions = (teamId: string) => INTERVENTIONS.filter((iv) => iv.teamId === teamId).map(toRow)

// ---------- Charts ----------
export interface InterventionChart {
  measure: MeasureId
  name: string
  points: (ChartPoint & { phase: 'Baseline' | 'Skipped' | 'After' | 'Later' })[]
  baselineAverage: number | null
  startQuarter: string
  hasComparison: boolean
  decimals: number
  unitSuffix: string
}

export function getInterventionChart(id: string, measure: MeasureId): InterventionChart | undefined {
  const row = getIntervention(id)
  if (!row || isSuppressed(row.team)) return undefined
  const { a, iv } = row
  const series = TEAM_DATA[iv.teamId].measures[measure]
  const comp = a.tier === 3 ? COMPARISON[iv.id]?.measures[measure] : undefined
  const later = QUARTERS.map((q) => q.id).filter((qid) => a.plan.after.length >= 4 && qid > a.plan.after[a.plan.after.length - 1]).slice(0, 2)
  const ids = [...a.plan.baseline, ...a.plan.skipped.filter((q) => q in quarterIndex), ...a.plan.after, ...later]
  const phase = (q: string) =>
    a.plan.baseline.includes(q) ? 'Baseline' : a.plan.skipped.includes(q) ? 'Skipped' : a.plan.after.includes(q) ? 'After' : 'Later'
  const points = ids
    .filter((q) => q in quarterIndex)
    .map((q) => {
      const i = quarterIndex[q]
      return {
        quarter: quarterById(q).short,
        team: series[i],
        comparison: comp ? comp[i] : undefined,
        phase: phase(q) as 'Baseline' | 'Skipped' | 'After' | 'Later',
      }
    })
  const base = a.plan.baseline.map((q) => series[quarterIndex[q]]).filter((v): v is number => v !== null)
  const meta = measureMeta(measure)
  const startQ = a.plan.skipped.find((q) => q in quarterIndex) ?? a.plan.after[0]
  return {
    measure,
    name: measureName(measure),
    points,
    baselineAverage: base.length ? mean(base) : null,
    startQuarter: startQ ? quarterById(startQ).short : '',
    hasComparison: !!comp,
    decimals: meta.decimals,
    unitSuffix: measure === 'turnover' || measure === 'absenteeism' ? '%' : '',
  }
}

/** Quarterly trend for a team (null where below the privacy minimum or not surveyed). */
export function getTeamTrend(teamId: string, measure: MeasureId) {
  const team = getTeam(teamId)!
  if (isSuppressed(team)) return []
  const s = TEAM_DATA[teamId].measures[measure]
  return QUARTERS.map((q, i) => ({ quarter: q.short, value: s[i] }))
}

// ---------- Team results view (FR-15) ----------
export function companyAverage(measure: MeasureId, qi: number) {
  const vals = TEAMS.map((t) => TEAM_DATA[t.id].measures[measure][qi]).filter((v): v is number => v !== null)
  return vals.length >= ORG.playbookMinimum ? mean(vals) : null
}

export function getTeamResults(teamId: string) {
  const team = getTeam(teamId)!
  const last = QUARTERS.length - 1
  const d = TEAM_DATA[teamId]
  const items = ITEMS.filter((i) => i.id !== 'Q00').map((item) => {
    const latest = isSuppressed(team) ? null : d.measures[item.id][last]
    const prev = isSuppressed(team) ? null : d.measures[item.id][last - 1]
    return {
      item,
      latest,
      change: latest !== null && prev !== null ? latest - prev : null,
      company: companyAverage(item.id, last),
    }
  })
  const lastAnnual = QUARTERS.map((q, i) => ({ q, i })).filter((x) => x.q.season === 4).pop()!
  return {
    team,
    suppressed: isSuppressed(team),
    latestQuarter: QUARTERS[last],
    items,
    q00: isSuppressed(team) ? null : d.measures.Q00[lastAnnual.i],
    q00Quarter: lastAnnual.q,
    engagement: isSuppressed(team) ? null : d.measures.engagement[last],
    engagementCompany: companyAverage('engagement', last),
    responseRate: isSuppressed(team) ? null : d.measures.response[last],
    outcomes: OUTCOMES.map((o) => ({
      outcome: o,
      latest: isSuppressed(team) ? null : d.measures[o.id][last],
      company: companyAverage(o.id, last),
    })),
    interventions: getTeamInterventions(teamId),
  }
}

// ---------- Dashboard (FR-13) ----------
const LATEST_ANNUAL_SURVEY_CLOSE = '2025-12-14'

export function getDashboard(role: Role) {
  const teams = getTeams(role)
  const rows = teams.map((team) => {
    const ivs = getTeamInterventions(team.id)
    const checkIns = ivs.flatMap((r) => r.iv.checkIns.filter((c) => c.recorded))
    const onTime = checkIns.filter((c) => !isLate(c)).length
    const latest = [...ivs].sort((x, y) => y.iv.startDate.localeCompare(x.iv.startDate))[0]
    return {
      team,
      unitName: getUnit(team.unitId).name,
      interventions: ivs,
      latest,
      loggedSinceAnnual: ivs.some((r) => r.iv.loggedDate > LATEST_ANNUAL_SURVEY_CLOSE),
      onTimeShare: checkIns.length ? onTime / checkIns.length : null,
      overdue: ivs.reduce((n, r) => n + r.overdue, 0),
    }
  })
  const all = getInterventions(role)
  const recorded = all.flatMap((r) => r.iv.checkIns.filter((c) => c.recorded))
  const uncategorized = all.filter((r) => r.iv.type === 'Other' && !r.iv.categorized)
  return {
    rows,
    kpis: {
      interventions: all.length,
      active: all.filter((r) => r.status === 'Active').length,
      verdicts: all.filter((r) => r.a.state === 'verdict').length,
      improvements: all.filter((r) => r.a.label === 'Meaningful improvement').length,
      onTimeShare: recorded.length ? recorded.filter((c) => !isLate(c)).length / recorded.length : 0,
      overdue: all.reduce((n, r) => n + r.overdue, 0),
      loggedSinceAnnual: rows.filter((r) => r.loggedSinceAnnual).length,
      teams: rows.length,
    },
    overdue: all.filter((r) => r.overdue > 0),
    uncategorized,
    needsAttention: all.filter((r) => ['completion-unknown', 'not-carried-out'].includes(r.a.state) || r.overdue > 0 || (r.iv.type === 'Other' && !r.iv.categorized)),
    // Latest verdicts first (newest start date), then results still short of a verdict.
    recentVerdicts: all
      .filter((r) => r.a.state === 'verdict' || r.a.state === 'descriptive' || r.a.state === 'not-reportable')
      .sort((x, y) => Number(y.a.state === 'verdict') - Number(x.a.state === 'verdict') || y.iv.startDate.localeCompare(x.iv.startDate)),
  }
}

// ---------- Playbook (FR-11) ----------
type MenuType = Exclude<InterventionType, 'Other'>
const MENU_TYPES = MENU.map((m) => m.type) as MenuType[]
export const FUNCTIONS: FunctionName[] = ['Customer service', 'Card disputes and fraud']
export const VERDICT_LABELS: VerdictLabel[] = ['Meaningful improvement', 'No meaningful change', 'Mixed result', 'Decline']

function playbookRecords(): PlaybookRecord[] {
  const own = INTERVENTIONS.filter((iv) => iv.type !== 'Other')
    .map((iv) => ({ iv, a: assess(iv), team: getTeam(iv.teamId)! }))
    .filter((x) => x.a.state === 'verdict')
    .map((x) => ({
      type: x.iv.type as MenuType,
      function: x.team.function,
      outcome: x.iv.outcome,
      label: x.a.label!,
      tier: x.a.tier as 2 | 3,
      overlap: x.a.overlapIds.length > 0,
      teamKey: `own-${x.team.id}`,
    }))
  return [...own, ...OTHER_UNIT_VERDICTS]
}

export interface PlaybookCell {
  type: MenuType
  function: FunctionName
  teams: number
  suppressed: boolean
  counts: Record<VerdictLabel, number>
  tier3: number
  tier2: number
  overlaps: number
  improvementShare: number
}

export function getPlaybook(outcome?: OutcomeId | 'all') {
  const recs = playbookRecords().filter((r) => !outcome || outcome === 'all' || r.outcome === outcome)
  const cells: PlaybookCell[] = []
  for (const type of MENU_TYPES) {
    for (const fn of FUNCTIONS) {
      const rs = recs.filter((r) => r.type === type && r.function === fn)
      const teams = new Set(rs.map((r) => r.teamKey)).size
      const suppressed = teams < ORG.playbookMinimum
      const counts = Object.fromEntries(VERDICT_LABELS.map((l) => [l, suppressed ? 0 : rs.filter((r) => r.label === l).length])) as Record<VerdictLabel, number>
      cells.push({
        type,
        function: fn,
        teams: suppressed ? 0 : teams,
        suppressed,
        counts,
        tier3: suppressed ? 0 : rs.filter((r) => r.tier === 3).length,
        tier2: suppressed ? 0 : rs.filter((r) => r.tier === 2).length,
        overlaps: suppressed ? 0 : rs.filter((r) => r.overlap).length,
        improvementShare: suppressed || !rs.length ? 0 : counts['Meaningful improvement'] / rs.length,
      })
    }
  }
  return cells
}

/** Ranked list for one function: types ordered by share of meaningful-improvement verdicts. */
export function getRankedPlaybook(fn: FunctionName, outcome?: OutcomeId | 'all') {
  const cells = getPlaybook(outcome).filter((c) => c.function === fn)
  const shown = cells.filter((c) => !c.suppressed && c.teams > 0).sort((a, b) => b.improvementShare - a.improvementShare || b.counts['Meaningful improvement'] - a.counts['Meaningful improvement'])
  const hidden = cells.filter((c) => c.suppressed || c.teams === 0)
  return { shown, hidden }
}

// ---------- Leadership summary (FR-12) ----------
export function getLeadershipSummary() {
  const quarter = getLatestQuarter()
  const rows = INTERVENTIONS.filter((iv) => iv.startDate <= '2026-09-30').map(toRow)
  const min = ORG.playbookMinimum
  const teamsWith = (pred: (r: InterventionRow) => boolean) => new Set(rows.filter(pred).map((r) => r.team.id)).size

  const verdictCounts = VERDICT_LABELS.map((label) => ({ label, teams: teamsWith((r) => r.a.label === label) }))
  const shownVerdicts = verdictCounts.filter((v) => v.teams >= min)
  const hiddenVerdictTeams = verdictCounts.filter((v) => v.teams < min).reduce((n, v) => n + v.teams, 0)

  const completionStates = ['Carried out', 'Partly carried out', 'Not carried out', 'Completion unknown', 'Not yet assessed'] as const
  const completion = completionStates.map((c) => ({ label: c, teams: teamsWith((r) => !r.iv.stoppedDate && r.a.completion === c) }))

  const byType = MENU_TYPES.map((type) => {
    const rs = rows.filter((r) => r.iv.type === type)
    const verdictRows = rs.filter((r) => r.a.state === 'verdict')
    const teams = new Set(verdictRows.map((r) => r.team.id)).size
    const expand = verdictRows.filter((r) => r.a.expansionQualifies).length
    const nmc = verdictRows.filter((r) => r.a.label === 'No meaningful change').length
    const hmDecline = verdictRows.some((r) => r.a.label === 'Decline' && r.a.confidence !== 'Low')
    const hm = verdictRows.filter((r) => r.a.confidence !== 'Low')
    let recommendation: 'Consider expanding' | 'Review or retire' | 'Keep testing' | undefined
    if (teams >= min) {
      if (expand > nmc && !hmDecline) recommendation = 'Consider expanding'
      else if (hm.length > 0 && verdictRows.every((r) => r.a.label === 'No meaningful change' || r.a.label === 'Decline')) recommendation = 'Review or retire'
      else recommendation = 'Keep testing'
    }
    const outcomeChange =
      teams >= min ? mean(verdictRows.map((r) => r.a.lines.find((l) => l.role === 'Intended outcome')!.estimate)) : undefined
    const outcomeMeasure = MENU.find((m) => m.type === type)!.outcome
    const tiers = [...new Set(verdictRows.map((r) => r.a.tier))].sort()
    const confs = [...new Set(verdictRows.map((r) => r.a.confidence!))]
    return {
      type,
      started: rs.length,
      startedTeams: new Set(rs.map((r) => r.team.id)).size,
      verdictTeams: teams,
      qualifies: teams >= min,
      counts: Object.fromEntries(VERDICT_LABELS.map((l) => [l, verdictRows.filter((r) => r.a.label === l).length])) as Record<VerdictLabel, number>,
      recommendation,
      outcomeChange,
      outcomeName: measureName(outcomeMeasure),
      outcomeMeasure,
      tiers,
      confs,
    }
  })

  const followThrough = UNITS.map((u) => {
    const rs = rows.filter((r) => r.team.unitId === u.id)
    const recorded = rs.flatMap((r) => r.iv.checkIns.filter((c) => c.recorded))
    const assessed = rs.filter((r) => !['Not yet assessed'].includes(r.a.completion) && !r.iv.stoppedDate)
    return {
      unit: u,
      teams: new Set(rs.map((r) => r.team.id)).size,
      onTime: recorded.length ? recorded.filter((c) => !isLate(c)).length / recorded.length : 0,
      carriedOut: assessed.length ? assessed.filter((r) => r.a.completion === 'Carried out').length / assessed.length : 0,
    }
  })

  const reportable = TEAMS.filter((t) => !isSuppressed(t))
  const turnover = QUARTERS.map((q, i) => ({
    quarter: q.short,
    value: mean(reportable.map((t) => TEAM_DATA[t.id].measures.turnover[i]).filter((v): v is number => v !== null)),
  }))

  return {
    quarter,
    units: UNITS,
    teams: TEAMS.length,
    started: rows.length,
    startedTeams: new Set(rows.map((r) => r.team.id)).size,
    shownVerdicts,
    hiddenVerdictTeams,
    completion,
    byType,
    followThrough,
    turnover,
  }
}

// ---------- Check-ins ----------
export function getCheckInsDue(role: Role) {
  return getInterventions(role)
    .filter((r) => r.status === 'Active')
    .flatMap((r) => r.iv.checkIns.filter((c) => !c.recorded).map((c) => ({ row: r, checkIn: c, overdue: isOverdue(c) })))
    .sort((a, b) => a.checkIn.due.localeCompare(b.checkIn.due))
}

export function getCheckInHistory(role: Role) {
  return getInterventions(role)
    .flatMap((r) => r.iv.checkIns.filter((c) => c.recorded).map((c) => ({ row: r, checkIn: c, late: isLate(c), quarter: checkInQuarter(c) })))
    .sort((a, b) => b.checkIn.recorded!.localeCompare(a.checkIn.recorded!))
}

// ---------- Ask (scripted) ----------
export const getAskScript = (role: Role) => ASK_SCRIPT.filter((s) => s.roles.includes(role))

/** Baseline, skipped, and after quarters a new intervention starting on this date would use. */
export function previewPlan(startDate: string) {
  const plan = planQuarters(startDate)
  return {
    baseline: plan.baseline.map((q) => quarterById(q).label),
    skipped: plan.skipped.map((q) => quarterById(q).label),
    firstAfter: plan.allAfter[0] ? quarterById(plan.allAfter[0]).label : undefined,
  }
}
