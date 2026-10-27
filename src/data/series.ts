// Seeded generator for team-quarter aggregates (PRD Section 8). Team-level only:
// no person-level fields exist anywhere in the demo. Planted changes are applied so that
// season-paired before/after and comparison-group differences equal each spec exactly.
import type { Intervention, ItemId, MeasureId, Series, Team, TeamQuarterData } from '../types'
import { ITEMS, ORG, QUARTERS, TEAMS } from './org'
import { INTERVENTIONS } from './interventions'
import { planQuarters } from '../lib/periods'

const hash = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
const rng = (seed: string) => {
  let a = hash(seed)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5
  }
}

const ITEM_MEANS: Record<ItemId, number> = {
  Q00: 4.54, Q01: 4.7, Q02: 4.4, Q03: 4.42, Q04: 4.3, Q05: 4.58, Q06: 4.4,
  Q07: 4.42, Q08: 4.52, Q09: 4.62, Q10: 4.18, Q11: 4.44, Q12: 4.52,
}
const ITEM_IDS = ITEMS.map((i) => i.id)
const QIDX = Object.fromEntries(QUARTERS.map((q, i) => [q.id, i]))
const SCHEDULING_CHANGE = QIDX['2026Q1']

/** Company-wide scheduling change from January 2026 (PRD Section 8). */
export const companyShift = (m: MeasureId, team: Team, qi: number) => {
  if (qi < SCHEDULING_CHANGE) return 0
  if (m === 'absenteeism') return -2.3
  if (m === 'Q02' && team.function === 'Customer service') return 0.35
  return 0
}

const NOISE: Partial<Record<MeasureId, number>> = { turnover: 7, absenteeism: 0.9, productivity: 2.6, csat: 2.2 }
const SPREAD: Partial<Record<MeasureId, number>> = { turnover: 9, absenteeism: 1.4, productivity: 5, csat: 5 }

/** Teams choose focus items where they score lowest, so those start below the company level. */
const FOCUS_OFFSET = new Set(INTERVENTIONS.map((iv) => `${iv.teamId}:${iv.focusItem}`))

function baseSeries(team: Team, m: MeasureId): number[] {
  const r = rng(`${team.id}:${m}`)
  const offset = r() * (SPREAD[m] ?? 0.3) - (FOCUS_OFFSET.has(`${team.id}:${m}`) ? 0.34 : 0)
  return QUARTERS.map((q, qi) => {
    const n = r() * (NOISE[m] ?? 0.12)
    let v: number
    if (m === 'turnover') v = 34 + offset + (q.season === 3 ? 2.5 : q.season === 1 ? -1.5 : 0) + n
    else if (m === 'absenteeism') v = 9.1 + offset + (q.season === 1 ? 0.5 : 0) + n
    else if (m === 'productivity') v = 104 + offset + n
    else if (m === 'csat') v = 78 + offset + n
    else v = ITEM_MEANS[m as ItemId] + offset + n
    return v + companyShift(m, team, qi)
  })
}

const zeroMean = (seed: string, n: number, scale: number) => {
  const r = rng(seed)
  const raw = Array.from({ length: n }, () => r() * scale)
  const mean = raw.reduce((a, b) => a + b, 0) / (n || 1)
  return raw.map((x) => x - mean)
}

const clampItem = (v: number) => Math.min(4.95, Math.max(1, v))

/** Response-rate overrides used by planted stories (team → quarter index → rate). */
const RATE_OVERRIDES: Record<string, Record<number, number>> = {
  D: { 3: 0.55 },
  Q: { 10: 0.58 },
  L: { 6: 0.6, 7: 0.6, 9: 0.6 },
  U: { 2: 0.8, 3: 0.8, 4: 1, 5: 0.8, 6: 0.8, 7: 0.8, 8: 1, 9: 0.8, 10: 0.8, 11: 0.8 },
}

export interface ComparisonSeries {
  interventionId: string
  measures: Partial<Record<MeasureId, Series>>
}

function generate() {
  const raw: Record<string, Record<string, number[]>> = {}
  for (const team of TEAMS) {
    raw[team.id] = {}
    for (const m of [...ITEM_IDS, 'turnover', 'absenteeism', 'productivity', 'csat'] as MeasureId[]) raw[team.id][m] = baseSeries(team, m)
  }

  const comparison: Record<string, ComparisonSeries> = {}
  const scaleFor = (m: MeasureId) => (m.startsWith('Q') ? 0.1 : (NOISE[m] ?? 1) * 0.6)

  for (const iv of INTERVENTIONS as Intervention[]) {
    const team = TEAMS.find((t) => t.id === iv.teamId)!
    const plan = planQuarters(iv.startDate)
    const usable = plan.after
    const tier3 = iv.spec.comparisonTeams >= ORG.comparisonMinimum && iv.spec.comparisonInStep
    comparison[iv.id] = { interventionId: iv.id, measures: {} }

    for (const [role, m] of [['focus', iv.focusItem], ['outcome', iv.outcome]] as const) {
      const series = raw[team.id][m]
      const effect = iv.spec.effect[role]
      const noise = zeroMean(`${iv.teamId}:${m}:after`, Math.min(4, usable.length), scaleFor(m) * 0.5)
      // Comparison-group average: moves in step with the team during the baseline.
      const r = rng(`${iv.teamId}:${m}:comparison`)
      const offset = m.startsWith('Q') ? -0.06 + r() * 0.1 : r() * (SPREAD[m] ?? 1) * 0.3
      const comp: Series = QUARTERS.map(() => null)
      plan.baseline.forEach((qid) => {
        const i = QIDX[qid]
        if (i !== undefined) comp[i] = series[i] + offset + r() * scaleFor(m) * 0.15
      })
      ;[...plan.after, ...plan.later].forEach((qid, k) => {
        const i = QIDX[qid]
        const pair = plan.pairs[qid]
        if (i === undefined || !pair || QIDX[pair] === undefined) return
        const pi = QIDX[pair]
        const shift = companyShift(m, team, i) - companyShift(m, team, pi)
        const compDrift = (m.startsWith('Q') ? 0.03 : m === 'turnover' ? -0.6 : 0.2) + r() * scaleFor(m) * 0.2
        const nz = k < noise.length ? noise[k] : 0
        if (tier3) {
          comp[i] = (comp[pi] as number) + shift + compDrift
          series[i] = series[pi] + ((comp[i] as number) - (comp[pi] as number)) + effect + nz
        } else {
          series[i] = series[pi] + shift + effect + nz
        }
      })
      plan.skipped.forEach((qid) => {
        const i = QIDX[qid]
        if (i !== undefined && tier3) comp[i] = series[i] + offset
      })
      if (tier3) comparison[iv.id].measures[m] = comp
    }
  }

  const data: Record<string, TeamQuarterData> = {}
  for (const team of TEAMS) {
    const r = rng(`${team.id}:response`)
    const responses = QUARTERS.map((q, i) => {
      const base = q.season === 4 ? 0.8 : 0.72
      const rate = RATE_OVERRIDES[team.id]?.[i] ?? Math.min(0.95, Math.max(0.66, base + r() * 0.16))
      return Math.round(team.members * rate)
    })
    const responseRate = responses.map((n) => n / team.members)
    const privacyOk = team.members >= ORG.privacyMinimum
    const measures = {} as Record<MeasureId, Series>
    for (const id of ITEM_IDS) {
      measures[id] = raw[team.id][id].map((v, i) => {
        if (responses[i] < ORG.privacyMinimum) return null
        if (id === 'Q00' && QUARTERS[i].season !== 4) return null
        return clampItem(v)
      })
    }
    for (const m of ['turnover', 'absenteeism', 'productivity', 'csat'] as MeasureId[]) {
      measures[m] = raw[team.id][m].map((v) => (privacyOk ? Math.max(0, v) : null))
    }
    measures.engagement = QUARTERS.map((_, i) => {
      const vals = ITEM_IDS.filter((x) => x !== 'Q00').map((x) => measures[x][i])
      return vals.some((v) => v === null) ? null : (vals as number[]).reduce((a, b) => a + b, 0) / vals.length
    })
    measures.response = responseRate.map((v, i) => (privacyOk && responses[i] >= ORG.privacyMinimum ? v * 100 : null))
    data[team.id] = { teamId: team.id, responses: privacyOk ? responses : responses.map(() => 0), responseRate, measures }
  }
  return { data, comparison }
}

const generated = generate()
export const TEAM_DATA = generated.data
export const COMPARISON = generated.comparison
export const quarterIndex = QIDX
