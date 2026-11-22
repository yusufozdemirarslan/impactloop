// Team results view (FR-15): the 12 items by level with foundation items marked, the latest average,
// change since last quarter and company average; Q00 from the latest annual survey; trends for Q00,
// engagement, outcomes and response rate; verdicts; no rankings; and the privacy minimum (Section 9).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EMAIL, startApp, type Client } from '../helpers/app'

const ITEMS = ['Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q06', 'Q07', 'Q08', 'Q09', 'Q10', 'Q11', 'Q12']
// PRD glossary: the four levels and the item names.
const LEVELS = ['Basic needs', 'Basic needs', 'Individual', 'Individual', 'Individual', 'Individual', 'Teamwork', 'Teamwork', 'Teamwork', 'Teamwork', 'Growth', 'Growth']
const NAMES = ["Know What's Expected", 'Materials and Equipment', 'Do What I Do Best', 'Recognition or Praise', 'Someone Cares About Me', 'Encourages My Development', 'Opinions Count', 'Mission or Purpose', 'Committed to Quality', 'Best Friend at Work', 'Talk About Progress', 'Learn and Grow']
const FOUNDATION = ['Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q06']
const OUTCOMES = ['turnover', 'absenteeism', 'productivity', 'csat']
const MIN = 4

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let hrbp2: Client
let currentDate: string
let quarters: string[]

beforeAll(async () => {
  app = await startApp()
  hrbp = await app.as(EMAIL.hrbp)
  hrbp2 = await app.as(EMAIL.hrbp2)
  const meta = (await hrbp.get('/api/meta')).json
  currentDate = meta.currentDate
  quarters = meta.quarters.map((q: any) => q.id)
})
afterAll(async () => app?.close())

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const survey = async (teamId: string, quarterId: string) => (await app.db.teamQuarter.findUnique({ where: { teamId_quarterId: { teamId, quarterId } } }))! as unknown as Record<string, number | boolean | null> & { responses: number; headcount: number; privacySuppressed: boolean }
const item = (row: Record<string, unknown>, id: string) => row[id.toLowerCase()] as number | null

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

describe('FR-15 team results view', () => {
  it('shows the 12 items by level, foundation items marked, with latest average, change since last quarter and company average', async () => {
    const r = await hrbp.get('/api/teams/C')
    expect(r.status).toBe(200)
    const t = r.json
    expect(t.team).toMatchObject({ id: 'C', name: 'Mortgage Servicing', suppressed: false })
    expect(t.latestQuarter).toBe('Q3 2026')
    expect(t.previousQuarter).toBe('Q2 2026')
    expect(t.items).toHaveLength(12)
    expect(t.items.map((i: any) => i.id)).toEqual(ITEMS)
    expect(t.items.map((i: any) => i.level)).toEqual(LEVELS)
    expect(t.items.map((i: any) => i.name)).toEqual(NAMES)
    expect(t.items.filter((i: any) => i.foundation === true).map((i: any) => i.id)).toEqual(FOUNDATION)
    expect(t.items.filter((i: any) => i.foundation === false).map((i: any) => i.id)).toEqual(ITEMS.slice(6))

    const latest = await survey('C', '2026Q3')
    const previous = await survey('C', '2026Q2')
    for (const it of t.items) {
      expect(it.latest, it.id).toBeCloseTo(item(latest, it.id)!, 10)
      expect(it.change, it.id).toBeCloseTo(item(latest, it.id)! - item(previous, it.id)!, 10)
      expect(typeof it.company, it.id).toBe('number')
      expect(it.company, it.id).toBeGreaterThanOrEqual(1)
      expect(it.company, it.id).toBeLessThanOrEqual(5)
    }
  })

  it('shows Q00 from the latest annual survey, the engagement score, outcomes, response rate and verdicts, with trends', async () => {
    const t = (await hrbp.get('/api/teams/C')).json
    // Q00 is asked only in the December annual survey.
    const annual = await survey('C', '2025Q4')
    expect(t.q00.quarter).toBe('Q4 2025')
    expect(t.q00.value).toBeCloseTo(item(annual, 'Q00')!, 10)
    expect(typeof t.q00.company).toBe('number')

    // The engagement score is the average of the 12 item averages, excluding Q00.
    const latest = await survey('C', '2026Q3')
    expect(t.engagement.value).toBeCloseTo(mean(ITEMS.map((i) => item(latest, i)!)), 10)
    expect(t.responseRate).toBeCloseTo((100 * latest.responses) / latest.headcount, 10)
    expect(t.outcomes.map((o: any) => o.id)).toEqual(OUTCOMES)
    for (const o of t.outcomes) {
      expect(typeof o.latest, o.id).toBe('number')
      expect(typeof o.company, o.id).toBe('number')
    }

    expect(Object.keys(t.trends).sort()).toEqual(['Q00', 'engagement', 'response', ...OUTCOMES].sort())
    expect(t.trends.Q00.map((p: any) => p.period)).toEqual(quarters.filter((q) => q.endsWith('Q4')))
    expect(t.trends.Q00[t.trends.Q00.length - 1].value).toBeCloseTo(t.q00.value, 10)
    for (const m of ['engagement', 'response', ...OUTCOMES]) {
      expect(t.trends[m].map((p: any) => p.period), m).toEqual(quarters)
      expect(t.trends[m].every((p: any) => typeof p.value === 'number'), m).toBe(true)
    }
    expect(t.trends.engagement[t.trends.engagement.length - 1].value).toBeCloseTo(t.engagement.value, 10)
    expect(t.trends.response[t.trends.response.length - 1].value).toBeCloseTo(t.responseRate, 10)
    for (const o of t.outcomes) expect(t.trends[o.id][t.trends[o.id].length - 1].value, o.id).toBeCloseTo(o.latest, 10)
    for (const p of t.trends.Q00) expect(p.value, p.period).toBeCloseTo(item(await survey('C', p.period), 'Q00')!, 10)

    // Verdicts for the team's interventions.
    expect(t.interventions.map((x: any) => x.id)).toEqual(['IL-1042'])
    expect(t.interventions[0].assessment).toMatchObject({ state: 'verdict', label: 'Meaningful improvement', tier: 3, confidence: 'Moderate' })
    const g = (await hrbp.get('/api/teams/G')).json
    expect(g.interventions.map((x: any) => x.id).sort()).toEqual(['IL-0995', 'IL-1050'])
  })

  it('has no rankings, strength labels, percentiles or recommendations', async () => {
    for (const id of ['C', 'K', 'S']) {
      const t = (await hrbp.get(`/api/teams/${id}`)).json
      expect([...keysDeep(t)].filter((k) => /rank|percentile|strength|weakness|quartile|recommend|best|worst/i.test(k)), id).toEqual([])
    }
    const list = (await hrbp.get('/api/teams')).json
    expect([...keysDeep(list)].filter((k) => /rank|percentile|strength|quartile|score/i.test(k))).toEqual([])
    const names = list.teams.map((x: any) => x.team.name)
    expect(names).toEqual([...names].sort((a: string, b: string) => a.localeCompare(b)))
  })

  it('computes company averages without teams below the privacy minimum', async () => {
    const t = (await hrbp.get('/api/teams/C')).json

    // Engagement: the average of every reportable team's score in the latest quarter, from /api/teams of the HR business partner of all four sites.
    const all = (await hrbp.get('/api/teams')).json.teams
    expect(all).toHaveLength(48)
    expect(all.find((x: any) => x.team.id === 'K').engagement).toBeNull()
    const engagement = all.map((x: any) => x.engagement).filter((v: unknown): v is number => typeof v === 'number')
    expect(engagement.length).toBeLessThan(48)
    expect(engagement.length).toBeGreaterThanOrEqual(MIN)
    expect(t.engagement.company).toBeCloseTo(mean(engagement), 10)

    // Q05 from the database: only team-quarters with at least 4 responses count.
    const rows = (await app.db.teamQuarter.findMany({ where: { quarterId: '2026Q3' } })) as unknown as { teamId: string; responses: number; privacySuppressed: boolean; q05: number | null }[]
    expect(rows).toHaveLength(48)
    const reportable = rows.filter((x) => x.responses >= MIN && !x.privacySuppressed && x.q05 !== null)
    expect(reportable.map((x) => x.teamId)).not.toContain('K')
    expect(reportable.length).toBeLessThan(rows.length)
    expect(t.items.find((i: any) => i.id === 'Q05').company).toBeCloseTo(mean(reportable.map((x) => x.q05!)), 10)

    // Q00 company average for the latest annual survey.
    const annual = (await app.db.teamQuarter.findMany({ where: { quarterId: '2025Q4' } })) as unknown as { responses: number; privacySuppressed: boolean; q00: number | null }[]
    const q00 = annual.filter((x) => x.responses >= MIN && !x.privacySuppressed && x.q00 !== null).map((x) => x.q00!)
    expect(t.q00.company).toBeCloseTo(mean(q00), 10)

    // Turnover from weekly data: teams averaging at least 4 members (and 7 weeks) in the quarter.
    const weeks = await app.db.teamWeek.findMany({ where: { quarterId: '2026Q3', weekStart: { lt: currentDate } }, select: { teamId: true, headcount: true, voluntaryLeavers: true } })
    const byTeam = new Map<string, { headcount: number; voluntaryLeavers: number }[]>()
    for (const w of weeks) byTeam.set(w.teamId, [...(byTeam.get(w.teamId) ?? []), w])
    const turnover: number[] = []
    for (const [teamId, ws] of byTeam) {
      const members = mean(ws.map((w) => w.headcount))
      if (members < MIN || ws.length < 7) {
        expect(teamId).not.toBe('C')
        continue
      }
      const personYears = ws.reduce((s, w) => s + (w.headcount * 7) / 365.25, 0)
      turnover.push((100 * ws.reduce((s, w) => s + w.voluntaryLeavers, 0)) / personYears)
    }
    expect(turnover.length).toBeLessThan(byTeam.size)
    expect(t.outcomes.find((o: any) => o.id === 'turnover').company).toBeCloseTo(mean(turnover), 9)
  })

  it('shows Identity Theft Response as suppressed with no numbers, but lists its intervention', async () => {
    const r = await hrbp.get('/api/teams/K')
    expect(r.status).toBe(200)
    const k = r.json
    expect(k.team).toMatchObject({ id: 'K', suppressed: true })
    expect(k.items).toHaveLength(12)
    for (const it of k.items) {
      expect(it.latest, it.id).toBeNull()
      expect(it.change, it.id).toBeNull()
    }
    expect(k.q00.value).toBeNull()
    expect(k.engagement.value).toBeNull()
    expect(k.responseRate).toBeNull()
    for (const o of k.outcomes) expect(o.latest, o.id).toBeNull()
    for (const [m, points] of Object.entries(k.trends) as [string, any[]][]) expect(points.every((p) => p.value === null), m).toBe(true)
    expect(k.weekly ?? null).toBeNull()
    // Company averages are unaffected by the hidden team.
    const c = (await hrbp.get('/api/teams/C')).json
    expect(k.items.map((i: any) => i.company)).toEqual(c.items.map((i: any) => i.company))

    // Identity Theft Response still logs interventions: its weekly one-on-ones is listed, not reportable, without result lines.
    const iv = k.interventions.find((x: any) => x.id === 'IL-1051')
    expect(iv).toBeDefined()
    expect(iv.typeLabel).toBe('Weekly one-on-ones')
    expect(iv.assessment.state).toBe('not-reportable')
    expect(iv.assessment.stateLabel).toBe('Not reportable')
    expect(iv.assessment.label ?? null).toBeNull()
    expect(iv.assessment.lines).toEqual([])
    expect(iv.assessment.exploratory).toEqual([])

    // Trend requests for Identity Theft Response return no values either.
    for (const m of ['turnover', 'Q05', 'engagement', 'response']) {
      const tr = await hrbp.get(`/api/teams/K/trend?measure=${m}`)
      expect(tr.status, m).toBe(200)
      expect(tr.json.points.every((p: any) => p.value === null), m).toBe(true)
    }
  })

  it('leaves change since last quarter blank when the previous quarter is below the privacy minimum (Wealth Advisory)', async () => {
    const latest = await survey('L', '2026Q3')
    const previous = await survey('L', '2026Q2')
    expect(latest.responses).toBeGreaterThanOrEqual(MIN)
    expect(previous.responses).toBeLessThan(MIN)
    const l = (await hrbp.get('/api/teams/L')).json
    expect(l.team.suppressed).toBe(false)
    for (const it of l.items) {
      expect(it.latest, it.id).toBeCloseTo(item(latest, it.id)!, 10)
      expect(it.change, it.id).toBeNull()
    }
    expect(l.trends.engagement.find((p: any) => p.period === '2026Q2').value).toBeNull()
  })

  it('opens only for the team’s managers and HR business partners', async () => {
    const manager = await app.as(EMAIL.manager)
    expect((await manager.get('/api/teams/C')).status).toBe(200)
    expect((await manager.get('/api/teams/G')).status).toBe(200)
    expect((await manager.get('/api/teams/D')).status).toBe(403)
    expect((await (await app.as(EMAIL.managerD)).get('/api/teams/C')).status).toBe(403)
    expect((await hrbp2.get('/api/teams/C')).status).toBe(403)
    expect((await hrbp2.get('/api/teams/C/trend?measure=Q05')).status).toBe(403)
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).get('/api/teams/C')).status, email).toBe(403)
    expect((await hrbp.get('/api/teams/I')).status).toBe(404)
    expect((await app.client().get('/api/teams/C')).status).toBe(401)
  })
})
