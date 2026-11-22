// Fixes from the red-team pass and the security review: no duplicate interventions on a double
// submit, plain validation messages, invitations that need a real name and a scope, no internal
// answer-check lists in Ask responses, a cap on failed sign-ins across emails, and security headers
// that let WebKit load the production build over plain HTTP.
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import express from 'express'
import helmet from 'helmet'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { impactFacts } from '../../server/agent/tools'
import { securityHeaders, type Mode } from '../../server/app'
import { applyModes } from '../../server/routes/read'
import { parseCsv } from '../../server/data/csv'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm, defaultScript, final, reply, toolCall, type Script } from '../helpers/fake-llm'

let script: Script = defaultScript
let app: Awaited<ReturnType<typeof startApp>>
let manager: Client
let admin: Client
const form = (over: Record<string, unknown> = {}) => ({ teamIds: ['G'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: '2026-10-19', owner: 'Manager', checkInWeeks: 4, ...over })

beforeAll(async () => {
  app = await startApp({ llm: new FakeLlm((req, n) => script(req, n)) })
  manager = await app.as(EMAIL.manager)
  admin = await app.as(EMAIL.admin)
})
afterAll(async () => app?.close())

describe('logging the same intervention twice', () => {
  it('refuses an identical second entry for the same team, type and start, and allows a different start', async () => {
    const first = await manager.post('/api/interventions', form())
    expect(first.status).toBe(201)
    const again = await manager.post('/api/interventions', form())
    expect(again.status).toBe(409)
    expect(again.json.error).toMatch(/Deposit Account Services already has this intervention starting October 19, 2026/)
    expect(again.json.error).toContain(first.json.created[0].id)
    // The entry it duplicates comes apart from the sentence too, so the Log form can link to it (B22).
    expect(again.json).toMatchObject({ code: 'DUPLICATE', interventionId: first.json.created[0].id })
    expect((await manager.post('/api/interventions', form({ startDate: '2026-10-12' }))).status).toBe(201)
  })

  it('lets only one of two identical submits through when they arrive together, and saves two different ones', async () => {
    const same = form({ startDate: '2026-10-05' })
    const statuses = (await Promise.all([manager.post('/api/interventions', same), manager.post('/api/interventions', same)])).map((r) => r.status).sort()
    expect(statuses).toEqual([201, 409])
    const [a, b] = await Promise.all([manager.post('/api/interventions', form({ startDate: '2026-09-28' })), manager.post('/api/interventions', form({ startDate: '2026-09-21' }))])
    expect([a.status, b.status]).toEqual([201, 201])
    expect(a.json.created[0].id).not.toBe(b.json.created[0].id)
  })
})

describe('plain validation messages', () => {
  it('explains each field in plain words instead of the schema library’s messages', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ focusItem: 'Q99' }, 'Choose a focus item from the list.'],
      [{ outcome: 'engagement' }, 'Choose an intended outcome from the list.'],
      [{ teamIds: 'C' }, 'Choose at least one team from your list.'],
      [{ owner: 'Sam' }, 'Choose Manager or Team member as the owner.'],
      [{ checkInWeeks: 12 }, 'Check-ins are every 2 to 8 weeks.'],
    ]
    for (const [over, message] of cases) {
      const r = await manager.post('/api/interventions', form(over))
      expect(r.status, JSON.stringify(over)).toBe(400)
      expect(r.json.error, JSON.stringify(over)).toBe(message)
    }
    const hrbp = await app.as(EMAIL.hrbp)
    const role = await hrbp.post('/api/auth/role', { role: 'superadmin' })
    expect(role.status).toBe(400)
    expect(role.json.error).toBe('Choose one of the five roles.')
    // On the menu form "type" is the option's own name, so it gets its own message.
    const menu = await hrbp.post('/api/menu', { description: 'Short daily huddles.', definitionOfDone: 'Held on four days a week.', focusItem: 'Q07', outcome: 'productivity' })
    expect(menu.json.error).toBe('Give the option a name of 3 to 60 characters.')
  })
})

describe('accounts (D35)', () => {
  it('refuse every invitation, and keep a scope on each one-role test account', async () => {
    const before = await app.db.user.count()
    for (const body of [{ name: '<script>alert(1)</script>', email: 'x.script@example.com', role: 'leader' }, { name: "Noor O'Hara-Haddad", email: 'noor.haddad@example.com', role: 'manager', teamIds: ['C'] }]) {
      expect((await admin.post('/api/admin/users', body)).status, body.name).toBe(403)
    }
    expect(await app.db.user.count()).toBe(before)
    // Editing keeps the rule: a manager keeps at least one team, an HR business partner at least one unit.
    const dana = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.managerD } })
    expect((await admin.patch(`/api/admin/users/${dana.id}`, { teamIds: [] })).json.error).toBe('Give a manager at least one team.')
    const priya = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp2 } })
    expect((await admin.patch(`/api/admin/users/${priya.id}`, { unitIds: [] })).json.error).toBe('Give an HR business partner at least one unit.')
    expect((await app.db.managerTeam.findMany({ where: { userId: dana.id } })).map((m) => m.teamId)).toEqual(['D'])
  })
})

describe('Ask responses', () => {
  it('never include the answer check’s internal lists, fresh, stored, in history or in the conversation list', async () => {
    const fresh = await manager.post('/api/ask', { question: 'Did weekly one-on-ones on Mortgage Servicing reduce turnover?' })
    expect(fresh.status).toBe(200)
    const cached = await manager.post('/api/ask', { question: 'Did weekly one-on-ones on Mortgage Servicing reduce turnover?' })
    expect(cached.json.fromCache).toBe(true)
    const history = await manager.get(`/api/ask/history?conversationId=${fresh.json.conversationId}`)
    for (const a of [fresh.json, cached.json, ...history.json.turns]) {
      expect(a).not.toHaveProperty('allowedNumbers')
      expect(a).not.toHaveProperty('allowedTeams')
    }
    const listed = await manager.get('/api/ask/conversations')
    expect(listed.status).toBe(200)
    expect(listed.json.conversations.map((x: { id: string }) => x.id)).toContain(fresh.json.conversationId)
    expect(JSON.stringify(listed.json)).not.toMatch(/allowedNumbers|allowedTeams/)
    // Reviewers still have them: the stored answer keeps them for the correction check.
    const stored = JSON.parse((await app.db.agentQuery.findUniqueOrThrow({ where: { id: fresh.json.id } })).answer)
    expect(Array.isArray(stored.allowedNumbers)).toBe(true)
  })
})

describe('trend answers', () => {
  it('show a chart when the question names no measure, and only the suppression marker for a team below the privacy minimum', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    const ask = async (question: string, team: string) => {
      script = (req, n) => (req.tools?.length ? reply([toolCall('final_answer', final({ answer_type: 'trend', team_ids: [team], explanation: `How Team ${team} has been doing.` }))]) : defaultScript(req, n))
      const r = await hrbp.post('/api/ask', { question })
      expect(r.status, question).toBe(200)
      return r.json
    }
    const c = await ask('How is Mortgage Servicing doing lately?', 'C')
    expect(c.trend).toMatchObject({ teamId: 'C', measure: 'engagement', suppressed: false })
    expect(c.trend.points.filter((p: { value: number | null }) => p.value !== null).length).toBeGreaterThan(4)
    const k = await ask('How is Identity Theft Response doing lately?', 'K')
    expect(k.trend).toMatchObject({ teamId: 'K', suppressed: true, points: [] })
    script = defaultScript
  })
})

describe('failed sign-ins', () => {
  it('count spaces around an email as the same account', async () => {
    const own = await startApp()
    try {
      const statuses: number[] = []
      for (let i = 0; i < 11; i++) statuses.push((await own.client().post('/api/auth/login', { email: `${' '.repeat(i % 3)}${EMAIL.manager}${' '.repeat(i % 2)}`, password: `wrong-${i}` })).status)
      expect(statuses.slice(0, 10).every((x) => x === 401)).toBe(true)
      expect(statuses[10]).toBe(429)
    } finally {
      await own.close()
    }
  })

  it('are capped per address across emails as well as per account', async () => {
    // Its own app: once the address is capped, every sign-in from it waits 15 minutes, as intended.
    const own = await startApp()
    try {
      const statuses: number[] = []
      for (let i = 0; i < 52; i++) statuses.push((await own.client().post('/api/auth/login', { email: `nobody.${i}@example.com`, password: 'wrong-password' })).status)
      expect(statuses.slice(0, 50).every((x) => x === 401)).toBe(true)
      expect(statuses.at(-1)).toBe(429)
      expect((await own.client().post('/api/auth/login', { email: EMAIL.manager, password: 'any-password' })).status).toBe(429)
    } finally {
      await own.close()
    }
  })
})

describe('privacy minimum per quarter (code review)', () => {
  it('keeps a team that dips below the minimum in some quarters reportable in the others, and hides a team that never meets it', async () => {
    const hrbp2 = await app.as(EMAIL.hrbp2)
    const ll = await hrbp2.get('/api/teams/LL')
    expect(ll.json.team).toMatchObject({ id: 'LL', suppressed: false })
    const llTrend = await hrbp2.get('/api/teams/LL/trend?measure=turnover')
    expect(llTrend.json.suppressed).toBe(false)
    expect(llTrend.json.points.some((x: { value: number | null }) => x.value !== null)).toBe(true)
    const hrbp = await app.as(EMAIL.hrbp)
    expect((await hrbp.get('/api/teams/K')).json.team).toMatchObject({ id: 'K', suppressed: true, members: null })
  })

  it('shows no chart for a stopped intervention on a team below the minimum', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    const logged = await hrbp.post('/api/interventions', form({ teamIds: ['K'], startDate: '2026-09-07' }))
    expect(logged.status).toBe(201)
    const id = logged.json.created[0].id
    expect((await hrbp.post(`/api/interventions/${id}/stop`, {})).status).toBe(200)
    const d = (await hrbp.get(`/api/interventions/${id}`)).json
    expect(d.intervention.assessment.state).toBe('stopped')
    expect(d.team.suppressed).toBe(true)
    expect(d.charts).toEqual([])
  })
})

describe('corrections and entries (code review)', () => {
  it('never moves the check-in schedule when a start-date correction comes after the 14-day lock', async () => {
    const logged = await manager.post('/api/interventions', form({ startDate: '2026-08-31' }))
    const id = logged.json.created[0].id
    await app.db.intervention.update({ where: { id }, data: { loggedDate: '2026-10-01' } })
    await app.services.data.bump()
    const before = (await app.db.checkIn.findMany({ where: { interventionId: id }, orderBy: { number: 'asc' } })).map((c) => c.dueDate)
    const r = await manager.patch(`/api/interventions/${id}`, { startDate: '2026-07-06' })
    expect(r.json).toMatchObject({ changed: 1, locked: true })
    expect((await app.db.checkIn.findMany({ where: { interventionId: id }, orderBy: { number: 'asc' } })).map((c) => c.dueDate)).toEqual(before)
    expect(await app.db.intervention.findUniqueOrThrow({ where: { id } })).toMatchObject({ startDate: '2026-07-06', assessedStartDate: '2026-08-31' })
  })

  it('logs one entry for a team listed twice in one request', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    const r = await hrbp.post('/api/interventions', form({ teamIds: ['J', 'J'], startDate: '2026-10-05' }))
    expect(r.status).toBe(201)
    expect(r.json.created).toHaveLength(1)
  })

  it('refreshes stored answers when a reviewer withdraws or restores a playbook entry', async () => {
    const reviewer = await app.as(EMAIL.reviewer)
    const rev = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
    const r0 = await rev()
    const w = await reviewer.post('/api/playbook/withdrawals', { type: 'Coaching', function: 'Customer service', reason: 'Checking an outlier.' })
    expect(w.status).toBe(201)
    expect(await rev()).toBeGreaterThan(r0)
    const r1 = await rev()
    expect((await reviewer.delete(`/api/playbook/withdrawals/${w.json.id}`)).status).toBe(204)
    expect(await rev()).toBeGreaterThan(r1)
  })

  it('gives the model no comparison conclusions while verdicts are paused', async () => {
    const engine = await app.services.data.engine()
    const open = impactFacts(engine, 'IL-1044', { pauseVerdicts: false, limitToDescriptions: false })
    expect(open.result_lines.some((l) => l.matched_similar_teams)).toBe(true)
    const paused = impactFacts(engine, 'IL-1044', { pauseVerdicts: true, limitToDescriptions: false })
    for (const l of paused.result_lines) expect(l).toMatchObject({ matched_similar_teams: null, matched_broader_trend: null, similar_teams_change: null, compared_with: null })
    expect(paused.caveats.some((c) => /^Change matched/.test(c))).toBe(false)
    expect(paused.comparison).toBeNull()
  })

  it('shows people no comparison conclusion or confidence reason while verdicts are paused either (audit 7)', async () => {
    const open = (await app.services.data.engine()).assess('IL-1044')
    expect(open.matchedSimilarTeams).toBe(true)
    const a = applyModes(open, { pauseVerdicts: true })
    expect(a).toMatchObject({ matchedSimilarTeams: false, matchedBroaderTrend: false })
    for (const texts of [a.caveats, a.showYourWork.limitations]) expect(texts.some((c) => c.startsWith('Change matched'))).toBe(false)
    expect(a.showYourWork.confidenceReasons).toEqual([])
  })
})

describe('security headers (WebKit check, ENG-14)', () => {
  /** The headers a server with these settings sends; a bare app, so no production build is needed. */
  async function headers(mode: Mode, https: boolean) {
    const server = express()
      .use(helmet(securityHeaders(mode, https)))
      .get('/', (_req, res) => void res.send('ok'))
      .listen(0)
    await once(server, 'listening')
    try {
      const r = await fetch(`http://localhost:${(server.address() as AddressInfo).port}/`)
      return r.headers
    } finally {
      server.close()
    }
  }

  it('keeps helmet’s policy for the production build, and asks for HTTPS upgrades only when the app is served over HTTPS', async () => {
    // Over plain HTTP the upgrade made Safari and WebKit request every script over HTTPS and show a blank page.
    const plain = (await headers('prod', false)).get('content-security-policy')
    expect(plain).toContain("default-src 'self'")
    expect(plain).toContain("script-src 'self'")
    expect(plain).not.toContain('upgrade-insecure-requests')
    expect((await headers('prod', true)).get('content-security-policy')).toContain('upgrade-insecure-requests')
    expect((await headers('dev', false)).get('content-security-policy')).toBeNull()
  })

  it('allows no <base> and no framing, not even by its own pages (security guide 1.4, 3.2)', async () => {
    const h = await headers('prod', true)
    expect(h.get('content-security-policy')).toContain("base-uri 'none'")
    expect(h.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(h.get('x-frame-options')).toBe('DENY')
  })

  it('enforces Trusted Types (security guide 3.3)', async () => {
    expect((await headers('prod', true)).get('content-security-policy')).toContain("require-trusted-types-for 'script'")
  })

  it('turns off the camera, microphone and location on every response', async () => {
    expect((await app.client().get('/api/health')).headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()')
  })
})

describe('prepared quarter check-ins (code review)', () => {
  it('attach to the check-in with the same due date, so an edited schedule is never mismatched', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    const before = await app.db.checkIn.findMany({ where: { interventionId: 'IL-1077' } })
    const interval = (await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1077' } })).checkInWeeks
    expect((await hrbp.patch('/api/interventions/IL-1077', { checkInWeeks: interval === 3 ? 5 : 3 })).status).toBe(200)
    const bundle = parseCsv(readFileSync('data/quarters/2026Q4/check_ins.csv', 'utf8')).rows.filter((x) => x.intervention_id === 'IL-1077' && x.recorded_date)
    expect(bundle.length).toBeGreaterThan(0)
    expect((await admin.post('/api/admin/quarters/next')).status).toBe(200)
    const recordedBefore = new Set(before.filter((c) => c.recordedDate).map((c) => c.dueDate))
    const bundleDue = new Set(bundle.map((x) => x.due_date))
    for (const c of await app.db.checkIn.findMany({ where: { interventionId: 'IL-1077', recordedDate: { not: null } } })) {
      if (!recordedBefore.has(c.dueDate)) expect(bundleDue.has(c.dueDate), c.dueDate).toBe(true)
    }
  })
})
