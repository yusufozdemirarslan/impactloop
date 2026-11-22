// Leadership summaries (FR-12): one quarter's facts for the requester's units, every figure covering at
// least 4 teams, no team, person or money anywhere, rechecked connecting wording, frozen approvals,
// approved-only reading for leaders, a downloadable one-page copy, and role limits (Section 4).
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quarterById } from '../../shared/calendar'
import { addDays, daysBetween, formatDate } from '../../shared/dates'
import { SYNTHETIC_NOTICE } from '../../shared/domain'
import { summaryVersion } from '../../shared/summaries'
import { addAccount, EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm } from '../helpers/fake-llm'
import { ANY_TEAM } from '../helpers/teams'

const TEAM_NAME = ANY_TEAM
const MONEY = /[$€£¥]|\b(?:USD|EUR|GBP|dollars?)\b/i
const LABELS = ['Meaningful improvement', 'No meaningful change', 'Mixed result', 'Decline']
const PARTS = ['intro', 'results', 'caveats', 'closing'] as const
const EXPAND = 'Expand to similar teams, or continue'
const MIN_TEAMS = 4

type Wording = Record<(typeof PARTS)[number], string>

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let hrbp2: Client
let leader: Client
let people: { name: string; role: string; email: string }[]
let hrbpName: string
let currentDate: string
let loadedThrough: string
/** Interventions each HR business partner can see, with their current assessments. */
let mine: any[]
let theirs: any[]
/** Menu type each intervention counts under (blank for uncategorized "Other" entries). */
let category: Map<string, string | null>

/**
 * A new summary's wording is an AI request, so it counts toward the account's AI request limits (server/ratelimit.ts):
 * this file requests far more summaries in a minute than the default 20, and the limits are not what it tests.
 */
const LIMITS = { aiRateLimitPerMinute: 1_000 }

beforeAll(async () => {
  // The default fake model answers JSON-schema requests with '{}', so the rule-based template wording applies.
  app = await startApp({ llm: new FakeLlm(), cfg: LIMITS })
  hrbp = await app.as(EMAIL.hrbp)
  hrbp2 = await app.as(EMAIL.hrbp2)
  leader = await app.as(EMAIL.leader)
  people = await app.db.user.findMany({ select: { name: true, role: true, email: true } })
  hrbpName = people.find((p) => p.email === EMAIL.hrbp)!.name
  const meta = (await hrbp.get('/api/meta')).json
  currentDate = meta.currentDate
  loadedThrough = meta.loadedThrough.id
  mine = (await hrbp.get('/api/interventions')).json.interventions
  theirs = (await hrbp2.get('/api/interventions')).json.interventions
  category = new Map((await app.db.intervention.findMany({ select: { id: true, playbookCategory: true } })).map((iv) => [iv.id, iv.playbookCategory]))
})
afterAll(async () => app?.close())

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const fig = (n: number) => (n >= MIN_TEAMS ? n : null)
const teamsOf = (rows: { teamId: string }[]) => new Set(rows.map((r) => r.teamId)).size

/** Every key anywhere in a JSON value. */
function keysDeep(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) keysDeep(x, out)
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.add(k)
      keysDeep(x, out)
    }
  return out
}

/** Every number in a JSON value (as a number, as a percentage, or written inside a string). */
function numbersOf(v: unknown, out: number[] = []): number[] {
  if (typeof v === 'number') out.push(v, v * 100)
  else if (typeof v === 'string') for (const m of v.matchAll(/\d+(?:\.\d+)?/g)) out.push(Number(m[0]))
  else if (Array.isArray(v)) {
    out.push(v.length)
    for (const x of v) numbersOf(x, out)
  } else if (v && typeof v === 'object') for (const x of Object.values(v)) numbersOf(x, out)
  return out
}

/** A JSON value with numbers rounded to 9 places and confidence and tier lists sorted, so summation order does not matter. */
function normalized(v: unknown, key?: string): unknown {
  if (typeof v === 'number') return Math.round(v * 1e9) / 1e9
  if (Array.isArray(v)) return key === 'confidences' || key === 'tiers' ? [...v].sort() : v.map((x) => normalized(x))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalized(x, k)]))
  return v
}

/** A number above 12 that appears nowhere in the facts. */
const numberNotIn = (facts: unknown) => [913, 787, 659, 541, 433, 317].find((n) => numbersOf(facts).every((a) => Math.abs(a - n) > 1))!

/** People named in a text: any full name or name part (3+ letters) from the users table. */
const peopleIn = (text: string) => people.flatMap((p) => [p.name, ...p.name.split(/\s+/).filter((w) => w.length > 2)]).filter((n) => new RegExp(`\\b${n}\\b`).test(text))

/** Connecting wording that should pass the recheck: plain, non-causal, and using only the facts' figures. */
/** The download's section headings, in the screen's order (LeadershipSummaryPage, Sheet). */
const SECTIONS = ['What was tried and completed', 'Verdicts by intervention type', 'What improved, what did not, and what to do next', 'Voluntary turnover by quarter', 'Follow-through by unit', 'Main caveats']

function goodWording(f: any): Wording {
  const improved = f.verdictCounts.find((v: any) => v.label === 'Meaningful improvement')?.teams
  return {
    intro: `This summary covers interventions started by the end of ${f.quarterLabel} across ${f.teamsCovered} teams. Each figure covers at least 4 teams and names no team or person.`,
    results: `Meaningful improvements coincided with interventions on ${improved ?? 'several'} teams, alongside results that showed no meaningful change.`,
    caveats: 'These results describe what coincided with each intervention and are not proof. Teams that chose an intervention may differ from teams that did not.',
    closing: 'Teams and managers decide what to do next, using these results in their team reviews.',
  }
}

const draft = async (c: Client = hrbp, body: Record<string, unknown> = {}) => {
  const r = await c.post('/api/summaries', body)
  expect(r.status).toBe(201)
  return r.json
}

/** A summary with valid wording, approved by the HR business partner who requested it. */
async function approved(c: Client = hrbp) {
  const s = await draft(c)
  expect((await c.patch(`/api/summaries/${s.id}`, { wording: goodWording(s.facts) })).status).toBe(200)
  const a = await c.post(`/api/summaries/${s.id}/approve`)
  expect(a.status).toBe(200)
  return a.json
}

/** Section 7: the leadership-summary recommendation(s) the rule allows for one type's verdicts. */
function allowedRecommendations(verdicts: any[]): string[] {
  const expand = verdicts.filter((r) => r.assessment.nextStep === EXPAND).length
  const nmc = verdicts.filter((r) => r.assessment.label === 'No meaningful change').length
  const highOrModerate = verdicts.filter((r) => r.assessment.confidence !== 'Low')
  if (expand > nmc && !highOrModerate.some((r) => r.assessment.label === 'Decline')) return ['Consider expanding']
  const noGain = (r: any) => r.assessment.label === 'No meaningful change' || r.assessment.label === 'Decline'
  // "all show no meaningful change or decline": all High/Moderate verdicts, or all verdicts of the type.
  const allStrong = highOrModerate.length > 0 && highOrModerate.every(noGain)
  const allVerdicts = highOrModerate.length > 0 && verdicts.every(noGain)
  return [...new Set([allStrong ? 'Review or retire' : 'Keep testing', allVerdicts ? 'Review or retire' : 'Keep testing'])]
}

describe('FR-12 leadership summary', () => {
  it('creates a Draft for the latest quarter with facts for the requester’s units only', async () => {
    const s = await draft()
    expect(s.status).toBe('Draft')
    expect(s.quarterId).toBe(loadedThrough)
    expect(s.quarterId).toBe('2026Q3')
    expect(s.quarterLabel).toBe('Q3 2026')
    expect(s.approvedAt).toBeNull()
    expect(s.approvedBy).toBeNull()
    const ALL_UNITS = ['Ashford Center', 'Bellmont Center', 'Carrow Center', 'Dunmore Center']
    expect(s.units).toEqual(ALL_UNITS)
    const f = s.facts
    expect(f.quarterId).toBe('2026Q3')
    expect(f.units).toEqual(ALL_UNITS)
    expect(f.teamsCovered).toBe(48)
    expect(f.followThrough.map((u: any) => u.unit)).toEqual(ALL_UNITS)
    expect(f.verdictCounts.map((v: any) => v.label)).toEqual(LABELS)
    expect(f.caveats.some((c: string) => /not proof/i.test(c))).toBe(true)
    // Acceptance scenario 5: Mortgage Servicing's HR business partner gets the summary recorded in the data guide.
    expect(normalized(f)).toEqual(normalized(JSON.parse(readFileSync('data/ground_truth.json', 'utf8')).acceptance_scenario_5_summary.facts))

    // Every intervention started by the quarter's end in these units, with its current verdict.
    const lastDay = quarterById('2026Q3')!.lastDay
    const rows = mine.filter((iv) => !iv.loggedDuringUse && iv.startDate <= lastDay)
    expect(f.started).toBe(rows.length)
    expect(f.startedTeams).toBe(teamsOf(rows))
    for (const v of f.verdictCounts) expect(v.teams, v.label).toBe(fig(teamsOf(rows.filter((r) => r.assessment.label === v.label))))

    // The other HR business partner's summary covers their units instead.
    const other = await draft(hrbp2)
    expect(other.units).toEqual(['Carrow Center', 'Dunmore Center'])
    expect(other.facts.teamsCovered).toBe(24)
    const theirRows = theirs.filter((iv) => !iv.loggedDuringUse && iv.startDate <= lastDay)
    expect(other.facts.started).toBe(theirRows.length)
    for (const v of other.facts.verdictCounts) expect(v.teams, v.label).toBe(fig(teamsOf(theirRows.filter((r) => r.assessment.label === v.label))))
  })

  it('covers one chosen quarter whose data has arrived, with interventions started by its end', async () => {
    const s = await draft(hrbp, { quarterId: '2026Q1' })
    expect(s.quarterId).toBe('2026Q1')
    expect(s.facts.quarterId).toBe('2026Q1')
    const lastDay = quarterById('2026Q1')!.lastDay
    const rows = mine.filter((iv) => !iv.loggedDuringUse && iv.startDate <= lastDay)
    expect(rows.length).toBeLessThan(mine.length)
    expect(s.facts.started).toBe(rows.length)
    expect(s.facts.startedTeams).toBe(fig(teamsOf(rows)))
    const quarters = s.facts.turnoverByQuarter.map((t: any) => t.quarter)
    expect(quarters[0]).toBe('2023Q4')
    expect(quarters[quarters.length - 1]).toBe('2026Q1')
    // A prepared quarter that has not been added yet cannot be summarized.
    expect((await hrbp.post('/api/summaries', { quarterId: '2026Q4' })).status).toBe(400)
  })

  it('shows each figure only when it covers at least 4 teams', async () => {
    const f = (await draft()).facts
    const lastDay = quarterById(f.quarterId)!.lastDay
    const rows = mine.filter((iv) => !iv.loggedDuringUse && iv.startDate <= lastDay)

    // Verdict and completion counts are numbers of teams, hidden below 4.
    for (const v of f.verdictCounts) expect(v.teams, v.label).toBe(fig(teamsOf(rows.filter((r) => r.assessment.label === v.label))))
    for (const c of f.completion) expect(c.teams, c.label).toBe(fig(teamsOf(rows.filter((r) => r.status !== 'Stopped' && r.assessment.completion === c.label))))
    expect(f.verdictCounts.some((v: any) => v.teams === null)).toBe(true)

    // By type: started, completed and verdict teams; tiers, confidences, counts and a recommendation only for types with verdicts from 4+ teams.
    expect(f.byType.map((t: any) => t.type)).toEqual(['Weekly one-on-ones', 'Recognition routine', 'Coaching', 'Workload rebalancing', 'Work-schedule redesign'])
    for (const t of f.byType) {
      const rs = rows.filter((r) => category.get(r.id) === t.type)
      const verdicts = rs.filter((r) => r.assessment.state === 'verdict')
      const qualifies = teamsOf(verdicts) >= MIN_TEAMS
      expect(t.started, t.type).toBe(fig(teamsOf(rs)))
      expect(t.completedTeams, t.type).toBe(fig(teamsOf(rs.filter((r) => r.assessment.completion === 'Carried out'))))
      if (!qualifies) {
        expect(t.verdictTeams, t.type).toBeNull()
        expect(t.counts, t.type).toBeNull()
        expect(t.tiers, t.type).toEqual([])
        expect(t.confidences, t.type).toEqual([])
        expect(t.recommendation, t.type).toBeNull()
      } else {
        // Each count is a figure (B04): a type's counts, and their total, show only when every one covers no team or at
        // least 4 teams.
        const each = LABELS.map((l) => teamsOf(verdicts.filter((r) => r.assessment.label === l)))
        if (each.some((n) => n > 0 && n < MIN_TEAMS)) expect(t.counts, t.type).toBeNull()
        if (t.counts) {
          expect(t.verdictTeams, t.type).toBe(teamsOf(verdicts))
          for (const l of LABELS) expect(t.counts[l], `${t.type} ${l}`).toBe(verdicts.filter((r) => r.assessment.label === l).length)
        } else expect(t.verdictTeams, t.type).toBeNull()
        expect([...t.tiers].sort()).toEqual([...new Set(verdicts.map((r) => r.assessment.tier))].sort())
        expect([...t.confidences].sort()).toEqual([...new Set(verdicts.map((r) => r.assessment.confidence))].sort())
        expect(allowedRecommendations(verdicts), t.type).toContain(t.recommendation)
      }
      // Outcome change against similar teams: Tier 3 verdicts only, from at least 4 teams.
      const tier3 = verdicts.filter((r) => r.assessment.tier === 3)
      if (t.outcomeChange) {
        const lines = tier3.map((r) => ({ teamId: r.teamId, line: r.assessment.lines.find((l: any) => l.role === 'Intended outcome') })).filter((x) => x.line?.measure === t.outcomeChange.measure)
        expect(t.outcomeChange.teams).toBeGreaterThanOrEqual(MIN_TEAMS)
        expect(teamsOf(lines), t.type).toBeGreaterThanOrEqual(MIN_TEAMS)
        expect(t.outcomeChange.value).toBeCloseTo(mean(lines.map((x) => x.line.estimate)), 9)
      } else {
        // No intended-outcome measure has Tier 3 verdicts from 4 or more teams.
        const perMeasure = new Map<string, Set<string>>()
        for (const r of tier3) {
          const line = r.assessment.lines.find((l: any) => l.role === 'Intended outcome')
          if (line) perMeasure.set(line.measure, (perMeasure.get(line.measure) ?? new Set<string>()).add(r.teamId))
        }
        for (const [measure, teams] of perMeasure) expect(teams.size, `${t.type} ${measure}`).toBeLessThan(MIN_TEAMS)
      }
    }
    expect(f.byType.some((t: any) => t.recommendation !== null)).toBe(true)
    // In an earlier quarter, a type with verdicts from fewer than 4 teams gets no counts, tiers, confidences or recommendation.
    const thin = (await draft(hrbp, { quarterId: '2025Q3' })).facts.byType.filter((t: any) => t.recommendation === null)
    expect(thin.length).toBeGreaterThan(0)
    for (const t of thin) expect(t, t.type).toMatchObject({ counts: null, tiers: [], confidences: [], recommendation: null })

    // Follow-through by unit: on-time and carried-out shares, each shown only when it comes from 4+ teams.
    const recorded = await app.db.checkIn.findMany({ where: { recordedDate: { not: null, lte: lastDay } }, select: { interventionId: true, dueDate: true, recordedDate: true } })
    const teamOf = new Map(rows.map((r) => [r.id as string, r.teamId as string]))
    for (const u of f.followThrough) {
      const rs = rows.filter((r) => r.unitName === u.unit)
      expect(u.teams, u.unit).toBe(fig(teamsOf(rs)))
      const rec = recorded.filter((c) => rs.some((r) => r.id === c.interventionId))
      const recTeams = new Set(rec.map((c) => teamOf.get(c.interventionId))).size
      if (u.onTimeShare === null) expect(u.teams === null || recTeams < MIN_TEAMS, u.unit).toBe(true)
      else {
        expect(recTeams, u.unit).toBeGreaterThanOrEqual(MIN_TEAMS)
        expect(u.onTimeShare, u.unit).toBeCloseTo(rec.filter((c) => daysBetween(c.dueDate, c.recordedDate!) <= 7).length / rec.length, 9)
      }
      const assessed = rs.filter((r) => r.assessment.completion !== 'Not yet assessed' && r.status !== 'Stopped')
      if (u.carriedOutShare === null) expect(u.teams === null || teamsOf(assessed) < MIN_TEAMS, u.unit).toBe(true)
      else {
        expect(teamsOf(assessed), u.unit).toBeGreaterThanOrEqual(MIN_TEAMS)
        expect(u.carriedOutShare, u.unit).toBeCloseTo(assessed.filter((r) => r.assessment.completion === 'Carried out').length / assessed.length, 9)
      }
    }
    expect(f.followThrough.every((u: any) => u.onTimeShare !== null && u.carriedOutShare !== null)).toBe(true)

    // Turnover by quarter: the average of the units' reportable teams, shown only with 4 or more.
    const unitTeams: string[] = (await hrbp.get('/api/teams')).json.teams.map((x: any) => x.team.id)
    const trends = await Promise.all(unitTeams.map(async (id) => (await hrbp.get(`/api/teams/${id}/trend?measure=turnover`)).json.points as { period: string; value: number | null }[]))
    expect(unitTeams).toHaveLength(48)
    for (const point of f.turnoverByQuarter) {
      const vals = trends.map((pts) => pts.find((p) => p.period === point.quarter)?.value).filter((v): v is number => typeof v === 'number')
      if (vals.length >= MIN_TEAMS) expect(point.value, point.quarter).toBeCloseTo(mean(vals), 9)
      else expect(point.value, point.quarter).toBeNull()
    }
  })

  it('keeps follow-through shares to at least 4 teams in summaries for earlier quarters too', async () => {
    const quarters: string[] = (await hrbp.get('/api/meta')).json.quarters.map((q: any) => q.id)
    const ivs = await app.db.intervention.findMany({ select: { id: true, teamId: true, startDate: true, assessedStartDate: true, stoppedDate: true, loggedDuringUse: true, team: { select: { unit: { select: { name: true } } } } } })
    const firstRecorded = new Map<string, string>()
    for (const c of await app.db.checkIn.findMany({ where: { recordedDate: { not: null } }, select: { interventionId: true, recordedDate: true } })) {
      const prev = firstRecorded.get(c.interventionId)
      if (!prev || c.recordedDate! < prev) firstRecorded.set(c.interventionId, c.recordedDate!)
    }
    const problems: string[] = []
    for (const qid of quarters) {
      const f = (await draft(hrbp, { quarterId: qid })).facts
      const q = quarterById(qid)!
      // Verdicts as of that quarter: the current date then was the day its data arrived.
      const asOf = qid === loadedThrough || q.arrives > currentDate ? currentDate : q.arrives
      if (f.started !== null && (f.startedTeams === null || f.startedTeams < MIN_TEAMS)) problems.push(`${qid}: ${f.started} interventions shown from ${f.startedTeams ?? 'fewer than 4'} teams`)
      for (const v of [...f.verdictCounts, ...f.completion]) if (v.teams !== null && v.teams < MIN_TEAMS) problems.push(`${qid} ${v.label}: ${v.teams} teams`)
      for (const t of f.byType) for (const n of [t.started, t.completedTeams, t.verdictTeams, t.outcomeChange?.teams ?? null]) if (n !== null && n < MIN_TEAMS) problems.push(`${qid} ${t.type}: ${n} teams`)
      for (const u of f.followThrough) {
        const rs = ivs.filter((iv) => iv.team.unit.name === u.unit && !iv.loggedDuringUse && iv.startDate <= q.lastDay)
        // On-time share: teams with a check-in recorded by the quarter's end.
        const withCheckIns = teamsOf(rs.filter((iv) => (firstRecorded.get(iv.id) ?? '9999-12-31') <= q.lastDay))
        // Carried-out share: teams with an intervention that had an after quarter by then and was not stopped.
        const assessed = teamsOf(rs.filter((iv) => addDays(iv.assessedStartDate, 42) <= q.surveyOpens && !(iv.stoppedDate && iv.stoppedDate <= asOf)))
        if (u.teams !== null && u.teams < MIN_TEAMS) problems.push(`${qid} ${u.unit}: ${u.teams} teams`)
        if (u.onTimeShare !== null && withCheckIns < MIN_TEAMS) problems.push(`${qid} ${u.unit}: on-time share ${u.onTimeShare} comes from ${withCheckIns} team(s)`)
        if (u.carriedOutShare !== null && assessed < MIN_TEAMS) problems.push(`${qid} ${u.unit}: carried-out share ${u.carriedOutShare} comes from ${assessed} team(s)`)
      }
    }
    expect(problems).toEqual([])
  })

  it('names no team or person and shows no money figures in its facts', async () => {
    for (const c of [hrbp, hrbp2]) {
      for (const body of [{}, { quarterId: '2025Q4' }]) {
        const f = (await draft(c, body)).facts
        const text = JSON.stringify(f)
        expect(text).not.toMatch(TEAM_NAME)
        expect(text).not.toMatch(/\bIL-\d{4}\b/)
        expect(text).not.toMatch(MONEY)
        expect(peopleIn(text)).toEqual([])
        expect([...keysDeep(f)].filter((k) => /^(teamId|teamName|teamIds|interventionId|manager|owner)$/i.test(k))).toEqual([])
      }
    }
  })

  it('drafts all four parts of the connecting wording from the rule-based template when the AI gives nothing usable', async () => {
    const s = await draft()
    for (const part of PARTS) {
      expect(typeof s.wording[part], part).toBe('string')
      expect(String(s.wording[part] ?? '').trim().length, part).toBeGreaterThan(0)
    }
    const text = JSON.stringify(s.wording)
    expect(text).not.toMatch(TEAM_NAME)
    expect(text).not.toMatch(MONEY)
    expect(text).not.toMatch(/\b(caused|proved|because of|due to|led to|drove|resulted in)\b/i)
  })

  it('rechecks edited wording: a team, a person, money, causal words or a number not in the facts returns 422 with problems', async () => {
    const s = await draft()
    const good = goodWording(s.facts)
    const managerName = people.find((p) => p.email === EMAIL.manager)!.name
    const bogus = numberNotIn(s.facts)
    const bad: [string, Partial<Wording>][] = [
      ['a team name', { results: 'Weekly one-on-ones on Mortgage Servicing coincided with lower turnover.' }],
      ['a person’s name', { intro: `${managerName} asked for this summary of the quarter.` }],
      ['a first name alone', { closing: `${hrbpName.split(' ')[0]} recommends wider use of coaching.` }],
      ['a dollar figure', { closing: 'Wider use of coaching would save about $12,000 a quarter.' }],
      ['"caused"', { results: 'Coaching caused higher customer satisfaction on several teams.' }],
      ['"led to"', { results: 'Weekly one-on-ones led to lower turnover.' }],
      ['a number not in the facts', { results: `Meaningful improvements coincided with interventions on ${bogus} teams.` }],
      // Counts below 4 never show, in digits or words, nor a type's counts that B04 hides (FU-01, D87).
      ['a count below 4 in words', { results: 'One team showed a decline after weekly one-on-ones.' }],
      ['a count below 4 in digits', { results: 'Weekly one-on-ones coincided with 1 decline.' }],
      ['a type’s hidden count', { results: 'Coaching coincided with 4 meaningful improvements.' }],
    ]
    for (const [what, part] of bad) {
      const r = await hrbp.patch(`/api/summaries/${s.id}`, { wording: { ...good, ...part } })
      expect(r.status, what).toBe(422)
      expect(Array.isArray(r.json.problems), what).toBe(true)
      expect(r.json.problems.length, what).toBeGreaterThan(0)
      for (const p of r.json.problems) expect(typeof p, what).toBe('string')
    }
    // Nothing was saved, and the same wording without the problem passes.
    expect((await hrbp.get(`/api/summaries/${s.id}`)).json.wording).toEqual(s.wording)
    expect((await hrbp.patch(`/api/summaries/${s.id}`, { wording: good })).status).toBe(200)
  })

  it('sends facts stored before B04 only as its rule allows, on screen and in the download, and keeps an approved one’s wording and approval (FU-02, D87)', async () => {
    // As db/impactloop.db holds them: "1 decline" and each type's total, from before B04 (D78).
    const before = readFileSync('tests/helpers/summary-facts-before-b04.json', 'utf8')
    const jordan = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })
    const at = new Date(`${currentDate}T12:00:00.000Z`)
    const old = JSON.parse(before)
    const template = {
      intro: `This summary covers interventions started by the end of Q3 2026 in ${old.units.slice(0, -1).join(', ')} and ${old.units.at(-1)}. Each figure covers at least 4 teams and names no team or person.`,
      results: 'Meaningful improvements coincided with interventions on 15 teams, alongside results that showed no meaningful change.',
      caveats: 'These results describe what coincided with each intervention. They are not proof, and teams that chose an intervention may differ from teams that did not.',
      closing: 'Teams and managers decide what to do next, using these results in their team reviews.',
    }
    // The model drafted this one before B04, with each type's total.
    const totals = { ...template, results: 'Work-schedule redesign coincided with 13 teams in the reviewed verdict group, recognition routine and coaching with 10 each, workload rebalancing with 9, and weekly one-on-ones with 8.' }
    const base = { quarterId: '2026Q3', unitIds: JSON.stringify(old.units), facts: before, requestedById: jordan.id, createdAt: at }
    const approvedRow = await app.db.leadershipSummary.create({ data: { ...base, status: 'Approved', wording: JSON.stringify(template), approvedById: jordan.id, approvedAt: at } })
    const draftRow = await app.db.leadershipSummary.create({ data: { ...base, status: 'Draft', wording: JSON.stringify(totals) } })
    const typeFigures = /\b\d+ (?:decline|mixed result|meaningful improvement|no meaningful change)\b|from \d+ teams/
    try {
      const listed = (await hrbp.get('/api/summaries')).json.summaries.filter((x: any) => [approvedRow.id, draftRow.id].includes(x.id))
      expect(listed).toHaveLength(2)
      for (const [who, c, id] of [['hrbp', hrbp, approvedRow.id], ['hrbp', hrbp, draftRow.id], ['leader', leader, approvedRow.id]] as const) {
        const shown = (await c.get(`/api/summaries/${id}`)).json
        for (const facts of [shown.facts, ...(who === 'hrbp' ? [listed.find((x: any) => x.id === id).facts] : [])])
          for (const t of facts.byType) expect({ type: t.type, counts: t.counts, verdictTeams: t.verdictTeams }, `${who} ${id}`).toEqual({ type: t.type, counts: null, verdictTeams: null })
        // Everything else stays as stored: tiers, outcome change, recommendation and the other figures.
        expect(shown.facts.byType.map((t: any) => [t.type, t.started, t.completedTeams, t.recommendation, t.tiers])).toEqual(old.byType.map((t: any) => [t.type, t.started, t.completedTeams, t.recommendation, t.tiers]))
        const download = await c.get(`/api/summaries/${id}/download`)
        expect(download.status).toBe(200)
        expect(download.text, `${who} ${id}`).not.toMatch(typeFigures)
        expect(download.text, `${who} ${id}`).toContain('<span class="muted">Not shown</span>')
      }
      // The approved summary keeps its wording and approval, and the database keeps what it stored.
      expect((await leader.get(`/api/summaries/${approvedRow.id}`)).json).toMatchObject({ status: 'Approved', wording: template, approvedBy: hrbpName, approvedAt: at.toISOString() })
      expect((await app.db.leadershipSummary.findUniqueOrThrow({ where: { id: approvedRow.id } })).facts).toBe(before)
      // The draft's totals are hidden now, so the check refuses them until they are edited out (FU-01).
      const refused = await hrbp.post(`/api/summaries/${draftRow.id}/approve`)
      expect(refused.status).toBe(422)
      expect(refused.json.problems).toEqual(expect.arrayContaining([expect.stringMatching(/^Results: 13 is not one of the figures shown for /), expect.stringMatching(/^Results: 8 is not one of the figures shown for /)]))
      expect((await hrbp.patch(`/api/summaries/${draftRow.id}`, { wording: template })).status).toBe(200)
      expect((await hrbp.post(`/api/summaries/${draftRow.id}/approve`)).status).toBe(200)
    } finally {
      await app.db.leadershipSummary.deleteMany({ where: { id: { in: [approvedRow.id, draftRow.id] } } })
    }
  })

  it('saves valid wording and never lets the facts be edited', async () => {
    const s = await draft()
    const good = goodWording(s.facts)
    const r = await hrbp.patch(`/api/summaries/${s.id}`, { wording: good })
    expect(r.status).toBe(200)
    expect(r.json.status).toBe('Draft')
    expect(r.json.wording).toEqual(good)
    expect(r.json.facts).toEqual(s.facts)
    expect((await hrbp.get(`/api/summaries/${s.id}`)).json.wording).toEqual(good)

    // Only the connecting wording is editable: figures sent along are never stored.
    const tampered = { ...s.facts, verdictCounts: s.facts.verdictCounts.map((v: any) => ({ ...v, teams: 99 })) }
    expect([200, 400]).toContain((await hrbp.patch(`/api/summaries/${s.id}`, { wording: good, facts: tampered })).status)
    expect((await hrbp.patch(`/api/summaries/${s.id}`, { facts: tampered })).status).toBe(400)
    expect((await hrbp.get(`/api/summaries/${s.id}`)).json.facts).toEqual(s.facts)
  })

  it('freezes an approved summary with its approver and date', async () => {
    const s = await draft()
    const good = goodWording(s.facts)
    expect((await hrbp.patch(`/api/summaries/${s.id}`, { wording: good })).status).toBe(200)
    const a = await hrbp.post(`/api/summaries/${s.id}/approve`)
    expect(a.status).toBe(200)
    expect(a.json.status).toBe('Approved')
    expect(a.json.approvedBy).toBe(hrbpName)
    const at = Date.parse(a.json.approvedAt)
    expect(Number.isNaN(at)).toBe(false)
    // Dated on the app's clock, as the sheet shows it beside the app's date (UX-04).
    expect(a.json.approvedAt.slice(0, 10)).toBe(currentDate)
    // Leaders hear it is ready: every account holding the leader role, the all-roles demo account too (D35).
    const ready = await app.db.notification.findMany({ where: { kind: 'summary', createdAt: { gte: new Date(at - 1000) } }, select: { userId: true, link: true } })
    // Each notice opens the summary it names, not whichever is newest (D193).
    expect(ready.map((n) => n.link)).toContain(`/summary?summary=${s.id}`)
    for (const n of ready) expect(n.link).toMatch(/^\/summary\?summary=\d+$/)
    const leaderIds = (await app.db.user.findMany({ where: { email: { in: [EMAIL.leader, EMAIL.hrbp] } }, select: { id: true } })).map((u) => u.id)
    for (const id of leaderIds) expect(ready.map((n) => n.userId)).toContain(id)

    expect((await hrbp.patch(`/api/summaries/${s.id}`, { wording: { ...good, closing: 'Teams decide what to do next.' } })).status).toBe(409)
    expect((await hrbp.post(`/api/summaries/${s.id}/approve`)).status).toBe(409)
    const g = (await hrbp.get(`/api/summaries/${s.id}`)).json
    expect(g).toMatchObject({ status: 'Approved', approvedBy: hrbpName, approvedAt: a.json.approvedAt, wording: good })
    expect(g.facts).toEqual(s.facts)
    expect((await hrbp.get('/api/summaries/999999')).status).toBe(404)
  })

  it('shows leaders every approved summary and no drafts', async () => {
    const mineApproved = await approved(hrbp)
    const theirApproved = await approved(hrbp2)
    const pending = await draft()
    const list = await leader.get('/api/summaries')
    expect(list.status).toBe(200)
    const ids = list.json.summaries.map((x: any) => x.id)
    expect(ids).toContain(mineApproved.id)
    expect(ids).toContain(theirApproved.id)
    expect(ids).not.toContain(pending.id)
    expect(list.json.summaries.every((x: any) => x.status === 'Approved')).toBe(true)

    const open = await leader.get(`/api/summaries/${mineApproved.id}`)
    expect(open.status).toBe(200)
    expect(open.json.facts).toEqual(mineApproved.facts)
    expect(open.json.approvedBy).toBe(hrbpName)
    expect((await leader.get(`/api/summaries/${pending.id}`)).status).toBe(403)
    expect((await leader.get(`/api/summaries/${pending.id}/download`)).status).toBe(403)
    expect((await leader.get(`/api/summaries/${mineApproved.id}/download`)).status).toBe(200)

    // Leaders read; they do not request, edit or approve.
    expect((await leader.post('/api/summaries')).status).toBe(403)
    expect((await leader.patch(`/api/summaries/${pending.id}`, { wording: goodWording(pending.facts) })).status).toBe(403)
    expect((await leader.post(`/api/summaries/${pending.id}/approve`)).status).toBe(403)
    expect((await hrbp.get(`/api/summaries/${pending.id}`)).json.status).toBe('Draft')
  })

  it('keeps a summary to the HR business partner who requested it', async () => {
    const done = await approved(hrbp)
    const pending = await draft()
    for (const s of [pending, done]) {
      expect((await hrbp2.get(`/api/summaries/${s.id}`)).status).toBe(403)
      expect((await hrbp2.get(`/api/summaries/${s.id}/download`)).status).toBe(403)
      expect((await hrbp2.patch(`/api/summaries/${s.id}`, { wording: goodWording(s.facts) })).status).toBe(403)
      expect((await hrbp2.post(`/api/summaries/${s.id}/approve`)).status).toBe(403)
    }
    const theirList = (await hrbp2.get('/api/summaries')).json.summaries.map((x: any) => x.id)
    expect(theirList).not.toContain(pending.id)
    expect(theirList).not.toContain(done.id)
    const ownList = (await hrbp.get('/api/summaries')).json.summaries.map((x: any) => x.id)
    expect(ownList).toContain(pending.id)
    expect(ownList).toContain(done.id)
    expect((await hrbp.get(`/api/summaries/${pending.id}`)).json.status).toBe('Draft')
  })

  it('downloads a one-page HTML attachment, labeled synthetic, naming no team or manager and showing no money', async () => {
    const done = await approved(hrbp)
    const pending = await draft()
    const managers = people.filter((p) => p.role === 'manager').map((p) => p.name)
    const cases: [string, Client, number][] = [
      ['draft, as its HR business partner', hrbp, pending.id],
      ['approved, as its HR business partner', hrbp, done.id],
      ['approved, as a leader', leader, done.id],
    ]
    for (const [what, c, id] of cases) {
      const d = await c.get(`/api/summaries/${id}/download`)
      expect(d.status, what).toBe(200)
      expect(d.headers.get('content-type'), what).toMatch(/^text\/html/)
      expect(d.headers.get('content-disposition'), what).toMatch(/^attachment;/)
      expect(d.headers.get('content-disposition'), what).toMatch(/filename="[^"]+\.html"/)
      expect(d.text, what).toMatch(/^<!doctype html>/i)
      expect(d.text, what).toContain('Synthetic data')
      expect(d.text, what).not.toMatch(TEAM_NAME)
      expect(d.text, what).not.toMatch(/[$€£¥]/)
      for (const m of managers) expect(d.text, what).not.toContain(m)
      expect(d.text, what).toContain(SYNTHETIC_NOTICE)
      // Self-contained: no script, no inline handlers, no outside file.
      expect(d.text, what).not.toMatch(/<script\b|\son[a-z]+=|(?:src|href)=["']?(?:https?:)?\/\//i)
    }
    // The same one page as the screen: its sections in its order, both charts, and every figure or its fallback.
    const html = (await leader.get(`/api/summaries/${done.id}/download`)).text
    const at = SECTIONS.map((h) => html.indexOf(`>${h}</h2>`))
    for (const [i, h] of SECTIONS.entries()) expect(at[i], h).toBeGreaterThan(0)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect((html.match(/<svg\b[^>]*\brole="img"/g) ?? []).length).toBe(2)
    expect(html).toContain('Engagement interventions: what was tried and what followed')
    expect(html).toContain('<span class="chip brand">Frozen</span>Approved ')
    expect(html).not.toContain('Approved · frozen')
    for (const t of done.facts.byType) expect(html).toContain(t.type)
    for (const c of done.facts.caveats) expect(html).toContain(c)
    const reported = done.facts.turnoverByQuarter.filter((q: { value: number | null }) => q.value !== null)
    expect(html).toContain(`${reported[reported.length - 1].value.toFixed(1)}%`)
    for (const v of done.facts.verdictCounts) expect(html.includes(`>${v.teams}</p>`) || html.includes('Fewer than 4'), v.label).toBe(true)
    expect((await hrbp.get(`/api/summaries/${pending.id}/download`)).text).toContain('Draft · ready for approval')
  })

  it('escapes the connecting wording in the download, so markup typed into it stays text', async () => {
    const s = await draft()
    // No number in it: the check refuses a count below 4 (FU-01).
    const closing = 'Managers decide next steps, and <script>alert(document.cookie)</script> & <b>bold</b> stay plain text.'
    expect((await hrbp.patch(`/api/summaries/${s.id}`, { wording: { ...goodWording(s.facts), closing } })).status).toBe(200)
    const html = (await hrbp.get(`/api/summaries/${s.id}/download`)).text
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>bold')
    expect(html).toContain('&lt;script&gt;alert(document.cookie)&lt;/script&gt; &amp; &lt;b&gt;bold&lt;/b&gt;')
  })

  it('is closed to managers, reviewers and administrators', async () => {
    const s = await draft()
    for (const email of [EMAIL.manager, EMAIL.managerD, EMAIL.reviewer, EMAIL.admin]) {
      const c = await app.as(email)
      expect((await c.get('/api/summaries')).status, email).toBe(403)
      expect((await c.post('/api/summaries')).status, email).toBe(403)
      expect((await c.get(`/api/summaries/${s.id}`)).status, email).toBe(403)
      expect((await c.get(`/api/summaries/${s.id}/download`)).status, email).toBe(403)
      expect((await c.patch(`/api/summaries/${s.id}`, { wording: goodWording(s.facts) })).status, email).toBe(403)
      expect((await c.post(`/api/summaries/${s.id}/approve`)).status, email).toBe(403)
    }
    expect((await app.client().get('/api/summaries')).status).toBe(401)
  })

  it('leaves interventions logged during use out of the summary (Section 8)', async () => {
    const before = (await draft()).facts
    // Starts inside the summary quarter, so it would count as started by its end if it were included.
    const log = await hrbp.post('/api/interventions', { teamIds: ['A'], type: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity', startDate: '2026-09-15', owner: 'Manager', checkInWeeks: 4 })
    expect(log.status).toBe(201)
    const id: string = log.json.created[0].id
    expect(Number(id.replace('IL-', ''))).toBeGreaterThan(1100)
    const after = (await draft()).facts
    expect(after).toEqual(before)
  })

  it('says in the download which version it is, among the summaries its reader can see, only when another reads alike (B10)', async () => {
    // Its own database, so only the summaries requested here read alike.
    const fresh = await startApp({ llm: new FakeLlm(), cfg: LIMITS })
    try {
      const jordan = await fresh.as(EMAIL.hrbp)
      const priya = await fresh.as(EMAIL.hrbp2)
      const avery = await fresh.as(EMAIL.leader)
      // A second HR business partner of the demo account's four sites.
      const sites = (await fresh.db.userUnit.findMany({ where: { user: { email: EMAIL.hrbp } } })).map((u) => u.unitId)
      const quinn = fresh.client()
      const added = await addAccount(fresh.db, { name: 'Quinn Halvorsen', email: 'quinn.halvorsen@example.com', role: 'hrbp', unitIds: sites })
      await quinn.login(added.email, added.password)

      const first = await approved(jordan)
      const second = await approved(jordan)
      const theirs = await approved(quinn)
      // Carrow and Dunmore only: no other summary has those units.
      const elsewhere = await approved(priya)
      const drafts = [await draft(jordan), await draft(jordan)]
      const name = async (email: string) => (await fresh.db.user.findUniqueOrThrow({ where: { email } })).name
      const day = formatDate((await jordan.get('/api/meta')).json.currentDate)
      const by = async (email: string) => `Approved ${day} by ${await name(email)}`
      /** The download's status line after its chip: when it was approved and by whom, or when it was requested. */
      const status = async (c: Client, id: number) => {
        const d = await c.get(`/api/summaries/${id}/download`)
        expect(d.status).toBe(200)
        return /<p class="status"><span class="chip \w+">[^<]*<\/span>([^<]*)<\/p>/.exec(d.text)?.[1]
      }

      // A leader reads every approved summary: three of them read alike.
      expect(await status(avery, first.id)).toBe(`${await by(EMAIL.hrbp)} · version 1 of 3`)
      expect(await status(avery, second.id)).toBe(`${await by(EMAIL.hrbp)} · version 2 of 3`)
      expect(await status(avery, theirs.id)).toBe(`${await by(added.email)} · version 3 of 3`)
      expect(await status(avery, elsewhere.id)).toBe(await by(EMAIL.hrbp2))
      // An HR business partner reads only their own requests, so each counts only their own versions.
      expect(await status(jordan, first.id)).toBe(`${await by(EMAIL.hrbp)} · version 1 of 2`)
      expect(await status(jordan, second.id)).toBe(`${await by(EMAIL.hrbp)} · version 2 of 2`)
      expect(await status(quinn, theirs.id)).toBe(await by(added.email))
      // Drafts requested on the same day are versions of one draft; the approved summaries are not.
      expect(await status(jordan, drafts[0].id)).toBe(`Requested ${day} · version 1 of 2`)
      expect(await status(jordan, drafts[1].id)).toBe(`Requested ${day} · version 2 of 2`)

      // The Summary list's numbering (summaryVersion over the list each reader gets) says the same of every summary.
      for (const c of [avery, jordan, quinn, priya]) {
        const list = (await c.get('/api/summaries')).json.summaries
        expect(list.length).toBeGreaterThan(0)
        for (const x of list) {
          const version = summaryVersion(x, list)
          const line = await status(c, x.id)
          expect(line).toBeDefined()
          if (version) expect(line!.endsWith(` · ${version}`), `${x.id}: ${line}`).toBe(true)
          else expect(line, String(x.id)).not.toContain(' · version')
        }
      }
    } finally {
      await fresh.close()
    }
  })

  it('stays frozen when a new quarter arrives, while new summaries default to that latest quarter', async () => {
    const done = await approved(hrbp)
    const admin = await app.as(EMAIL.admin)
    const add = await admin.post('/api/admin/quarters/next')
    expect(add.status).toBe(200)
    expect(add.json.quarter).toBe('2026Q4')
    const g = (await hrbp.get(`/api/summaries/${done.id}`)).json
    expect(g.status).toBe('Approved')
    expect(g.quarterId).toBe('2026Q3')
    expect(g.facts).toEqual(done.facts)
    expect(g.wording).toEqual(done.wording)
    const fresh = await draft()
    expect(fresh.quarterId).toBe('2026Q4')
    expect(fresh.facts.turnoverByQuarter[fresh.facts.turnoverByQuarter.length - 1].quarter).toBe('2026Q4')
  })
})
