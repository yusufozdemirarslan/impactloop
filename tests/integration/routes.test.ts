// Server-side guards on every API route and page path (PRD Section 4, FR-17; plan step 4.2):
// 401 without a session, 428 until the data-use notice is accepted, 403 for roles that may not use
// a route or open a page, 302 to /login for anonymous page requests and 404 for unknown paths.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ROLE_HOME, ROLE_SCREENS, screenForPath } from '../../shared/access'
import type { Role } from '../../shared/domain'
import { type Client, EMAIL, password, startApp } from '../helpers/app'

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'

const ROLES: Role[] = ['hrbp', 'manager', 'leader', 'reviewer', 'admin']
const ALL = ROLES
const WORK: Role[] = ['hrbp', 'manager']

interface RouteCase {
  method: Method
  /** The route as declared in server/routes/*.ts, mounted under /api (auth.ts under /api/auth). */
  route: string
  /** The request sent, with real ids filled in once they exist ({checkIn}, {answer}, ...). */
  path: string
  /** Roles that may use the route (PRD Section 4). Every other role must get 403. */
  roles: Role[]
  /** Sent by every caller: invalid or harmless, so admitted roles change no data. */
  body?: unknown
  /** Status each admitted role gets for that body; null skips the probe because any call changes data. */
  admit: number | Partial<Record<Role, number>> | null
  /** Where admitted roles are probed when the real id would be consumed (a delete). */
  probePath?: string
}

// Every route in server/routes/*.ts except the public sign-in and sign-out (see PUBLIC below).
const ROUTES: RouteCase[] = [
  // auth.ts
  { method: 'GET', route: '/api/auth/me', path: '/api/auth/me', roles: ALL, admit: 200 },
  { method: 'POST', route: '/api/auth/accept-notice', path: '/api/auth/accept-notice', roles: ALL, admit: 200 },
  { method: 'POST', route: '/api/auth/role', path: '/api/auth/role', roles: ALL, body: { role: 'superadmin' }, admit: 400 },
  // read.ts
  { method: 'GET', route: '/api/meta', path: '/api/meta', roles: ALL, admit: 200 },
  { method: 'GET', route: '/api/dashboard', path: '/api/dashboard', roles: ['hrbp', 'manager', 'leader'], admit: 200 },
  { method: 'GET', route: '/api/teams', path: '/api/teams', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/teams/:id', path: '/api/teams/C', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/teams/:id/trend', path: '/api/teams/C/trend?measure=Q05', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/interventions', path: '/api/interventions', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/interventions/:id', path: '/api/interventions/IL-1042', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/check-ins', path: '/api/check-ins', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/playbook', path: '/api/playbook', roles: ['hrbp', 'manager', 'reviewer'], admit: 200 },
  { method: 'GET', route: '/api/library', path: '/api/library', roles: ALL, admit: 200 },
  { method: 'GET', route: '/api/menu', path: '/api/menu', roles: ['hrbp', 'admin'], admit: 200 },
  { method: 'GET', route: '/api/notifications', path: '/api/notifications', roles: ALL, admit: 200 },
  { method: 'POST', route: '/api/notifications/read', path: '/api/notifications/read', roles: ALL, admit: 204 },
  { method: 'GET', route: '/api/data-guide', path: '/api/data-guide', roles: ['reviewer'], admit: 200 },
  // write.ts
  { method: 'POST', route: '/api/interventions/preview', path: '/api/interventions/preview', roles: WORK, body: {}, admit: 400 },
  { method: 'POST', route: '/api/interventions', path: '/api/interventions', roles: WORK, body: {}, admit: 400 },
  { method: 'PATCH', route: '/api/interventions/:id', path: '/api/interventions/IL-1042', roles: WORK, body: {}, admit: 400 },
  { method: 'POST', route: '/api/interventions/:id/stop', path: '/api/interventions/IL-1042/stop', roles: WORK, body: { stoppedDate: '2020-01-06' }, admit: 400 },
  // IL-1042 is not stopped, so there is no stop to undo.
  { method: 'POST', route: '/api/interventions/:id/stop/undo', path: '/api/interventions/IL-1042/stop/undo', roles: WORK, admit: 409 },
  { method: 'POST', route: '/api/interventions/:id/categorize', path: '/api/interventions/IL-0995/categorize', roles: ['hrbp'], body: { category: 'Not a menu type' }, admit: 400 },
  // IL-0995 is not categorized, so there is nothing to undo.
  { method: 'POST', route: '/api/interventions/:id/categorize/undo', path: '/api/interventions/IL-0995/categorize/undo', roles: ['hrbp'], admit: 409 },
  { method: 'POST', route: '/api/interventions/remove', path: '/api/interventions/remove', roles: WORK, body: {}, admit: 400 },
  { method: 'POST', route: '/api/check-ins/:id', path: '/api/check-ins/{checkIn}', roles: WORK, body: { response: 'Maybe' }, admit: 400 },
  // {checkIn} is not recorded, so there is nothing to undo.
  { method: 'POST', route: '/api/check-ins/:id/undo', path: '/api/check-ins/{checkIn}/undo', roles: WORK, admit: 409 },
  { method: 'POST', route: '/api/menu', path: '/api/menu', roles: ['hrbp'], body: {}, admit: 400 },
  { method: 'PATCH', route: '/api/menu/:id', path: '/api/menu/{menu}', roles: ['hrbp'], body: { description: 'x' }, admit: 400 },
  // review.ts (rating and flagging are for the asker only, so the other admitted role gets 404)
  { method: 'POST', route: '/api/answers/:id/rate', path: '/api/answers/{answer}/rate', roles: WORK, body: {}, admit: { hrbp: 400, manager: 404 } },
  { method: 'POST', route: '/api/answers/:id/flag', path: '/api/answers/{answer}/flag', roles: WORK, body: { reason: '' }, admit: { hrbp: 400, manager: 404 } },
  { method: 'GET', route: '/api/review', path: '/api/review', roles: ['reviewer'], admit: 200 },
  { method: 'POST', route: '/api/review/:id', path: '/api/review/{review}', roles: ['reviewer'], body: {}, admit: 400 },
  { method: 'GET', route: '/api/loopy-actions', path: '/api/loopy-actions', roles: ['reviewer'], admit: 200 },
  { method: 'POST', route: '/api/loopy-actions/:id/noted', path: '/api/loopy-actions/00000000-0000-4000-8000-000000000000/noted', roles: ['reviewer'], body: {}, admit: 404 },
  { method: 'GET', route: '/api/risks', path: '/api/risks', roles: ['reviewer'], admit: 200 },
  { method: 'PATCH', route: '/api/risks/:id', path: '/api/risks/R-01', roles: ['reviewer'], body: { likelihood: 'Extreme' }, admit: 400 },
  { method: 'PATCH', route: '/api/reviewer-modes', path: '/api/reviewer-modes', roles: ['reviewer'], body: { pauseVerdicts: 'yes' }, admit: 400 },
  { method: 'POST', route: '/api/playbook/withdrawals', path: '/api/playbook/withdrawals', roles: ['reviewer'], body: {}, admit: 400 },
  { method: 'DELETE', route: '/api/playbook/withdrawals/:id', path: '/api/playbook/withdrawals/{withdrawal}', roles: ['reviewer'], admit: 404, probePath: '/api/playbook/withdrawals/999999' },
  // admin.ts
  { method: 'GET', route: '/api/admin/users', path: '/api/admin/users', roles: ['admin'], admit: 200 },
  // One account holds every role (D35), so even administrators cannot add one.
  { method: 'POST', route: '/api/admin/users', path: '/api/admin/users', roles: ['admin'], body: {}, admit: 403 },
  { method: 'PATCH', route: '/api/admin/users/:id', path: '/api/admin/users/{user}', roles: ['admin'], body: { active: 'no' }, admit: 400 },
  { method: 'GET', route: '/api/admin/data', path: '/api/admin/data', roles: ['admin'], admit: 200 },
  { method: 'POST', route: '/api/admin/quarters/next', path: '/api/admin/quarters/next', roles: ['admin'], admit: null },
  { method: 'POST', route: '/api/admin/reset', path: '/api/admin/reset', roles: ['admin'], admit: 400 },
  { method: 'PATCH', route: '/api/library/:id', path: '/api/library/L-01', roles: ['admin'], body: { title: 'x' }, admit: 400 },
  // summaries.ts ({summary} is approved, so leaders may read it and it is frozen for edits)
  { method: 'GET', route: '/api/summaries', path: '/api/summaries', roles: ['hrbp', 'leader'], admit: 200 },
  { method: 'POST', route: '/api/summaries', path: '/api/summaries', roles: ['hrbp'], body: { quarterId: '2019Q1' }, admit: 400 },
  { method: 'GET', route: '/api/summaries/:id', path: '/api/summaries/{summary}', roles: ['hrbp', 'leader'], admit: 200 },
  { method: 'PATCH', route: '/api/summaries/:id', path: '/api/summaries/{summary}', roles: ['hrbp'], body: {}, admit: 409 },
  { method: 'POST', route: '/api/summaries/:id/approve', path: '/api/summaries/{summary}/approve', roles: ['hrbp'], admit: 409 },
  { method: 'GET', route: '/api/summaries/:id/download', path: '/api/summaries/{summary}/download', roles: ['hrbp', 'leader'], admit: 200 },
  // ask.ts
  { method: 'POST', route: '/api/ask', path: '/api/ask', roles: WORK, body: { question: '' }, admit: 400 },
  { method: 'GET', route: '/api/ask/suggestions', path: '/api/ask/suggestions', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/ask/agenda', path: '/api/ask/agenda', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/ask/briefing', path: '/api/ask/briefing', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/ask/team-brief/:teamId', path: '/api/ask/team-brief/C', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/ask/portfolio', path: '/api/ask/portfolio', roles: ['hrbp'], admit: 200 },
  { method: 'GET', route: '/api/ask/capabilities', path: '/api/ask/capabilities', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/ask/history', path: '/api/ask/history?conversationId={conversation}', roles: WORK, admit: 200 },
  { method: 'GET', route: '/api/ask/conversations', path: '/api/ask/conversations', roles: WORK, admit: 200 },
  // An asker deletes only a conversation of their own (D171), so admitted roles are probed with one that does not exist.
  { method: 'DELETE', route: '/api/ask/conversations/:id', path: '/api/ask/conversations/{conversation}', roles: WORK, admit: 404, probePath: '/api/ask/conversations/00000000-0000-4000-8000-000000000000' },
  { method: 'POST', route: '/api/ask/actions', path: '/api/ask/actions', roles: WORK, body: {}, admit: 400 },
  { method: 'GET', route: '/api/ask/actions', path: '/api/ask/actions', roles: WORK, admit: 200 },
  // A card belongs to one session, so admitted roles are probed with one that does not exist.
  { method: 'POST', route: '/api/ask/actions/:id/confirm', path: '/api/ask/actions/00000000-0000-4000-8000-000000000000/confirm', roles: WORK, admit: 404 },
  { method: 'POST', route: '/api/ask/actions/:id/cancel', path: '/api/ask/actions/00000000-0000-4000-8000-000000000000/cancel', roles: WORK, admit: 404 },
  { method: 'POST', route: '/api/ask/actions/:id/undo', path: '/api/ask/actions/00000000-0000-4000-8000-000000000000/undo', roles: WORK, admit: 404 },
  { method: 'POST', route: '/api/ask/actions/:id/tell', path: '/api/ask/actions/00000000-0000-4000-8000-000000000000/tell', roles: WORK, admit: 404 },
  { method: 'POST', route: '/api/interventions/parse', path: '/api/interventions/parse', roles: WORK, body: { description: 'short' }, admit: 400 },
  { method: 'POST', route: '/api/ask/log-request', path: '/api/ask/log-request', roles: WORK, body: { text: 'short' }, admit: 400 },
  { method: 'GET', route: '/api/ai/status', path: '/api/ai/status', roles: ALL, admit: 200 },
  // metrics.ts
  { method: 'POST', route: '/api/events', path: '/api/events', roles: WORK, body: {}, admit: 400 },
  { method: 'GET', route: '/api/success-metrics', path: '/api/success-metrics', roles: ['reviewer'], admit: 200 },
]

/** Open without a session by design: signing in, and signing out (idempotent). */
const PUBLIC = ['POST /api/auth/login', 'POST /api/auth/logout']

const PAGES = ['/app', '/ask', '/interventions', '/interventions/IL-1042', '/log', '/check-ins', '/teams', '/teams/C', '/playbook', '/summary', '/review', '/data-guide', '/library', '/menu', '/admin']

// Pages each role may open (PRD Section 4 and the screens list in Section 6).
const OPENS: Record<Role, string[]> = {
  hrbp: ['/app', '/ask', '/interventions', '/interventions/IL-1042', '/log', '/check-ins', '/teams', '/teams/C', '/playbook', '/summary', '/library', '/menu'],
  manager: ['/app', '/ask', '/interventions', '/interventions/IL-1042', '/log', '/check-ins', '/teams', '/teams/C', '/playbook', '/library'],
  leader: ['/app', '/summary', '/library'],
  reviewer: ['/review', '/data-guide', '/playbook', '/library'],
  admin: ['/admin', '/library', '/menu'],
}
const HOME: Record<Role, string> = { hrbp: '/app', manager: '/app', leader: '/app', reviewer: '/review', admin: '/admin' }

let app: Awaited<ReturnType<typeof startApp>>
const as = {} as Record<Role, Client>
let hrbp2: Client
const ids: Record<string, string | number> = {}

const fill = (path: string) =>
  path.replace(/\{(\w+)\}/g, (_, key: string) => {
    if (ids[key] === undefined) throw new Error(`No real id for {${key}}`)
    return String(ids[key])
  })
const send = (c: Client, rc: RouteCase, path = fill(rc.path)) => c.req(rc.method, path, rc.method === 'GET' || rc.method === 'DELETE' ? undefined : (rc.body ?? {}))
const matches = (route: string, path: string) => new RegExp(`^${route.replace(/:\w+/g, '[^/]+')}$`).test(path.split('?')[0])

beforeAll(async () => {
  app = await startApp()
  for (const role of ROLES) as[role] = await app.as(EMAIL[role])
  hrbp2 = await app.as(EMAIL.hrbp2)

  // Real ids for every parameterized route.
  ids.checkIn = (await app.db.checkIn.findFirst({ where: { interventionId: 'IL-1042', recordedDate: null }, orderBy: { number: 'asc' } }))!.id
  ids.menu = (await app.db.menuOption.findFirst({ orderBy: { id: 'asc' } }))!.id
  ids.user = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.managerD } })).id
  const answer = await as.hrbp.post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })
  expect(answer.status).toBe(200)
  ids.answer = answer.json.id
  ids.conversation = answer.json.conversationId
  expect((await as.hrbp.post(`/api/answers/${ids.answer}/flag`, { reason: 'Checking the review queue' })).status).toBe(200)
  ids.review = (await app.db.reviewItem.findUniqueOrThrow({ where: { queryId: Number(ids.answer) } })).id
  const withdrawal = await as.reviewer.post('/api/playbook/withdrawals', { type: 'Coaching', function: 'Card disputes and fraud', reason: 'Route guard test' })
  expect(withdrawal.status).toBe(201)
  ids.withdrawal = withdrawal.json.id
  const summary = await as.hrbp.post('/api/summaries', {})
  expect(summary.status).toBe(201)
  ids.summary = summary.json.id
  expect((await as.hrbp.post(`/api/summaries/${ids.summary}/approve`)).status).toBe(200)
})
afterAll(async () => app?.close())

describe('Plan 4.2 route inventory: the tables below cover every API route', () => {
  it('lists every route declared in server/routes/*.ts exactly once', () => {
    const declared = readdirSync('server/routes')
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) => {
        const prefix = f === 'auth.ts' ? '/api/auth' : '/api'
        return [...readFileSync(join('server/routes', f), 'utf8').matchAll(/\br\.(get|post|patch|put|delete)\(\s*'([^']+)'/g)].map((m) => `${m[1].toUpperCase()} ${prefix}${m[2]}`)
      })
    const listed = [...ROUTES.map((r) => `${r.method} ${r.route}`), ...PUBLIC]
    expect(new Set(listed).size).toBe(listed.length)
    expect(declared.length).toBeGreaterThan(50)
    expect([...listed].sort()).toEqual([...declared].sort())
  })

  it('sends each request to the route it names, with a real id', async () => {
    for (const rc of ROUTES) {
      expect(matches(rc.route, fill(rc.path)), rc.path).toBe(true)
      if (rc.probePath) expect(matches(rc.route, rc.probePath), rc.probePath).toBe(true)
    }
    // The ids exist in the database, so a 401 or 403 below is never a 404 in disguise.
    expect(await app.db.checkIn.findUnique({ where: { id: Number(ids.checkIn) } })).not.toBeNull()
    expect(await app.db.agentQuery.findUnique({ where: { id: Number(ids.answer) } })).not.toBeNull()
    expect(await app.db.playbookWithdrawal.findUnique({ where: { id: Number(ids.withdrawal) } })).not.toBeNull()
    expect(await app.db.leadershipSummary.findUnique({ where: { id: Number(ids.summary) } })).toMatchObject({ status: 'Approved' })
    expect(await app.db.intervention.findUnique({ where: { id: 'IL-0995' } })).toMatchObject({ type: 'Other', teamId: 'G' })
    expect(await app.db.risk.findUnique({ where: { id: 'R-01' } })).not.toBeNull()
    expect(await app.db.libraryEntry.findUnique({ where: { id: 'L-01' } })).not.toBeNull()
  })
})

describe('FR-17 invitation-only access: every API route answers 401 without a session', () => {
  it.each(ROUTES)('401: $method $path', async (rc) => {
    const r = await send(app.client(), rc)
    expect(r.status).toBe(401)
    expect(typeof r.json?.error).toBe('string')
    expect(Object.keys(r.json)).toEqual(['error'])
  })

  it('leaves no protected data reachable: nothing changed after the anonymous calls', async () => {
    expect(await app.db.playbookWithdrawal.findUnique({ where: { id: Number(ids.withdrawal) } })).not.toBeNull()
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1042' } })).stoppedDate).toBeNull()
    const st = await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })
    expect(st).toMatchObject({ currentDate: '2026-10-26', loadedThrough: '2026Q3', pauseVerdicts: false, limitToDescriptions: false })
  })

  it('opens only sign-in, sign-out and the health check without a session', async () => {
    const c = app.client()
    expect((await c.get('/api/health')).status).toBe(200)
    // Sign-in is reachable (it validates the body instead of asking for a session).
    expect((await c.post('/api/auth/login', {})).status).toBe(400)
    // Sign-out without a session is a harmless no-op that leaves the caller signed out.
    const sessions = await app.db.session.count()
    const out = await c.post('/api/auth/logout')
    expect(out.status).toBe(204)
    expect(c.cookie).toBe('')
    expect(await app.db.session.count()).toBe(sessions)
    expect((await c.get('/api/auth/me')).status).toBe(401)
  })

  it('answers 404 for unknown API paths, signed in or not', async () => {
    expect((await app.client().get('/api/nope')).status).toBe(404)
    const r = await as.hrbp.get('/api/nope')
    expect(r.status).toBe(404)
    expect(typeof r.json?.error).toBe('string')
  })
})

describe('FR-17 data-use notice: every data route answers 428 until the notice is accepted', () => {
  it('blocks every non-auth route for a signed-in user who has not accepted the notice', async () => {
    const c = app.client()
    await c.login(EMAIL.managerD, password(EMAIL.managerD), false)
    const wrong: string[] = []
    for (const rc of ROUTES.filter((x) => !x.route.startsWith('/api/auth/'))) {
      const r = await send(c, rc)
      if (r.status !== 428 || r.json?.code !== 'NOTICE_REQUIRED') wrong.push(`${rc.method} ${rc.path}: ${r.status}`)
    }
    expect(wrong).toEqual([])
    // The notice itself, and who is signed in, stay reachable.
    const me = await c.get('/api/auth/me')
    expect(me.status).toBe(200)
    expect(me.json.user.noticeAccepted).toBe(false)
    for (const p of PAGES) {
      const page = await c.get(p)
      expect(page.status, p).toBe(302)
      expect(page.headers.get('location'), p).toBe(`/welcome?next=${encodeURIComponent(p)}`)
    }
    expect((await c.get('/welcome')).status).toBe(200)
  })
})

describe('Section 4 role limits: each API route admits only its roles and answers 403 to the others', () => {
  it.each(ROUTES)('$method $route', async (rc) => {
    for (const role of ROLES) {
      if (!rc.roles.includes(role)) {
        const r = await send(as[role], rc)
        expect(r.status, `${role} ${rc.method} ${rc.path}`).toBe(403)
        expect(Object.keys(r.json ?? {}), `${role} ${rc.method} ${rc.path}`).toEqual(['error'])
      } else if (rc.admit !== null) {
        const expected = typeof rc.admit === 'number' ? rc.admit : rc.admit[role]
        const r = await send(as[role], rc, rc.probePath ?? fill(rc.path))
        expect(r.status, `${role} ${rc.method} ${rc.probePath ?? rc.path}`).toBe(expected)
      }
    }
  })

  it('matches the role limits named in the PRD', () => {
    const roles = (method: Method, route: string) => ROUTES.find((r) => r.method === method && r.route === route)!.roles
    expect(roles('GET', '/api/review')).toEqual(['reviewer'])
    expect(roles('GET', '/api/admin/users')).toEqual(['admin'])
    expect(roles('POST', '/api/ask')).toEqual(['hrbp', 'manager'])
    expect(roles('DELETE', '/api/ask/conversations/:id')).toEqual(['hrbp', 'manager'])
    expect(roles('GET', '/api/dashboard')).toEqual(['hrbp', 'manager', 'leader'])
    expect(roles('GET', '/api/data-guide')).toEqual(['reviewer'])
    expect(roles('POST', '/api/summaries')).toEqual(['hrbp'])
    expect(roles('POST', '/api/interventions/:id/categorize')).toEqual(['hrbp'])
    expect(roles('POST', '/api/interventions/:id/categorize/undo')).toEqual(['hrbp'])
    expect(roles('POST', '/api/menu')).toEqual(['hrbp'])
    expect(roles('GET', '/api/success-metrics')).toEqual(['reviewer'])
    expect(roles('POST', '/api/events')).toEqual(['hrbp', 'manager'])
  })

  it('changed nothing for the roles it refused', async () => {
    expect(await app.db.playbookWithdrawal.findUnique({ where: { id: Number(ids.withdrawal) } })).not.toBeNull()
    expect(await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1042' } })).toMatchObject({ stoppedDate: null, owner: 'Manager' })
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-0995' } })).playbookCategory).toBeNull()
    expect((await app.db.checkIn.findUniqueOrThrow({ where: { id: Number(ids.checkIn) } })).recordedDate).toBeNull()
    expect(await app.db.user.findUniqueOrThrow({ where: { id: Number(ids.user) } })).toMatchObject({ active: true })
    expect(await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({ currentDate: '2026-10-26', loadedThrough: '2026Q3', pauseVerdicts: false })
    expect(await app.db.leadershipSummary.count()).toBe(1)
    expect(await app.db.intervention.count({ where: { loggedDuringUse: true } })).toBe(0)
    expect(await app.db.agentQuery.count({ where: { conversationId: String(ids.conversation), deletedAt: { not: null } } })).toBe(0)
  })
})

describe('Section 4 screens: every page path is guarded on the server', () => {
  it.each(PAGES)('anonymous GET %s redirects to /login?next=...', async (p) => {
    const r = await app.client().get(p)
    expect(r.status).toBe(302)
    expect(r.headers.get('location')).toBe(`/login?next=${encodeURIComponent(p)}`)
  })

  it('shows the sign-in page to anonymous users', async () => {
    const r = await app.client().get('/login')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toMatch(/text\/html/)
  })

  it('uses the same screens per role as shared/access.ts ROLE_SCREENS and ROLE_HOME', () => {
    for (const role of ROLES) {
      expect(PAGES.filter((p) => ROLE_SCREENS[role].includes(screenForPath(p)!)).sort(), role).toEqual([...OPENS[role]].sort())
      expect(ROLE_HOME[role], role).toBe(HOME[role])
    }
  })

  it.each(ROLES)('%s gets 200 for the pages its role may open and 403 for the rest', async (role) => {
    for (const p of PAGES) {
      const r = await as[role].get(p)
      expect(r.status, `${role} ${p}`).toBe(OPENS[role].includes(p) ? 200 : 403)
    }
  })

  it('guards Log links that carry context like the bare Log page, keeping the query through sign-in', async () => {
    // R-12: Team results, verdicts and the playbook link to /log with a team, type, focus item or outcome.
    const p = '/log?team=C&type=Coaching'
    for (const role of ROLES) expect((await as[role].get(p)).status, role).toBe(OPENS[role].includes('/log') ? 200 : 403)
    const r = await app.client().get(p)
    expect(r.status).toBe(302)
    expect(r.headers.get('location')).toBe(`/login?next=${encodeURIComponent(p)}`)
  })

  it('loads a link from another site once more from the page itself, so the session cookie (SameSite=Strict) goes with it (J2)', async () => {
    const p = `/ask?mode=log&q=${encodeURIComponent('Log weekly one-on-ones for Deposit Account Services from November 2, 2026.')}`
    const crossSite = { 'sec-fetch-site': 'cross-site' }
    const r = await app.client().req('GET', p, undefined, crossSite)
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(r.text).toContain('<meta http-equiv="refresh" content="0">')
    // The page names no address and keeps none of the link's words.
    expect(r.text).not.toMatch(/Deposit Account Services|one-on-ones|url=/i)
    // That reload comes from the page itself: without a session it is sent to sign in, as any other visit.
    for (const site of ['same-origin', 'none']) {
      const again = await app.client().req('GET', p, undefined, { 'sec-fetch-site': site })
      expect(again.status, site).toBe(302)
      expect(again.headers.get('location'), site).toBe(`/login?next=${encodeURIComponent(p)}`)
    }
    // A signed-in visitor whose cookie came is served at once, and the API never reloads.
    expect((await as.manager.req('GET', p, undefined, crossSite)).status).toBe(200)
    expect((await as.manager.req('GET', p, undefined, crossSite)).text).not.toContain('http-equiv="refresh"')
    expect((await app.client().req('GET', '/api/auth/me', undefined, crossSite)).status).toBe(401)
  })

  it('sends signed-in users from /login and /welcome to their home page, which they may open', async () => {
    for (const role of ROLES) {
      for (const p of ['/login', '/welcome']) {
        const r = await as[role].get(p)
        expect(r.status, `${role} ${p}`).toBe(302)
        expect(r.headers.get('location'), `${role} ${p}`).toBe(HOME[role])
      }
      expect((await as[role].get(HOME[role])).status, role).toBe(200)
    }
  })

  it('answers 404 for unknown paths', async () => {
    for (const p of ['/nope', '/teams/I', '/teams/ABC', '/teams/c', '/interventions/IL-9999', '/interventions/abc', '/admin/secret']) {
      expect((await as.hrbp.get(p)).status, p).toBe(404)
    }
  })

  it('checks detail pages against the data scope: 403 outside it, 404 for unknown ids', async () => {
    expect((await hrbp2.get('/teams/C')).status).toBe(403)
    expect((await hrbp2.get('/interventions/IL-1042')).status).toBe(403)
    expect((await hrbp2.get('/teams/QQ')).status).toBe(200)
    expect((await hrbp2.get('/interventions/IL-1060')).status).toBe(200)
    expect((await as.manager.get('/teams/QQ')).status).toBe(403)
    expect((await as.manager.get('/interventions/IL-1060')).status).toBe(403)
    expect((await as.hrbp.get('/teams/I')).status).toBe(404)
    expect((await as.hrbp.get('/interventions/IL-9999')).status).toBe(404)
  })

  it('asks the browser to keep no copy of any page, so Back after Sign out or a role switch asks the server again (E2E-03, K12)', async () => {
    const notice = app.client()
    await notice.login(EMAIL.managerQQ, password(EMAIL.managerQQ), false)
    const pages: [Client, string, number][] = [
      [as.hrbp, '/teams/C', 200],
      [as.manager, '/teams/QQ', 403],
      [as.reviewer, '/app', 403],
      [as.hrbp, '/interventions/IL-9999', 404],
      [app.client(), '/login', 200],
      [notice, '/welcome', 200],
    ]
    for (const [c, p, status] of pages) {
      const r = await c.get(p)
      expect(r.status, p).toBe(status)
      expect(r.headers.get('cache-control'), p).toBe('no-store')
    }
  })

  it('applies the same detail-page checks when the path ends with a slash', async () => {
    // screenForPath treats "/teams/C/" as the Team results screen, so the scope check must apply too.
    expect((await as.hrbp.get('/teams/C/')).status).toBe(200)
    expect.soft((await hrbp2.get('/teams/C/')).status, 'hrbp2 /teams/C/').toBe(403)
    expect.soft((await hrbp2.get('/interventions/IL-1042/')).status, 'hrbp2 /interventions/IL-1042/').toBe(403)
    expect.soft((await as.manager.get('/teams/QQ/')).status, 'manager /teams/QQ/').toBe(403)
    expect.soft((await as.hrbp.get('/teams/I/')).status, 'hrbp /teams/I/').toBe(404)
    expect.soft((await as.hrbp.get('/interventions/IL-9999/')).status, 'hrbp /interventions/IL-9999/').toBe(404)
  })
})
