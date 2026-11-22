// Team-quarter panel. Weekly metrics roll up to quarters and the privacy minimum is applied
// here, before any analysis (PRD Section 9): data below the minimum never reaches the rules.
import { ITEM_IDS, MIN_COUNTING_RESPONSE_RATE, MIN_WEEKS_PER_QUARTER, PRIVACY_MIN, PRODUCTIVITY_REFERENCE, Q12_ITEMS, type FunctionName, type ItemId, type OutcomeId } from '../../shared/domain'
import type { RawData, RawSurvey, RawTeam, RawWeek } from './types'
import { mean, sum, variance } from './stats'

export interface MeasureCell {
  value: number
  /** Sampling variance of the value (turnover: recomputed from pooled rates by the rules). */
  variance: number
}

export interface QuarterCell {
  teamId: string
  quarterId: string
  weeks: number
  members: number | null
  outcomeReportable: boolean
  leavers: number
  personYears: number
  outcomes: Partial<Record<OutcomeId, MeasureCell>>
  responses: number | null
  surveyHeadcount: number | null
  /** Responses as a share of members (0 to 1); null below the privacy minimum. */
  responseRate: number | null
  /** At least 4 responses and half the team: the quarter counts toward the evidence minimum. */
  surveyCounts: boolean
  items: Partial<Record<ItemId, MeasureCell>>
  engagement: number | null
}

/** One week of a team's operations for the trend charts. Every figure is null in a week below the privacy minimum. */
export interface WeekPoint {
  weekStart: string
  quarterId: string
  members: number | null
  leavers: number | null
  hires: number | null
  absenteeism: number | null
  productivity: number | null
  csat: number | null
  workCompleted: number | null
}

const DEFAULT_ITEM_SD = 0.8

function outcomeCells(team: RawTeam, rows: RawWeek[]) {
  const weeks = rows.length
  const members = weeks ? mean(rows.map((r) => r.headcount)) : null
  const personYears = sum(rows.map((r) => (r.headcount * 7) / 365.25))
  const leavers = sum(rows.map((r) => r.voluntaryLeavers))
  const reportable = members !== null && members >= PRIVACY_MIN && weeks >= MIN_WEEKS_PER_QUARTER
  const outcomes: Partial<Record<OutcomeId, MeasureCell>> = {}
  if (reportable) {
    const ref = PRODUCTIVITY_REFERENCE[team.function as FunctionName]
    const rate = leavers / personYears
    outcomes.turnover = { value: 100 * rate, variance: (100 * 100 * Math.max(rate, 0.05)) / personYears }
    const absWeekly = rows.map((r) => (100 * r.absenceHours) / r.scheduledHours)
    outcomes.absenteeism = { value: (100 * sum(rows.map((r) => r.absenceHours))) / sum(rows.map((r) => r.scheduledHours)), variance: variance(absWeekly) / weeks }
    const prodWeekly = rows.map((r) => (100 * r.contactsHandled) / r.paidHours / ref)
    outcomes.productivity = { value: (100 * sum(rows.map((r) => r.contactsHandled))) / sum(rows.map((r) => r.paidHours)) / ref, variance: variance(prodWeekly) / weeks }
    const csatRows = rows.filter((r) => r.csatScore !== null && r.csatResponses > 0)
    if (csatRows.length >= MIN_WEEKS_PER_QUARTER) {
      const n = sum(csatRows.map((r) => r.csatResponses))
      outcomes.csat = {
        value: sum(csatRows.map((r) => (r.csatScore as number) * r.csatResponses)) / n,
        variance: variance(csatRows.map((r) => r.csatScore as number)) / csatRows.length,
      }
    }
  }
  return { weeks, members, personYears, leavers, reportable, outcomes }
}

function surveyCells(survey: RawSurvey | undefined, members: number | null) {
  if (!survey) return { responses: null, surveyHeadcount: null, responseRate: null, surveyCounts: false, items: {}, engagement: null }
  const items: Partial<Record<ItemId, MeasureCell>> = {}
  const okResponses = survey.responses >= PRIVACY_MIN && !survey.privacySuppressed
  if (okResponses) {
    for (const id of ITEM_IDS) {
      const v = survey.means[id]
      if (v === null || v === undefined) continue
      const sd = survey.sds[id] ?? DEFAULT_ITEM_SD
      items[id] = { value: v, variance: (sd * sd) / survey.responses }
    }
  }
  const rate = survey.headcount > 0 ? survey.responses / survey.headcount : 0
  const vals = Q12_ITEMS.map((i) => items[i]?.value)
  const engagement = vals.every((v) => v !== undefined) ? mean(vals as number[]) : null
  return {
    responses: okResponses ? survey.responses : null,
    surveyHeadcount: survey.headcount,
    responseRate: members !== null && members >= PRIVACY_MIN ? rate : null,
    surveyCounts: okResponses && rate >= MIN_COUNTING_RESPONSE_RATE,
    items,
    engagement,
  }
}

export class Panel {
  readonly quarterIds: string[]
  private cells = new Map<string, QuarterCell>()
  private weekPoints = new Map<string, WeekPoint[]>()
  private teamById = new Map<string, RawTeam>()

  constructor(raw: RawData) {
    this.quarterIds = raw.loadedQuarterIds
    for (const t of raw.teams) this.teamById.set(t.id, t)

    const weeksByKey = new Map<string, RawWeek[]>()
    const weeksByTeam = new Map<string, RawWeek[]>()
    for (const w of raw.weeks) {
      if (w.weekStart >= raw.currentDate) continue
      const key = `${w.teamId}|${w.quarterId}`
      if (!weeksByKey.has(key)) weeksByKey.set(key, [])
      weeksByKey.get(key)!.push(w)
      if (!weeksByTeam.has(w.teamId)) weeksByTeam.set(w.teamId, [])
      weeksByTeam.get(w.teamId)!.push(w)
    }
    const surveyByKey = new Map(raw.surveys.map((s) => [`${s.teamId}|${s.quarterId}`, s]))

    for (const team of raw.teams) {
      for (const qid of raw.loadedQuarterIds) {
        const key = `${team.id}|${qid}`
        const rows = weeksByKey.get(key) ?? []
        const o = outcomeCells(team, rows)
        const s = surveyCells(surveyByKey.get(key), o.members)
        this.cells.set(key, {
          teamId: team.id,
          quarterId: qid,
          weeks: o.weeks,
          members: o.members,
          outcomeReportable: o.reportable,
          leavers: o.reportable ? o.leavers : 0,
          personYears: o.reportable ? o.personYears : 0,
          outcomes: o.outcomes,
          ...s,
        })
      }
      // Weekly points for trend charts, every week before the current date. A team below the minimum over its whole
      // history has none (Identity Theft Response). Otherwise a week with fewer than 4 members, or in a loaded quarter whose average
      // members is under 4, keeps its date and shows no figure, so no week shows what its quarter hides (PRD Section 9,
      // D26, teams-4). The rules never read these points: they use the quarter cells above.
      const own = weeksByTeam.get(team.id) ?? []
      const ref = PRODUCTIVITY_REFERENCE[team.function as FunctionName]
      const avgMembers = own.length ? mean(own.map((w) => w.headcount)) : 0
      const hidden = (w: RawWeek) => {
        const members = this.cells.get(`${team.id}|${w.quarterId}`)?.members
        return w.headcount < PRIVACY_MIN || (members !== null && members !== undefined && members < PRIVACY_MIN)
      }
      this.weekPoints.set(
        team.id,
        avgMembers < PRIVACY_MIN
          ? []
          : [...own]
              .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
              .map((w) =>
                hidden(w)
                  ? { weekStart: w.weekStart, quarterId: w.quarterId, members: null, leavers: null, hires: null, absenteeism: null, productivity: null, csat: null, workCompleted: null }
                  : {
                      weekStart: w.weekStart,
                      quarterId: w.quarterId,
                      members: w.headcount,
                      leavers: w.voluntaryLeavers,
                      hires: w.hires,
                      absenteeism: (100 * w.absenceHours) / w.scheduledHours,
                      productivity: (100 * w.contactsHandled) / w.paidHours / ref,
                      csat: w.csatScore,
                      workCompleted: w.contactsHandled,
                    },
              ),
      )
    }
  }

  team(id: string) {
    return this.teamById.get(id)
  }

  cell(teamId: string, quarterId: string): QuarterCell | undefined {
    return this.cells.get(`${teamId}|${quarterId}`)
  }

  /** A measure's reportable value in a quarter, or undefined. */
  measure(teamId: string, quarterId: string, m: string): MeasureCell | undefined {
    const c = this.cell(teamId, quarterId)
    if (!c) return undefined
    if (m === 'engagement') return c.engagement === null ? undefined : { value: c.engagement, variance: 0 }
    if (m === 'response') return c.responseRate === null ? undefined : { value: c.responseRate * 100, variance: 0 }
    if (/^Q\d\d$/.test(m)) return c.items[m as ItemId]
    return c.outcomes[m as OutcomeId]
  }

  /** Reportable and, for survey items, counting toward the evidence minimum. */
  counts(teamId: string, quarterId: string, m: string) {
    const c = this.cell(teamId, quarterId)
    if (!c || !this.measure(teamId, quarterId, m)) return false
    return /^Q\d\d$/.test(m) ? c.surveyCounts : c.outcomeReportable
  }

  weeks(teamId: string) {
    return this.weekPoints.get(teamId) ?? []
  }

  /** No loaded quarter meets the privacy minimum (Identity Theft Response): nothing about the team is shown or used. A team that
   * dips below it in some quarters (Scam Recovery) stays reportable in the others, as the PRD's per-quarter rule says. */
  belowMinimum(teamId: string) {
    return !this.quarterIds.some((q) => this.cell(teamId, q)?.outcomeReportable)
  }

  /** Average members across loaded quarters with weekly data. */
  averageMembers(teamId: string) {
    const ms = this.quarterIds.map((q) => this.cell(teamId, q)?.members).filter((v): v is number => v !== null && v !== undefined)
    return ms.length ? mean(ms) : 0
  }
}
