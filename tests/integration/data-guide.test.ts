// Data guide (FR-26, Sections 8 and 10): reviewers only; planted decisions with their intended results,
// starting levels, the data contract for every loaded table, the false-start result, expected results
// after each added quarter, test reports and limitations, and every expectation matching the app.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quarterById } from '../../shared/calendar'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { teamName } from '../../server/data/org'

const TABLES = ['units', 'departments', 'teams', 'quarters', 'team_weeks', 'team_quarter_surveys', 'intervention_log', 'check_ins']
const BUNDLE_TABLES = ['team_weeks', 'team_quarter_surveys', 'check_ins']
const PREPARED = readdirSync('data/quarters').sort()
const groundTruth = JSON.parse(readFileSync('data/ground_truth.json', 'utf8'))

let app: Awaited<ReturnType<typeof startApp>>
let reviewer: Client
let guide: any

beforeAll(async () => {
  app = await startApp()
  reviewer = await app.as(EMAIL.reviewer)
  const r = await reviewer.get('/api/data-guide')
  expect(r.status).toBe(200)
  guide = r.json
})
afterAll(async () => app?.close())

const header = (path: string) =>
  readFileSync(path, 'utf8')
    .replace(/^﻿/, '')
    .split(/\r?\n/)[0]
    .split(',')
    .map((c) => c.replace(/^"|"$/g, ''))

/** Result as the data guide writes it: the label for verdicts, the state otherwise. */
const resultOf = (a: any) => (a.state === 'verdict' ? a.label : a.stateLabel)

/** Every seeded intervention with its current assessment, from the HR business partner of all four sites (all 48 teams). */
async function allInterventions() {
  const all: any[] = (await (await app.as(EMAIL.hrbp)).get('/api/interventions')).json.interventions
  return all.filter((iv) => !iv.loggedDuringUse)
}

describe('FR-26 data guide', () => {
  it('opens for reviewers only', async () => {
    expect((await reviewer.get('/api/data-guide')).status).toBe(200)
    for (const who of ['hrbp', 'hrbp2', 'manager', 'managerD', 'managerQQ', 'leader', 'admin'] as const) {
      expect((await (await app.as(EMAIL[who])).get('/api/data-guide')).status, who).toBe(403)
    }
    expect((await app.client().get('/api/data-guide')).status).toBe(401)
  })

  it('records the planted decisions with their intended results (Section 8)', async () => {
    const decisions = guide.truth.decisions
    expect(decisions).toEqual(groundTruth.decisions)
    const d = (id: string) => decisions.find((x: any) => x.decision === id)
    const planted: [string, string, string, number, string | null, string][] = [
      ['IL-1042', 'Mortgage Servicing', 'Meaningful improvement', 3, 'Moderate', 'Expand to similar teams, or continue'],
      ['IL-1043', 'Credit Card Services', 'No meaningful change', 3, 'Moderate', 'Adjust how it is done, or discontinue'],
      ['IL-1044', 'Small Business Banking', 'No meaningful change', 3, 'Moderate', 'Adjust how it is done, or discontinue'],
      ['IL-1051', 'Identity Theft Response', 'Not reportable', 1, null, 'No verdict possible; discuss in team reviews'],
      ['IL-1077', 'Home Equity Lending', 'Below the evidence minimum', 1, null, 'Continue until a verdict is possible'],
      ['IL-1045', 'Premier Client Services', 'Meaningful improvement', 3, 'Low', 'Continue and re-check at the next team review'],
      ['IL-1046', 'Premier Client Services', 'Meaningful improvement', 3, 'Low', 'Continue and re-check at the next team review'],
      ['IL-1049', 'Account Opening', 'Not carried out', 1, null, 'Adjust: complete or re-plan before assessing'],
      ['IL-1008', 'Consumer Lending', 'Mixed result', 3, 'Moderate', 'Adjust how it is done, and discuss with the team'],
      ['IL-1011', 'Overdraft Services', 'Descriptive only: dates unreliable', 1, null, 'No verdict possible; discuss in team reviews'],
      ['IL-1047', 'Dispute Resolution', 'Meaningful improvement', 2, 'Low', 'Continue and re-check at the next team review'],
    ]
    for (const [id, team, verdict, tier, confidence, nextStep] of planted) {
      expect(d(id), id).toMatchObject({ team, expected_verdict: verdict, expected_tier: tier, expected_confidence: confidence, expected_next_step: nextStep })
      expect(d(id).story.length, id).toBeGreaterThan(0)
    }
    expect(d('IL-1044').expected_caveat).toMatch(/change matched similar teams/i)
    expect(d('IL-1077').expected_earliest_verdict_date).toBe('2027-04-01')
    for (const id of ['IL-1042', 'IL-1043', 'IL-1044']) expect(d(id).start_date, id).toBe('2026-01-08')

    // Planted values: verdicts carry the size, likely range and normal variation of each headline measure.
    for (const x of decisions.filter((y: any) => y.expected_state === 'verdict')) {
      expect(x.metrics.length, x.decision).toBeGreaterThanOrEqual(2)
      for (const m of x.metrics) {
        expect(typeof m.approximate_size, `${x.decision} ${m.metric}`).toBe('number')
        expect(m.likely_range, `${x.decision} ${m.metric}`).toHaveLength(2)
        expect(m.likely_range[0], `${x.decision} ${m.metric}`).toBeLessThanOrEqual(m.likely_range[1])
      }
    }
  })

  it('gives no number for a team below the privacy minimum, its headcount included (D26, E2E-02)', async () => {
    // The teams below the minimum, by the rules (Identity Theft Response's 3 members).
    const below = (await allInterventions()).filter((iv) => iv.assessment.state === 'not-reportable' && /fewer than 4 members/.test(iv.assessment.missing.join(' '))).map((iv) => teamName(iv.teamId))
    expect(below).toContain('Identity Theft Response')
    const stories = guide.truth.decisions.filter((d: any) => below.includes(d.team))
    expect(stories.length).toBeGreaterThan(0)
    for (const d of stories) {
      // Written as "fewer than 4 members", never as a count, in words or digits.
      expect(d.story, d.decision).not.toMatch(/\b(?:one|two|three|[0-3])[- ]?members?\b/i)
      expect(d.story.replace(/fewer than 4/gi, ''), d.decision).not.toMatch(/\d/)
      expect(d.story, d.decision).toMatch(/fewer than 4 members/i)
    }
  })

  it('shows the ground truth as shipped, whatever copy an older database holds (E2E-02, FU-02, D86, D87)', async () => {
    // A database seeded before D86 and D87 kept its own copy, with Identity Theft Response's headcount and per-type counts of 1.
    const old = structuredClone(groundTruth)
    old.decisions.find((d: any) => d.team === 'Identity Theft Response').story = 'Three-member team: below the privacy minimum everywhere.'
    old.acceptance_scenario_5_summary.facts = JSON.parse(readFileSync('tests/helpers/summary-facts-before-b04.json', 'utf8'))
    const content = JSON.stringify(old)
    await app.db.referenceDoc.upsert({ where: { key: 'ground_truth' }, create: { key: 'ground_truth', content }, update: { content } })
    const truth = (await reviewer.get('/api/data-guide')).json.truth
    expect(truth).toEqual(groundTruth)
    expect(JSON.stringify(truth)).not.toMatch(/three-member/i)
    for (const t of truth.acceptance_scenario_5_summary.facts.byType) for (const n of Object.values(t.counts ?? {}) as number[]) expect(n === 0 || n >= 4, t.type).toBe(true)
  })

  it('matches what the app shows now for every planted decision', async () => {
    const byId = new Map((await allInterventions()).map((iv) => [iv.id, iv]))
    const mismatches: string[] = []
    for (const d of guide.truth.decisions) {
      const a = byId.get(d.decision)?.assessment
      if (!a) {
        mismatches.push(`${d.decision}: not found`)
        continue
      }
      const got = { verdict: resultOf(a), tier: a.tier, confidence: a.confidence ?? null, nextStep: a.nextStep, earliest: a.earliestVerdictDate ?? null }
      const want = { verdict: d.expected_verdict, tier: d.expected_tier, confidence: d.expected_confidence, nextStep: d.expected_next_step, earliest: d.expected_earliest_verdict_date }
      if (JSON.stringify(got) !== JSON.stringify(want)) mismatches.push(`${d.decision}: app ${JSON.stringify(got)} vs guide ${JSON.stringify(want)}`)
      if (d.expected_caveat && !a.caveats.some((c: string) => c.toLowerCase().startsWith(d.expected_caveat.toLowerCase()))) mismatches.push(`${d.decision}: caveat "${d.expected_caveat}" missing`)
    }
    expect(mismatches).toEqual([])
  })

  it('records the starting levels of the synthetic organization (Section 8)', () => {
    const s = guide.truth.starting_levels
    expect(s.engagement_score).toBeCloseTo(4.46, 1)
    expect(s.productivity).toBeCloseTo(104, 0)
    expect(s.customer_satisfaction).toBeCloseTo(78, 0)
    expect(s.absenteeism_before_2026).toBeCloseTo(9.1, 1)
    expect(s.absenteeism_from_2026).toBeCloseTo(6.8, 1)
    // Section 8 lists Q00 (overall satisfaction, about 4.54) among the starting levels too.
    const q00 = Object.entries(s).find(([k]) => /q00|overall/i.test(k))
    expect(q00, 'starting level for Q00').toBeDefined()
    expect(Number(q00![1])).toBeCloseTo(4.54, 1)
  })

  it('includes the data contract for every loaded table, matching the files', () => {
    const contract = guide.contract
    expect(Object.keys(contract).sort()).toEqual([...TABLES].sort())
    for (const name of TABLES) {
      const spec = contract[name]
      expect(spec.file, name).toBe(`${name}.csv`)
      expect(spec.description.length, name).toBeGreaterThan(0)
      expect(spec.columns.map((c: any) => c.name), name).toEqual(header(join('data/csv', spec.file)))
      for (const c of spec.columns) {
        expect(c.description.length, `${name}.${c.name}`).toBeGreaterThan(0)
        expect(typeof c.required, `${name}.${c.name}`).toBe('boolean')
        expect(c.type, `${name}.${c.name}`).toBeTruthy()
      }
    }
    // Prepared quarterly bundles follow the same contract.
    for (const q of PREPARED) for (const t of BUNDLE_TABLES) expect(contract[t].columns.map((c: any) => c.name), `${q}/${t}`).toEqual(header(join('data/quarters', q, `${t}.csv`)))
    // Units and allowed values are documented.
    const col = (t: string, c: string) => contract[t].columns.find((x: any) => x.name === c)
    expect(col('check_ins', 'response').allowed).toEqual(['Done as planned', 'Partly done', 'Not done'])
    expect(col('intervention_log', 'owner').allowed).toEqual(['Manager', 'Team member'])
    expect(col('team_weeks', 'headcount').unit).toBe('people')
    expect(col('team_quarter_surveys', 'response_rate').unit).toBe('%')
    for (const t of ['team_weeks', 'team_quarter_surveys', 'intervention_log']) expect(col(t, 'synthetic_marker'), t).toMatchObject({ required: true })
  })

  it('records the false-start result for both team-size groups', () => {
    const fs = guide.truth.false_start_test
    expect(fs.groups.map((g: any) => g.group).sort()).toEqual(['10 or more members', 'Under 10 members'])
    for (const g of fs.groups) {
      expect(g.assessed, g.group).toBeGreaterThan(0)
      expect(g.rate, g.group).toBeCloseTo(g.improvements / g.assessed, 10)
      expect(g.rate, g.group).toBeLessThanOrEqual(0.1)
      expect(g.passed, g.group).toBe(true)
    }
    expect(fs.passed).toBe(true)
  })

  it('records the expected results after each added quarter', () => {
    const after = guide.truth.expected_after_each_added_quarter
    expect(PREPARED).toEqual(['2026Q4', '2027Q1', '2027Q2', '2027Q3'])
    expect(after.map((a: any) => a.quarter_added)).toEqual(PREPARED)
    const ids = guide.truth.decisions.map((d: any) => d.decision).sort()
    for (const a of after) {
      expect(a.current_date, a.quarter_added).toBe(quarterById(a.quarter_added)!.arrives)
      expect(Object.values(a.verdict_counts).reduce((s: number, n) => s + (n as number), 0), a.quarter_added).toBe(guide.truth.totals.interventions)
      expect(a.planted.map((p: any) => p.decision).sort(), a.quarter_added).toEqual(ids)
      for (const p of a.planted) expect(p.next_step.length, `${a.quarter_added} ${p.decision}`).toBeGreaterThan(0)
    }
    // Acceptance scenario 6: Home Equity Lending after two added quarters.
    expect(guide.truth.after_two_quarters).toEqual([expect.objectContaining({ decision: 'IL-1077', team: 'Home Equity Lending', expected_verdict: 'Meaningful improvement', expected_tier: 3, expected_confidence: 'Moderate' })])
    const m = (q: string) => after.find((a: any) => a.quarter_added === q).planted.find((p: any) => p.decision === 'IL-1077')
    expect(m('2026Q4').result).toBe('Below the evidence minimum')
    expect(m('2027Q1').result).toBe('Meaningful improvement, Tier 3, Moderate')
  })

  it('records the expected leadership summary for acceptance scenario 5 (Section 10)', () => {
    // "Summarize last quarter's intervention results for the steering committee." -> "The summary recorded in the data guide."
    const key = Object.keys(guide.truth).find((k) => /summar/i.test(k))
    expect(key, 'a recorded leadership summary in the data guide').toBeDefined()
  })

  it('states its limitations, including that interventions logged during use show no planted effect', () => {
    const lim: string[] = guide.truth.limitations
    expect(lim.some((l) => /logged (while using the app|during use)/i.test(l) && /no planted effect/i.test(l))).toBe(true)
    expect(lim.some((l) => /logged (while using the app|during use)/i.test(l) && /playbook/i.test(l) && /summar/i.test(l))).toBe(true)
    expect(lim.some((l) => /synthetic/i.test(l))).toBe(true)
    expect(guide.truth.organization).toMatch(/synthetic/i)
    expect(guide.truth.generated_with).toMatchObject({ current_date: '2026-10-26', history: '2023Q4 to 2026Q3' })
  })

  it('shows reviewers the latest test reports', async () => {
    const summary = { targets: { routing: 0.95 }, failures: [] }
    const report = await app.db.testReport.create({ data: { kind: 'Evaluation suite (FR-25)', passed: true, summary: JSON.stringify(summary) } })
    const g = (await reviewer.get('/api/data-guide')).json
    expect(g.reports.find((x: any) => x.id === report.id)).toMatchObject({ kind: 'Evaluation suite (FR-25)', passed: true, summary })
    expect((await (await app.as(EMAIL.hrbp)).get('/api/data-guide')).status).toBe(403)
  })

  it('stays accurate as each prepared quarter is added', async () => {
    const admin = await app.as(EMAIL.admin)
    for (const expected of guide.truth.expected_after_each_added_quarter.slice(0, 2)) {
      const add = await admin.post('/api/admin/quarters/next')
      expect(add.status, expected.quarter_added).toBe(200)
      expect(add.json.quarter).toBe(expected.quarter_added)
      expect(add.json.currentDate).toBe(expected.current_date)
      const ivs = await allInterventions()
      const counts: Record<string, number> = {}
      for (const iv of ivs) counts[resultOf(iv.assessment)] = (counts[resultOf(iv.assessment)] ?? 0) + 1
      expect(counts, expected.quarter_added).toEqual(expected.verdict_counts)
      const byId = new Map(ivs.map((iv) => [iv.id, iv.assessment]))
      for (const p of expected.planted) {
        const a = byId.get(p.decision)
        const got = a.state === 'verdict' ? `${a.label}, Tier ${a.tier}, ${a.confidence}` : a.stateLabel
        expect({ result: got, next_step: a.nextStep }, `${expected.quarter_added} ${p.decision}`).toEqual({ result: p.result, next_step: p.next_step })
      }
    }
  })
})
