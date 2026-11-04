// What the move to PostgreSQL and Vercel changed in the server itself (DEPLOYMENT.md): /api/health answers only while the
// database does; NUL characters, which PostgreSQL text cannot hold, are taken out of JSON bodies and refused in API
// addresses; sign-out writes its audit row before replying, since a serverless instance can be frozen once it has; and
// only on Vercel does the app trust the platform's one proxy hop, for the Secure session cookie and the visitor's address.
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../../server/db'
import type { Config } from '../../server/env'
import { databaseExists, databaseName, withDatabase } from '../../scripts/db-admin'
import { TEMPLATE_URL } from '../../scripts/test-databases'
import { EMAIL, password, startApp, type Client } from '../helpers/app'
import { serveInstance } from '../helpers/instance'

/** Test-only hooks on every database call the app makes, armed inside one test at a time. */
const hooks: { failRaw: boolean; failAll: boolean; signOutWrite: (() => Promise<void>) | null } = { failRaw: false, failAll: false, signOutWrite: null }
const hooked = (db: Db) =>
  db.$extends({
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (hooks.failAll || (hooks.failRaw && operation === '$queryRaw')) throw new Error('Connection terminated unexpectedly')
        if (model === 'AuditLog' && operation === 'create' && (args as { data?: { action?: string } }).data?.action === 'sign-out') await hooks.signOutWrite?.()
        return query(args)
      },
    },
  }) as unknown as Db

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const sessionCookie = (r: { headers: Headers }) => r.headers.getSetCookie().find((c) => c.startsWith('impactloop.sid='))

let app: Awaited<ReturnType<typeof startApp>>
beforeAll(async () => {
  app = await startApp({ wrapDb: hooked })
})
afterAll(async () => app?.close())

describe('GET /api/health', () => {
  it('answers 200 {ok:true}, never cached, while the database answers, signed in or not', async () => {
    const r = await app.client().get('/api/health')
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ ok: true })
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect((await (await app.as(EMAIL.manager)).get('/api/health')).json).toEqual({ ok: true })
  })

  it('answers 503 for a database that does not exist on the cluster, without naming it', async () => {
    const missing = withDatabase(TEMPLATE_URL, `impactloop_missing_${randomBytes(4).toString('hex')}`)
    expect(await databaseExists(missing)).toBe(false)
    const instance = await serveInstance(missing, app.services.cfg)
    try {
      const r = await instance.client().get('/api/health')
      expect(r.status).toBe(503)
      expect(r.json).toEqual({ ok: false, error: 'The database is not reachable.' })
      expect(r.headers.get('cache-control')).toBe('no-store')
      expect(r.text).not.toContain(databaseName(missing))
    } finally {
      await instance.close()
    }
    expect(await databaseExists(missing)).toBe(false)
  })

  it('follows the database: 503 while its queries fail, 200 again once they answer', async () => {
    hooks.failRaw = true
    try {
      const down = await app.client().get('/api/health')
      expect(down.status).toBe(503)
      expect(down.json).toEqual({ ok: false, error: 'The database is not reachable.' })
      expect(down.headers.get('cache-control')).toBe('no-store')
      expect(down.text).not.toContain('Connection terminated')
    } finally {
      hooks.failRaw = false
    }
    expect((await app.client().get('/api/health')).json).toEqual({ ok: true })
  })

  // /api/health comes before the session middleware, so a caller's session cookie never turns the 503 into a 500.
  it('answers 503 to a request that carries a session cookie too, while the database is down', async () => {
    const manager = await app.as(EMAIL.manager)
    hooks.failAll = true
    try {
      const r = await manager.get('/api/health')
      expect(r.status).toBe(503)
      expect(r.json).toEqual({ ok: false, error: 'The database is not reachable.' })
    } finally {
      hooks.failAll = false
    }
  })
})

describe('NUL characters (PostgreSQL text holds none)', () => {
  it('are taken out of a JSON body before a route stores it, in every field and the audit detail', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    const added = await hrbp.post('/api/menu', { type: 'Walking\u0000 one-on-ones', description: 'A walking one-on-one\u0000 each week.', definitionOfDone: 'Held every week\u0000 for a month.', focusItem: 'Q07', outcome: 'productivity' })
    expect(added.status).toBe(201)
    expect(await app.db.menuOption.findUniqueOrThrow({ where: { id: added.json.id } })).toMatchObject({ type: 'Walking one-on-ones', description: 'A walking one-on-one each week.', definitionOfDone: 'Held every week for a month.' })
    expect(added.text).not.toContain('\\u0000')

    const reviewer = await app.as(EMAIL.reviewer)
    const risk = (await reviewer.get('/api/risks')).json.risks[0] as { id: string }
    const patched = await reviewer.patch(`/api/risks/${risk.id}`, { correction: 'Recheck\u0000 the flagged answers every week.', signal: 'More than two\u0000 flags in a week.' })
    expect(patched.status).toBe(200)
    expect(await app.db.risk.findUniqueOrThrow({ where: { id: risk.id } })).toMatchObject({ correction: 'Recheck the flagged answers every week.', signal: 'More than two flags in a week.' })
    const audit = await app.db.auditLog.findFirstOrThrow({ where: { action: 'update risk', target: risk.id }, orderBy: { id: 'desc' } })
    expect(audit.detail).not.toContain('\\u0000')
    expect(JSON.parse(audit.detail!)).toMatchObject({ correction: 'Recheck the flagged answers every week.' })
  })

  // The NUL filter walks a body with its own list, not by calling itself, and only walks bodies that hold a NUL.
  it('leave a JSON body nested thousands of levels deep to a 400, not a server error', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    const depth = 20_000
    const r = await fetch(`${app.url}/api/menu`, { method: 'POST', headers: { cookie: hrbp.cookie, 'content-type': 'application/json' }, body: `${'['.repeat(depth)}${']'.repeat(depth)}` })
    expect(r.status).toBe(400)
    // The same depth with a NUL inside, so the filter walks every level of it.
    const withNul = await fetch(`${app.url}/api/menu`, { method: 'POST', headers: { cookie: hrbp.cookie, 'content-type': 'application/json' }, body: `${'['.repeat(depth)}"a\\u0000b"${']'.repeat(depth)}` })
    expect(withNul.status).toBe(400)
  })

  it('in an API address (%00) get 400 before any route reads it, signed in or not, for reads and writes', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    const refused = { error: 'The request could not be read.' }
    for (const path of ['/api/teams/C%00', '/api/interventions/IL-1001%00', '/api/ask/history?conversationId=%00abc', '/api/teams?unit=%00']) {
      const r = await hrbp.get(path)
      expect(r.status, path).toBe(400)
      expect(r.json, path).toEqual(refused)
    }
    const reviewer = await app.as(EMAIL.reviewer)
    expect((await reviewer.patch('/api/risks/R1%00', { status: 'Closed' })).json).toEqual(refused)
    expect((await app.client().get('/api/auth/me%00')).status).toBe(400)
    // The same addresses without it are answered as before.
    expect((await hrbp.get('/api/teams/C')).status).toBe(200)
    expect((await app.client().get('/api/auth/me')).status).toBe(401)
  })
})

describe('sign-out on a serverless instance', () => {
  it('writes its sign-out audit row before the 204, even when the write is slow', async () => {
    const manager = await app.as(EMAIL.manager)
    const userId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.manager } })).id
    const count = () => app.db.auditLog.count({ where: { userId, action: 'sign-out' } })
    const before = await count()
    // A write that takes 400 ms: a reply sent before it finishes would come back with no row yet.
    hooks.signOutWrite = () => sleep(400)
    try {
      const started = Date.now()
      const r = await manager.post('/api/auth/logout')
      expect(r.status).toBe(204)
      // The reply waited for the write.
      expect(Date.now() - started).toBeGreaterThanOrEqual(350)
      expect(await count()).toBe(before + 1)
    } finally {
      hooks.signOutWrite = null
    }
    expect((await manager.get('/api/auth/me')).status).toBe(401)
  })

  it('still signs out when the audit write fails, and writes no row for a visitor who was not signed in', async () => {
    const leader = await app.as(EMAIL.leader)
    const userId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.leader } })).id
    const before = await app.db.auditLog.count({ where: { userId, action: 'sign-out' } })
    hooks.signOutWrite = async () => {
      throw new Error('Connection terminated unexpectedly')
    }
    try {
      expect((await leader.post('/api/auth/logout')).status).toBe(204)
    } finally {
      hooks.signOutWrite = null
    }
    expect((await leader.get('/api/auth/me')).status).toBe(401)
    expect(await app.db.auditLog.count({ where: { userId, action: 'sign-out' } })).toBe(before)
    const rows = await app.db.auditLog.count({ where: { action: 'sign-out' } })
    expect((await app.client().post('/api/auth/logout')).status).toBe(204)
    expect(await app.db.auditLog.count({ where: { action: 'sign-out' } })).toBe(rows)
  })
})

// ------------------------------------------------------------------ trust proxy (server/app.ts)

const PRODUCTION: Partial<Config> = { appEnv: 'production', sessionSecret: 'a-production-session-secret-of-at-least-32-characters' }

/** Starts an app with these environment variables set (undefined: unset) while createApp reads them, then restores them. */
async function startWithEnv(vars: Record<string, string | undefined>, cfg: Partial<Config>) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  const set = (values: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
  set(vars)
  try {
    return await startApp({ cfg })
  } finally {
    set(saved)
  }
}

/** A failed sign-in as it reaches the app: through Vercel's proxy, which names the visitor's address. */
const failedSignIn = (c: Client, address: string) => c.req('POST', '/api/auth/login', { email: 'nobody.here@example.com', password: 'not-the-password' }, { 'x-forwarded-proto': 'https', 'x-forwarded-for': address })

describe('on Vercel (VERCEL set), behind the platform’s proxy', () => {
  let vercel: Awaited<ReturnType<typeof startApp>>
  let vercelBefore: string | undefined
  beforeAll(async () => {
    vercelBefore = process.env.VERCEL
    vercel = await startWithEnv({ VERCEL: '1', COOKIE_SECURE: undefined }, PRODUCTION)
    // VERCEL is read when the app is made, and restored straight after.
    expect(process.env.VERCEL).toBe(vercelBefore)
  })
  afterAll(async () => vercel?.close())

  it('sets a Secure session cookie on a production sign-in that came over HTTPS, and the next request is signed in', async () => {
    const c = vercel.client()
    const https = { 'x-forwarded-proto': 'https' }
    const r = await c.req('POST', '/api/auth/login', { email: EMAIL.hrbp, password: password(EMAIL.hrbp) }, https)
    expect(r.status).toBe(200)
    const cookie = sessionCookie(r)
    expect(cookie).toBeDefined()
    expect(cookie).toMatch(/;\s*Secure/i)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Strict/i)
    const me = await c.req('GET', '/api/auth/me', undefined, https)
    expect(me.status).toBe(200)
    expect(me.json.user.email).toBe(EMAIL.hrbp)
  })

  it('sets no cookie on a sign-in that reached it over plain HTTP, so the visitor stays signed out', async () => {
    const c = vercel.client()
    const r = await c.post('/api/auth/login', { email: EMAIL.manager, password: password(EMAIL.manager) })
    expect(r.status).toBe(200)
    expect(sessionCookie(r)).toBeUndefined()
    expect((await c.get('/api/auth/me')).status).toBe(401)
  })

  it('counts failed sign-ins per visitor address, as X-Forwarded-For names it', async () => {
    const c = vercel.client()
    // Twelve addresses, one email: more than the 10 failures one address may have, yet each address has failed once.
    for (let i = 1; i <= 12; i++) expect((await failedSignIn(c, `198.51.100.${i}`)).status).toBe(401)
    // One address still gets 10, then waits.
    for (let i = 0; i < 10; i++) expect((await failedSignIn(c, '203.0.113.7')).status).toBe(401)
    expect((await failedSignIn(c, '203.0.113.7')).status).toBe(429)
  })
})

describe('elsewhere (VERCEL not set), with nothing in front of the app', () => {
  let plain: Awaited<ReturnType<typeof startApp>>
  beforeAll(async () => {
    plain = await startWithEnv({ VERCEL: undefined, COOKIE_SECURE: undefined }, PRODUCTION)
  })
  afterAll(async () => plain?.close())

  it('trusts no X-Forwarded-Proto: a production sign-in over plain HTTP gets no cookie, whatever the header says', async () => {
    const c = plain.client()
    const r = await c.req('POST', '/api/auth/login', { email: EMAIL.hrbp, password: password(EMAIL.hrbp) }, { 'x-forwarded-proto': 'https' })
    expect(r.status).toBe(200)
    expect(sessionCookie(r)).toBeUndefined()
    expect((await c.req('GET', '/api/auth/me', undefined, { 'x-forwarded-proto': 'https' })).status).toBe(401)
  })

  it('trusts no X-Forwarded-For: every failed sign-in counts against the one socket address', async () => {
    const c = plain.client()
    for (let i = 1; i <= 10; i++) expect((await failedSignIn(c, `198.51.100.${i}`)).status).toBe(401)
    expect((await failedSignIn(c, '198.51.100.99')).status).toBe(429)
  })
})
