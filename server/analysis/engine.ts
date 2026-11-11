// Fixed verdict rules (PRD Section 7). Every label, tier, confidence reason, caveat, next step,
// date and number shown in the app or given to the AI comes from here, computed from the data.
import { ALL_QUARTERS, quarterById } from '../../shared/calendar'
import { addDays, daysBetween, formatDate, quarterOf } from '../../shared/dates'
import {
  BASELINE_QUARTERS,
  COMPARISON_MIN,
  INTERVAL_SCALE,
  LOG_CAUTION_DAYS,
  LOG_LIMIT_DAYS,
  LOW_RESPONSE_RATE,
  MIN_AFTER_QUARTERS,
  MIN_AFTER_QUARTERS_Q12,
  MIN_BASELINE_QUARTERS,
  PRIVACY_MIN,
  RULE_VERSION,
  SIMILAR_BAND,
  TIER_NAMES,
  Z90,
  measureMeta,
  measureName,
  type Completion,
  type Confidence,
  type Direction,
  type MeasureId,
  type ResultState,
  type Tier,
  type VerdictLabel,
} from '../../shared/domain'
import type { Assessment, ChartPoint, ComparisonInfo, InterventionChart, QuarterPlan, ResultLine } from '../../shared/types'
import { Panel } from './panel'
import { mean, slopeSignificant, sum } from './stats'
import type { RawCheckIn, RawData, RawIntervention, RawTeam } from './types'

export interface FullPlan extends QuarterPlan {
  later: string[]
}

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four']
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const qLabel = (id: string) => quarterById(id)?.label ?? id

/** Baseline: the latest BASELINE_QUARTERS quarters whose surveys closed before the start. After: surveys opening six or more weeks after it. */
export function planQuarters(startDate: string, loaded: Set<string>): FullPlan {
  const baseline = ALL_QUARTERS.filter((q) => q.surveyCloses < startDate).slice(-BASELINE_QUARTERS).map((q) => q.id)
  const sixWeeks = addDays(startDate, 42)
  const allAfter = ALL_QUARTERS.filter((q) => q.surveyOpens >= sixWeeks).map((q) => q.id)
  const skipped = ALL_QUARTERS.filter((q) => q.surveyCloses >= startDate && q.surveyOpens < sixWeeks).map((q) => q.id)
  const loadedAfter = allAfter.filter((id) => loaded.has(id))
  const pairs: Record<string, string> = {}
  for (const a of allAfter) {
    const season = quarterById(a)!.season
    const b = baseline.find((id) => quarterById(id)!.season === season)
    if (b) pairs[a] = b
  }
  return { baseline, skipped, after: loadedAfter.slice(0, 4), later: loadedAfter.slice(4), allAfter, pairs }
}

/**
 * When the final verdict arrives: the fourth after quarter's results (FR-03, D22). The one rule for the engine, the Log
 * form's preview, the check-in schedule and the generator (audit 11). The calendar runs far enough that every start the
 * app accepts has one, so undefined only means a start past the calendar.
 */
export const finalVerdictDate = (plan: Pick<FullPlan, 'allAfter'>) => (plan.allAfter[3] ? quarterById(plan.allAfter[3])!.arrives : undefined)

export const requiredAfter = (focus: string) => (focus === 'Q12' ? MIN_AFTER_QUARTERS_Q12 : MIN_AFTER_QUARTERS)

/** An earliest verdict date, or, when none applies, why (null when it is simply not known yet). */
export interface VerdictDate {
  date: string | null
  reason: string | null
}

/** Why no verdict date applies (FR-02): the Log form's preview and the panel after saving say it. */
export const NO_VERDICT_DATE = {
  late: `Logged more than ${LOG_LIMIT_DAYS} days after the start, so the result stays descriptive and no verdict date applies.`,
  privacy: 'Below the privacy minimum, so results are not reportable and no verdict date applies.',
  baseline: 'Too few baseline quarters meet the privacy minimum, so results are not reportable and no verdict date applies.',
  resized: 'The team changed size by more than half, so the result stays descriptive and no verdict date applies.',
  notReportable: 'Results are not reportable under the privacy minimum, so no verdict date applies.',
  none: 'No chosen team can get a verdict, so no verdict date applies.',
} as const

/**
 * What the rules will flag on an entry before it is saved (F13), as the Log form's preview says it. An overlap is
 * predicted from the other entry's plan, which a stop can still end, so its sentence says "if". Logging late is said after
 * Save (H1, shared/corrections.ts).
 */
export const PREDICTED_FLAGS = {
  overlap: (other: string, shared: 'focus item' | 'intended outcome') => `If ${other} is still running in this entry's after quarters, it shares the ${shared}, so if a verdict comes, its confidence is one level lower.`,
  q12: 'Q12 needs four reportable after quarters for a verdict, where other focus items need two.',
} as const

/**
 * Section 7's caution flags, each by the start of the confidence reason assessInternal writes for it and the name results
 * are compared by as quarters arrive (E4), whatever the reason's own figures or entries.
 */
const CAUTION_FLAGS: [start: string, name: string][] = [
  ['Fewer than four after quarters', 'Fewer than four after quarters'],
  ['Partly carried out', 'Partly carried out'],
  ['Overlaps with ', 'An overlapping intervention'],
  ['A survey quarter used had a response rate below 60%', 'A survey quarter used below 60% response'],
  ['Logged ', 'Logged more than seven days after the start'],
  ['Headline measures show different results', 'Headline measures show different results'],
]
/** The caution flag a confidence reason names (E4). */
export const cautionFlag = (reason: string) => CAUTION_FLAGS.find(([start]) => reason.startsWith(start))?.[1] ?? reason

/**
 * One verdict date for entries logged together, one per team (FR-02): the earliest any of them gets. When none gets one,
 * why, if every team has a reason: theirs when they share it, "not reportable" for teams below the privacy minimum or
 * with too few reportable baseline quarters, and otherwise that no chosen team can get a verdict.
 */
export function combineVerdictDates(dates: VerdictDate[]): VerdictDate {
  const first = dates.map((d) => d.date).filter((d): d is string => !!d).sort()[0]
  if (first) return { date: first, reason: null }
  if (!dates.length || dates.some((d) => !d.reason)) return { date: null, reason: null }
  const reasons = [...new Set(dates.map((d) => d.reason!))]
  if (reasons.length === 1) return { date: null, reason: reasons[0] }
  if (reasons.every((r) => r === NO_VERDICT_DATE.privacy || r === NO_VERDICT_DATE.baseline)) return { date: null, reason: NO_VERDICT_DATE.notReportable }
  return { date: null, reason: NO_VERDICT_DATE.none }
}

export const typeLabel = (iv: Pick<RawIntervention, 'type' | 'otherName'>) => (iv.type === 'Other' ? `Other: ${iv.otherName ?? 'unnamed'}` : iv.type)

export function directionOf(state: ResultState, label?: VerdictLabel): Direction {
  if (state === 'verdict') {
    return label === 'Meaningful improvement' ? 'positive' : label === 'Decline' ? 'negative' : label === 'Mixed result' ? 'mixed' : 'no clear impact'
  }
  return state === 'descriptive' ? 'too early to tell' : 'no verdict'
}

interface Comparison {
  teamIds: string[]
  inStep: boolean
  defensible: boolean
}

export class Engine {
  readonly panel: Panel
  readonly currentDate: string
  readonly loaded: Set<string>
  readonly teams = new Map<string, RawTeam>()
  readonly interventions = new Map<string, RawIntervention>()
  private checkInsByIv = new Map<string, RawCheckIn[]>()
  private cache = new Map<string, Assessment>()
  private compCache = new Map<string, Comparison>()

  readonly intervalScale: number

  constructor(
    readonly raw: RawData,
    options: { intervalScale?: number } = {},
  ) {
    this.intervalScale = options.intervalScale ?? INTERVAL_SCALE
    this.panel = new Panel(raw)
    this.currentDate = raw.currentDate
    this.loaded = new Set(raw.loadedQuarterIds)
    for (const t of raw.teams) this.teams.set(t.id, t)
    for (const iv of raw.interventions) this.interventions.set(iv.id, iv)
    for (const c of raw.checkIns) {
      if (!this.checkInsByIv.has(c.interventionId)) this.checkInsByIv.set(c.interventionId, [])
      this.checkInsByIv.get(c.interventionId)!.push(c)
    }
    for (const list of this.checkInsByIv.values()) list.sort((a, b) => a.number - b.number)
  }

  checkIns(id: string) {
    return this.checkInsByIv.get(id) ?? []
  }

  /** When an intervention stops being active: its stop date or when its final verdict arrives, whichever comes first.
   * A stop saved after the final verdict (possible before home-4) never stretches it into later quarters (FR-03). */
  endDate(iv: RawIntervention) {
    const plan = planQuarters(iv.assessedStartDate, this.loaded)
    const final = finalVerdictDate(plan) ?? '9999-12-31'
    return iv.stoppedDate && iv.stoppedDate < final ? iv.stoppedDate : final
  }

  /** Active on some day in [from, to]; an intervention ending on `from` (stopped or final) no longer counts. */
  activeIn(iv: RawIntervention, from: string, to: string) {
    return iv.startDate <= to && this.endDate(iv) > from
  }

  completionOf(checkIns: RawCheckIn[], after: string[]): Completion {
    if (after.length === 0) return 'Not yet assessed'
    const recorded = checkIns.filter((c) => c.recordedDate && c.response && c.recordedDate <= this.currentDate)
    const inAfter = recorded.filter((c) => after.includes(quarterOf(c.dueDate)))
    if (after.some((q) => !inAfter.some((c) => quarterOf(c.dueDate) === q))) return 'Completion unknown'
    const notDone = inAfter.filter((c) => c.response === 'Not done').length
    if (notDone > inAfter.length / 2) return 'Not carried out'
    if (inAfter.every((c) => c.response === 'Done as planned')) return 'Carried out'
    return 'Partly carried out'
  }

  /** Other interventions on the team, active in any after quarter, sharing the focus item or intended outcome.
   * Interventions logged during use never change an original intervention's result (PRD Section 8). */
  overlapsOf(iv: RawIntervention, after: string[]) {
    return [...this.interventions.values()].filter((o) => {
      if (o.id === iv.id || o.teamId !== iv.teamId) return false
      if (o.loggedDuringUse && !iv.loggedDuringUse) return false
      if (o.assessedFocusItem !== iv.assessedFocusItem && o.assessedOutcome !== iv.assessedOutcome) return false
      return after.some((qid) => {
        const q = quarterById(qid)!
        return this.activeIn(o, q.firstDay, q.lastDay)
      })
    })
  }

  private counts2(teamId: string, q: string, focus: string, outcome: string) {
    return this.panel.counts(teamId, q, focus) && this.panel.counts(teamId, q, outcome)
  }

  /** Teams for the Tier 2 broader-trend guard: the function, or the whole organization when the function has fewer than 5. */
  private trendTeams(iv: RawIntervention, used: string[]) {
    const own = this.cleanTeams(iv, used)
    return own.length >= COMPARISON_MIN ? own : this.cleanTeams(iv, used, false)
  }

  /** Teams that ran nothing aimed at the same measures and are reportable in every quarter used (same function by default). */
  private cleanTeams(iv: RawIntervention, used: string[], sameFunction = true) {
    const team = this.teams.get(iv.teamId)!
    const focus = iv.assessedFocusItem
    const outcome = iv.assessedOutcome
    const first = quarterById(used[0])!.firstDay
    const last = quarterById(used[used.length - 1])!.lastDay
    const conflicts = new Set(
      [...this.interventions.values()]
        .filter((o) => !o.loggedDuringUse && (o.assessedFocusItem === focus || o.assessedOutcome === outcome) && this.activeIn(o, first, last))
        .map((o) => o.teamId),
    )
    return this.raw.teams
      .filter((t) => t.id !== team.id && (!sameFunction || t.function === team.function) && !conflicts.has(t.id))
      .filter((t) => used.every((q) => this.counts2(t.id, q, focus, outcome)))
      .map((t) => t.id)
  }

  /** Similar teams (PRD Section 7): same function, start within 0.30 on the focus item, reportable in every quarter used, nothing aimed at the same measures. */
  comparisonFor(iv: RawIntervention, baselineUsed: string[], afterUsed: string[]): Comparison {
    const key = `${iv.id}|${iv.teamId}|${iv.assessedFocusItem}|${iv.assessedOutcome}|${iv.assessedStartDate}|${baselineUsed.join(',')}|${afterUsed.join(',')}`
    const hit = this.compCache.get(key)
    if (hit) return hit
    const team = this.teams.get(iv.teamId)!
    const focus = iv.assessedFocusItem
    const outcome = iv.assessedOutcome
    const focusAvg = (tid: string) => mean(baselineUsed.map((q) => this.panel.measure(tid, q, focus)!.value))
    const own = focusAvg(team.id)
    const teamIds = this.cleanTeams(iv, [...baselineUsed, ...afterUsed]).filter((t) => Math.abs(focusAvg(t) - own) <= SIMILAR_BAND + 1e-9)
    let inStep = teamIds.length > 0
    if (inStep) {
      for (const m of [focus, outcome]) {
        const gaps = baselineUsed.map((q) => this.panel.measure(team.id, q, m)!.value - mean(teamIds.map((t) => this.panel.measure(t, q, m)!.value)))
        if (slopeSignificant(gaps)) inStep = false
      }
    }
    const result = { teamIds, inStep, defensible: teamIds.length >= COMPARISON_MIN && inStep }
    this.compCache.set(key, result)
    return result
  }

  private dispersion?: number

  /** Quasi-Poisson dispersion of quarterly leavers across teams (Pearson chi-square / df), at least 1. */
  turnoverDispersion() {
    if (this.dispersion !== undefined) return this.dispersion
    let chi = 0
    let df = 0
    for (const t of this.raw.teams) {
      const cells = this.panel.quarterIds.map((q) => this.panel.cell(t.id, q)!).filter((c) => c.outcomeReportable)
      const py = sum(cells.map((c) => c.personYears))
      const rate = py > 0 ? sum(cells.map((c) => c.leavers)) / py : 0
      if (rate <= 0 || cells.length < 2) continue
      for (const c of cells) {
        const expected = rate * c.personYears
        chi += (c.leavers - expected) ** 2 / expected
      }
      df += cells.length - 1
    }
    this.dispersion = df > 0 ? Math.max(1, chi / df) : 1
    return this.dispersion
  }

  /** Variance of a measure in a quarter; turnover uses Poisson leavers at the team's pooled rate, allowing for overdispersion. */
  private varianceOf(teamId: string, q: string, m: string, pooledRate: number | null) {
    if (m === 'turnover' && pooledRate !== null) {
      const c = this.panel.cell(teamId, q)!
      return (this.turnoverDispersion() * 100 * 100 * Math.max(pooledRate, 0.05)) / c.personYears
    }
    return this.panel.measure(teamId, q, m)!.variance
  }

  private pooledRate(teamId: string, quarters: string[]) {
    const cells = quarters.map((q) => this.panel.cell(teamId, q)!).filter((c) => c.outcomeReportable)
    const py = sum(cells.map((c) => c.personYears))
    return py > 0 ? sum(cells.map((c) => c.leavers)) / py : null
  }

  private resultLine(
    teamId: string,
    m: MeasureId,
    role: ResultLine['role'],
    baselineUsed: string[],
    afterUsed: string[],
    pairs: Record<string, string>,
    compIds: string[] | null,
    trendIds: string[] | null = null,
  ): ResultLine | null {
    const usable = afterUsed.filter((a) => pairs[a] && baselineUsed.includes(pairs[a]) && this.panel.measure(teamId, a, m) && this.panel.measure(teamId, pairs[a], m))
    if (usable.length === 0) return null
    const val = (tid: string, q: string) => this.panel.measure(tid, q, m)!.value
    const rateOf = (tid: string) => (m === 'turnover' ? this.pooledRate(tid, [...baselineUsed, ...afterUsed]) : null)
    const teamRate = rateOf(teamId)
    const A = usable.length
    const teamChanges = usable.map((a) => val(teamId, a) - val(teamId, pairs[a]))
    const ba = mean(teamChanges)
    const vba = sum(usable.map((a) => this.varianceOf(teamId, a, m, teamRate) + this.varianceOf(teamId, pairs[a], m, teamRate))) / (A * A)
    let est = ba
    let v = vba
    let comparisonChange: number | null = null
    if (compIds && compIds.length) {
      const k = compIds.length
      const rates = new Map(compIds.map((t) => [t, rateOf(t)]))
      const compChanges = usable.map((a) => mean(compIds.map((t) => val(t, a) - val(t, pairs[a]))))
      comparisonChange = mean(compChanges)
      const vc = sum(usable.map((a) => sum(compIds.map((t) => this.varianceOf(t, a, m, rates.get(t)!) + this.varianceOf(t, pairs[a], m, rates.get(t)!))) / (k * k))) / (A * A)
      est = ba - comparisonChange
      v = vba + vc
    }
    const meta = measureMeta(m)
    const hw = Z90 * this.intervalScale * Math.sqrt(v)
    const low = est - hw
    const high = est + hw
    const excludesZero = low > 0 || high < 0
    let meaningful = role !== 'Exploratory' && excludesZero && Math.abs(est) >= meta.threshold - 1e-9
    const good = est * meta.direction > 0
    const hwBa = Z90 * this.intervalScale * Math.sqrt(vba)
    const baGood = (ba - hwBa > 0 || ba + hwBa < 0) && Math.abs(ba) >= meta.threshold - 1e-9 && ba * meta.direction > 0
    // Tier 2 broader-trend guard: a change the rest of the function shared is not credited.
    let broaderTrendChange: number | null = null
    let matchedBroaderTrend = false
    if (meaningful && trendIds && trendIds.length >= COMPARISON_MIN) {
      const k = trendIds.length
      const rates = new Map(trendIds.map((t) => [t, rateOf(t)]))
      broaderTrendChange = mean(usable.map((a) => mean(trendIds.map((t) => val(t, a) - val(t, pairs[a])))))
      const vt = sum(usable.map((a) => sum(trendIds.map((t) => this.varianceOf(t, a, m, rates.get(t)!) + this.varianceOf(t, pairs[a], m, rates.get(t)!))) / (k * k))) / (A * A)
      const adj = ba - broaderTrendChange
      const hwT = Z90 * this.intervalScale * Math.sqrt(vba + vt)
      const stillMeaningful = (adj - hwT > 0 || adj + hwT < 0) && Math.abs(adj) >= meta.threshold - 1e-9 && Math.sign(adj) === Math.sign(est)
      if (!stillMeaningful) {
        meaningful = false
        matchedBroaderTrend = true
      }
    }
    return {
      measure: m,
      measureName: measureName(m),
      role,
      estimate: est,
      low,
      high,
      unit: meta.unit,
      decimals: meta.decimals,
      meaningful,
      direction: meaningful ? (good ? 'improved' : 'declined') : 'no meaningful change',
      beforeAfter: ba,
      comparisonChange,
      matchedSimilarTeams: role !== 'Exploratory' && comparisonChange !== null && baGood && !(meaningful && good),
      broaderTrendChange,
      matchedBroaderTrend,
      quartersUsed: A,
      baselineAverage: mean(baselineUsed.map((q) => this.panel.measure(teamId, q, m)?.value).filter((x): x is number => x !== undefined)),
      afterAverage: mean(usable.map((a) => val(teamId, a))),
    }
  }

  assess(id: string): Assessment {
    const hit = this.cache.get(id)
    if (hit) return hit
    const iv = this.interventions.get(id)
    if (!iv) throw new Error(`Unknown intervention ${id}`)
    const a = this.assessInternal(iv, this.checkIns(id))
    this.cache.set(id, a)
    return a
  }

  /** Assesses an intervention that is not in the data (false-start test, logging previews). */
  assessHypothetical(iv: RawIntervention, checkIns: RawCheckIn[]): Assessment {
    return this.assessInternal(iv, checkIns)
  }

  /**
   * When a verdict could first arrive for an intervention (FR-02, FR-18), from its assessment, or why none will. The Log
   * form's preview and each saved entry read this one rule, so the date promised before saving is the date the entry
   * gets, and a save that gets none says why (B03).
   */
  verdictDate(iv: RawIntervention, a: Assessment): VerdictDate {
    if (a.earliestVerdictDate) return { date: a.earliestVerdictDate, reason: null }
    if (a.state === 'not-reportable' && this.panel.belowMinimum(iv.teamId)) return { date: null, reason: NO_VERDICT_DATE.privacy }
    if (a.state === 'not-reportable') {
      // E3: a baseline quarter whose results have not arrived yet (a start after a survey still to load) may still meet
      // the minimum, so the date is not known yet rather than refused.
      const { baseline } = planQuarters(iv.assessedStartDate, this.loaded)
      const met = baseline.filter((q) => this.counts2(iv.teamId, q, iv.assessedFocusItem, iv.assessedOutcome)).length
      return { date: null, reason: met + baseline.filter((q) => !this.loaded.has(q)).length >= MIN_BASELINE_QUARTERS ? null : NO_VERDICT_DATE.baseline }
    }
    if (a.state === 'unreliable') return { date: null, reason: daysBetween(iv.assessedStartDate, iv.loggedDate) > LOG_LIMIT_DAYS ? NO_VERDICT_DATE.late : NO_VERDICT_DATE.resized }
    return { date: null, reason: null }
  }

  /**
   * What the rules will flag on an entry not saved yet (F13), about this entry only (D27): a team below the privacy
   * minimum gets only that; otherwise a Q12 focus item's four after quarters, and each other entry on the team that
   * shares the focus item or outcome and is planned to run in its after quarters. An entry with no team (`teamId`
   * unknown) gets the first. Past LOG_LIMIT_DAYS no verdict comes at all, which the verdict date's reason says, so
   * nothing else is flagged. Logging more than LOG_CAUTION_DAYS after the start is said after Save (H1).
   */
  predictedFlags(iv: RawIntervention): string[] {
    if (this.teams.has(iv.teamId) && this.panel.belowMinimum(iv.teamId)) return [NO_VERDICT_DATE.privacy]
    if (daysBetween(iv.assessedStartDate, iv.loggedDate) > LOG_LIMIT_DAYS) return []
    const after = planQuarters(iv.assessedStartDate, this.loaded).allAfter.slice(0, 4)
    return [
      ...(requiredAfter(iv.assessedFocusItem) > MIN_AFTER_QUARTERS ? [PREDICTED_FLAGS.q12] : []),
      ...this.overlapsOf(iv, after).map((o) => PREDICTED_FLAGS.overlap(`${typeLabel(o)} (${o.id})`, o.assessedOutcome === iv.assessedOutcome ? 'intended outcome' : 'focus item')),
    ]
  }

  private assessInternal(iv: RawIntervention, ivCheckIns: RawCheckIn[]): Assessment {
    const team = this.teams.get(iv.teamId)!
    const focus = iv.assessedFocusItem
    const outcome = iv.assessedOutcome as MeasureId
    const plan = planQuarters(iv.assessedStartDate, this.loaded)
    const need = requiredAfter(focus)
    const baselineUsed = plan.baseline.filter((q) => this.counts2(team.id, q, focus, outcome))
    const afterUsed = plan.after.filter((q) => this.counts2(team.id, q, focus, outcome))
    const loggedDelay = daysBetween(iv.assessedStartDate, iv.loggedDate)
    const completion = this.completionOf(ivCheckIns, plan.after)
    const avgMembers = this.panel.averageMembers(team.id)
    const privacyBlocked = this.panel.belowMinimum(team.id)
    const membersIn = (qs: string[]) => mean(qs.map((q) => this.panel.cell(team.id, q)?.members ?? NaN).filter((x) => !Number.isNaN(x)))
    const resized = baselineUsed.length > 0 && afterUsed.length > 0 && (membersIn(afterUsed) > 1.5 * membersIn(baselineUsed) || membersIn(afterUsed) < 0.5 * membersIn(baselineUsed))
    const stopped = !!iv.stoppedDate && iv.stoppedDate <= this.currentDate

    let state: ResultState
    if (stopped) state = 'stopped'
    else if (privacyBlocked || baselineUsed.length < MIN_BASELINE_QUARTERS) state = 'not-reportable'
    else if (loggedDelay > LOG_LIMIT_DAYS || resized) state = 'unreliable'
    else if (completion === 'Not carried out') state = 'not-carried-out'
    else if (completion === 'Completion unknown') state = 'completion-unknown'
    else if (afterUsed.length < need) state = 'descriptive'
    else state = 'verdict'

    const comp = !privacyBlocked && baselineUsed.length >= MIN_BASELINE_QUARTERS && afterUsed.length > 0 ? this.comparisonFor(iv, baselineUsed, afterUsed) : undefined
    const tier: Tier = state === 'verdict' ? (comp?.defensible ? 3 : 2) : 1
    const compIds = tier === 3 ? comp!.teamIds : null
    const trendIds = tier === 2 ? this.trendTeams(iv, [...baselineUsed, ...afterUsed]) : null

    const lines: ResultLine[] = []
    const exploratory: ResultLine[] = []
    if (state !== 'not-reportable' && state !== 'stopped') {
      for (const [role, m] of [['Focus item', focus], ['Intended outcome', outcome]] as const) {
        const line = this.resultLine(team.id, m, role, baselineUsed, afterUsed, plan.pairs, compIds, trendIds)
        if (line) lines.push(line)
      }
      const extra: MeasureId[] = ['engagement', 'Q00']
      if (iv.focusItem !== focus) extra.push(iv.focusItem)
      if (iv.outcome !== outcome) extra.push(iv.outcome as MeasureId)
      for (const m of extra) {
        const base = plan.baseline.filter((q) => this.panel.measure(team.id, q, m))
        const aft = plan.after.filter((q) => this.panel.measure(team.id, q, m))
        const line = this.resultLine(team.id, m, 'Exploratory', base, aft, plan.pairs, null)
        if (line) exploratory.push(line)
      }
    }
    // Descriptive states show changes with ranges and no label.
    if (state !== 'verdict') for (const l of lines) Object.assign(l, { meaningful: false, direction: 'no meaningful change', matchedSimilarTeams: false, matchedBroaderTrend: false })

    let label: VerdictLabel | undefined
    if (state === 'verdict') {
      const imp = lines.filter((l) => l.direction === 'improved').length
      const dec = lines.filter((l) => l.direction === 'declined').length
      label = imp > 0 && dec === 0 ? 'Meaningful improvement' : dec > 0 && imp === 0 ? 'Decline' : imp > 0 && dec > 0 ? 'Mixed result' : 'No meaningful change'
    }
    const matchedSimilarTeams = state === 'verdict' && lines.some((l) => l.matchedSimilarTeams)
    const matchedBroaderTrend = state === 'verdict' && lines.some((l) => l.matchedBroaderTrend)

    const overlaps = this.overlapsOf(iv, afterUsed.length ? afterUsed : plan.after)
    const confidenceReasons: string[] = []
    let confidence: Confidence | undefined
    if (state === 'verdict') {
      // Once the fourth has arrived no more will count, so the reason says how many were reportable, not "so far" (home-5).
      if (afterUsed.length < 4) confidenceReasons.push(`Fewer than four after quarters (${COUNT_WORDS[afterUsed.length]} of four ${plan.after.length < 4 ? 'so far' : 'reportable'})`)
      if (completion === 'Partly carried out') confidenceReasons.push('Partly carried out')
      if (overlaps.length) confidenceReasons.push(`Overlaps with ${overlaps.map((o) => `${typeLabel(o)} (${o.id})`).join(' and ')}, which shares the ${overlaps[0].assessedOutcome === outcome ? 'intended outcome' : 'focus item'}`)
      const lowQ = [...baselineUsed, ...afterUsed].find((q) => (this.panel.cell(team.id, q)?.responseRate ?? 1) < LOW_RESPONSE_RATE)
      if (lowQ) confidenceReasons.push(`A survey quarter used had a response rate below 60% (${qLabel(lowQ)}: ${Math.round((this.panel.cell(team.id, lowQ)!.responseRate ?? 0) * 100)}%)`)
      if (loggedDelay > LOG_CAUTION_DAYS) confidenceReasons.push(`Logged ${loggedDelay} days after the start`)
      if (lines.length === 2 && lines[0].direction !== lines[1].direction) confidenceReasons.push('Headline measures show different results')
      const level = Math.min(2, (tier === 3 ? 0 : 1) + confidenceReasons.length)
      confidence = (['High', 'Moderate', 'Low'] as const)[level]
    }

    const roundMembers = Math.round(avgMembers)
    const caveats = [
      'Synthetic data: results come from a simulated organization.',
      'Self-selection: teams that choose an intervention may differ from teams that do not.',
      'Planning and follow-through alone can bring a lift, whatever the intervention.',
    ]
    if (matchedSimilarTeams) caveats.unshift('Change matched similar teams: before/after alone shows an improvement, but similar teams improved as much over the same quarters.')
    if (matchedBroaderTrend) caveats.unshift('Change matched the broader trend: other teams that ran nothing aimed at these measures moved the same way over the same quarters.')
    if (overlaps.length) caveats.push(`Overlapping interventions cannot be separated: ${[iv, ...overlaps].map((o) => `${typeLabel(o)} (${o.id})`).join(' and ')}.`)
    if (!privacyBlocked && roundMembers < 10) caveats.push(`${team.name} has fewer than 10 members (${roundMembers}), so quarter-to-quarter swings are larger.`)
    if (lines.some((l) => (l.high - l.low) / 2 >= 1.5 * measureMeta(l.measure).threshold - 1e-9)) caveats.push('Very wide likely range: treat the estimate with extra care.')

    const allAfterNeeded = plan.allAfter[need - 1]
    const earliestRaw = allAfterNeeded ? quarterById(allAfterNeeded)!.arrives : undefined
    const earliest = state === 'descriptive' && earliestRaw && earliestRaw > this.currentDate ? earliestRaw : undefined
    const finalDate = finalVerdictDate(plan)

    const missing: string[] = []
    if (state === 'not-reportable') {
      missing.push(
        privacyBlocked
          ? `${team.name} has fewer than ${PRIVACY_MIN} members, below the privacy minimum. Its survey results and outcomes are excluded from every view and calculation.`
          : `Only ${baselineUsed.length} of ${plan.baseline.length} baseline quarters meet the privacy minimum of ${PRIVACY_MIN} responses with half the team responding; at least ${MIN_BASELINE_QUARTERS} are needed.`,
      )
    }
    if (state === 'unreliable') missing.push(resized && loggedDelay <= LOG_LIMIT_DAYS ? `${team.name} changed size by more than half, so its history is unreliable and the result stays descriptive.` : `Logged ${loggedDelay} days after the start date. Verdicts need logging within ${LOG_LIMIT_DAYS} days, so this result stays descriptive permanently.`)
    if (state === 'not-carried-out') missing.push('More than half of the check-ins in after quarters were Not done.')
    // Once check-ins have ended, nothing more can be recorded (the check-in routes refuse it), so completion stays
    // unknown for good and the result never says a verdict comes once the check-in is recorded (home-3, D95).
    const checkInsEnded = this.endDate(iv) <= this.currentDate
    if (state === 'completion-unknown') {
      const gaps = plan.after.filter((q) => !ivCheckIns.some((c) => c.recordedDate && c.response && c.recordedDate <= this.currentDate && quarterOf(c.dueDate) === q))
      missing.push(`No check-in recorded in ${gaps.map(qLabel).join(', ')}. ${checkInsEnded ? 'Check-ins have ended, so no verdict will be reached.' : 'A verdict is possible once it is recorded.'}`)
    }
    if (state === 'descriptive') missing.push(`${need === 4 ? 'Four' : 'Two'} reportable after quarters are needed (${afterUsed.length} of ${need} so far).`)

    const bothImproved = lines.length === 2 && lines.every((l) => l.direction === 'improved')
    let nextStep: string
    let nextStepReason: string
    if (state === 'stopped') {
      nextStep = 'Discontinue, as the team chose'
      nextStepReason = `The team stopped this intervention on ${formatDate(iv.stoppedDate!)}.`
    } else if (state === 'not-reportable' || state === 'unreliable') {
      nextStep = 'No verdict possible; discuss in team reviews'
      nextStepReason = state === 'unreliable' ? 'The dates or team history are unreliable, so no verdict can be reached.' : 'The results are not reportable under the privacy minimum.'
    } else if (state === 'not-carried-out') {
      nextStep = 'Adjust: complete or re-plan before assessing'
      nextStepReason = 'The intervention was not carried out, so its effect cannot be assessed.'
    } else if (state === 'completion-unknown') {
      nextStep = 'Record the missing check-in'
      nextStepReason = 'Completion is unknown until every after quarter has a check-in.'
    } else if (state === 'descriptive') {
      nextStep = 'Continue until a verdict is possible'
      nextStepReason = 'The evidence minimum is not met yet.'
    } else if (label === 'Mixed result') {
      nextStep = 'Adjust how it is done, and discuss with the team'
      nextStepReason = 'One headline measure improved and the other declined.'
    } else if (label === 'Meaningful improvement' && bothImproved && tier === 3 && confidence !== 'Low' && overlaps.length === 0) {
      nextStep = 'Expand to similar teams, or continue'
      nextStepReason = `Both headline measures improved against similar teams with ${confidence} confidence and no overlap.`
    } else if (label === 'Meaningful improvement' || confidence === 'Low') {
      nextStep = 'Continue and re-check at the next team review'
      nextStepReason = confidence === 'Low' ? 'The verdict has Low confidence.' : 'A meaningful improvement on one headline measure.'
    } else if (label === 'No meaningful change') {
      nextStep = 'Adjust how it is done, or discontinue'
      nextStepReason = `No meaningful change with ${confidence} confidence.`
    } else {
      nextStep = 'Adjust or discontinue, and discuss with the team'
      nextStepReason = `A decline with ${confidence} confidence.`
    }

    const fn = lower(team.function)
    const outcomeName = lower(measureName(outcome))
    let comparison: ComparisonInfo | undefined
    if (comp) {
      const n = comp.teamIds.length
      comparison = {
        teams: n,
        defensible: comp.defensible,
        inStep: comp.inStep,
        description: comp.defensible
          ? `${n} other ${fn} teams with similar starting ${focus} scores that ran nothing aimed at ${focus} or ${outcomeName}`
          : n < COMPARISON_MIN
            ? `Only ${n} similar ${fn} team${n === 1 ? '' : 's'} qualified; at least ${COMPARISON_MIN} are needed, so the verdict stops at Tier 2`
            : `${n} similar ${fn} teams qualified but did not move in step with this team before the start, so the verdict stops at Tier 2`,
      }
    }

    const stateLabel =
      state === 'verdict'
        ? label!
        : {
            descriptive: 'Below the evidence minimum',
            'not-reportable': 'Not reportable',
            unreliable: 'Descriptive only: dates unreliable',
            'not-carried-out': 'Not carried out',
            'completion-unknown': 'Completion unknown',
            stopped: 'Stopped',
          }[state]

    const a: Assessment = {
      interventionId: iv.id,
      teamId: team.id,
      state,
      stateLabel,
      direction: directionOf(state, label),
      label,
      tier,
      tierName: TIER_NAMES[tier],
      confidence,
      confidenceReasons,
      lines,
      exploratory,
      completion,
      plan: { baseline: plan.baseline, skipped: plan.skipped, after: plan.after, allAfter: plan.allAfter, pairs: plan.pairs },
      comparison,
      matchedSimilarTeams,
      matchedBroaderTrend,
      caveats,
      missing,
      belowPrivacyMinimum: privacyBlocked,
      earliestVerdictDate: earliest,
      finalVerdictDate: finalDate,
      nextStep,
      nextStepReason,
      expansionQualifies: nextStep.startsWith('Expand'),
      overlapIds: overlaps.map((o) => o.id),
      // The fourth after quarter gives the final verdict once it arrives, reportable or not (PRD Section 7): plan.after
      // holds only the first four, and check-ins end then (home-5).
      isFinal: state === 'verdict' && plan.after.length >= 4,
      explanation: '',
      showYourWork: {
        data: [
          privacyBlocked ? `${team.name} (${team.function}, ${team.unitName}), fewer than ${PRIVACY_MIN} members on average.` : `${team.name} (${team.function}, ${team.unitName}), about ${roundMembers} members on average.`,
          `Focus item ${focus} from the quarterly Q12 surveys; ${outcomeName} from weekly operational data rolled up by quarter.`,
          `Check-ins recorded: ${ivCheckIns.filter((c) => c.recordedDate && c.recordedDate <= this.currentDate).length}.`,
        ],
        baseline: plan.baseline.length
          ? `${plan.baseline.map(qLabel).join(', ')}; ${baselineUsed.length} of ${plan.baseline.length} reportable for both headline measures.`
          : 'No baseline quarter exists before the start.',
        afterQuarters: `${plan.after.length ? plan.after.map(qLabel).join(', ') : 'None arrived yet'}${plan.skipped.length ? `; skipped: ${plan.skipped.map(qLabel).join(', ')}` : ''}. Each after quarter is compared with the same season's baseline quarter.`,
        comparison: comparison
          ? `${comparison.description}. Criteria: same function, baseline ${focus} average within 0.30 points, reportable in every quarter used, nothing aimed at ${focus} or ${outcomeName}, in step on both headline measures before the start; shown only as one combined average.`
          : 'No comparison group was formed.',
        method:
          tier === 3
            ? 'Season-paired difference-in-differences: each after quarter minus the same season baseline quarter, minus the comparison group’s equal-weighted change over the same quarters. 90% likely ranges from survey response counts and standard deviations, weekly variation, and Poisson leavers per person-year.'
            : 'Season-paired before/after change: each after quarter minus the same season baseline quarter. 90% likely ranges from survey response counts and standard deviations, weekly variation, and Poisson leavers per person-year.',
        ruleVersion: RULE_VERSION,
        confidenceReasons,
        overlaps: overlaps.map((o) => `${typeLabel(o)} (${o.id}) from ${formatDate(o.startDate)}`),
        limitations: caveats,
        whatWouldChange: [],
      },
    }
    a.showYourWork.whatWouldChange = whatWouldChange(a, need, checkInsEnded)
    // The after quarters the headline lines use, as the chart note and Ask count them: a reportable after quarter whose
    // same-season baseline quarter is not reportable has no pair, so it is left out (engine-1).
    a.explanation = explain(team.name, typeLabel(iv), a, lines[0]?.quartersUsed ?? afterUsed.length, checkInsEnded)
    return a
  }

  /** Before/after chart for one headline measure (FR-09): team by quarter, baseline average, comparison average at Tier 3. */
  chart(id: string, measure: MeasureId): InterventionChart | undefined {
    const iv = this.interventions.get(id)
    if (!iv) return undefined
    const a = this.assess(id)
    if (a.state === 'not-reportable') return undefined
    const role = measure === iv.assessedFocusItem ? 'Focus item' : 'Intended outcome'
    const comp = a.tier === 3 ? this.comparisonFor(iv, a.plan.baseline.filter((q) => this.counts2(iv.teamId, q, iv.assessedFocusItem, iv.assessedOutcome)), a.plan.after.filter((q) => this.counts2(iv.teamId, q, iv.assessedFocusItem, iv.assessedOutcome))) : undefined
    const later = this.panel.quarterIds.filter((q) => a.plan.after.length >= 4 && q > a.plan.after[a.plan.after.length - 1]).slice(0, 2)
    const ids = [...a.plan.baseline, ...a.plan.skipped.filter((q) => this.loaded.has(q)), ...a.plan.after, ...later].filter((q) => this.loaded.has(q))
    const phase = (q: string): ChartPoint['phase'] => (a.plan.baseline.includes(q) ? 'Baseline' : a.plan.skipped.includes(q) ? 'Skipped' : a.plan.after.includes(q) ? 'After' : 'Later')
    const points: ChartPoint[] = ids.map((q) => {
      const v = this.panel.measure(iv.teamId, q, measure)?.value ?? null
      const cv = comp?.defensible ? comp.teamIds.map((t) => this.panel.measure(t, q, measure)?.value).filter((x): x is number => x !== undefined) : []
      // A quarter the verdict does not use can have fewer comparison teams reporting: under the minimum, no point, so the
      // line never shows one or two teams' own values (PRD Section 9, audit 8).
      return { quarter: q, label: quarterById(q)!.short, phase: phase(q), team: v, comparison: cv.length >= COMPARISON_MIN ? mean(cv) : null }
    })
    const base = a.plan.baseline.map((q) => this.panel.measure(iv.teamId, q, measure)?.value).filter((x): x is number => x !== undefined)
    const meta = measureMeta(measure)
    const startQ = a.plan.skipped.find((q) => this.loaded.has(q)) ?? a.plan.after[0] ?? quarterOf(iv.assessedStartDate)
    return {
      measure,
      name: measureName(measure),
      role,
      points,
      baselineAverage: base.length ? mean(base) : null,
      startQuarter: quarterById(startQ)?.short ?? startQ,
      hasComparison: !!comp?.defensible,
      decimals: meta.decimals,
      unitSuffix: measure === 'turnover' || measure === 'absenteeism' ? '%' : '',
    }
  }
}

function whatWouldChange(a: Assessment, need: number, checkInsEnded: boolean): string[] {
  const out: string[] = []
  if (a.state === 'descriptive') out.push(a.earliestVerdictDate ? `${need === 4 ? 'Four' : 'Two'} reportable after quarters; the earliest verdict date is ${formatDate(a.earliestVerdictDate)}.` : 'More reportable after quarters.')
  // Once check-ins have ended nothing more can be recorded, so recording is never offered as a change (home-3, engine-2).
  if (a.state === 'completion-unknown' && !checkInsEnded) out.push('Recording the missing check-ins.')
  if (a.state === 'not-carried-out' && !checkInsEnded) out.push('Completing the intervention as planned and recording check-ins.')
  if (a.state === 'verdict' && !a.isFinal && a.finalVerdictDate) out.push(`The fourth after quarter, which gives the final verdict on ${formatDate(a.finalVerdictDate)}.`)
  if (a.state === 'verdict' && a.tier === 2) out.push('A defensible comparison group of at least 5 similar teams that moved in step before the start would allow Tier 3.')
  if (a.state === 'verdict') out.push('A likely range that includes zero, or an estimate below the meaningful-change threshold, would change a label.')
  return out
}

/** Plain-language explanation of at most 80 words, written only from the fixed facts. `used`: the after quarters the
 * verdict's lines use, which can be fewer than those that arrived or were reportable (home-5, engine-1);
 * `checkInsEnded`: no more can be recorded (home-3). */
function explain(team: string, type: string, a: Assessment, used: number, checkInsEnded: boolean): string {
  const t = lower(type)
  const [f, o] = a.lines
  const nAfter = COUNT_WORDS[a.plan.after.length] ?? String(a.plan.after.length)
  // A verdict can rest on one season pair, which reads in the singular (engine-1).
  const overUsed = `over ${COUNT_WORDS[used] ?? String(used)} after quarter${used === 1 ? '' : 's'}`
  const conf = a.confidence ? ` Confidence is ${a.confidence}${a.confidenceReasons.length ? `: ${a.confidenceReasons.map(lower).join('; ')}` : ''}.` : ''
  const n = a.comparison?.teams ?? 0
  const nameOf = (l?: ResultLine) => (l ? (l.role === 'Intended outcome' ? lower(l.measureName) : l.measureName) : '')
  switch (a.state) {
    case 'verdict':
      if (a.label === 'Meaningful improvement') {
        const which = a.lines.filter((l) => l.direction === 'improved').map(nameOf)
        return a.tier === 3
          ? `${team}'s ${which.join(' and ')} improved more than at ${n} similar teams ${overUsed}, consistent with ${t} contributing. This does not prove the intervention made the difference.${conf}`
          : `${team}'s improvement in ${which.join(' and ')} coincided with ${t}. Too few similar teams qualified for a fair comparison, so the team is compared with its own baseline only.${conf}`
      }
      if (a.label === 'No meaningful change')
        return `${team}'s ${nameOf(f)}${o ? ` and ${nameOf(o)}` : ''} moved no more than ${a.tier === 3 ? `at ${n} similar teams` : a.matchedBroaderTrend ? 'the broader trend in its function' : 'normal variation'} ${overUsed}.${a.matchedSimilarTeams ? ' Before/after alone shows an improvement, but the change matched similar teams.' : a.matchedBroaderTrend ? ' Before/after alone shows a change, but other teams moved the same way.' : ''}${conf}`
      if (a.label === 'Mixed result') {
        const up = a.lines.find((l) => l.direction === 'improved')
        const down = a.lines.find((l) => l.direction === 'declined')
        // The worse measure moved the wrong way for the team: a measure where lower is better (turnover, absenteeism) rose.
        const worse = down && measureMeta(down.measure).direction < 0 ? 'rose' : 'declined'
        return `${team}'s ${nameOf(up)} improved while ${nameOf(down)} ${worse}${a.tier === 3 ? ', compared with similar teams' : ''}. The two headline measures point in different directions.${conf}`
      }
      return `${team}'s ${a.lines.filter((l) => l.direction === 'declined').map(nameOf).join(' and ')} moved in an unfavorable direction ${a.tier === 3 ? `compared with ${n} similar teams` : 'against its own baseline'}. This is learning about the intervention, not about the manager.${conf}`
    case 'descriptive':
      return a.plan.after.length
        ? `Here is what has changed so far. ${team} has ${nAfter} after quarter${a.plan.after.length === 1 ? '' : 's'}; a verdict needs more. Changes are shown with their ranges and no label.`
        : `Here is what has changed so far: no after quarter has arrived yet.${a.earliestVerdictDate ? ` The earliest verdict date is ${formatDate(a.earliestVerdictDate)}.` : ''}`
    case 'not-reportable':
      return a.belowPrivacyMinimum
        ? `${team}'s results are not reportable because the team is below the privacy minimum. ImpactLoop shows no numbers for this team, but it can keep logging interventions and check-ins.`
        : `This intervention cannot be assessed: too few of ${team}'s baseline quarters met the privacy minimum. Its other results stay visible where they meet the minimum.`
    case 'unreliable':
      return `Here is what has changed so far. This intervention's dates or team history are unreliable, so the result stays descriptive.`
    case 'not-carried-out':
      return `Check-ins show ${t} was mostly Not done, so ImpactLoop cannot assess whether it made a difference. Completing or re-planning it comes first.`
    case 'completion-unknown':
      return checkInsEnded
        ? 'A check-in is missing for an after quarter, so completion is unknown. Check-ins have ended, so no verdict will be reached.'
        : 'A check-in is missing for an after quarter, so completion is unknown. Once it is recorded, ImpactLoop reassesses this intervention.'
    case 'stopped':
      return `The team stopped ${t}. Check-ins ended at the stop and no verdict will be reached.`
  }
}
