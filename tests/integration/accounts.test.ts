// Accounts (PRD Section 4, FR-17; plan step 4.5): five invitation-only demo accounts on example.com,
// one per role, plus three narrower accounts seeded only for tests; unique passwords stored only as
// bcrypt hashes, none seeded when APP_ENV=production; administrators invite, link and deactivate
// accounts, and a deactivated account loses sign-in and every existing session at once.
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ROLE_LABELS } from '../../shared/domain'
import { createDb, type Db } from '../../server/db'
import { DEMO_ACCOUNTS, TEST_ACCOUNTS, seedAccounts } from '../../server/services/accounts'
import { EMAIL, TEMPLATE_DB, password, startApp } from '../helpers/app'

interface AccountRow {
  email: string
  role: string
  units: string[]
  teams: string[]
}

// One demo account per PRD role (ACCOUNTS.md): the HR business partner covers all four sites and the
// manager Teams C and G.
const DEMO_EXPECTED: AccountRow[] = [
  { email: EMAIL.hrbp, role: 'hrbp', units: ['ashford', 'bellmont', 'carrow', 'dunmore'], teams: [] },
  { email: EMAIL.manager, role: 'manager', units: [], teams: ['C', 'G'] },
  { email: EMAIL.leader, role: 'leader', units: [], teams: [] },
  { email: EMAIL.reviewer, role: 'reviewer', units: [], teams: [] },
  { email: EMAIL.admin, role: 'admin', units: [], teams: [] },
]
// Seeded only when APP_ENV=test: narrower scopes for the isolation tests.
const TEST_EXPECTED: AccountRow[] = [
  { email: EMAIL.hrbp2, role: 'hrbp', units: ['carrow', 'dunmore'], teams: [] },
  { email: EMAIL.managerD, role: 'manager', units: [], teams: ['D'] },
  { email: EMAIL.managerQQ, role: 'manager', units: [], teams: ['QQ'] },
]
const EXPECTED = [...DEMO_EXPECTED, ...TEST_EXPECTED]
const ALL_ACCOUNTS = [...DEMO_ACCOUNTS, ...TEST_ACCOUNTS]
const BCRYPT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/
const byEmail = (a: { email: string }, b: { email: string }) => a.email.localeCompare(b.email)
const rows = (users: { email: string; role: string; units: { unitId: string }[]; teams: { teamId: string }[] }[]): AccountRow[] =>
  users.map((u) => ({ email: u.email, role: u.role, units: u.units.map((x) => x.unitId).sort(), teams: u.teams.map((x) => x.teamId).sort() })).sort(byEmail)

/** Runs fn against a private copy of the seeded template database, then deletes the copy. */
async function withFreshTemplate(fn: (db: Db) => Promise<void>) {
  const file = `db/test-${randomBytes(4).toString('hex')}.db`
  copyFileSync(TEMPLATE_DB, file)
  const db = createDb(`file:./${file}`)
  try {
    await fn(db)
  } finally {
    await db.$disconnect()
    for (const f of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f, { force: true })
  }
}

/** Sets APP_ENV for one call and always restores the previous value. */
async function withAppEnv<T>(value: string, fn: () => Promise<T>): Promise<T> {
  const saved = process.env.APP_ENV
  process.env.APP_ENV = value
  try {
    return await fn()
  } finally {
    if (saved === undefined) delete process.env.APP_ENV
    else process.env.APP_ENV = saved
  }
}

let app: Awaited<ReturnType<typeof startApp>>
let seeded: Awaited<ReturnType<typeof loadUsers>>
const loadUsers = () => app.db.user.findMany({ include: { units: true, teams: true }, orderBy: { id: 'asc' } })
const idOf = async (email: string) => (await app.db.user.findUniqueOrThrow({ where: { email } })).id

beforeAll(async () => {
  app = await startApp()
  seeded = await loadUsers()
})
afterAll(async () => app?.close())

describe('Plan 4.5 demo accounts: five invitation-only accounts, one per role (PRD Section 4)', () => {
  it('seeds the 5 demo accounts and, for tests, the 3 test-only accounts with the right roles, units and teams, all active', () => {
    expect(rows(seeded)).toEqual([...EXPECTED].sort(byEmail))
    expect(seeded.every((u) => u.active)).toBe(true)
    expect(seeded.map((u) => u.name).sort()).toEqual(ALL_ACCOUNTS.map((a) => a.name).sort())
    expect(DEMO_ACCOUNTS.map((a) => a.role).sort()).toEqual(['admin', 'hrbp', 'leader', 'manager', 'reviewer'])
  })

  it('uses example.com addresses and a unique password per account', () => {
    for (const u of seeded) expect(u.email).toMatch(/^[a-z]+\.[a-z]+@example\.com$/)
    expect(DEMO_ACCOUNTS.map((a) => a.email).sort()).toEqual(DEMO_EXPECTED.map((e) => e.email).sort())
    expect(TEST_ACCOUNTS.map((a) => a.email).sort()).toEqual(TEST_EXPECTED.map((e) => e.email).sort())
    const passwords = ALL_ACCOUNTS.map((a) => a.password)
    expect(new Set(passwords).size).toBe(8)
    for (const a of ALL_ACCOUNTS) {
      expect(a.password.length, a.email).toBeGreaterThanOrEqual(12)
      expect(a.password.toLowerCase(), a.email).not.toContain(a.email.split('.')[0])
    }
  })

  it('stores passwords only as salted bcrypt hashes of cost 10 or more, never in plain text', async () => {
    for (const a of ALL_ACCOUNTS) {
      const u = seeded.find((x) => x.email === a.email)!
      expect(u.passwordHash, a.email).toMatch(BCRYPT)
      expect(bcrypt.getRounds(u.passwordHash), a.email).toBeGreaterThanOrEqual(10)
      expect(await bcrypt.compare(a.password, u.passwordHash), a.email).toBe(true)
      expect(JSON.stringify(u), a.email).not.toContain(a.password)
    }
    expect(new Set(seeded.map((u) => u.passwordHash)).size).toBe(8)
  })

  it('each account signs in with its own password, not with another account’s', async () => {
    for (const [i, a] of ALL_ACCOUNTS.entries()) {
      const ok = await app.client().post('/api/auth/login', { email: a.email, password: a.password })
      expect(ok.status, a.email).toBe(200)
      expect(ok.json.user.role, a.email).toBe(EXPECTED.find((e) => e.email === a.email)!.role)
      const other = ALL_ACCOUNTS[(i + 1) % ALL_ACCOUNTS.length].password
      expect((await app.client().post('/api/auth/login', { email: a.email, password: other })).status, a.email).toBe(401)
    }
  })

  it('never stores or returns a password: not in sessions, audit logs or API responses', async () => {
    const admin = await app.as(EMAIL.admin)
    const me: string[] = []
    for (const a of ALL_ACCOUNTS) me.push((await (await app.as(a.email)).get('/api/auth/me')).text)
    const sessions = JSON.stringify(await app.db.session.findMany())
    const audit = JSON.stringify(await app.db.auditLog.findMany())
    const users = await admin.get('/api/admin/users')
    expect(users.status).toBe(200)
    for (const a of ALL_ACCOUNTS) {
      for (const [where, text] of [['sessions', sessions], ['audit log', audit], ['/api/admin/users', users.text], ['/api/auth/me', me.join('\n')]]) expect(text, `${where}: ${a.email}`).not.toContain(a.password)
    }
    for (const text of [users.text, ...me]) expect(text).not.toMatch(/passwordHash|\$2[aby]\$/)
  })

  it('ACCOUNTS.md lists every demo account with its email, password and role, and no test-only account', () => {
    const text = readFileSync('ACCOUNTS.md', 'utf8')
    const lines = text.split('\n')
    for (const a of DEMO_ACCOUNTS) {
      const line = lines.find((l) => l.includes(a.email))
      expect(line, a.email).toBeDefined()
      expect(line, a.email).toContain(a.password)
      expect(line, a.email).toContain(ROLE_LABELS[a.role])
    }
    for (const a of TEST_ACCOUNTS) {
      expect(text, a.email).not.toContain(a.email)
      expect(text, a.email).not.toContain(a.password)
    }
  })
})

describe('Plan 4.5 seedAccounts never seeds accounts when APP_ENV=production', () => {
  it('creates nothing in production, the 5 demo accounts in development, and the test-only accounts too in tests', async () => {
    const before = process.env.APP_ENV
    await withFreshTemplate(async (db) => {
      await db.userUnit.deleteMany()
      await db.managerTeam.deleteMany()
      await db.user.deleteMany()
      expect(await withAppEnv('production', () => seedAccounts(db))).toBe(0)
      expect(await db.user.count()).toBe(0)
      expect(await db.userUnit.count()).toBe(0)
      expect(await db.managerTeam.count()).toBe(0)
      expect(await withAppEnv('development', () => seedAccounts(db))).toBe(5)
      expect(rows(await db.user.findMany({ include: { units: true, teams: true } }))).toEqual([...DEMO_EXPECTED].sort(byEmail))
      expect(await withAppEnv('test', () => seedAccounts(db))).toBe(8)
      const users = await db.user.findMany({ include: { units: true, teams: true } })
      expect(rows(users)).toEqual([...EXPECTED].sort(byEmail))
      for (const u of users) expect(u.passwordHash).toMatch(BCRYPT)
    })
    expect(process.env.APP_ENV).toBe(before)
  })

  it('leaves existing accounts untouched in production (no reactivation, renaming or relinking)', async () => {
    const before = process.env.APP_ENV
    await withFreshTemplate(async (db) => {
      const dana = await db.user.findUniqueOrThrow({ where: { email: EMAIL.managerD } })
      await db.user.update({ where: { id: dana.id }, data: { active: false, name: 'Renamed Account' } })
      await db.managerTeam.deleteMany({ where: { userId: dana.id } })
      const snapshot = async () => JSON.stringify(await db.user.findMany({ include: { units: true, teams: true }, orderBy: { id: 'asc' } }))
      const was = await snapshot()
      expect(await withAppEnv('production', () => seedAccounts(db))).toBe(0)
      expect(await snapshot()).toBe(was)
    })
    expect(process.env.APP_ENV).toBe(before)
  })
})

describe('Section 4 administrators: a deactivated account loses sign-in and existing sessions at once', () => {
  it('a deactivated user can no longer sign in or use an existing session', async () => {
    const admin = await app.as(EMAIL.admin)
    const phone = await app.as(EMAIL.managerD)
    const laptop = await app.as(EMAIL.managerD)
    expect((await phone.get('/api/teams/D')).status).toBe(200)
    expect((await laptop.get('/api/dashboard')).status).toBe(200)
    const id = await idOf(EMAIL.managerD)

    expect((await admin.patch(`/api/admin/users/${id}`, { active: false })).status).toBe(200)

    for (const c of [phone, laptop]) {
      expect((await c.get('/api/auth/me')).status).toBe(401)
      expect((await c.get('/api/dashboard')).status).toBe(401)
      expect((await c.get('/api/teams/D')).status).toBe(401)
      expect((await c.post('/api/interventions/IL-0984/stop', {})).status).toBe(401)
      const page = await c.get('/teams/D')
      expect(page.status).toBe(302)
      expect(page.headers.get('location')).toBe(`/login?next=${encodeURIComponent('/teams/D')}`)
    }
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-0984' } })).stoppedDate).toBeNull()
    const wrong = await app.client().post('/api/auth/login', { email: EMAIL.managerD, password: 'not-the-password' })
    const login = await app.client().post('/api/auth/login', { email: EMAIL.managerD, password: password(EMAIL.managerD) })
    expect(login.status).toBe(401)
    expect(login.json.error).toBe(wrong.json.error)
    expect(login.headers.getSetCookie().some((x) => /^impactloop\.sid=[^;]+/.test(x))).toBe(false)
    const listed = (await admin.get('/api/admin/users')).json.users.find((u: { email: string }) => u.email === EMAIL.managerD)
    expect(listed.active).toBe(false)

    // Reactivating restores sign-in with the same password.
    expect((await admin.patch(`/api/admin/users/${id}`, { active: true })).status).toBe(200)
    const again = await app.as(EMAIL.managerD)
    expect((await again.get('/api/teams/D')).status).toBe(200)
  })

  it('an administrator cannot deactivate their own account', async () => {
    const admin = await app.as(EMAIL.admin)
    const id = await idOf(EMAIL.admin)
    expect((await admin.patch(`/api/admin/users/${id}`, { active: false })).status).toBe(400)
    expect((await app.db.user.findUniqueOrThrow({ where: { id } })).active).toBe(true)
    expect((await admin.get('/api/admin/users')).status).toBe(200)
  })

  it('only administrators can deactivate accounts', async () => {
    const id = await idOf(EMAIL.managerQQ)
    for (const email of [EMAIL.hrbp, EMAIL.manager, EMAIL.leader, EMAIL.reviewer]) {
      const c = await app.as(email)
      expect((await c.patch(`/api/admin/users/${id}`, { active: false })).status, email).toBe(403)
    }
    expect((await app.db.user.findUniqueOrThrow({ where: { id } })).active).toBe(true)
  })
})

describe('FR-17 invitation-only accounts: administrators invite and link accounts (PRD Section 4)', () => {
  it('invites a manager linked to a team: the temporary password is shown once, stored only as a hash, and works', async () => {
    const admin = await app.as(EMAIL.admin)
    const r = await admin.post('/api/admin/users', { name: 'Casey Morgan', email: 'Casey.Morgan@example.com', role: 'manager', teamIds: ['K'] })
    expect(r.status).toBe(201)
    expect(r.json.email).toBe('casey.morgan@example.com')
    const temp: string = r.json.temporaryPassword
    expect(temp.length).toBeGreaterThanOrEqual(12)
    const u = await app.db.user.findUniqueOrThrow({ where: { id: r.json.id }, include: { teams: true, units: true } })
    expect(u).toMatchObject({ role: 'manager', active: true, noticeAcceptedAt: null })
    expect(u.teams.map((t) => t.teamId)).toEqual(['K'])
    expect(u.passwordHash).toMatch(BCRYPT)
    expect(await bcrypt.compare(temp, u.passwordHash)).toBe(true)
    expect(JSON.stringify(await app.db.auditLog.findMany())).not.toContain(temp)
    const listing = await admin.get('/api/admin/users')
    expect(listing.text).not.toContain(temp)
    expect(listing.json.users.find((x: { email: string }) => x.email === 'casey.morgan@example.com')).toMatchObject({ role: 'manager', teamIds: ['K'], active: true })

    const c = app.client()
    const login = await c.login('casey.morgan@example.com', temp)
    expect(login.json.user.role).toBe('manager')
    expect((await c.get('/api/teams')).json.teams.map((t: { team: { id: string } }) => t.team.id)).toEqual(['K'])
    expect((await c.get('/api/teams/C')).status).toBe(403)

    expect((await admin.post('/api/admin/users', { name: 'Casey Morgan', email: 'casey.morgan@example.com', role: 'manager' })).status).toBe(409)
  })

  it('relinking a manager changes what their existing session sees on the next request', async () => {
    const admin = await app.as(EMAIL.admin)
    const inv = await admin.post('/api/admin/users', { name: 'Jamie Reyes', email: 'jamie.reyes@example.com', role: 'manager', teamIds: ['K'] })
    expect(inv.status).toBe(201)
    const c = app.client()
    await c.login('jamie.reyes@example.com', inv.json.temporaryPassword)
    expect((await c.get('/api/teams/K')).status).toBe(200)
    expect((await admin.patch(`/api/admin/users/${inv.json.id}`, { teamIds: ['D'] })).status).toBe(200)
    expect((await c.get('/api/teams/K')).status).toBe(403)
    expect((await c.get('/api/teams')).json.teams.map((t: { team: { id: string } }) => t.team.id)).toEqual(['D'])
  })

  it('rejects links to unknown teams or units and keeps the existing links', async () => {
    const admin = await app.as(EMAIL.admin)
    const mgr = await admin.post('/api/admin/users', { name: 'Robin Hale', email: 'robin.hale@example.com', role: 'manager', teamIds: ['C'] })
    const hr = await admin.post('/api/admin/users', { name: 'Toni Vance', email: 'toni.vance@example.com', role: 'hrbp', unitIds: ['ashford'] })
    expect(mgr.status).toBe(201)
    expect(hr.status).toBe(201)

    const badTeam = await admin.patch(`/api/admin/users/${mgr.json.id}`, { teamIds: ['NOPE'] })
    expect.soft(badTeam.status, 'PATCH teamIds ["NOPE"]').toBeGreaterThanOrEqual(400)
    expect.soft(badTeam.status, 'PATCH teamIds ["NOPE"]').toBeLessThan(500)
    expect.soft((await app.db.managerTeam.findMany({ where: { userId: mgr.json.id } })).map((t) => t.teamId), 'manager links after a bad PATCH').toEqual(['C'])

    const badUnit = await admin.patch(`/api/admin/users/${hr.json.id}`, { unitIds: ['nowhere'] })
    expect.soft(badUnit.status, 'PATCH unitIds ["nowhere"]').toBeGreaterThanOrEqual(400)
    expect.soft(badUnit.status, 'PATCH unitIds ["nowhere"]').toBeLessThan(500)
    expect.soft((await app.db.userUnit.findMany({ where: { userId: hr.json.id } })).map((u) => u.unitId), 'HR business partner links after a bad PATCH').toEqual(['ashford'])
  })

  it('rejects an invitation linked to an unknown unit without creating the account', async () => {
    const admin = await app.as(EMAIL.admin)
    const r = await admin.post('/api/admin/users', { name: 'Alex Moreno', email: 'alex.moreno@example.com', role: 'hrbp', unitIds: ['nowhere'] })
    expect.soft(r.status, 'POST /api/admin/users with unitIds ["nowhere"]').toBeGreaterThanOrEqual(400)
    expect.soft(r.status, 'POST /api/admin/users with unitIds ["nowhere"]').toBeLessThan(500)
    expect.soft(await app.db.user.count({ where: { email: 'alex.moreno@example.com' } }), 'accounts left behind').toBe(0)
  })
})
