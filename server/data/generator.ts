// Seeded generator for ImpactLoop's synthetic data (PRD Section 8). Team-level only.
// It builds a quarterly latent model (the shape of the professor-approved template), expands it
// to weekly operational rows that add up exactly to the quarterly targets, and sets the planted
// stories so the PRD Section 7 rules reach their intended results. Same seed, same output.
import { quarterById, quarterRange } from '../../shared/calendar'
import { addDays, daysBetween, weekQuarter } from '../../shared/dates'
import { ITEM_IDS, PRODUCTIVITY_REFERENCE, type CheckInResponse, type FunctionName, type ItemId, type OutcomeId } from '../../shared/domain'
import { Engine, planQuarters } from '../analysis/engine'
import { mean, sum } from '../analysis/stats'
import type { RawCheckIn, RawData, RawIntervention, RawSurvey, RawWeek } from '../analysis/types'
import { TEAMS, type TeamDef } from './org'
import { PLANTED, type InterventionSpec } from './planted'

export const SEED = 20261026
export const CURRENT_DATE = '2026-10-26'
export const FIRST_WEEK = '2023-10-02'
export const LAST_BASE_WEEK = '2026-10-19'
export const LAST_WEEK = '2027-09-27'
export const BASE_QUARTERS = quarterRange('2023Q4', '2026Q3').map((q) => q.id)
export const PREPARED_QUARTERS = ['2026Q4', '2027Q1', '2027Q2', '2027Q3']
export const FUTURE_DATE = '2027-04-01'
const ALL_DATA_QUARTERS = [...BASE_QUARTERS, ...PREPARED_QUARTERS]
const SHIFT_FROM = '2026Q1'

// ---------------------------------------------------------------- random numbers
function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

export function rng(...key: (string | number)[]) {
  let a = hash([SEED, ...key].join(':'))
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    gauss: (mu = 0, sd = 1) => mu + sd * Math.sqrt(-2 * Math.log(Math.max(next(), 1e-12))) * Math.cos(2 * Math.PI * next()),
    uniform: (lo: number, hi: number) => lo + (hi - lo) * next(),
    int: (lo: number, hi: number) => lo + Math.floor((hi - lo + 1) * next()),
    pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)],
    poisson: (lambda: number) => {
      const limit = Math.exp(-lambda)
      let k = 0
      let p = 1
      do {
        k++
        p *= next()
      } while (p > limit)
      return k - 1
    },
  }
}

const r2 = (x: number) => Math.round(x * 100) / 100
const r1 = (x: number) => Math.round(x * 10) / 10
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

// ---------------------------------------------------------------- weeks
export const WEEKS: string[] = []
for (let w = FIRST_WEEK; w <= LAST_WEEK; w = addDays(w, 7)) WEEKS.push(w)
const WEEKS_BY_Q = new Map<string, string[]>()
for (const w of WEEKS) {
  const q = weekQuarter(w)
  if (!WEEKS_BY_Q.has(q)) WEEKS_BY_Q.set(q, [])
  WEEKS_BY_Q.get(q)!.push(w)
}

// ---------------------------------------------------------------- latent model
const ITEM_MEANS: Record<ItemId, number> = {
  Q00: 4.54, Q01: 4.7, Q02: 4.4, Q03: 4.42, Q04: 4.3, Q05: 4.58, Q06: 4.4, Q07: 4.42, Q08: 4.52, Q09: 4.62, Q10: 4.18, Q11: 4.44, Q12: 4.52,
}
const SEASON = {
  turnover: { 1: -1.5, 2: 0, 3: 2.5, 4: 0 },
  absenteeism: { 1: 0.5, 2: 0, 3: 0.3, 4: 0.2 },
  productivity: { 1: 0, 2: 0, 3: -1.5, 4: -1.0 },
  csat: { 1: 0, 2: 0, 3: 0, 4: -0.8 },
} as const

/** The company-wide scheduling change of January 2026 (PRD Section 8). */
export function companyShift(m: string, fn: FunctionName, qid: string) {
  if (qid < SHIFT_FROM) return 0
  if (m === 'absenteeism') return -2.3
  if (m === 'Q02' && fn === 'Customer service') return 0.35
  return 0
}

interface TeamParams {
  f: number
  item: Record<ItemId, number>
  out: Record<OutcomeId, number>
  rate: number
}

function teamParams(team: TeamDef): TeamParams {
  const r = rng('team', team.id)
  const f = r.gauss(0, 0.08)
  const item = Object.fromEntries(ITEM_IDS.map((i) => [i, r.gauss(0, 0.06)])) as Record<ItemId, number>
  const out = {
    turnover: -25 * f + r.gauss(0, 5),
    absenteeism: -4 * f + r.gauss(0, 0.9),
    productivity: 10 * f + r.gauss(0, 3),
    csat: 12 * f + r.gauss(0, 2.5),
  }
  return { f, item, out, rate: r.gauss(0, 0.05) }
}

// ---------------------------------------------------------------- ordinary interventions
const ORDINARY_OTHERS: { name: string; category: string | null; focus: ItemId; outcome: OutcomeId; fn: FunctionName }[] = [
  { name: 'Skills training sessions', category: 'Coaching', focus: 'Q06', outcome: 'csat', fn: 'Customer service' },
  { name: 'Mentoring circles', category: 'Coaching', focus: 'Q06', outcome: 'turnover', fn: 'Customer service' },
  { name: 'Shift-swap app', category: 'Work-schedule redesign', focus: 'Q02', outcome: 'absenteeism', fn: 'Customer service' },
  { name: 'Flexible start times', category: 'Work-schedule redesign', focus: 'Q02', outcome: 'absenteeism', fn: 'Customer service' },
  { name: 'Quiet focus hours', category: 'Workload rebalancing', focus: 'Q03', outcome: 'productivity', fn: 'Customer service' },
  { name: 'Queue rotation', category: 'Workload rebalancing', focus: 'Q03', outcome: 'productivity', fn: 'Customer service' },
  { name: 'Team shout-out board', category: 'Recognition routine', focus: 'Q04', outcome: 'productivity', fn: 'Customer service' },
  { name: 'Stay conversations', category: 'Weekly one-on-ones', focus: 'Q05', outcome: 'turnover', fn: 'Customer service' },
  { name: 'Return-to-office Tuesdays', category: null, focus: 'Q10', outcome: 'turnover', fn: 'Customer service' },
  { name: 'Case-management tool', category: 'Workload rebalancing', focus: 'Q02', outcome: 'productivity', fn: 'Card disputes and fraud' },
  { name: 'Peer case reviews', category: 'Coaching', focus: 'Q09', outcome: 'csat', fn: 'Card disputes and fraud' },
]

export const MENU_DEFAULTS: Record<string, { focus: ItemId; outcome: OutcomeId }> = {
  'Weekly one-on-ones': { focus: 'Q05', outcome: 'turnover' },
  'Recognition routine': { focus: 'Q04', outcome: 'productivity' },
  Coaching: { focus: 'Q06', outcome: 'csat' },
  'Workload rebalancing': { focus: 'Q03', outcome: 'turnover' },
  'Work-schedule redesign': { focus: 'Q02', outcome: 'absenteeism' },
}
// Ordinary menu interventions per type: [customer service, disputes].
const ORDINARY_QUOTA: Record<string, [number, number]> = {
  'Weekly one-on-ones': [9, 3],
  'Recognition routine': [7, 3],
  Coaching: [6, 4],
  'Workload rebalancing': [9, 3],
  'Work-schedule redesign': [6, 4],
}

const BASE_LOADED = new Set(BASE_QUARTERS)
const FUTURE_LOADED = new Set([...BASE_QUARTERS, '2026Q4', '2027Q1'])

function storyWindow(p: InterventionSpec) {
  const plan = planQuarters(p.start, p.expectAfterTwoQuarters ? FUTURE_LOADED : BASE_LOADED)
  const qs = [...plan.baseline, ...plan.after]
  return { from: quarterById(qs[0])!.firstDay, to: quarterById(qs[qs.length - 1])!.lastDay }
}

function endOf(start: string, stopped: string | null | undefined) {
  if (stopped) return stopped
  const plan = planQuarters(start, new Set())
  return plan.allAfter[3] ? quarterById(plan.allAfter[3])!.arrives : '2028-12-31'
}

function ordinaryInterventions(): InterventionSpec[] {
  const r = rng('ordinary')
  const plantedTeams = new Set(PLANTED.map((p) => p.teamId))
  const pool = (fn: FunctionName) => TEAMS.filter((t) => t.function === fn && !plantedTeams.has(t.id) && t.nominalHeadcount >= 5)
  const protectedStories = PLANTED.filter((p) => p.protectPool)
  const fnOf = (teamId: string) => TEAMS.find((t) => t.id === teamId)!.function
  const eligible = new Map(
    protectedStories.map((p) => {
      const conflicting = new Set(PLANTED.filter((o) => o.id !== p.id && (o.focus === p.focus || o.outcome === p.outcome)).map((o) => o.teamId))
      return [p.id, new Set(TEAMS.filter((t) => t.function === fnOf(p.teamId) && t.id !== p.teamId && t.nominalHeadcount >= 6 && !conflicting.has(t.id)).map((t) => t.id))]
    }),
  )
  const busy = new Map<string, { from: string; to: string; focus: string; outcome: string }[]>()
  const conflictsWith = (p: InterventionSpec, teamId: string, fn: FunctionName, focus: string, outcome: string, start: string, end: string) => {
    if (fnOf(p.teamId) !== fn || (p.focus !== focus && p.outcome !== outcome)) return false
    const w = storyWindow(p)
    return start <= w.to && end > w.from && eligible.get(p.id)!.has(teamId)
  }
  const fits = (teamId: string, fn: FunctionName, focus: string, outcome: string, start: string, end: string) => {
    const current = (busy.get(teamId) ?? []).filter((w) => w.from <= end && w.to > start)
    if (current.length >= 2 || current.some((w) => w.focus === focus || w.outcome === outcome)) return false
    return protectedStories.every((p) => !conflictsWith(p, teamId, fn, focus, outcome, start, end) || eligible.get(p.id)!.size - 1 >= p.protectPool!)
  }
  const claim = (teamId: string, fn: FunctionName, focus: string, outcome: string, start: string, end: string) => {
    for (const p of protectedStories) if (conflictsWith(p, teamId, fn, focus, outcome, start, end)) eligible.get(p.id)!.delete(teamId)
    if (!busy.has(teamId)) busy.set(teamId, [])
    busy.get(teamId)!.push({ from: start, to: end, focus, outcome })
  }

  const drafts: { type: string; other?: (typeof ORDINARY_OTHERS)[number]; fn: FunctionName }[] = []
  for (const [type, [cs, df]] of Object.entries(ORDINARY_QUOTA)) {
    for (let i = 0; i < cs; i++) drafts.push({ type, fn: 'Customer service' })
    for (let i = 0; i < df; i++) drafts.push({ type, fn: 'Card disputes and fraud' })
  }
  for (const o of ORDINARY_OTHERS) drafts.push({ type: 'Other', other: o, fn: o.fn })

  const out: InterventionSpec[] = []
  for (const d of drafts) {
    const focus = d.other ? d.other.focus : MENU_DEFAULTS[d.type].focus
    const outcome = d.other ? d.other.outcome : MENU_DEFAULTS[d.type].outcome
    let placed = false
    for (let attempt = 0; attempt < 600 && !placed; attempt++) {
      const team = r.pick(pool(d.fn))
      const start = addDays('2024-10-07', 7 * r.int(0, 102))
      const stopped = r.next() < 0.06 ? addDays(start, 7 * r.int(10, 30)) : null
      const end = endOf(start, stopped)
      if (!fits(team.id, d.fn, focus, outcome, start, end)) continue
      claim(team.id, d.fn, focus, outcome, start, end)
      const effectKind = r.next()
      const eff = effectKind < 0.35 ? 'effective' : effectKind < 0.85 ? 'null' : 'negative'
      const outcomeEffect = {
        effective: { turnover: -r.uniform(12, 18), absenteeism: -r.uniform(1.3, 2.0), productivity: r.uniform(3.5, 5.5), csat: r.uniform(3.5, 5.5) },
        null: { turnover: r.gauss(0, 2), absenteeism: r.gauss(0, 0.15), productivity: r.gauss(0, 0.6), csat: r.gauss(0, 0.6) },
        negative: { turnover: r.uniform(10, 15), absenteeism: r.uniform(1.0, 1.5), productivity: -r.uniform(3, 4.5), csat: -r.uniform(3, 4.5) },
      }[eff][outcome]
      const focusEffect = eff === 'effective' ? r.uniform(0.35, 0.55) : eff === 'negative' ? -r.uniform(0.2, 0.35) : r.gauss(0, 0.04)
      const delayRoll = r.next()
      const loggedAfter = delayRoll < 0.85 ? r.int(0, 3) : delayRoll < 0.97 ? r.int(4, 14) : r.int(31, 60)
      const pattern = r.next()
      const responses: Record<number, CheckInResponse> = {}
      let missedFrom: string | null = null
      const notCarriedOut = pattern < 0.05
      if (notCarriedOut) for (let k = 0; k < 24; k++) responses[k] = k % 4 === 0 ? 'Partly done' : 'Not done'
      else if (pattern < 0.17) responses[r.int(1, 5)] = 'Partly done'
      else if (pattern < 0.21) missedFrom = addDays(start, 7 * r.int(20, 40))
      out.push({
        id: '',
        teamId: team.id,
        type: d.type,
        otherName: d.other?.name ?? null,
        category: d.other ? d.other.category : d.type,
        focus,
        outcome,
        start,
        loggedAfter,
        owner: r.next() < 0.75 ? 'Manager' : 'Team member',
        interval: r.pick([4, 4, 4, 4, 4, 4, 4, 2, 6, 8]),
        stopped,
        responses,
        missedFrom,
        notCarriedOut,
        effect: notCarriedOut ? { focus: 0, outcome: 0 } : { focus: focusEffect, outcome: outcomeEffect },
      })
      placed = true
    }
    if (!placed) throw new Error(`Could not place an ordinary ${d.type} intervention for ${d.fn}`)
  }
  const taken = new Set(PLANTED.map((p) => p.id))
  let n = 900
  for (const iv of out.sort((a, b) => a.start.localeCompare(b.start) || a.teamId.localeCompare(b.teamId))) {
    while (taken.has(`IL-${String(n).padStart(4, '0')}`)) n++
    iv.id = `IL-${String(n).padStart(4, '0')}`
    taken.add(iv.id)
    n += 2
  }
  return out
}

// ---------------------------------------------------------------- check-ins
export interface CheckInPlan extends RawCheckIn {
  teamId: string
}

function checkInsFor(iv: InterventionSpec): CheckInPlan[] {
  const r = rng('checkins', iv.id)
  const logged = addDays(iv.start, iv.loggedAfter)
  const end = endOf(iv.start, iv.stopped)
  const out: CheckInPlan[] = []
  let k = 0
  for (let due = addDays(iv.start, iv.interval * 7); due < end; due = addDays(due, iv.interval * 7)) {
    if (due < logged) continue
    const missed = (!!iv.missedFrom && due >= iv.missedFrom) || (!iv.planted && r.next() < 0.02)
    const late = iv.late?.[k] ?? (iv.onTimeOnly ? 0 : r.next() < 0.07 ? r.int(8, 14) : r.int(0, 3))
    out.push({
      interventionId: iv.id,
      teamId: iv.teamId,
      number: k + 1,
      dueDate: due,
      recordedDate: missed ? null : addDays(due, late),
      response: missed ? null : (iv.responses?.[k] ?? 'Done as planned'),
    })
    k++
  }
  return out
}

// ---------------------------------------------------------------- weekly expansion
interface QuarterTargets {
  absenteeism: number
  productivity: number
  csat: number
  leavers: number
}

interface QuarterItems {
  means: Partial<Record<ItemId, number>>
  sds: Partial<Record<ItemId, number>>
  rate: number
}

interface TeamSeries {
  targets: Map<string, QuarterTargets>
  items: Map<string, QuarterItems>
}

function expandTeam(team: TeamDef, s: TeamSeries): { weeks: RawWeek[]; surveyHeadcount: Map<string, number> } {
  const r = rng('weeks', team.id)
  const ref = PRODUCTIVITY_REFERENCE[team.function]
  const missing = new Set(WEEKS.filter((w, i) => i > 0 && i < WEEKS.length - 1 && rng('missing', team.id, w).next() < 0.01))
  const leaversByWeek = new Map<string, number>()
  for (const [qid, t] of s.targets) {
    const ws = (WEEKS_BY_Q.get(qid) ?? []).filter((w) => !missing.has(w))
    const rq = rng('leaver-weeks', team.id, qid)
    for (let i = 0; i < t.leavers && ws.length; i++) {
      const w = ws[Math.floor(rq.next() * ws.length)]
      leaversByWeek.set(w, (leaversByWeek.get(w) ?? 0) + 1)
    }
  }
  const nominal = team.nominalHeadcount
  let headcount = nominal
  const hires = new Map<number, number>()
  const rows: (RawWeek & { absNoise: number; prodNoise: number; csatNoise: number })[] = []
  const surveyHeadcount = new Map<string, number>()
  WEEKS.forEach((w, i) => {
    const h = Math.min(hires.get(i) ?? 0, Math.max(0, nominal + 1 - headcount))
    headcount += h
    const leavers = Math.min(leaversByWeek.get(w) ?? 0, Math.max(0, headcount - 1))
    const hc = headcount
    for (let k = 0; k < leavers; k++) {
      const lag = r.int(3, 8)
      hires.set(i + lag, (hires.get(i + lag) ?? 0) + 1)
    }
    headcount -= leavers
    const q = weekQuarter(w)
    const qd = quarterById(q)!
    if (w <= qd.surveyOpens && addDays(w, 7) > qd.surveyOpens) surveyHeadcount.set(q, hc)
    const scheduled = r1(hc * r.uniform(36.5, 38.5))
    const small = Math.sqrt(12 / Math.max(hc, 3))
    const month = Number(w.slice(5, 7))
    const absNoise = r.gauss(0, 0.8 * small) + (month === 1 ? 0.6 : 0) + (month === 12 ? 0.4 : 0)
    const prodNoise = r.gauss(0, 1.5 * small) + (month === 7 || month === 8 ? -0.8 : 0) + (month === 12 ? -1.2 : 0)
    const csatNoise = r.gauss(0, 1.5)
    if (missing.has(w)) return
    rows.push({
      teamId: team.id,
      weekStart: w,
      quarterId: q,
      headcount: hc,
      hires: h,
      voluntaryLeavers: leavers,
      scheduledHours: scheduled,
      absenceHours: 0,
      paidHours: scheduled,
      contactsHandled: 0,
      csatResponses: 0,
      csatScore: null,
      absNoise,
      prodNoise,
      csatNoise,
    })
  })
  // Each quarter's weekly rows add up exactly to its quarterly targets.
  for (const [qid, t] of s.targets) {
    const qs = rows.filter((x) => x.quarterId === qid)
    if (!qs.length) continue
    const sched = sum(qs.map((x) => x.scheduledHours))
    const absRates = qs.map((x) => t.absenteeism + x.absNoise)
    const shiftA = t.absenteeism - sum(absRates.map((a, i) => a * qs[i].scheduledHours)) / sched
    qs.forEach((x, i) => (x.absenceHours = r1((Math.max(0, absRates[i] + shiftA) * x.scheduledHours) / 100)))
    const raw = qs.map((x) => ((t.productivity + x.prodNoise) / 100) * ref * x.paidHours)
    const targetContacts = Math.round((t.productivity / 100) * ref * sum(qs.map((x) => x.paidHours)))
    const scale = targetContacts / sum(raw)
    let assigned = 0
    qs.forEach((x, i) => {
      x.contactsHandled = i === qs.length - 1 ? targetContacts - assigned : Math.round(raw[i] * scale)
      assigned += x.contactsHandled
      x.csatResponses = Math.max(0, Math.round(x.contactsHandled * 0.04))
    })
    const scored = qs.filter((x) => x.csatResponses > 0)
    const n = sum(scored.map((x) => x.csatResponses))
    const csatRaw = scored.map((x) => t.csat + x.csatNoise)
    const shiftC = n ? t.csat - sum(csatRaw.map((c, i) => c * scored[i].csatResponses)) / n : 0
    scored.forEach((x, i) => (x.csatScore = r2(clamp(csatRaw[i] + shiftC, 0, 100))))
  }
  return { weeks: rows.map(({ absNoise: _a, prodNoise: _p, csatNoise: _c, ...w }) => w), surveyHeadcount }
}

// ---------------------------------------------------------------- dataset
export interface DatasetIntervention extends RawIntervention {
  planted: boolean
}

export interface Dataset {
  teams: TeamDef[]
  weeks: RawWeek[]
  surveys: RawSurvey[]
  interventions: DatasetIntervention[]
  checkIns: CheckInPlan[]
  specs: InterventionSpec[]
}

function itemEffectWeight(iv: InterventionSpec, qid: string) {
  const q = quarterById(qid)!
  if (iv.start > q.surveyOpens) return 0
  if (iv.stopped && addDays(iv.stopped, 30) <= q.surveyOpens) return 0
  return clamp(daysBetween(iv.start, q.surveyOpens) / 21, 0, 1)
}

function outcomeEffectWeight(iv: InterventionSpec, qid: string) {
  const q = quarterById(qid)!
  const len = daysBetween(q.firstDay, q.lastDay) + 1
  const from = iv.start > q.firstDay ? iv.start : q.firstDay
  const to = iv.stopped && iv.stopped < q.lastDay ? iv.stopped : q.lastDay
  if (from > to) return 0
  return clamp((daysBetween(from, to) + 1 - 10) / len, 0, 1)
}

/** A few low-participation team-quarters (PRD Section 8: some below 60% or 50%). */
const LOW_RATES: Record<string, number> = {
  'T:2025Q2': 0.55,
  'Q:2026Q2': 0.58,
  'NN:2025Q3': 0.46,
  'J:2024Q3': 0.57,
  'GG:2026Q1': 0.48,
  'U:2025Q4': 0.6,
}

export function generate(): Dataset {
  const ordinary = ordinaryInterventions()
  const specs: InterventionSpec[] = [...PLANTED, ...ordinary]
  const params = new Map(TEAMS.map((t) => [t.id, teamParams(t)]))
  const allLoaded = new Set(ALL_DATA_QUARTERS)

  // Teams choose focus items where they score lower (PRD Section 8).
  const dips = new Map<string, number>()
  for (const s of specs) {
    const key = `${s.teamId}:${s.focus}`
    dips.set(key, Math.min(dips.get(key) ?? 0, s.focusDip ?? (s.planted ? -0.12 : -0.22)))
  }

  const series = new Map<string, TeamSeries>()
  for (const team of TEAMS) {
    const p = params.get(team.id)!
    const own = specs.filter((s) => s.teamId === team.id)
    const plantedOwn = PLANTED.filter((s) => s.teamId === team.id)
    const targets = new Map<string, QuarterTargets>()
    const items = new Map<string, QuarterItems>()
    for (const qid of ALL_DATA_QUARTERS) {
      const q = quarterById(qid)!
      const rq = rng('quarter', team.id, qid)
      const effect = (m: string) =>
        sum(own.map((s) => (s.focus === m ? s.effect.focus * itemEffectWeight(s, qid) * (m === 'Q11' || m === 'Q12' ? 0.5 : 1) : 0) + (s.outcome === m ? s.effect.outcome * outcomeEffectWeight(s, qid) : 0)))
      // A small lift after any carried-out plan (PRD Section 8).
      const lift = own.some((s) => !s.notCarriedOut && planQuarters(s.start, allLoaded).allAfter.includes(qid)) ? 0.03 : 0
      const turnoverRate = clamp(34 + p.out.turnover + SEASON.turnover[q.season] + effect('turnover'), 3, 140)
      const py = (team.nominalHeadcount * (WEEKS_BY_Q.get(qid)?.length ?? 13) * 7) / 365.25
      const fixedLeavers = plantedOwn.find((s) => s.leavers?.[qid] !== undefined)?.leavers?.[qid]
      targets.set(qid, {
        absenteeism: clamp(9.1 + p.out.absenteeism + SEASON.absenteeism[q.season] + companyShift('absenteeism', team.function, qid) + effect('absenteeism') + rq.gauss(0, 0.25), 1.5, 25),
        productivity: 104 + p.out.productivity + SEASON.productivity[q.season] + effect('productivity') + rq.gauss(0, 0.8),
        csat: clamp(78 + p.out.csat + SEASON.csat[q.season] + effect('csat') + rq.gauss(0, 0.6), 40, 98),
        leavers: fixedLeavers ?? rq.poisson((turnoverRate / 100) * py * (team.nominalHeadcount <= 4 ? 0.5 : 1)),
      })
      const override = plantedOwn.find((s) => s.rates?.[qid] !== undefined)?.rates?.[qid] ?? LOW_RATES[`${team.id}:${qid}`]
      const floor = Math.max(0.55, ...plantedOwn.map((s) => s.minRate ?? 0))
      const rate = override ?? clamp((q.season === 4 ? 0.8 : 0.72) + p.rate + rq.uniform(-0.08, 0.08), floor, 0.97)
      const means: Partial<Record<ItemId, number>> = {}
      const sds: Partial<Record<ItemId, number>> = {}
      for (const i of ITEM_IDS) {
        if (i === 'Q00' && q.season !== 4) continue
        const mu = ITEM_MEANS[i] + p.f + p.item[i] + (dips.get(`${team.id}:${i}`) ?? 0) + companyShift(i, team.function, qid) + effect(i) + lift
        sds[i] = r2(clamp(0.62 + 0.45 * (4.6 - mu) + rq.gauss(0, 0.05), 0.4, 1.15))
        means[i] = mu
      }
      items.set(qid, { means, sds, rate })
    }
    series.set(team.id, { targets, items })
  }

  const interventions: DatasetIntervention[] = specs.map((s) => ({
    id: s.id,
    teamId: s.teamId,
    type: s.type,
    otherName: s.otherName ?? null,
    playbookCategory: s.type === 'Other' ? (s.category ?? null) : s.type,
    focusItem: s.focus,
    outcome: s.outcome,
    startDate: s.start,
    loggedDate: addDays(s.start, s.loggedAfter),
    owner: s.owner,
    checkInWeeks: s.interval,
    stoppedDate: s.stopped ?? null,
    assessedFocusItem: s.focus,
    assessedOutcome: s.outcome,
    assessedStartDate: s.start,
    loggedDuringUse: false,
    planted: !!s.planted,
  }))
  const checkIns = specs.flatMap(checkInsFor)

  // Weekly rows and surveys; observed item means keep their sampling noise across rebuilds.
  const weeksByTeam = new Map<string, RawWeek[]>()
  const surveysByTeam = new Map<string, RawSurvey[]>()
  const observed = new Map<string, Partial<Record<ItemId, number>>>()
  const build = (team: TeamDef) => {
    const s = series.get(team.id)!
    const { weeks, surveyHeadcount } = expandTeam(team, s)
    weeksByTeam.set(team.id, weeks)
    const surveys: RawSurvey[] = []
    for (const qid of ALL_DATA_QUARTERS) {
      const it = s.items.get(qid)!
      const hc = surveyHeadcount.get(qid) ?? team.nominalHeadcount
      const responses = Math.min(hc, Math.round(it.rate * hc))
      const key = `${team.id}|${qid}`
      if (!observed.has(key)) {
        // Repeated surveys of the same people move less than independent samples would.
        const rq = rng('sampling', team.id, qid)
        observed.set(
          key,
          Object.fromEntries(Object.entries(it.means).map(([i, mu]) => [i, clamp((mu as number) + 0.78 * ((it.sds[i as ItemId] as number) / Math.sqrt(Math.max(responses, 1))) * rq.gauss(), 1, 5)])),
        )
      }
      const obs = observed.get(key)!
      const suppressed = responses < 4
      surveys.push({
        teamId: team.id,
        quarterId: qid,
        surveyType: quarterById(qid)!.season === 4 ? 'Annual' : 'Pulse',
        headcount: hc,
        responses,
        privacySuppressed: suppressed,
        means: Object.fromEntries(ITEM_IDS.map((i) => [i, suppressed || obs[i] === undefined ? null : r2(Math.min(obs[i] as number, 5))])),
        sds: Object.fromEntries(ITEM_IDS.map((i) => [i, suppressed || it.sds[i] === undefined ? null : (it.sds[i] as number)])),
      })
    }
    surveysByTeam.set(team.id, surveys)
  }
  TEAMS.forEach(build)

  const raw = (future: boolean): RawData => {
    const loaded = future ? FUTURE_LOADED : BASE_LOADED
    const date = future ? FUTURE_DATE : CURRENT_DATE
    return {
      teams: TEAMS,
      weeks: [...weeksByTeam.values()].flat().filter((w) => w.weekStart < date),
      surveys: [...surveysByTeam.values()].flat().filter((x) => loaded.has(x.quarterId)),
      interventions,
      checkIns: checkIns.map((c) => (c.recordedDate && c.recordedDate < date ? c : { ...c, recordedDate: null, response: null })),
      loadedQuarterIds: [...loaded],
      currentDate: date,
    }
  }

  // Exact planting (PRD Section 8): each after quarter = same-season baseline value + the
  // comparison group's change (Tier 3) or the company-wide shift (Tier 2) + the planted change.
  const zeroMean = (key: string, n: number, scale: number) => {
    const rz = rng('zero-mean', key)
    const xs = Array.from({ length: n }, () => rz.gauss(0, scale))
    const mu = mean(xs)
    return xs.map((x) => x - mu)
  }
  for (let pass = 0; pass < 4; pass++) {
    for (const p of PLANTED.filter((x) => x.exact)) {
      const future = !!p.expectAfterTwoQuarters
      const engine = new Engine(raw(future))
      const team = TEAMS.find((t) => t.id === p.teamId)!
      const plan = planQuarters(p.start, future ? FUTURE_LOADED : BASE_LOADED)
      const counts = (q: string) => engine.panel.counts(team.id, q, p.focus) && engine.panel.counts(team.id, q, p.outcome)
      const baseUsed = plan.baseline.filter(counts)
      const afterUsed = plan.after.filter(counts)
      if (baseUsed.length < 3 || afterUsed.length < 1) throw new Error(`${p.id}: not enough reportable quarters to plant (${baseUsed.length} baseline, ${afterUsed.length} after)`)
      const s = series.get(team.id)!
      const val = (t: string, q: string, m: string) => engine.panel.measure(t, q, m)!.value
      const setValue = (q: string, m: string, v: number) => {
        if (m.startsWith('Q')) observed.get(`${team.id}|${q}`)![m as ItemId] = clamp(v, 1, 5)
        else (s.targets.get(q)! as unknown as Record<string, number>)[m] = v
      }
      let comp: string[] = []
      if (p.exact === 'tier3') {
        const c = engine.comparisonFor(engine.interventions.get(p.id)!, baseUsed, afterUsed)
        comp = c.teamIds
        if (!c.inStep && comp.length && pass < 3) {
          // Keep the planted team in step with similar teams before the start: constant gap plus small noise.
          for (const m of [p.focus, p.outcome].filter((x) => x !== 'turnover')) {
            const gaps = baseUsed.map((q) => val(team.id, q, m) - mean(comp.map((t) => val(t, q, m))))
            const g = mean(gaps)
            const noise = zeroMean(`${p.id}:${m}:baseline`, baseUsed.length, m.startsWith('Q') ? 0.02 : 0.1)
            baseUsed.forEach((q, k) => setValue(q, m, mean(comp.map((t) => val(t, q, m))) + g + noise[k]))
          }
          build(team)
          continue
        }
      }
      const measures = p.exactMeasures ?? [p.focus, p.outcome]
      for (const m of measures.filter((x) => x !== 'turnover')) {
        const effect = m === p.focus ? p.effect.focus : p.effect.outcome
        const pairs = afterUsed.filter((a) => plan.pairs[a] && baseUsed.includes(plan.pairs[a]))
        const noise = zeroMean(`${p.id}:${m}`, pairs.length, m.startsWith('Q') ? 0.03 : 0.25)
        pairs.forEach((a, k) => {
          const b = plan.pairs[a]
          const move = comp.length ? mean(comp.map((t) => val(t, a, m) - val(t, b, m))) : companyShift(m, team.function, a) - companyShift(m, team.function, b)
          setValue(a, m, val(team.id, b, m) + move + effect + noise[k])
        })
      }
      build(team)
    }
  }

  return {
    teams: TEAMS,
    weeks: [...weeksByTeam.values()].flat(),
    surveys: [...surveysByTeam.values()].flat(),
    interventions,
    checkIns,
    specs,
  }
}

/** Engine input for a given set of loaded quarters and current date. */
export function rawFromDataset(ds: Dataset, loaded: string[], currentDate: string): RawData {
  const set = new Set(loaded)
  return {
    teams: ds.teams,
    weeks: ds.weeks.filter((w) => w.weekStart < currentDate),
    surveys: ds.surveys.filter((s) => set.has(s.quarterId)),
    interventions: ds.interventions,
    checkIns: ds.checkIns.map((c) => (c.recordedDate && c.recordedDate < currentDate ? c : { ...c, recordedDate: null, response: null })),
    loadedQuarterIds: loaded,
    currentDate,
  }
}
