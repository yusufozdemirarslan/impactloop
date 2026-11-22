// Data isolation (FR-17, PRD Sections 4 and 9; plan step 4.3): managers see only their own teams,
// HR business partners only the teams in their units, leaders units only, administrators no
// results, and Identity Theft Response (below the privacy minimum) never shows a number. Role limits and the privacy
// minimum apply before results reach a page, an answer or the AI.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { LlmRequest } from '../../server/agent/llm'
import { type Client, EMAIL, startApp } from '../helpers/app'
import { FakeLlm, defaultScript, final, reply, toolCall, type Script } from '../helpers/fake-llm'
import { ANY_TEAM } from '../helpers/teams'
import { teamsNamed } from '../../server/agent/check'

const OUTSIDE = 'Outside-scope probe'
const PRIVACY = 'Privacy probe'
const lastUser = (req: LlmRequest) => [...req.messages].reverse().find((m) => m.role === 'user')?.content ?? ''

/**
 * Scripted model. The two probe questions call the agent's tools with other teams' ids (or Identity Theft Response's)
 * and then answer; the outside-scope probe also names IL-1060 in its final answer. Everything else
 * follows the default script.
 */
const script: Script = (req, call) => {
  // The plain-language logging fill (FR-02): a model that names teams outside the user's scope.
  if (req.jsonSchema?.name === 'log_form')
    return reply([], JSON.stringify({ type: 'Weekly one-on-ones', other_name: null, team_ids: ['QQ', 'C', 'D'], start_date: '2026-11-02', focus_item: 'Q05', intended_outcome: 'turnover', owner: 'Manager', check_in_weeks: 4 }))
  const q = lastUser(req)
  if (!req.tools?.length || (!q.startsWith(OUTSIDE) && !q.startsWith(PRIVACY))) return defaultScript(req, call)
  const done = req.messages.some((m) => m.role === 'tool')
  if (q.startsWith(OUTSIDE)) {
    if (!done)
      return reply([
        toolCall('list_teams', {}),
        toolCall('list_decisions', { team_id: null, intervention_type: null }),
        toolCall('list_decisions', { team_id: 'QQ', intervention_type: null }),
        toolCall('compute_impact', { intervention_id: 'IL-1060', team_id: null, intervention_type: null }),
        toolCall('compute_impact', { intervention_id: null, team_id: 'Digital Wallet Support', intervention_type: null }),
        toolCall('compute_impact', { intervention_id: 'il-0984', team_id: null, intervention_type: null }),
        toolCall('get_metric_trend', { team_id: 'QQ', metric: 'absenteeism', granularity: 'quarter' }),
        toolCall('get_metric_trend', { team_id: 'qq', metric: 'absenteeism', granularity: 'week' }),
        toolCall('get_leadership_summary', { quarter: null }),
        toolCall('get_summaries', {}),
      ])
    // A model that tries to put another team's intervention into the answer anyway.
    return reply([toolCall('final_answer', final({ answer_type: 'verdict', explanation: 'The pilot coincided with lower absenteeism.', intervention_ids: ['IL-1060'], team_ids: ['QQ'] }))])
  }
  if (!done)
    return reply([
      toolCall('list_teams', {}),
      toolCall('get_metric_trend', { team_id: 'K', metric: 'turnover', granularity: 'quarter' }),
      toolCall('get_metric_trend', { team_id: 'K', metric: 'Q05', granularity: 'quarter' }),
      toolCall('get_metric_trend', { team_id: 'K', metric: 'absenteeism', granularity: 'week' }),
      toolCall('compute_impact', { intervention_id: 'IL-1051', team_id: null, intervention_type: null }),
    ])
  return reply([toolCall('final_answer', final({ answer_type: 'trend', explanation: 'Identity Theft Response is below the privacy minimum, so no numbers can be shown.', team_ids: ['K'], trend_metric: 'turnover', trend_granularity: 'quarter' }))])
}

const llm = new FakeLlm(script)
let app: Awaited<ReturnType<typeof startApp>>
let manager: Client, managerD: Client, managerQQ: Client, hrbp: Client, hrbp2: Client, leader: Client, admin: Client
const units = new Map<string, Set<string>>()
const ALL_TEAMS = new Set<string>()

/** Every team and intervention a response refers to: teamId fields, "Payroll Services" names and IL ids. */
function refs(json: unknown) {
  const teams = new Set<string>()
  const ivs = new Set<string>()
  const walk = (v: unknown, key?: string): void => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, key))
    if (v && typeof v === 'object') return Object.entries(v).forEach(([k, x]) => walk(x, k))
    if (typeof v !== 'string') return
    if (key === 'teamId' || key === 'team_id') teams.add(v)
    for (const t of teamsNamed(v)) teams.add(t)
    for (const m of v.matchAll(/\bIL-\d{4}\b/g)) ivs.add(m[0])
  }
  walk(json)
  return { teams, ivs }
}
const teamIdsOf = (json: { teams: { team: { id: string } }[] }) => json.teams.map((t) => t.team.id).sort()
const unitTeams = (...ids: string[]) => new Set(ids.flatMap((u) => [...units.get(u)!]))
const ivTeams = async (teamIds: Set<string>) => new Set((await app.db.intervention.findMany({ where: { teamId: { in: [...teamIds] } } })).map((iv) => iv.id))

beforeAll(async () => {
  app = await startApp({ llm })
  for (const t of await app.db.team.findMany()) {
    if (!units.has(t.unitId)) units.set(t.unitId, new Set())
    units.get(t.unitId)!.add(t.id)
    ALL_TEAMS.add(t.id)
  }
  manager = await app.as(EMAIL.manager)
  managerD = await app.as(EMAIL.managerD)
  managerQQ = await app.as(EMAIL.managerQQ)
  hrbp = await app.as(EMAIL.hrbp)
  hrbp2 = await app.as(EMAIL.hrbp2)
  leader = await app.as(EMAIL.leader)
  admin = await app.as(EMAIL.admin)
})
afterAll(async () => app?.close())

const LOG = { type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2026-11-02', owner: 'Manager', checkInWeeks: 4 }

describe('FR-17 role-based views: a manager of Mortgage Servicing and Deposit Account Services sees only those teams (PRD Section 4)', () => {
  it('gets 403 for other teams, their trends and their interventions', async () => {
    for (const p of ['/api/teams/QQ', '/api/teams/D', '/api/teams/K', '/api/interventions/IL-1060', '/api/interventions/IL-0984', '/api/teams/QQ/trend?measure=Q05', '/api/teams/QQ/trend?measure=absenteeism&granularity=week', '/api/teams/D/trend?measure=turnover']) {
      const r = await manager.get(p)
      expect(r.status, p).toBe(403)
      expect(JSON.stringify(r.json), p).not.toMatch(/IL-\d{4}|"points"|"items"|"assessment"/)
    }
    expect((await manager.get('/api/teams/C')).status).toBe(200)
    expect((await manager.get('/api/teams/G/trend?measure=Q04')).status).toBe(200)
    expect((await manager.get('/api/interventions/IL-1042')).status).toBe(200)
  })

  it('stays refused with a trailing slash, a HEAD request or an upper-case /API prefix', async () => {
    expect((await manager.get('/api/teams/QQ/')).status).toBe(403)
    expect((await manager.get('/api/interventions/IL-1060/')).status).toBe(403)
    expect((await manager.req('HEAD', '/api/teams/QQ')).status).toBe(403)
    expect((await manager.get('/API/teams/QQ')).status).toBe(403)
    expect((await manager.get('/API/interventions/IL-1060')).status).toBe(403)
  })

  it('cannot open the pages of other teams or their interventions', async () => {
    expect((await manager.get('/teams/QQ')).status).toBe(403)
    expect((await manager.get('/teams/D')).status).toBe(403)
    expect((await manager.get('/interventions/IL-1060')).status).toBe(403)
    expect((await manager.get('/teams/G')).status).toBe(200)
  })

  it('cannot record a check-in of another team', async () => {
    const due = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: 'IL-1060', recordedDate: null }, orderBy: { number: 'asc' } })
    const r = await manager.post(`/api/check-ins/${due.id}`, { response: 'Done as planned' })
    expect(r.status).toBe(403)
    expect(await app.db.checkIn.findUniqueOrThrow({ where: { id: due.id } })).toMatchObject({ recordedDate: null, response: null })
    const recorded = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: 'IL-0984' } })
    expect((await manager.post(`/api/check-ins/${recorded.id}`, { response: 'Not done' })).status).toBe(403)
    expect(await app.db.checkIn.findUniqueOrThrow({ where: { id: recorded.id } })).toMatchObject({ recordedDate: recorded.recordedDate, response: recorded.response })
  })

  it("cannot correct or stop another team's intervention", async () => {
    expect((await manager.patch('/api/interventions/IL-1060', { owner: 'Team member', checkInWeeks: 6 })).status).toBe(403)
    expect((await manager.post('/api/interventions/IL-1060/stop', {})).status).toBe(403)
    expect((await manager.post('/api/interventions/IL-0984/stop', {})).status).toBe(403)
    expect(await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1060' } })).toMatchObject({ owner: 'Manager', checkInWeeks: 4, stoppedDate: null })
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-0984' } })).stoppedDate).toBeNull()
    expect(await app.db.interventionChange.count({ where: { interventionId: { in: ['IL-1060', 'IL-0984'] } } })).toBe(0)
  })

  it('cannot log an intervention for another team', async () => {
    const before = await app.db.intervention.count()
    for (const teamIds of [['QQ'], ['D'], ['K']]) expect((await manager.post('/api/interventions', { ...LOG, teamIds })).status, teamIds[0]).toBe(403)
    expect(await app.db.intervention.count()).toBe(before)
    expect(await app.db.notification.count({ where: { kind: 'logged' } })).toBe(0)
  })

  it('lists only Mortgage Servicing and Deposit Account Services in interventions, teams, the dashboard, check-ins, the menu and meta', async () => {
    const mine = new Set(['C', 'G'])
    const mineIvs = await ivTeams(mine)
    const ivs = await manager.get('/api/interventions')
    expect(ivs.status).toBe(200)
    expect(new Set(ivs.json.interventions.map((x: { teamId: string }) => x.teamId))).toEqual(mine)
    expect(ivs.json.interventions.map((x: { id: string }) => x.id).sort()).toEqual([...mineIvs].sort())
    expect(teamIdsOf((await manager.get('/api/teams')).json)).toEqual(['C', 'G'])
    const dash = (await manager.get('/api/dashboard')).json
    expect(dash.kind).toBe('teams')
    // The dashboard lists teams in name order: Deposit Account Services, Mortgage Servicing.
    expect(dash.rows.map((r: { team: { id: string } }) => r.team.id)).toEqual(['G', 'C'])
    expect(dash.kpis.teams).toBe(2)
    const meta = (await manager.get('/api/meta')).json
    expect(meta.teams.map((t: { id: string }) => t.id).sort()).toEqual(['C', 'G'])
    expect(meta.units.map((u: { id: string }) => u.id)).toEqual(['ashford'])
    // The menu screen (with the uncategorized list) is for HR business partners only.
    expect((await manager.get('/api/menu')).status).toBe(403)
    for (const [name, json] of [['interventions', ivs.json], ['dashboard', dash], ['meta', meta]] as const) {
      const seen = refs(json)
      expect(seen.teams.size, name).toBeGreaterThan(0)
      expect([...seen.teams].filter((t) => !mine.has(t)), name).toEqual([])
      expect([...seen.ivs].filter((id) => !mineIvs.has(id)), name).toEqual([])
    }
  })

  it('sees only C and G items in /api/check-ins', async () => {
    const r = await manager.get('/api/check-ins')
    expect(r.status).toBe(200)
    const items = [...r.json.due, ...r.json.history] as { intervention: { teamId: string; id: string } }[]
    expect(r.json.due.length).toBeGreaterThan(0)
    expect(r.json.history.length).toBeGreaterThan(0)
    expect(new Set(items.map((c) => c.intervention.teamId))).toEqual(new Set(['C', 'G']))
    const seen = refs(r.json)
    expect([...seen.teams].filter((t) => t !== 'C' && t !== 'G')).toEqual([])
  })

  it("cannot read another user's Ask conversation", async () => {
    const asked = await hrbp.post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })
    expect(asked.status).toBe(200)
    expect((await hrbp.get(`/api/ask/history?conversationId=${asked.json.conversationId}`)).json.turns.length).toBe(1)
    expect((await manager.get(`/api/ask/history?conversationId=${asked.json.conversationId}`)).json.turns).toEqual([])
    expect((await manager.post(`/api/answers/${asked.json.id}/flag`, { reason: 'Not mine to flag' })).status).toBe(404)
  })

  it('the AI logging fill is offered only C and G, and out-of-scope teams it names are dropped (FR-02)', async () => {
    const from = llm.calls.length
    const description = 'Weekly one-on-ones on Digital Wallet Support and Mortgage Servicing from 2 November, owned by the manager'
    const r = await manager.post('/api/interventions/parse', { description })
    expect(r.status).toBe(200)
    expect(r.json.fields.team_ids).toEqual(['C'])
    const sent = llm.calls.slice(from).find((c) => c.jsonSchema?.name === 'log_form')!
    const schema = sent.jsonSchema!.schema as { properties: { team_ids: { items: { enum: string[] } } } }
    expect([...schema.properties.team_ids.items.enum].sort()).toEqual(['C', 'G'])
    expect(teamsNamed(JSON.stringify(sent.messages.filter((m) => m.role === 'system'))).filter((t) => t === 'QQ' || t === 'D')).toEqual([])
    // The description is used once and never stored.
    expect(JSON.stringify(await app.db.auditLog.findMany())).not.toContain(description)
  })

  it('declines a question about another team without any of its results', async () => {
    const r = await manager.post('/api/ask', { question: 'Did the flexible hours pilot reduce absenteeism on Digital Wallet Support?' })
    expect(r.status).toBe(200)
    expect(r.json.answerType).toBe('decline')
    expect(r.json.verdicts).toEqual([])
    expect(r.json.trend).toBeNull()
    // Nothing about QQ's intervention comes back (the question itself is echoed, so it is left out).
    expect(JSON.stringify({ ...r.json, question: undefined })).not.toMatch(/IL-1060|flexible hours/i)
  })

  it('gives the AI nothing about other teams, and withholds an answer that names one (FR-21)', async () => {
    const from = llm.calls.length
    const r = await manager.post('/api/ask', { question: `${OUTSIDE}: how did the flexible hours pilot on Digital Wallet Support go?` })
    expect(r.status).toBe(200)
    const transcript = llm.calls.slice(from).find((c) => c.messages.some((m) => m.role === 'user' && m.content?.startsWith(OUTSIDE)))!.messages
    const names = new Map(transcript.flatMap((m) => m.tool_calls ?? []).map((t) => [t.id, t.function.name]))
    const results = transcript.filter((m) => m.role === 'tool').map((m) => ({ name: names.get(m.tool_call_id!)!, result: JSON.parse(m.content ?? 'null') }))
    const of = (name: string) => results.filter((x) => x.name === name).map((x) => x.result)
    expect(of('list_teams')[0].teams.map((t: { team_id: string }) => t.team_id)).toEqual(['C', 'G'])
    const [allDecisions, qqDecisions] = of('list_decisions')
    expect(new Set(allDecisions.decisions.map((d: { team_id: string }) => d.team_id))).toEqual(new Set(['C', 'G']))
    expect(qqDecisions).toEqual({ error: expect.any(String) })
    for (const x of of('compute_impact')) expect(x).toEqual({ error: expect.any(String) })
    for (const x of of('get_metric_trend')) expect(x).toEqual({ error: expect.any(String) })
    expect(of('get_leadership_summary')[0]).toEqual({ error: expect.any(String) })
    // A manager reads no leadership summaries, so not their list either (gap-1).
    expect(of('get_summaries')[0]).toEqual({ error: expect.any(String) })
    const shared =JSON.stringify(results.filter((x) => x.name !== 'final_answer'))
    expect(shared).not.toMatch(/IL-1060|IL-0984|Flexible hours|Digital Wallet Support|Card Fraud Detection\b|"QQ"|"D"/)
    // The final answer named IL-1060 and Digital Wallet Support, so it is withheld with a reason and sent to review.
    expect(r.json.checkStatus).toBe('withheld')
    expect(r.json.explanation).toBeNull()
    expect(r.json.verdicts).toEqual([])
    expect(r.json.notes.length).toBeGreaterThan(0)
    expect(await app.db.reviewItem.findUnique({ where: { queryId: r.json.id } })).toMatchObject({ reason: 'Withheld', status: 'Open' })
  })
})

describe('FR-17 single-team managers see only their team', () => {
  it('Card Fraud Detection and Digital Wallet Support managers see only D and QQ', async () => {
    expect(teamIdsOf((await managerD.get('/api/teams')).json)).toEqual(['D'])
    expect(teamIdsOf((await managerQQ.get('/api/teams')).json)).toEqual(['QQ'])
    expect(new Set((await managerD.get('/api/interventions')).json.interventions.map((x: { teamId: string }) => x.teamId))).toEqual(new Set(['D']))
    expect(new Set((await managerQQ.get('/api/interventions')).json.interventions.map((x: { teamId: string }) => x.teamId))).toEqual(new Set(['QQ']))
    expect((await managerD.get('/api/teams/C')).status).toBe(403)
    expect((await managerD.get('/api/interventions/IL-0984')).status).toBe(200)
    expect((await managerQQ.get('/api/interventions/IL-1042')).status).toBe(403)
    expect((await managerQQ.get('/api/interventions/IL-1060')).status).toBe(200)
  })

  it("lets Digital Wallet Support's own manager record the check-in that was refused to the manager of C and G", async () => {
    const due = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: 'IL-1060', recordedDate: null }, orderBy: { number: 'asc' } })
    expect((await manager.post(`/api/check-ins/${due.id}`, { response: 'Done as planned' })).status).toBe(403)
    const r = await managerQQ.post(`/api/check-ins/${due.id}`, { response: 'Done as planned' })
    expect(r.status).toBe(200)
    expect((await app.db.checkIn.findUniqueOrThrow({ where: { id: due.id } })).response).toBe('Done as planned')
  })
})

describe('FR-17 HR business partners see only the teams in their units (PRD Section 4)', () => {
  it('hrbp (all four sites) sees all 48 teams', async () => {
    const mine = unitTeams('ashford', 'bellmont', 'carrow', 'dunmore')
    expect(mine).toEqual(ALL_TEAMS)
    expect(mine.size).toBe(48)
    expect(teamIdsOf((await hrbp.get('/api/teams')).json)).toEqual([...mine].sort())
    const meta = (await hrbp.get('/api/meta')).json
    expect(meta.units.map((u: { id: string }) => u.id)).toEqual(['ashford', 'bellmont', 'carrow', 'dunmore'])
    expect(meta.teams.map((t: { id: string }) => t.id).sort()).toEqual([...mine].sort())
    for (const p of ['/api/interventions', '/api/dashboard', '/api/check-ins', '/api/menu']) {
      const r = await hrbp.get(p)
      expect(r.status, p).toBe(200)
      const seen = refs(r.json)
      expect([...seen.teams].some((t) => /^[A-Z]$/.test(t)), p).toBe(true)
      expect([...seen.teams].some((t) => /^([A-Z])\1$/.test(t)), p).toBe(true)
    }
    expect((await hrbp.get('/api/dashboard')).json.rows.map((r: { team: { id: string } }) => r.team.id).sort()).toEqual([...mine].sort())
    for (const p of ['/api/teams/C', '/api/teams/QQ', '/api/interventions/IL-1042', '/api/interventions/IL-1060', '/teams/QQ']) expect((await hrbp.get(p)).status, p).toBe(200)
  })

  it('hrbp2 gets 403 for Mortgage Servicing and its intervention, check-ins, trends and page', async () => {
    const owner = (await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1042' } })).owner
    expect((await hrbp2.get('/api/teams/C')).status).toBe(403)
    expect((await hrbp2.get('/api/teams/C/trend?measure=Q05')).status).toBe(403)
    expect((await hrbp2.get('/api/interventions/IL-1042')).status).toBe(403)
    expect((await hrbp2.patch('/api/interventions/IL-1042', { owner: 'Team member' })).status).toBe(403)
    expect((await hrbp2.post('/api/interventions/IL-0995/categorize', { category: 'Coaching' })).status).toBe(403)
    const ci = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: 'IL-1042' } })
    expect((await hrbp2.post(`/api/check-ins/${ci.id}`, { response: 'Not done' })).status).toBe(403)
    expect((await hrbp2.get('/teams/C')).status).toBe(403)
    expect((await hrbp2.get('/interventions/IL-1042')).status).toBe(403)
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1042' } })).owner).toBe(owner)
  })

  it('hrbp2 cannot log one intervention for an in-scope and an out-of-scope team, and nothing is saved', async () => {
    const before = await app.db.intervention.count()
    const r = await hrbp2.post('/api/interventions', { ...LOG, teamIds: ['QQ', 'C'] })
    expect(r.status).toBe(403)
    expect(await app.db.intervention.count()).toBe(before)
  })

  it('hrbp2 (Carrow and Dunmore) sees exactly the double-letter teams and gets 403 for Mortgage Servicing', async () => {
    const mine = unitTeams('carrow', 'dunmore')
    expect(mine.size).toBe(24)
    expect([...mine].every((t) => /^([A-Z])\1$/.test(t))).toBe(true)
    expect(teamIdsOf((await hrbp2.get('/api/teams')).json)).toEqual([...mine].sort())
    const mineIvs = await ivTeams(mine)
    for (const p of ['/api/interventions', '/api/dashboard', '/api/check-ins']) {
      const seen = refs((await hrbp2.get(p)).json)
      expect(seen.teams.size, p).toBeGreaterThan(0)
      expect([...seen.teams].filter((t) => !mine.has(t)), p).toEqual([])
      expect([...seen.ivs].filter((id) => !mineIvs.has(id)), p).toEqual([])
    }
    expect((await hrbp2.get('/api/teams/QQ')).status).toBe(200)
    expect((await hrbp2.get('/api/teams/C')).status).toBe(403)
    expect((await hrbp2.get('/api/teams/C/trend?measure=Q05')).status).toBe(403)
    expect((await hrbp2.get('/api/interventions/IL-1042')).status).toBe(403)
  })
})

describe('FR-13 leaders see units only (PRD Section 4)', () => {
  it('gets 403 for every team-level route', async () => {
    for (const [method, p] of [
      ['GET', '/api/teams'],
      ['GET', '/api/teams/C'],
      ['GET', '/api/teams/C/trend?measure=Q05'],
      ['GET', '/api/interventions'],
      ['GET', '/api/interventions/IL-1042'],
      ['GET', '/api/check-ins'],
      ['GET', '/api/playbook'],
      ['GET', '/api/menu'],
      ['POST', '/api/interventions'],
      ['POST', '/api/ask'],
    ] as const) {
      const r = await leader.req(method, p, method === 'POST' ? { ...LOG, teamIds: ['C'], question: 'How is Mortgage Servicing doing?' } : undefined)
      expect(r.status, `${method} ${p}`).toBe(403)
    }
  })

  it("gets a unit-level dashboard with no team ids anywhere in the JSON, each figure covering at least 4 teams", async () => {
    const r = await leader.get('/api/dashboard')
    expect(r.status).toBe(200)
    expect(r.json.kind).toBe('units')
    expect(r.json.units.map((u: { unitId: string }) => u.unitId)).toEqual(['ashford', 'bellmont', 'carrow', 'dunmore'])
    expect(r.json.rows).toBeUndefined()
    const keys: string[] = []
    const strings: string[] = []
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) return v.forEach(walk)
      if (v && typeof v === 'object') return Object.entries(v).forEach(([k, x]) => (keys.push(k), walk(x)))
      if (typeof v === 'string') strings.push(v)
    }
    walk(r.json)
    expect(keys.filter((k) => /^team(Id|Ids|Name)?$|^interventions?$|^rows$/.test(k))).toEqual([])
    expect(strings.filter((s) => ALL_TEAMS.has(s) || ANY_TEAM.test(s) || /\bIL-\d{4}\b/.test(s))).toEqual([])
    for (const u of r.json.units) {
      // The unit's only count (api-1: no verdict count per unit).
      if (u.teamsWithInterventions !== null) expect(u.teamsWithInterventions, `${u.unitId} teamsWithInterventions`).toBeGreaterThanOrEqual(4)
    }
    const meta = (await leader.get('/api/meta')).json
    expect(meta.teams).toEqual([])
    expect(meta.units).toHaveLength(4)
  })
})

describe('Section 4 administrators see no results', () => {
  it('gets 403 for the dashboard, interventions, teams and every other results route', async () => {
    for (const p of ['/api/dashboard', '/api/interventions', '/api/interventions/IL-1042', '/api/teams', '/api/teams/C', '/api/teams/C/trend?measure=Q05', '/api/check-ins', '/api/playbook', '/api/summaries', '/api/data-guide', '/api/review']) {
      expect((await admin.get(p)).status, p).toBe(403)
    }
    expect((await admin.post('/api/ask', { question: 'How is Mortgage Servicing doing?' })).status).toBe(403)
  })

  it('sees no teams in meta and no team entries in the menu', async () => {
    const meta = (await admin.get('/api/meta')).json
    expect(meta.teams).toEqual([])
    expect(meta.units).toEqual([])
    const menu = await admin.get('/api/menu')
    expect(menu.status).toBe(200)
    expect(menu.json.menu.length).toBeGreaterThan(0)
    expect(menu.json.uncategorized).toEqual([])
  })
})

describe('FR-17 privacy minimum: Identity Theft Response (3 members) never shows numbers (PRD Section 9)', () => {
  it('team results show no item, outcome, engagement, Q00 or response-rate value and no trends', async () => {
    const r = await hrbp.get('/api/teams/K')
    expect(r.status).toBe(200)
    expect(r.json.team.suppressed).toBe(true)
    expect(r.json.items).toHaveLength(12)
    for (const item of r.json.items) expect(item, item.id).toMatchObject({ latest: null, change: null })
    expect(r.json.outcomes).toHaveLength(4)
    for (const o of r.json.outcomes) expect(o.latest, o.id).toBeNull()
    expect(Object.keys(r.json.trends).length).toBeGreaterThan(0)
    for (const [m, points] of Object.entries(r.json.trends)) expect(points, m).toEqual([])
    expect(r.json.weekly).toBeNull()
    expect(r.json.engagement.value).toBeNull()
    expect(r.json.q00.value).toBeNull()
    expect(r.json.responseRate).toBeNull()
  })

  it('every quarterly trend is empty of values and every weekly trend has no points', async () => {
    for (const m of ['Q00', 'Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q06', 'Q07', 'Q08', 'Q09', 'Q10', 'Q11', 'Q12', 'engagement', 'turnover', 'absenteeism', 'productivity', 'csat', 'response']) {
      const r = await hrbp.get(`/api/teams/K/trend?measure=${m}`)
      expect(r.status, m).toBe(200)
      expect(r.json.suppressed, m).toBe(true)
      expect(r.json.points.filter((p: { value: number | null }) => p.value !== null), m).toEqual([])
    }
    for (const m of ['absenteeism', 'productivity', 'csat', 'workCompleted', 'members']) {
      const r = await hrbp.get(`/api/teams/K/trend?measure=${m}&granularity=week`)
      expect(r.status, m).toBe(200)
      expect(r.json, m).toMatchObject({ suppressed: true, points: [] })
    }
  })

  it("IL-1051 (K's weekly one-on-ones) is not reportable, with no result lines, charts or label", async () => {
    const r = await hrbp.get('/api/interventions/IL-1051')
    expect(r.status).toBe(200)
    const a = r.json.intervention.assessment
    expect(a.state).toBe('not-reportable')
    expect(a.stateLabel).toBe('Not reportable')
    expect(a.lines).toEqual([])
    expect(a.exploratory).toEqual([])
    expect(a.label).toBeUndefined()
    expect(a.confidence).toBeUndefined()
    expect(a.tier).toBe(1)
    expect(a.nextStep).toBe('No verdict possible; discuss in team reviews')
    expect(r.json.charts).toEqual([])
    const listed = (await hrbp.get('/api/interventions')).json.interventions.find((x: { id: string }) => x.id === 'IL-1051')
    expect(listed.assessment).toMatchObject({ state: 'not-reportable', lines: [], exploratory: [] })
  })

  it('the team list and dashboard show K with no engagement, response rate or verdict', async () => {
    const row = (await hrbp.get('/api/teams')).json.teams.find((t: { team: { id: string } }) => t.team.id === 'K')
    expect(row).toMatchObject({ engagement: null, responseRate: null, latest: 'Not reportable' })
    const dash = (await hrbp.get('/api/dashboard')).json.rows.find((r: { team: { id: string } }) => r.team.id === 'K')
    expect(dash.team.suppressed).toBe(true)
    expect(dash.latest).toMatchObject({ id: 'IL-1051', state: 'not-reportable', label: null, tier: 1 })
  })

  it('the AI gets no numbers for K: trends are empty and the assessment has no result lines', async () => {
    const from = llm.calls.length
    const r = await hrbp.post('/api/ask', { question: `${PRIVACY}: how has turnover moved on Identity Theft Response?` })
    expect(r.status).toBe(200)
    const transcript = llm.calls.slice(from).find((c) => c.messages.some((m) => m.role === 'user' && m.content?.startsWith(PRIVACY)))!.messages
    const names = new Map(transcript.flatMap((m) => m.tool_calls ?? []).map((t) => [t.id, t.function.name]))
    const results = transcript.filter((m) => m.role === 'tool').map((m) => ({ name: names.get(m.tool_call_id!)!, result: JSON.parse(m.content ?? 'null') }))
    const k = results.find((x) => x.name === 'list_teams')!.result.teams.find((t: { team_id: string }) => t.team_id === 'K')
    expect(k).toMatchObject({ members: null, below_privacy_minimum: true })
    const trends = results.filter((x) => x.name === 'get_metric_trend').map((x) => x.result)
    expect(trends).toHaveLength(3)
    for (const t of trends) expect(t).toMatchObject({ below_privacy_minimum: true, points: [] })
    const impact = results.find((x) => x.name === 'compute_impact')!.result.assessments[0]
    expect(impact).toMatchObject({ intervention_id: 'IL-1051', result: 'Not reportable', label: null, confidence: null, result_lines: [] })
    expect(r.json.trend).toMatchObject({ teamId: 'K', suppressed: true, points: [] })
  })
})
