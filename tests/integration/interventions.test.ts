// Interventions: the verdict detail behind every answer on the planted Mortgage Servicing story (FR-05 to FR-10,
// FR-14), quick logging with its earliest verdict date (FR-02), and corrections, history and stops
// with their check-in schedules (FR-03).
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addDays, daysBetween } from '../../shared/dates'
import { BANNED_PHRASES, MAX_LOG_TEAMS, REVIEW_QUESTIONS } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm, defaultScript, reply } from '../helpers/fake-llm'
import { teamsNamed } from '../../server/agent/check'

const TODAY = '2026-10-26'
const gallup = JSON.parse(readFileSync('data/reference/gallup.json', 'utf8'))
const truth = JSON.parse(readFileSync('data/ground_truth.json', 'utf8'))
const planted = (id: string) => truth.decisions.find((d: { decision: string }) => d.decision === id)

// The plain-language fill (FR-02) asks the model for the form fields; every other call uses the default script.
const FILLED = { type: 'Weekly one-on-ones', other_name: null, team_ids: ['C', 'D'], start_date: '2026-11-02', focus_item: 'Q05', intended_outcome: 'turnover', owner: 'Manager', check_in_weeks: 2 }
const llm = new FakeLlm((req, call) => (req.jsonSchema?.name === 'log_form' ? reply([], JSON.stringify(FILLED)) : defaultScript(req, call)))

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let manager: Client
beforeAll(async () => {
  app = await startApp({ llm })
  hrbp = await app.as(EMAIL.hrbp)
  manager = await app.as(EMAIL.manager)
})
afterAll(async () => app?.close())

/** A valid logging form for Mortgage Servicing, starting a week from today. */
const form = (over: Record<string, unknown> = {}) => ({ teamIds: ['C'], type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2026-11-02', owner: 'Manager', checkInWeeks: 4, ...over })
const ivNumber = (id: string) => Number(id.slice(3))
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

async function detail(id: string, as: Client = hrbp) {
  const r = await as.get(`/api/interventions/${id}`)
  expect(r.status).toBe(200)
  return r.json
}

async function logOne(as: Client, over: Record<string, unknown> = {}) {
  const r = await as.post('/api/interventions', form(over))
  expect(r.status).toBe(201)
  return r.json.created[0] as { id: string; teamId: string; earliestVerdictDate: string | null }
}

/** In-app notifications a user has that point at one link. */
async function noticesFor(email: string, link: string) {
  const c = await app.as(email)
  const r = await c.get('/api/notifications')
  expect(r.status).toBe(200)
  return r.json.notifications.filter((n: { link: string | null }) => n.link === link)
}

describe('FR-05 before/after check', () => {
  it('names the baseline, pairs each after quarter with the same season and gives a likely range', async () => {
    const a = (await detail('IL-1042')).intervention.assessment
    expect(a.plan.baseline).toEqual(['2025Q1', '2025Q2', '2025Q3', '2025Q4'])
    expect(a.plan.after).toEqual(['2026Q1', '2026Q2', '2026Q3'])
    for (const q of a.plan.after) expect(a.plan.pairs[q]).toBe(`2025Q${q.slice(-1)}`)
    for (const label of ['Q1 2025', 'Q2 2025', 'Q3 2025', 'Q4 2025']) expect(a.showYourWork.baseline).toContain(label)
    expect(a.lines).toHaveLength(2)
    for (const l of a.lines) {
      expect(l.quartersUsed).toBe(3)
      expect(l.low).toBeLessThan(l.estimate)
      expect(l.estimate).toBeLessThan(l.high)
      // Tested against normal variation: the 90% likely range excludes zero.
      expect(l.low > 0 || l.high < 0).toBe(true)
      expect(typeof l.beforeAfter).toBe('number')
    }
  })
})

describe('FR-06 comparison with similar teams', () => {
  it('describes a defensible group of similar teams without naming them and shows only its combined average', async () => {
    const d = await detail('IL-1042')
    const a = d.intervention.assessment
    expect(a.comparison).toMatchObject({ defensible: true, inStep: true })
    // PRD Section 8: Mortgage Servicing has at least 6 qualifying, in-step similar teams.
    expect(a.comparison.teams).toBeGreaterThanOrEqual(6)
    expect(a.comparison.description).toContain(String(a.comparison.teams))
    expect(a.comparison.description).toMatch(/customer service/i)
    expect(a.comparison.description).toContain('Q05')
    // No other team is named anywhere in the response, and no member list of the group is sent.
    expect(teamsNamed(JSON.stringify(d))).toEqual(['C'])
    expect(JSON.stringify(d)).not.toMatch(/"teamIds"/)
    for (const chart of d.charts) for (const p of chart.points) expect(typeof p.comparison).toBe('number')
  })
})

describe('FR-07 verdict and confidence', () => {
  it('gives the planted Mortgage Servicing verdict with a result line per headline measure and every confidence reason', async () => {
    const want = planted('IL-1042')
    const a = (await detail('IL-1042')).intervention.assessment
    expect(a.state).toBe('verdict')
    expect(a.label).toBe(want.expected_verdict)
    expect(a.label).toBe('Meaningful improvement')
    expect(a.tier).toBe(3)
    expect(a.tierName).toBe('Compared with similar teams')
    expect(a.confidence).toBe('Moderate')
    expect(a.confidence).toBe(want.expected_confidence)
    // PRD Section 8: only the "fewer than four after quarters" flag applies to Mortgage Servicing.
    expect(a.confidenceReasons).toHaveLength(1)
    expect(a.confidenceReasons[0]).toMatch(/four after quarters/i)
    expect(a.lines.map((l: { role: string; measure: string }) => [l.role, l.measure])).toEqual([
      ['Focus item', 'Q05'],
      ['Intended outcome', 'turnover'],
    ])
    for (const l of a.lines) expect(l).toMatchObject({ meaningful: true, direction: 'improved', matchedSimilarTeams: false })
    // Meaningful sizes: 0.20 points on a survey item, 5 percentage points of annual turnover (lower is better).
    expect(a.lines[0].estimate).toBeGreaterThanOrEqual(0.2)
    expect(a.lines[1].estimate).toBeLessThanOrEqual(-5)
    expect(a.explanation).toMatch(/consistent with|coincided with/)
    // Never "caused" or "proved" (whole words, as the answer check reads them: "improved" is fine).
    const text = [a.explanation, a.nextStepReason, ...a.caveats].join(' ')
    for (const phrase of BANNED_PHRASES) expect(text).not.toMatch(new RegExp(`\\b${phrase}\\b`, 'i'))
  })
})

describe('FR-08 recommended next step', () => {
  it('recommends expanding or continuing, with a reason, when both measures improved at Tier 3 with Moderate confidence', async () => {
    const a = (await detail('IL-1042')).intervention.assessment
    expect(a.nextStep).toBe('Expand to similar teams, or continue')
    expect(a.nextStep).toBe(planted('IL-1042').expected_next_step)
    expect(a.nextStepReason.length).toBeGreaterThan(0)
    expect(a.expansionQualifies).toBe(true)
  })
})

describe('FR-09 supporting chart', () => {
  it('shows one chart per headline measure by quarter, with the start, the baseline average and the comparison group', async () => {
    const d = await detail('IL-1042')
    const a = d.intervention.assessment
    expect(d.charts).toHaveLength(2)
    expect(d.charts.map((c: { measure: string; role: string }) => [c.measure, c.role]).sort()).toEqual([
      ['Q05', 'Focus item'],
      ['turnover', 'Intended outcome'],
    ])
    for (const chart of d.charts) {
      expect(chart.hasComparison).toBe(true)
      const quarters = chart.points.map((p: { quarter: string }) => p.quarter)
      expect(quarters).toEqual([...a.plan.baseline, ...a.plan.after])
      expect(chart.points.filter((p: { phase: string }) => p.phase === 'Baseline').map((p: { quarter: string }) => p.quarter)).toEqual(a.plan.baseline)
      expect(chart.points.filter((p: { phase: string }) => p.phase === 'After').map((p: { quarter: string }) => p.quarter)).toEqual(a.plan.after)
      const baseline = chart.points.filter((p: { phase: string }) => p.phase === 'Baseline').map((p: { team: number }) => p.team)
      expect(chart.baselineAverage).toBeCloseTo(mean(baseline), 9)
      // The start is marked at the first after quarter (no quarter is skipped for a January 8 start).
      expect(chart.startQuarter).toBe(chart.points.find((p: { phase: string }) => p.phase === 'After').label)
      for (const p of chart.points) {
        expect(typeof p.team).toBe('number')
        expect(typeof p.comparison).toBe('number')
      }
    }
  })
})

describe('FR-10 show-your-work view', () => {
  it('lists the data, baseline, comparison criteria, method, rule version, reasons, overlaps, limitations and what would change', async () => {
    const d = await detail('IL-1042')
    const a = d.intervention.assessment
    const sw = a.showYourWork
    const meta = await hrbp.get('/api/meta')
    expect(sw.data.length).toBeGreaterThan(0)
    expect(typeof sw.baseline).toBe('string')
    expect(typeof sw.afterQuarters).toBe('string')
    for (const label of ['Q1 2026', 'Q2 2026', 'Q3 2026']) expect(sw.afterQuarters).toContain(label)
    expect(sw.comparison).toContain(String(a.comparison.teams))
    expect(sw.method).toMatch(/difference-in-differences/i)
    expect(sw.ruleVersion).toBe(meta.json.ruleVersion)
    expect(sw.ruleVersion).toBe('Rules v1.0')
    expect(sw.confidenceReasons).toEqual(a.confidenceReasons)
    expect(sw.overlaps).toEqual([])
    expect(a.overlapIds).toEqual([])
    expect(sw.limitations).toEqual(a.caveats)
    // Every verdict notes synthetic data, self-selection and the lift from planning alone (PRD Section 7).
    for (const pattern of [/synthetic/i, /self-selection/i, /planning/i]) expect(sw.limitations.some((c: string) => pattern.test(c))).toBe(true)
    expect(sw.whatWouldChange.length).toBeGreaterThan(0)
  })

  it('traces every number on the result lines to the chart values and the quarter plan', async () => {
    const d = await detail('IL-1042')
    const a = d.intervention.assessment
    for (const line of a.lines) {
      const chart = d.charts.find((c: { measure: string }) => c.measure === line.measure)
      const at = (q: string) => chart.points.find((p: { quarter: string }) => p.quarter === q)
      const own = mean(a.plan.after.map((q: string) => at(q).team - at(a.plan.pairs[q]).team))
      const similar = mean(a.plan.after.map((q: string) => at(q).comparison - at(a.plan.pairs[q]).comparison))
      expect(line.beforeAfter).toBeCloseTo(own, 6)
      expect(line.comparisonChange).toBeCloseTo(similar, 6)
      expect(line.estimate).toBeCloseTo(own - similar, 6)
      expect(line.baselineAverage).toBeCloseTo(chart.baselineAverage, 6)
      expect(line.afterAverage).toBeCloseTo(mean(a.plan.after.map((q: string) => at(q).team)), 6)
    }
  })
})

describe('FR-14 discussion questions', () => {
  it('shows the first three Gallup discussion paragraphs for Q05, in order, unaltered and attributed', async () => {
    const d = await detail('IL-1042')
    const q05 = gallup.items.find((i: { id: string }) => i.id === 'Q05')
    expect(d.discussion.item).toEqual({ id: 'Q05', name: q05.name, wording: q05.wording })
    expect(d.discussion.paragraphs).toEqual(q05.discussion.slice(0, 3))
    expect(d.discussion.notice).toBe(gallup.notice)
    expect(d.discussion.notice).toMatch(/Gallup/)
    expect(d.discussion.reviewQuestions).toEqual(gallup.reviewQuestions)
    expect(d.discussion.reviewQuestions).toEqual(REVIEW_QUESTIONS)
  })
})

describe('FR-03 completion check-ins on the intervention', () => {
  it('lists each check-in with its response and lateness, and completion follows them', async () => {
    const d = await detail('IL-1042')
    const recorded = d.checkIns.filter((c: { recordedDate: string | null }) => c.recordedDate)
    const open = d.checkIns.filter((c: { recordedDate: string | null }) => !c.recordedDate)
    expect(recorded).toHaveLength(10)
    for (const c of recorded) expect(c).toMatchObject({ response: 'Done as planned', late: false, overdue: false })
    for (const c of open) expect(c.dueDate > TODAY).toBe(true)
    expect(open.length).toBeGreaterThan(0)
    expect(d.checkIns.map((c: { number: number }) => c.number)).toEqual(d.checkIns.map((_: unknown, i: number) => i + 1))
    expect(d.intervention.assessment.completion).toBe('Carried out')
  })
})

describe('FR-02 quick logging', () => {
  it('previews the earliest verdict date from the start date and focus item', async () => {
    const r = await manager.post('/api/interventions/preview', { startDate: '2026-10-01', focusItem: 'Q06' })
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ earliestVerdictDate: '2027-04-01', currentDate: TODAY, firstAfter: 'Q4 2026', skipped: [], baseline: ['Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026'], reason: null })
    // Logged now, a start more than 30 days ago can never get a verdict, so no date is promised (FR-02).
    const late = await manager.post('/api/interventions/preview', { startDate: '2026-09-03', focusItem: 'Q06' })
    expect(late.json).toMatchObject({ earliestVerdictDate: null, firstAfter: 'Q4 2026', skipped: ['Q3 2026'], baseline: ['Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026'] })
    expect(late.json.reason).toMatch(/30 days/)
    // The planted Home Equity Lending coaching started that day and is below the evidence minimum until then.
    const m = (await detail('IL-1077')).intervention.assessment
    expect(m).toMatchObject({ state: 'descriptive', stateLabel: 'Below the evidence minimum', earliestVerdictDate: '2027-04-01', nextStep: 'Continue until a verdict is possible' })
    // Q12, a past-year question, needs four after quarters.
    expect((await manager.post('/api/interventions/preview', { startDate: '2026-10-01', focusItem: 'Q12' })).json.earliestVerdictDate).toBe('2027-10-01')
    expect((await manager.post('/api/interventions/preview', { startDate: '2026-02-30', focusItem: 'Q06' })).status).toBe(400)
    expect((await manager.post('/api/interventions/preview', { startDate: '2026-09-03' })).status).toBe(400)
  })

  it('logs one intervention for a manager’s own team, shows its earliest verdict date and starts it as too early to tell', async () => {
    const r = await manager.post('/api/interventions', form({ checkInWeeks: 3 }))
    expect(r.status).toBe(201)
    expect(r.json.created).toHaveLength(1)
    const c = r.json.created[0]
    expect(c.id).toMatch(/^IL-\d{4}$/)
    expect(ivNumber(c.id)).toBeGreaterThan(1100)
    expect(c).toMatchObject({ teamId: 'C', earliestVerdictDate: '2027-07-01' })
    const iv = (await detail(c.id, manager)).intervention
    expect(iv).toMatchObject({ teamId: 'C', type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2026-11-02', loggedDate: TODAY, owner: 'Manager', checkInWeeks: 3, status: 'Active', loggedDuringUse: true })
    expect(iv.assessment).toMatchObject({ state: 'descriptive', direction: 'too early to tell', stateLabel: 'Below the evidence minimum', tier: 1, earliestVerdictDate: c.earliestVerdictDate, nextStep: 'Continue until a verdict is possible' })
    expect(iv.assessment.label).toBeUndefined()
    expect(iv.assessment.confidence).toBeUndefined()
    expect(iv.assessment.missing.length).toBeGreaterThan(0)
  })

  it('schedules a check-in every N weeks from the start until the final verdict', async () => {
    for (const weeks of [2, 8]) {
      // A different type each time: an identical second entry (same team, type and start) is refused.
      const c = await logOne(manager, { teamIds: ['G'], checkInWeeks: weeks, type: weeks === 2 ? 'Weekly one-on-ones' : 'Recognition routine' })
      const d = await detail(c.id, manager)
      const dues: string[] = d.checkIns.map((x: { dueDate: string }) => x.dueDate)
      expect(dues.length).toBeGreaterThan(1)
      expect(dues[0]).toBe(addDays('2026-11-02', weeks * 7))
      for (let i = 1; i < dues.length; i++) expect(daysBetween(dues[i - 1], dues[i])).toBe(weeks * 7)
      // Check-ins end at the final verdict, when the fourth after quarter arrives.
      const final = d.intervention.assessment.finalVerdictDate
      expect(final).toBe('2028-01-01')
      expect(dues[dues.length - 1] < final).toBe(true)
      expect(addDays(dues[dues.length - 1], weeks * 7) >= final).toBe(true)
      for (const x of d.checkIns) expect(x).toMatchObject({ recordedDate: null, response: null, overdue: false })
    }
  })

  it('notifies the team’s other managers and HR business partners in the app', async () => {
    const c = await logOne(manager, { startDate: '2026-11-09' })
    const link = `/interventions/${c.id}`
    const toHrbp = await noticesFor(EMAIL.hrbp, link)
    expect(toHrbp).toHaveLength(1)
    expect(toHrbp[0]).toMatchObject({ kind: 'logged', readAt: null })
    expect(await noticesFor(EMAIL.manager, link)).toHaveLength(0)
    expect(await noticesFor(EMAIL.managerD, link)).toHaveLength(0)
    expect(await noticesFor(EMAIL.hrbp2, link)).toHaveLength(0)
  })

  it('logs one intervention for several teams as separate entries (HR business partner)', async () => {
    const r = await hrbp.post('/api/interventions', form({ teamIds: ['C', 'D', 'E'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', checkInWeeks: 2 }))
    expect(r.status).toBe(201)
    const created = r.json.created as { id: string; teamId: string; earliestVerdictDate: string }[]
    expect(created.map((c) => c.teamId)).toEqual(['C', 'D', 'E'])
    expect(new Set(created.map((c) => c.id)).size).toBe(3)
    for (const c of created) {
      expect(ivNumber(c.id)).toBeGreaterThan(1100)
      expect(c.earliestVerdictDate).toBe('2027-07-01')
      const d = await detail(c.id)
      expect(d.intervention).toMatchObject({ teamId: c.teamId, type: 'Coaching', focusItem: 'Q06', outcome: 'csat', checkInWeeks: 2, loggedDuringUse: true })
      expect(d.checkIns[0].dueDate).toBe('2026-11-16')
    }
    const listed = (await hrbp.get('/api/interventions')).json.interventions.map((x: { id: string }) => x.id)
    for (const c of created) expect(listed).toContain(c.id)
    // Each team's own manager hears about its entry; the HR business partner who logged them does not.
    const [onC, onD, onE] = created.map((c) => `/interventions/${c.id}`)
    expect(await noticesFor(EMAIL.manager, onC)).toHaveLength(1)
    expect(await noticesFor(EMAIL.manager, onD)).toHaveLength(0)
    expect(await noticesFor(EMAIL.managerD, onD)).toHaveLength(1)
    expect(await noticesFor(EMAIL.managerD, onC)).toHaveLength(0)
    for (const link of [onC, onD, onE]) expect(await noticesFor(EMAIL.hrbp, link)).toHaveLength(0)
  })

  it('names the entries of one save for several teams as one rollout, by its first new id; a one-team save and prepared data have none (G6)', async () => {
    type Row = { id: string; teamId: string; batchId: string | null; loggedDuringUse: boolean }
    const plan = { type: 'Coaching', focusItem: 'Q07', outcome: 'csat', startDate: '2026-11-09' }
    const r = await hrbp.post('/api/interventions', form({ ...plan, teamIds: ['D', 'C', 'E'] }))
    expect(r.status).toBe(201)
    const ids = (r.json.created as { id: string }[]).map((c) => c.id)
    const one = await logOne(hrbp, { ...plan, teamIds: ['G'] })
    const rows = (await hrbp.get('/api/interventions')).json.interventions as Row[]
    const of = (id: string) => rows.find((x) => x.id === id)!
    for (const id of ids) expect(of(id).batchId).toBe(ids[0])
    expect(of(one.id).batchId).toBeNull()
    // No batch is guessed for entries saved before or with the original data.
    expect(rows.filter((x) => x.batchId === ids[0]).map((x) => x.id).sort()).toEqual([...ids].sort())
    expect(rows.filter((x) => !x.loggedDuringUse).every((x) => x.batchId === null)).toBe(true)
    // Only entries in the reader's scope: Sam manages Mortgage Servicing of the three.
    const mine = ((await manager.get('/api/interventions')).json.interventions as Row[]).filter((x) => x.batchId === ids[0])
    expect(mine.map((x) => x.teamId)).toEqual(['C'])
    expect((await detail(ids[1])).intervention.batchId).toBe(ids[0])
  })

  it('accepts a start date up to 90 days ahead, a named "Other" entry and either owner', async () => {
    expect(await logOne(manager, { startDate: addDays(TODAY, 90) })).toMatchObject({ teamId: 'C' })
    const other = await logOne(manager, { type: 'Other', otherName: 'Peer lunch rota', focusItem: 'Q10', owner: 'Team member' })
    const iv = (await detail(other.id, manager)).intervention
    expect(iv).toMatchObject({ type: 'Other', otherName: 'Peer lunch rota', typeLabel: 'Other: Peer lunch rota', categorized: false, owner: 'Team member', focusItem: 'Q10' })
  })

  it('rejects a start date more than 90 days ahead, an unnamed or symbol-named "Other", a retired type, an interval outside 2 to 8 weeks and a named owner', async () => {
    const count = await app.db.intervention.count()
    const rejected = [
      form({ startDate: addDays(TODAY, 91) }),
      form({ type: 'Other', focusItem: 'Q10' }),
      form({ type: 'Other', otherName: '   ', focusItem: 'Q10' }),
      // The characters the Log form also checks at its field (shared OTHER_NAME_PATTERN).
      form({ type: 'Other', otherName: 'Huddle!', focusItem: 'Q10' }),
      form({ type: 'Team offsite' }),
      form({ checkInWeeks: 1 }),
      form({ checkInWeeks: 9 }),
      form({ checkInWeeks: 4.5 }),
      form({ checkInWeeks: '4' }),
      form({ owner: 'Sam Whitlock' }),
      form({ focusItem: 'Q00' }),
      form({ outcome: 'engagement' }),
      form({ startDate: '2026-11-31' }),
    ]
    for (const body of rejected) expect((await manager.post('/api/interventions', body)).status, JSON.stringify(body)).toBe(400)

    // A menu option the HR business partner retires can no longer be logged.
    const added = await hrbp.post('/api/menu', { type: 'Daily stand-up', description: 'A ten-minute stand-up on the day’s priorities.', definitionOfDone: 'The stand-up happens every working day.', focusItem: 'Q01', outcome: 'productivity' })
    expect(added.status).toBe(201)
    expect((await manager.post('/api/interventions', form({ type: 'Daily stand-up', focusItem: 'Q01', outcome: 'productivity' }))).status).toBe(201)
    expect((await hrbp.patch(`/api/menu/${added.json.id}`, { status: 'Retired' })).status).toBe(200)
    const retired = await manager.post('/api/interventions', form({ type: 'Daily stand-up', focusItem: 'Q01', outcome: 'productivity' }))
    expect(retired.status).toBe(400)
    // A form opened before the option was retired hears which option and why, and the code that has it load the menu
    // again; a type that was never on the menu is refused as before, with the same code (B12).
    expect(retired.json).toEqual({ error: 'Daily stand-up was retired, so teams can no longer log it. Choose another option or Other.', code: 'OPTION_INACTIVE' })
    expect((await manager.post('/api/interventions', form({ type: 'Team offsite' }))).json).toEqual({ error: 'Choose an active menu option or Other.', code: 'OPTION_INACTIVE' })
    // Only the one accepted entry was created.
    expect(await app.db.intervention.count()).toBe(count + 1)
  })

  it('refuses more than MAX_LOG_TEAMS teams in one save, the limit the Log form checks at its team field', async () => {
    const count = await app.db.intervention.count()
    const ids = ((await hrbp.get('/api/meta')).json.teams as { id: string }[]).map((t) => t.id).slice(0, MAX_LOG_TEAMS + 1)
    expect(ids).toHaveLength(MAX_LOG_TEAMS + 1)
    expect((await hrbp.post('/api/interventions', form({ teamIds: ids }))).status).toBe(400)
    expect((await hrbp.post('/api/interventions/preview', { startDate: '2026-11-02', focusItem: 'Q05', teamIds: ids })).status).toBe(400)
    expect(await app.db.intervention.count()).toBe(count)
  })

  it('keeps managers to one of their own teams at a time', async () => {
    const count = await app.db.intervention.count()
    expect((await manager.post('/api/interventions', form({ teamIds: ['C', 'G'] }))).status).toBe(400)
    expect((await manager.post('/api/interventions', form({ teamIds: ['D'] }))).status).toBe(403)
    expect((await (await app.as(EMAIL.hrbp2)).post('/api/interventions', form({ teamIds: ['AA', 'C'] }))).status).toBe(403)
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).post('/api/interventions', form())).status).toBe(403)
    expect(await app.db.intervention.count()).toBe(count)
  })

  it('shows no earliest verdict date on saving when no verdict is possible (privacy minimum, or logged more than 30 days late)', async () => {
    // Identity Theft Response has 3 members: it can still log interventions (PRD Section 9), but its results are never reportable.
    const k = await logOne(hrbp, { teamIds: ['K'] })
    const ka = (await detail(k.id)).intervention.assessment
    expect(ka).toMatchObject({ state: 'not-reportable', nextStep: 'No verdict possible; discuss in team reviews' })
    expect(ka.earliestVerdictDate).toBeUndefined()
    // Logged 45 days after its start: the dates are unreliable, so the result stays descriptive permanently.
    const late = await logOne(hrbp, { teamIds: ['J'], startDate: addDays(TODAY, -45) })
    const la = (await detail(late.id)).intervention.assessment
    expect(la).toMatchObject({ state: 'unreliable', nextStep: 'No verdict possible; discuss in team reviews' })
    expect(la.earliestVerdictDate).toBeUndefined()
    // FR-02 "Saving shows the earliest verdict date, if any": neither entry has one, as its own page says.
    expect.soft(k.earliestVerdictDate, 'Identity Theft Response (privacy minimum)').toBeNull()
    expect.soft(late.earliestVerdictDate, 'logged 45 days after the start').toBeNull()
  })

  it('previews only the verdict date the saved entries get, and says why when none applies (B03)', async () => {
    const plan = { focusItem: 'Q06', outcome: 'csat' }
    const preview = async (teamIds: string[], startDate = TODAY) => (await hrbp.post('/api/interventions/preview', { startDate, ...plan, teamIds })).json
    const save = async (teamIds: string[], startDate = TODAY) => {
      const r = await hrbp.post('/api/interventions', form({ teamIds, type: 'Coaching', ...plan, startDate }))
      expect(r.status).toBe(201)
      return r.json as { created: { teamId: string; earliestVerdictDate: string | null }[]; reason: string | null }
    }
    const notReportable = 'Results are not reportable under the privacy minimum, so no verdict date applies.'

    // Wealth Advisory: too few of its baseline quarters meet the privacy minimum, so its entry can never get a verdict, while the
    // calendar alone gives July 1, 2027.
    const l = await preview(['L'])
    expect(l).toMatchObject({ earliestVerdictDate: null, reason: 'Too few baseline quarters meet the privacy minimum, so results are not reportable and no verdict date applies.', firstAfter: 'Q1 2027' })
    expect((await preview([])).earliestVerdictDate).toBe('2027-07-01')
    // Identity Theft Response and Wealth Advisory: neither entry can, and saving says the same as the preview.
    const kl = await preview(['K', 'L'])
    expect(kl).toMatchObject({ earliestVerdictDate: null, reason: notReportable })
    const saved = await save(['K', 'L'])
    expect(saved.created.map((c) => [c.teamId, c.earliestVerdictDate])).toEqual([
      ['K', null],
      ['L', null],
    ])
    expect(saved.reason).toBe(notReportable)
    // With Mortgage Servicing as well, C's entry gets the date the preview promises, and nothing needs explaining.
    expect(await preview(['C', 'K', 'L'])).toMatchObject({ earliestVerdictDate: '2027-07-01', reason: null })
    // A start 55 days ago: logged too late, so neither the preview nor the save gives a date, and both say why.
    const start = addDays(TODAY, -55)
    const late = await preview(['C'], start)
    expect(late).toMatchObject({ earliestVerdictDate: null, reason: 'Logged more than 30 days after the start, so the result stays descriptive and no verdict date applies.' })
    const lateSaved = await save(['C'], start)
    expect(lateSaved.created[0].earliestVerdictDate).toBeNull()
    expect(lateSaved.reason).toBe(late.reason)
    // A save that gets a date has nothing to explain.
    expect((await save(['E'])).reason).toBeNull()
  })

  it('fills the form from a plain-language description for confirmation and keeps no copy of the description', async () => {
    const description = 'From next Monday Mortgage Servicing starts weekly one-on-ones to bring turnover down; we check in every two weeks.'
    const count = await app.db.intervention.count()
    const r = await manager.post('/api/interventions/parse', { description })
    expect(r.status).toBe(200)
    expect(r.json.fields).toMatchObject({ type: 'Weekly one-on-ones', focus_item: 'Q05', intended_outcome: 'turnover', owner: 'Manager', check_in_weeks: 2, start_date: '2026-11-02' })
    // Card Fraud Detection is outside this manager's teams, so the fill drops it.
    expect(r.json.fields.team_ids).toEqual(['C'])
    expect(llm.calls.some((c) => c.messages.some((m) => m.content === description))).toBe(true)
    // Nothing is saved until the user confirms, and the description is kept nowhere.
    expect(await app.db.intervention.count()).toBe(count)
    expect(JSON.stringify(await app.db.auditLog.findMany())).not.toContain('next Monday')
    expect(await app.db.agentQuery.count({ where: { question: description } })).toBe(0)
    expect((await manager.post('/api/interventions/parse', { description: 'short' })).status).toBe(400)
  })
})

describe('FR-03 corrections, history and stops', () => {
  it('lets a correction within 14 days of logging change what is assessed, keeping the history', async () => {
    const c = await logOne(manager, { teamIds: ['G'], startDate: '2026-11-16' })
    const first = await manager.patch(`/api/interventions/${c.id}`, { focusItem: 'Q04' })
    expect(first.status).toBe(200)
    expect(first.json).toMatchObject({ changed: 1, locked: false, note: null })
    expect((await manager.patch(`/api/interventions/${c.id}`, { outcome: 'productivity' })).json).toMatchObject({ changed: 1, locked: false })
    const d = await detail(c.id, manager)
    expect(d.intervention).toMatchObject({ focusItem: 'Q04', outcome: 'productivity' })
    // What is assessed moved with the correction: charts and discussion questions follow the new focus item.
    expect(d.charts.map((x: { measure: string }) => x.measure).sort()).toEqual(['Q04', 'productivity'])
    expect(d.discussion.item.id).toBe('Q04')
    expect(d.history).toHaveLength(2)
    expect(d.history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'correct', field: 'focusItem', from: 'Q05', to: 'Q04', affectsAssessment: true }),
        expect.objectContaining({ kind: 'correct', field: 'outcome', from: 'turnover', to: 'productivity', affectsAssessment: true }),
      ]),
    )
    expect(await app.db.intervention.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ assessedFocusItem: 'Q04', assessedOutcome: 'productivity' })
  })

  it('treats a change exactly 14 days after logging as within the window and one at 15 days as locked', async () => {
    const r = await hrbp.post('/api/interventions', form({ teamIds: ['J', 'B'] }))
    const [atFourteen, atFifteen] = r.json.created as { id: string }[]
    // The synthetic clock only moves when a quarter is added, so the logging dates are set back directly.
    await app.db.intervention.update({ where: { id: atFourteen.id }, data: { loggedDate: addDays(TODAY, -14) } })
    await app.db.intervention.update({ where: { id: atFifteen.id }, data: { loggedDate: addDays(TODAY, -15) } })
    expect((await hrbp.patch(`/api/interventions/${atFourteen.id}`, { outcome: 'absenteeism' })).json.locked).toBe(false)
    expect((await hrbp.patch(`/api/interventions/${atFifteen.id}`, { outcome: 'absenteeism' })).json.locked).toBe(true)
    expect(await app.db.intervention.findUniqueOrThrow({ where: { id: atFourteen.id } })).toMatchObject({ outcome: 'absenteeism', assessedOutcome: 'absenteeism' })
    expect(await app.db.intervention.findUniqueOrThrow({ where: { id: atFifteen.id } })).toMatchObject({ outcome: 'absenteeism', assessedOutcome: 'turnover' })
  })

  it('never alters what is assessed when the focus item or outcome changes more than 14 days after logging; the new measures are exploratory', async () => {
    const before = await detail('IL-1043')
    const r = await hrbp.patch('/api/interventions/IL-1043', { focusItem: 'Q07', outcome: 'csat' })
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ changed: 2, locked: true })
    expect(r.json.note).toBeTruthy()
    const d = await detail('IL-1043')
    const a = d.intervention.assessment
    expect(d.intervention).toMatchObject({ focusItem: 'Q07', outcome: 'csat' })
    // Still the planted Credit Card Services result, on the original headline measures.
    expect(a.lines.map((l: { role: string; measure: string }) => [l.role, l.measure])).toEqual([
      ['Focus item', 'Q04'],
      ['Intended outcome', 'productivity'],
    ])
    expect(a.lines).toEqual(before.intervention.assessment.lines)
    expect([a.label, a.tier, a.confidence, a.nextStep]).toEqual(['No meaningful change', 3, 'Moderate', 'Adjust how it is done, or discontinue'])
    expect(a.label).toBe(planted('IL-1043').expected_verdict)
    const added = a.exploratory.filter((l: { measure: string }) => ['Q07', 'csat'].includes(l.measure))
    expect(added.map((l: { measure: string; role: string; meaningful: boolean }) => [l.measure, l.role, l.meaningful]).sort()).toEqual([
      ['Q07', 'Exploratory', false],
      ['csat', 'Exploratory', false],
    ])
    expect(d.charts.map((x: { measure: string }) => x.measure).sort()).toEqual(['Q04', 'productivity'])
    expect(d.discussion.item.id).toBe('Q04')
    expect(await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1043' } })).toMatchObject({ focusItem: 'Q07', assessedFocusItem: 'Q04', outcome: 'csat', assessedOutcome: 'productivity' })
    expect(d.history).toHaveLength(2)
    expect(d.history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'correct', field: 'focusItem', from: 'Q04', to: 'Q07', affectsAssessment: false }),
        expect.objectContaining({ kind: 'correct', field: 'outcome', from: 'productivity', to: 'csat', affectsAssessment: false }),
      ]),
    )
  })

  it('never alters the assessed start date when the start date changes more than 14 days after logging', async () => {
    const before = (await detail('IL-1044')).intervention.assessment
    const r = await hrbp.patch('/api/interventions/IL-1044', { startDate: '2026-02-02' })
    expect(r.json).toMatchObject({ changed: 1, locked: true })
    const d = await detail('IL-1044')
    expect(d.intervention.startDate).toBe('2026-02-02')
    const a = d.intervention.assessment
    expect(a.plan).toEqual(before.plan)
    expect([a.label, a.tier, a.confidence, a.matchedSimilarTeams]).toEqual([before.label, before.tier, before.confidence, before.matchedSimilarTeams])
    expect(a.lines).toEqual(before.lines)
    expect(await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1044' } })).toMatchObject({ startDate: '2026-02-02', assessedStartDate: '2026-01-08' })
    expect(d.history).toEqual([expect.objectContaining({ kind: 'correct', field: 'startDate', from: '2026-01-08', to: '2026-02-02', affectsAssessment: false })])
  })

  it('keeps a corrected start date within the Log form’s year before the entry was logged, so the result says the dates are unreliable (B05)', async () => {
    const c = await logOne(manager, { teamIds: ['G'], startDate: TODAY })
    // The Log form refuses a start years before the data, and so does a correction.
    expect((await manager.post('/api/interventions', form({ teamIds: ['G'], startDate: '2020-01-06' }))).json.error).toBe('The start date can be at most a year in the past.')
    for (const startDate of ['2020-01-06', addDays(TODAY, -366)]) {
      const r = await manager.patch(`/api/interventions/${c.id}`, { startDate })
      expect(r.status, startDate).toBe(400)
      expect(r.json.error).toBe('The start date can be at most a year before this intervention was logged (October 26, 2026).')
    }
    expect((await detail(c.id, manager)).history).toEqual([])
    // A year before, to the day, is the limit: logged so late, the result is unreliable, not below the privacy minimum.
    expect((await manager.patch(`/api/interventions/${c.id}`, { startDate: addDays(TODAY, -365) })).status).toBe(200)
    expect((await detail(c.id, manager)).intervention.assessment).toMatchObject({ state: 'unreliable', stateLabel: 'Descriptive only: dates unreliable' })
    // An entry logged long ago keeps its own year: IL-0987, logged on February 5, 2026, may start up to a year before then.
    const old = (await detail('IL-0987')).intervention
    expect(old.loggedDate).toBe('2026-02-05')
    expect((await hrbp.patch('/api/interventions/IL-0987', { startDate: '2025-02-04' })).json.error).toBe('The start date can be at most a year before this intervention was logged (February 5, 2026).')
    expect((await hrbp.patch('/api/interventions/IL-0987', { startDate: '2025-02-05' })).status).toBe(200)
  })

  it('rejects empty, unchanged or invalid corrections', async () => {
    const c = await logOne(manager, { teamIds: ['G'], startDate: '2026-11-23' })
    expect((await manager.patch(`/api/interventions/${c.id}`, {})).status).toBe(400)
    expect((await manager.patch(`/api/interventions/${c.id}`, { focusItem: 'Q05' })).json).toMatchObject({ changed: 0 })
    expect((await manager.patch(`/api/interventions/${c.id}`, { checkInWeeks: 9 })).status).toBe(400)
    expect((await manager.patch(`/api/interventions/${c.id}`, { owner: 'Dana Okafor' })).status).toBe(400)
    expect((await manager.patch(`/api/interventions/${c.id}`, { startDate: addDays(TODAY, 91) })).status).toBe(400)
    expect((await manager.patch(`/api/interventions/${c.id}`, { otherName: 'Huddle' })).status).toBe(400)
    expect((await manager.patch('/api/interventions/IL-1043', { focusItem: 'Q01' })).status).toBe(403)
    expect((await detail(c.id, manager)).history).toEqual([])
  })

  it('stops an intervention: sets the stop date, removes future unrecorded check-ins and ends with "Discontinue, as the team chose"', async () => {
    const before = await detail('IL-1068')
    const due = (await hrbp.get('/api/check-ins')).json.due.map((c: { intervention: { id: string } }) => c.intervention.id)
    expect(due).toContain('IL-1068')
    const r = await hrbp.post('/api/interventions/IL-1068/stop')
    expect(r.status).toBe(200)
    expect(r.json.stoppedDate).toBe(TODAY)
    const d = await detail('IL-1068')
    expect(d.intervention.status).toBe('Stopped')
    expect(d.intervention.assessment).toMatchObject({ state: 'stopped', stateLabel: 'Stopped', nextStep: 'Discontinue, as the team chose' })
    expect(d.intervention.assessment.label).toBeUndefined()
    // Recorded check-ins stay; every unrecorded one after the stop is gone.
    const kept = before.checkIns.filter((c: { recordedDate: string | null; dueDate: string }) => c.recordedDate || c.dueDate <= TODAY)
    expect(kept.length).toBeGreaterThan(0)
    expect(before.checkIns.length).toBeGreaterThan(kept.length)
    // Check-ins end at the stop (FR-03): nothing left is shown as overdue.
    expect(d.checkIns).toEqual(kept.map((c: { overdue: boolean }) => ({ ...c, overdue: false })))
    expect(d.history).toEqual([expect.objectContaining({ kind: 'stop', field: 'stoppedDate', to: TODAY })])
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1068' } })).stoppedDate).toBe(TODAY)
    // Check-ins end at the stop.
    expect((await hrbp.get('/api/check-ins')).json.due.map((c: { intervention: { id: string } }) => c.intervention.id)).not.toContain('IL-1068')
    // Stopping twice, or correcting a stopped intervention, is refused.
    expect((await hrbp.post('/api/interventions/IL-1068/stop')).status).toBe(409)
    expect((await hrbp.patch('/api/interventions/IL-1068', { owner: 'Manager' })).status).toBe(409)
  })

  it('lets a manager stop their own team’s intervention as of an earlier date between its start and today', async () => {
    const before = await detail('IL-1050', manager)
    expect((await manager.post('/api/interventions/IL-1050/stop', { stoppedDate: '2026-02-01' })).status).toBe(400)
    expect((await manager.post('/api/interventions/IL-1050/stop', { stoppedDate: addDays(TODAY, 1) })).status).toBe(400)
    expect((await manager.post('/api/interventions/IL-1068/stop', { stoppedDate: '2026-09-01' })).status).toBe(403)
    for (const email of [EMAIL.leader, EMAIL.reviewer]) expect((await (await app.as(email)).post('/api/interventions/IL-1050/stop')).status).toBe(403)
    const r = await manager.post('/api/interventions/IL-1050/stop', { stoppedDate: '2026-09-01' })
    expect(r.status).toBe(200)
    expect(r.json.stoppedDate).toBe('2026-09-01')
    const d = await detail('IL-1050', manager)
    expect(d.intervention.status).toBe('Stopped')
    expect(d.intervention.assessment).toMatchObject({ state: 'stopped', nextStep: 'Discontinue, as the team chose' })
    const kept = before.checkIns.filter((c: { recordedDate: string | null; dueDate: string }) => c.recordedDate || c.dueDate <= '2026-09-01')
    // Check-ins end at the stop (FR-03): nothing left is shown as overdue.
    expect(d.checkIns).toEqual(kept.map((c: { overdue: boolean }) => ({ ...c, overdue: false })))
    expect(d.checkIns.some((c: { recordedDate: string | null; dueDate: string }) => !c.recordedDate && c.dueDate > '2026-09-01')).toBe(false)
    expect((await manager.post('/api/interventions/IL-1050/stop')).status).toBe(409)
  })
})

describe('FR-17 intervention detail stays within the user’s teams', () => {
  it('refuses interventions outside the user’s teams and roles without team results', async () => {
    expect((await (await app.as(EMAIL.managerD)).get('/api/interventions/IL-1042')).status).toBe(403)
    expect((await (await app.as(EMAIL.hrbp2)).get('/api/interventions/IL-1042')).status).toBe(403)
    expect((await (await app.as(EMAIL.leader)).get('/api/interventions/IL-1042')).status).toBe(403)
    expect((await hrbp.get('/api/interventions/IL-9999')).status).toBe(404)
    expect((await manager.get('/api/interventions/IL-1042')).status).toBe(200)
  })
})
