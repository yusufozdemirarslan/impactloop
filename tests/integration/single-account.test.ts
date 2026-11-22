// The single demo account (D35): Jordan Ellery holds every role. It signs in as the HR business partner of all
// four sites and switches to any role; each request then gets that role's screens, data, limits and notices on
// the server, exactly as a one-role account would.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ROLE_HOME, ROLE_SCREENS, screenForPath } from '../../shared/access'
import { ROLE_LABELS, type Role } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'

const ROLES = Object.keys(ROLE_LABELS) as Role[]
const PAGES = ['/app', '/ask', '/interventions', '/log', '/check-ins', '/teams', '/playbook', '/summary', '/review', '/data-guide', '/library', '/menu', '/admin']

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
    expect(me).toMatchObject({ name: 'Jordan Ellery', role: 'hrbp', roleLabel: 'HR business partner', home: '/app', canAsk: true, roles: ROLES, screens: ROLE_SCREENS.hrbp })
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
    // Manager: Mortgage Servicing and Deposit Account Services only, and Ask about them.
    await switchTo(jordan, 'manager')
    expect(await teamIds(jordan)).toEqual(['G', 'C'])
    expect((await jordan.get('/api/dashboard')).json.rows.map((r: { team: { id: string } }) => r.team.id)).toEqual(['G', 'C'])
    expect((await jordan.get('/api/teams/QQ')).status).toBe(403)
    expect((await jordan.get('/api/menu')).status).toBe(403)

    // Leader: units only, no team-level routes and no Ask.
    await switchTo(jordan, 'leader')
    expect((await jordan.get('/api/dashboard')).json).toMatchObject({ kind: 'units' })
    expect((await jordan.get('/api/teams')).status).toBe(403)
    expect((await jordan.post('/api/ask', { question: 'Did coaching on Mortgage Servicing work?' })).status).toBe(403)
    expect((await jordan.get('/api/summaries')).status).toBe(200)

    // Reviewer: the review queue, risk register and data guide; no Ask and no administration.
    await switchTo(jordan, 'reviewer')
    for (const p of ['/api/review', '/api/risks', '/api/data-guide']) expect((await jordan.get(p)).status, p).toBe(200)
    expect((await jordan.get('/api/admin/data')).status).toBe(403)
    expect((await jordan.post('/api/ask', { question: 'Did coaching on Mortgage Servicing work?' })).status).toBe(403)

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

  it('shows each notice only in the roles it is for, so a flag waits for the Reviewer role (R-16)', async () => {
    await switchTo(jordan, 'hrbp')
    const asked = await jordan.post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })
    expect(asked.status).toBe(200)
    expect((await jordan.post(`/api/answers/${asked.json.id}/flag`, { reason: 'Checking who hears about flags.' })).status).toBe(200)
    const flags = async () => (await jordan.get('/api/notifications')).json.notifications.filter((n: { kind: string }) => n.kind === 'flag')
    for (const role of ['hrbp', 'manager', 'leader', 'admin'] as const) {
      await switchTo(jordan, role)
      expect(await flags(), role).toEqual([])
      // Opening the bell in another role leaves the reviewer's notice unread.
      expect((await jordan.post('/api/notifications/read')).status).toBe(204)
    }
    await switchTo(jordan, 'reviewer')
    const shown = await flags()
    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({ link: '/review', readAt: null })
    expect(shown[0].text).toContain('Did weekly one-on-ones reduce turnover on Mortgage Servicing?')
    // Opening the bell as Reviewer marks it read.
    expect((await jordan.post('/api/notifications/read')).status).toBe(204)
    expect((await flags())[0].readAt).not.toBeNull()
    await switchTo(jordan, 'hrbp')
  })

  it('lists a reviewer’s outcome only in a role that may reopen the answer it quotes (R-16)', async () => {
    await switchTo(jordan, 'hrbp')
    const question = 'Did workload rebalancing on Card Fraud Detection work?'
    const asked = await jordan.post('/api/ask', { question })
    expect(asked.status).toBe(200)
    expect((await jordan.post(`/api/answers/${asked.json.id}/flag`, { reason: 'Checking where the outcome shows.' })).status).toBe(200)
    await switchTo(jordan, 'reviewer')
    const item = (await jordan.get('/api/review')).json.items.find((i: { query: { id: number } }) => i.query.id === asked.json.id)
    expect((await jordan.post(`/api/review/${item.id}`, { action: 'confirm', note: 'Checked against the data guide.' })).status).toBe(200)
    const outcomes = async () => (await jordan.get('/api/notifications')).json.notifications.filter((n: { kind: string; text: string }) => n.kind === 'review' && n.text.includes(question))
    // As manager of Mortgage Servicing and Deposit Account Services, Card Fraud Detection is out of scope: Ask hides the conversation, and the bell hides its outcome.
    await switchTo(jordan, 'manager')
    expect(await outcomes()).toEqual([])
    await switchTo(jordan, 'hrbp')
    expect(await outcomes()).toEqual([expect.objectContaining({ link: `/ask?c=${asked.json.conversationId}&turn=${asked.json.id}`, readAt: null })])
    // A notice from before notices named their turn follows every turn of its conversation.
    const userId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id
    await app.db.notification.create({ data: { userId, kind: 'review', text: `A reviewer confirmed it: "${question}"`, link: `/ask?c=${asked.json.conversationId}` } })
    expect(await outcomes()).toHaveLength(2)
    await switchTo(jordan, 'manager')
    expect(await outcomes()).toEqual([])
    await switchTo(jordan, 'hrbp')
  })

  it('fills the bell with the newest notices the role may see, past newer ones it may not (R-16)', async () => {
    const userId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id
    const at = Date.now() + 60_000
    // One notice about Mortgage Servicing (IL-1042), then 30 newer ones about a team outside the manager's Mortgage Servicing and Deposit Account Services.
    const seen = await app.db.notification.create({ data: { userId, kind: 'logged', text: 'Bell window test: Mortgage Servicing', link: '/interventions/IL-1042', createdAt: new Date(at) } })
    await app.db.notification.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ userId, kind: 'logged', text: `Bell window test: another team ${i}`, link: '/interventions/IL-0970', createdAt: new Date(at + (i + 1) * 1000) })) })
    try {
      await switchTo(jordan, 'manager')
      const listed = (await jordan.get('/api/notifications')).json.notifications.map((n: { id: number; link: string }) => n)
      expect(listed.map((n: { id: number }) => n.id)).toContain(seen.id)
      expect(listed.filter((n: { link: string }) => n.link === '/interventions/IL-0970')).toEqual([])
    } finally {
      await app.db.notification.deleteMany({ where: { userId, text: { startsWith: 'Bell window test' } } })
      await switchTo(jordan, 'hrbp')
    }
  })

  it('lists every outcome of a one-role account’s own questions, which no other role could show (FR-22, FR-23)', async () => {
    const sam = await app.as(EMAIL.manager)
    const samId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.manager } })).id
    // A withheld answer to a question naming a team outside Sam's (FR-21): Ask leaves the turn out, but its outcome is Sam's to read.
    const q = await app.db.agentQuery.create({
      data: { userId: samId, conversationId: '00000000-0000-4000-8000-0000000000aa', question: 'How did the flexible hours pilot on Digital Wallet Support go?', answerType: 'verdict', answer: JSON.stringify({ answerType: 'verdict', restatement: 'You asked about a pilot.', explanation: null, verdicts: [], notes: ['Withheld for review.'] }), toolsCalled: '[]', latencyMs: 1, cacheKey: 'one-role-outcome-test', checkStatus: 'withheld' },
    })
    await app.db.notification.create({ data: { userId: samId, kind: 'review', text: `A reviewer confirmed it: "${q.question}"`, link: `/ask?c=${q.conversationId}&turn=${q.id}` } })
    const outcomes = (await sam.get('/api/notifications')).json.notifications.filter((n: { kind: string; link: string }) => n.kind === 'review' && n.link.endsWith(`&turn=${q.id}`))
    expect(outcomes).toHaveLength(1)
  })

  it('lists an intervention’s notice only in a role whose teams include it (R-16)', async () => {
    const priya = await app.as(EMAIL.hrbp2)
    const r = await priya.post('/api/interventions', { teamIds: ['CC'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: '2026-10-26', owner: 'Manager', checkInWeeks: 4 })
    expect(r.status).toBe(201)
    const link = `/interventions/${r.json.created[0].id}`
    const listed = async () => (await jordan.get('/api/notifications')).json.notifications.filter((n: { link: string | null }) => n.link === link)
    // As manager of Mortgage Servicing and Deposit Account Services, Retirement Accounts is out of scope: not listed, and not marked read.
    await switchTo(jordan, 'manager')
    expect(await listed()).toEqual([])
    expect((await jordan.post('/api/notifications/read')).status).toBe(204)
    await switchTo(jordan, 'hrbp')
    expect(await listed()).toEqual([expect.objectContaining({ kind: 'logged', readAt: null })])
  })
})
