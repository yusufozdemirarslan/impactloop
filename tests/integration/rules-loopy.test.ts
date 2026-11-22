// Rules-only Loopy on the server (S4): the agenda (C1, F7), the Log preview's rule warnings (F13), page suggestions (P5)
// and the result-changed note on reopened answers (A5), through the real routes with scripted models. None of them calls
// the model, so each checks that no call and no query-log row is made; scope, the privacy minimum and the reviewer modes
// come from the server.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { RESULT_CHANGED_NOTE, summaryMissingText } from '../../shared/briefing'
import { addDays } from '../../shared/dates'
import { causalPhrasesIn, REVIEW_QUESTIONS } from '../../shared/domain'
import type { AgendaDto, PreviewDto } from '../../shared/api'
import { NO_VERDICT_DATE, PREDICTED_FLAGS } from '../../server/analysis/engine'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { defaultScript, FakeLlm, final, reply, toolCall } from '../helpers/fake-llm'
import { teamName } from '../../server/data/org'

/** Questions naming an IL id get compute_impact on it and a verdict on that card; anything else, the default script. */
const llm = new FakeLlm((req, n) => {
  const q = [...req.messages].reverse().find((m) => m.role === 'user')?.content ?? ''
  const id = /\b(IL-\d{4})\b/.exec(q)?.[1]
  if (!id || !req.tools?.length) return defaultScript(req, n)
  if (!req.messages.some((m) => m.role === 'tool')) return reply([toolCall('compute_impact', { intervention_id: id, team_id: null, intervention_type: null })])
  return reply([toolCall('final_answer', final({ answer_type: 'verdict', explanation: 'The rules give this result. Next step: see the card.', intervention_ids: [id] }))])
})
let app: Awaited<ReturnType<typeof startApp>>
const WHO = ['hrbp', 'hrbp2', 'manager', 'managerD', 'reviewer', 'admin'] as const
const c = {} as Record<(typeof WHO)[number], Client>

beforeAll(async () => {
  app = await startApp({ llm, cfg: { aiRateLimitPerMinute: 200 } })
  for (const k of WHO) c[k] = await app.as(EMAIL[k])
})
afterAll(async () => app?.close())

/** Runs `f`, and checks that it called no model and stored no question. */
async function rulesOnly<T>(f: () => Promise<T>) {
  const calls = llm.calls.length
  const turns = await app.db.agentQuery.count()
  const out = await f()
  expect(llm.calls.length, 'model calls').toBe(calls)
  expect(await app.db.agentQuery.count(), 'query-log rows').toBe(turns)
  return out
}
const agendaOf = async (who: Client) => {
  const r = await who.get('/api/ask/agenda')
  expect(r.status).toBe(200)
  return r.json as AgendaDto
}

describe('GET /api/ask/agenda (C1, F7)', () => {
  it('gives a manager Home’s own items in Home’s order and words, the due check-ins of their teams, and no counts', async () => {
    const a = await rulesOnly(() => agendaOf(c.manager))
    const home = (await c.manager.get('/api/dashboard')).json
    // Home's items, word for word, by reason then team name.
    expect(a.attention.map((n) => n.interventionId)).toEqual(['IL-1050', 'IL-0995'])
    expect(new Set(a.attention.map((n) => JSON.stringify(n)))).toEqual(new Set(home.notices.map((n: unknown) => JSON.stringify(n))))
    expect(a.reviewQuestions).toEqual(REVIEW_QUESTIONS)
    expect(a.answerInLoopy).toBe(true)
    expect(a.due.length).toBeGreaterThan(0)
    for (const row of a.due) expect(['C', 'G'], row.intervention.id).toContain(row.intervention.teamId)
    const overdue = a.due.filter((r) => r.overdue)
    expect(a.due.slice(0, overdue.length)).toEqual(overdue)
    expect(a).toMatchObject({ logging: null, summary: null })
  })

  it('keeps every role to its own scope', async () => {
    const d = await agendaOf(c.managerD)
    for (const n of d.attention) expect((await app.db.intervention.findUniqueOrThrow({ where: { id: n.interventionId } })).teamId).toBe('D')
    for (const row of d.due) expect(row.intervention.teamId).toBe('D')
    const units = await agendaOf(c.hrbp2)
    const teams = new Set(((await c.hrbp2.get('/api/meta')).json.teams as { id: string }[]).map((t) => t.id))
    for (const n of units.attention) expect(teams.has((await app.db.intervention.findUniqueOrThrow({ where: { id: n.interventionId } })).teamId), n.interventionId).toBe(true)
    expect(units.answerInLoopy).toBe(false)
  })

  it('gives HR business partners Home’s logging count and the newest quarter’s summary to request, on the summaries’ own rules', async () => {
    const all = await agendaOf(c.hrbp)
    expect(all.logging).toEqual({ text: '36 / 48 teams with an intervention logged since the Q4 2025 survey', link: '/app#intervention-dashboard' })
    // The test data has no summary (the example one is the development profile's), so each has the newest quarter's to request.
    const due = { text: summaryMissingText('Q3 2026'), link: '/summary' }
    expect(all.summary).toEqual(due)
    expect((await agendaOf(c.hrbp2)).summary).toEqual(due)
    const priya = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp2 } })
    const units = ((await c.hrbp2.get('/api/meta')).json.units as { name: string }[]).map((u) => u.name)
    const row = { quarterId: '2026Q3', status: 'Draft', facts: '{}', wording: '{}', requestedById: priya.id }
    // One that covers a unit outside her scope is not hers to open, so it does not count.
    const wide = await app.db.leadershipSummary.create({ data: { ...row, unitIds: JSON.stringify([...units, 'Elsewhere']) } })
    expect((await agendaOf(c.hrbp2)).summary).toEqual(due)
    const own = await app.db.leadershipSummary.create({ data: { ...row, unitIds: JSON.stringify(units) } })
    expect((await agendaOf(c.hrbp2)).summary).toBeNull()
    await app.db.leadershipSummary.deleteMany({ where: { id: { in: [wide.id, own.id] } } })
    // While reviewers pause verdicts, summaries wait, so none is offered (FR-24).
    const before = (await agendaOf(c.manager)).attention
    expect((await c.reviewer.patch('/api/reviewer-modes', { pauseVerdicts: true })).status).toBe(200)
    try {
      expect((await agendaOf(c.hrbp2)).summary).toBeNull()
      // Home's items carry no verdict, so they read the same under the pause, as on Home.
      expect((await agendaOf(c.manager)).attention).toEqual(before)
    } finally {
      expect((await c.reviewer.patch('/api/reviewer-modes', { pauseVerdicts: false })).status).toBe(200)
    }
  })
})

describe('POST /api/interventions/preview warnings (F13)', () => {
  const preview = async (who: Client, body: Record<string, unknown>) => {
    const r = await rulesOnly(() => who.post('/api/interventions/preview', body))
    expect(r.status).toBe(200)
    return r.json as PreviewDto
  }
  const IL1042 = 'Weekly one-on-ones (IL-1042)'

  it('says what the rules will flag for one team, keeping every earlier field', async () => {
    const p = await preview(c.manager, { startDate: '2026-10-12', focusItem: 'Q01', outcome: 'turnover', teamIds: ['C'] })
    expect(p).toMatchObject({ reason: null, firstAfter: 'Q4 2026', currentDate: '2026-10-26' })
    expect(Object.keys(p)).toEqual(expect.arrayContaining(['baseline', 'skipped', 'earliestVerdictDate', 'finalVerdictDate']))
    // Logged 14 days after its start: that line comes after Save (H1), not here.
    expect(p.warnings).toEqual([PREDICTED_FLAGS.overlap(IL1042, 'intended outcome')])
    expect(p.teams).toEqual([{ teamId: 'C', teamName: 'Mortgage Servicing', earliestVerdictDate: p.earliestVerdictDate, reason: null, warnings: [] }])
  })

  it('says once what every team shares, then each team’s own, by team name', async () => {
    const p = await preview(c.hrbp, { startDate: '2026-10-12', focusItem: 'Q12', outcome: 'productivity', teamIds: ['G', 'C'] })
    expect(p.warnings).toEqual([PREDICTED_FLAGS.q12])
    expect(p.teams.map((t) => [t.teamId, t.warnings])).toEqual([
      ['G', [PREDICTED_FLAGS.overlap('Recognition routine (IL-1050)', 'intended outcome')]],
      ['C', []],
    ])
  })

  it('gives a team below the privacy minimum only that reason, and nothing about its entries', async () => {
    const p = await preview(c.hrbp, { startDate: '2026-10-19', focusItem: 'Q05', outcome: 'turnover', teamIds: ['K', 'C'] })
    expect(p.warnings).toEqual([])
    expect(p.teams).toEqual([
      { teamId: 'K', teamName: 'Identity Theft Response', earliestVerdictDate: null, reason: NO_VERDICT_DATE.privacy, warnings: [] },
      expect.objectContaining({ teamId: 'C', reason: null, warnings: [PREDICTED_FLAGS.overlap(IL1042, 'intended outcome')] }),
    ])
    expect(JSON.stringify(p)).not.toContain('IL-1051')
  })

  it('names Q12’s four quarters with no team, and leaves out teams outside the scope', async () => {
    const q12 = await preview(c.manager, { startDate: '2026-10-26', focusItem: 'Q12' })
    expect(q12).toMatchObject({ warnings: [PREDICTED_FLAGS.q12], teams: [] })
    const outside = await preview(c.manager, { startDate: '2026-10-12', focusItem: 'Q05', outcome: 'turnover', teamIds: ['D'] })
    expect(outside).toMatchObject({ warnings: [], teams: [] })
    expect(JSON.stringify(outside)).not.toContain('Card Fraud Detection')
    // Logged too late for any verdict, the reason says it all.
    const late = await preview(c.manager, { startDate: '2026-09-03', focusItem: 'Q12', teamIds: ['C'] })
    expect(late).toMatchObject({ reason: NO_VERDICT_DATE.late, warnings: [], teams: [expect.objectContaining({ warnings: [] })] })
  })

  it('names a running entry the save would refuse as the same plan, in the save’s own words, first (H1)', async () => {
    const st = await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })
    const active = (await app.db.menuOption.findMany({ where: { status: 'Active' } })).map((m) => m.type)
    const same = (await app.db.intervention.findMany({ where: { teamId: { in: ['C', 'G'] }, stoppedDate: null, type: { in: active } }, orderBy: { id: 'asc' } })).find((iv) => iv.startDate >= addDays(st.currentDate, -365))!
    const plan = { startDate: same.startDate, focusItem: same.focusItem, outcome: same.outcome, teamIds: [same.teamId] }
    // Without the type, no duplicate can be told.
    expect((await preview(c.manager, plan)).warnings.join(' ')).not.toContain(same.id)
    const p = await preview(c.manager, { ...plan, type: same.type })
    expect(p.warnings[0]).toMatch(new RegExp(`^${teamName(same.teamId)} already has this intervention starting .+ \\(${same.id}\\)\\. Open it to correct it instead\\.$`))
    // The save refuses it in the same sentence.
    const saved = await c.manager.post('/api/interventions', { ...plan, type: same.type, owner: 'Manager', checkInWeeks: 4 })
    expect(saved.status).toBe(409)
    expect(saved.json).toMatchObject({ error: p.warnings[0], code: 'DUPLICATE', interventionId: same.id })
    // Another type is another plan.
    const other = await preview(c.manager, { ...plan, type: 'Other', otherName: 'Something new' })
    expect(other.warnings.join(' ')).not.toContain(same.id)
  })
})

describe('GET /api/ask/suggestions?at= (P5)', () => {
  const suggest = async (who: Client, at?: string) => {
    const r = await rulesOnly(() => who.get(`/api/ask/suggestions${at ? `?at=${encodeURIComponent(at)}` : ''}`))
    expect(r.status).toBe(200)
    return r.json.suggestions as string[]
  }

  it('asks about the intervention in view: completion, its outcome, its own focus item and the playbook, with no figures', async () => {
    const list = await suggest(c.manager, '/interventions/IL-1050')
    expect(list).toEqual([
      'Was the recognition routine on Deposit Account Services carried out as planned?',
      'Did the recognition routine on Deposit Account Services make a difference to productivity?',
      "What does Q04 cover, and what are Gallup's discussion questions for it?",
      'What has worked for similar teams to raise productivity?',
    ])
    for (const s of list) expect(causalPhrasesIn(s), s).toEqual([])
  })

  it('names an "Other" entry by its id, never by its typed name (I2)', async () => {
    const other = await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-0995' } })
    const list = await suggest(c.manager, '/interventions/IL-0995')
    expect(list[0]).toBe('Was IL-0995 on Deposit Account Services carried out as planned?')
    expect(list.join(' ')).not.toContain(other.otherName!)
  })

  it('puts a trend first on a team’s page, except below the privacy minimum, and ignores pages outside the scope', async () => {
    const plain = await suggest(c.manager)
    expect((await suggest(c.manager, '/teams/G'))[0]).toMatch(/^How has .+ moved on Deposit Account Services over the past year\?$/)
    expect(await suggest(c.manager, '/interventions/IL-0984')).toEqual(plain)
    expect(await suggest(c.manager, '/teams/D')).toEqual(plain)
    expect(await suggest(c.manager, '/library')).toEqual(plain)
    expect(await suggest(c.hrbp, '/teams/K')).toEqual(await suggest(c.hrbp))
  })
})

describe('the result-changed note on reopened answers (A5)', () => {
  it('marks a reopened card once the rules have moved on after two quarter adds, and nothing before', async () => {
    const asked = await c.manager.post('/api/ask', { question: 'How is IL-1042 doing?' })
    expect(asked.json.verdicts.map((v: { interventionId: string }) => v.interventionId)).toEqual(['IL-1042'])
    const turn = async () => (await c.manager.get(`/api/ask/history?conversationId=${asked.json.conversationId}`)).json.turns[0]
    expect((await turn()).resultChanged).toBeUndefined()
    for (let i = 0; i < 2; i++) expect((await c.admin.post('/api/admin/quarters/next')).status).toBe(200)
    expect((await turn()).resultChanged).toEqual(['IL-1042'])
    // Worked out on each read: the stored answer is untouched.
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: asked.json.id } })).answer).not.toContain('resultChanged')
    // The note's words say nothing causal.
    expect(causalPhrasesIn(RESULT_CHANGED_NOTE)).toEqual([])
  })
})
