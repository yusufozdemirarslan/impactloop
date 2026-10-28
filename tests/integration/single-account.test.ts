// The single demo account (D35): Jordan Ellery holds every role. It signs in as the HR business partner of all
// four sites and switches to any role; each request then gets that role's screens, data and limits on the
// server, exactly as a one-role account would.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ROLE_HOME, ROLE_SCREENS, screenForPath } from '../../shared/access'
import { ROLE_LABELS, type Role } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'

const ROLES = Object.keys(ROLE_LABELS) as Role[]
const PAGES = ['/', '/ask', '/interventions', '/log', '/check-ins', '/teams', '/playbook', '/summary', '/review', '/data-guide', '/library', '/menu', '/admin']

let app: Awaited<ReturnType<typeof startApp>>
let jordan: Client

beforeAll(async () => {
  app = await startApp()
  jordan = await app.as(EMAIL.hrbp)
})
afterAll(async () => app?.close())

async function switchTo(c: Client, role: Role) {
  const r = await c.post('/api/auth/role', { role })
  expect(r.status, role).toBe(200)
  return r.json.user
}
const teamIds = async (c: Client) => (await c.get('/api/teams')).json.teams.map((t: { team: { id: string } }) => t.team.id)

describe('D35 one account that holds every role', () => {
  it('signs in as the HR business partner of all four sites, with all five roles to switch to', async () => {
    const me = (await jordan.get('/api/auth/me')).json.user
    expect(me).toMatchObject({ name: 'Jordan Ellery', role: 'hrbp', roleLabel: 'HR business partner', home: '/', canAsk: true, roles: ROLES, screens: ROLE_SCREENS.hrbp })
    expect(await teamIds(jordan)).toHaveLength(48)
  })

  it('switches to each role and gets exactly that role’s label, screens and home', async () => {
    for (const role of ROLES) {
      const user = await switchTo(jordan, role)
      expect(user).toMatchObject({ role, roleLabel: ROLE_LABELS[role], screens: ROLE_SCREENS[role], home: ROLE_HOME[role], roles: ROLES })
      expect((await jordan.get('/api/auth/me')).json.user.role, role).toBe(role)
    }
    await switchTo(jordan, 'hrbp')
  })

  it('gets each role’s data and limits from the server', async () => {
    // Manager: Teams C and G only, and Ask about them.
    await switchTo(jordan, 'manager')
    expect(await teamIds(jordan)).toEqual(['C', 'G'])
    expect((await jordan.get('/api/dashboard')).json.rows.map((r: { team: { id: string } }) => r.team.id)).toEqual(['C', 'G'])
    expect((await jordan.get('/api/teams/QQ')).status).toBe(403)
    expect((await jordan.get('/api/menu')).status).toBe(403)

    // Leader: units only, no team-level routes and no Ask.
    await switchTo(jordan, 'leader')
    expect((await jordan.get('/api/dashboard')).json).toMatchObject({ kind: 'units' })
    expect((await jordan.get('/api/teams')).status).toBe(403)
    expect((await jordan.post('/api/ask', { question: 'Did coaching on Team C work?' })).status).toBe(403)
    expect((await jordan.get('/api/summaries')).status).toBe(200)

    // Reviewer: the review queue, risk register and data guide; no Ask and no administration.
    await switchTo(jordan, 'reviewer')
    for (const p of ['/api/review', '/api/risks', '/api/data-guide']) expect((await jordan.get(p)).status, p).toBe(200)
    expect((await jordan.get('/api/admin/data')).status).toBe(403)
    expect((await jordan.post('/api/ask', { question: 'Did coaching on Team C work?' })).status).toBe(403)

    // Administrator: data loads and the accounts list, and no results.
    await switchTo(jordan, 'admin')
    expect((await jordan.get('/api/admin/data')).status).toBe(200)
    expect((await jordan.get('/api/admin/users')).json.users.find((u: { email: string }) => u.email === EMAIL.hrbp)).toMatchObject({ roleLabel: 'Every role', allRoles: true })
    for (const p of ['/api/interventions', '/api/teams', '/api/dashboard']) expect((await jordan.get(p)).status, p).toBe(403)

    // Back to HR business partner: every team again, and the reviewer's screens closed.
    await switchTo(jordan, 'hrbp')
    expect(await teamIds(jordan)).toHaveLength(48)
    expect((await jordan.get('/api/teams/QQ')).status).toBe(200)
    expect((await jordan.get('/api/review')).status).toBe(403)
  })

  it('opens each role’s pages, and only those, in that role', async () => {
    for (const role of ROLES) {
      await switchTo(jordan, role)
      for (const p of PAGES) {
        const r = await jordan.get(p)
        expect(r.status, `${role} ${p}`).toBe(ROLE_SCREENS[role].includes(screenForPath(p)!) ? 200 : 403)
      }
    }
    await switchTo(jordan, 'hrbp')
  })

  it('keeps the role across requests in one session, and a new sign-in starts as HR business partner', async () => {
    await switchTo(jordan, 'reviewer')
    expect((await jordan.get('/api/review')).status).toBe(200)
    const again = await app.as(EMAIL.hrbp)
    expect((await again.get('/api/auth/me')).json.user.role).toBe('hrbp')
    expect((await again.get('/api/review')).status).toBe(403)
    expect((await jordan.get('/api/auth/me')).json.user.role).toBe('reviewer')
    await switchTo(jordan, 'hrbp')
  })

  it('lets a one-role account switch only to its own role, and refuses unknown roles and anonymous calls', async () => {
    const sam = await app.as(EMAIL.manager)
    expect((await sam.get('/api/auth/me')).json.user.roles).toEqual(['manager'])
    for (const role of ROLES.filter((r) => r !== 'manager')) {
      const r = await sam.post('/api/auth/role', { role })
      expect(r.status, role).toBe(403)
      expect(r.json.error).toBe('This account cannot switch to that role.')
    }
    expect((await sam.get('/api/auth/me')).json.user.role).toBe('manager')
    expect((await sam.get('/api/admin/data')).status).toBe(403)
    expect((await jordan.post('/api/auth/role', { role: 'owner' })).status).toBe(400)
    expect((await app.client().post('/api/auth/role', { role: 'admin' })).status).toBe(401)
  })

  it('records each switch in the audit log', async () => {
    await switchTo(jordan, 'leader')
    await switchTo(jordan, 'hrbp')
    const id = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id
    const switches = await app.db.auditLog.findMany({ where: { userId: id, action: 'switch role' }, orderBy: { id: 'desc' }, take: 2 })
    expect(switches.map((x) => x.target)).toEqual(['hrbp', 'leader'])
  })
})
