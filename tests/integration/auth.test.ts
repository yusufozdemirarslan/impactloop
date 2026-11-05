// Login, logout, wrong password, missing and expired sessions, cookie flags, the data-use notice (FR-17), rate limiting.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EMAIL, password, startApp } from '../helpers/app'

let app: Awaited<ReturnType<typeof startApp>>
beforeAll(async () => {
  app = await startApp()
})
afterAll(async () => app?.close())

describe('authentication', () => {
  it('signs in with a seeded account and sets a secure session cookie', async () => {
    const c = app.client()
    const r = await c.post('/api/auth/login', { email: EMAIL.hrbp, password: password(EMAIL.hrbp) })
    expect(r.status).toBe(200)
    expect(r.json.user).toMatchObject({ email: EMAIL.hrbp, role: 'hrbp', canAsk: true })
    const cookie = r.headers.getSetCookie().find((x) => x.startsWith('impactloop.sid='))!
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Strict/i)
    expect(cookie).toMatch(/Expires=/i)
    expect(JSON.stringify(r.json)).not.toMatch(/passwordHash|\$2[aby]\$/)
  })

  it('rejects a wrong password and an unknown email with the same plain message', async () => {
    const c = app.client()
    const wrong = await c.post('/api/auth/login', { email: EMAIL.manager, password: 'not-the-password' })
    const unknown = await c.post('/api/auth/login', { email: 'nobody@example.com', password: 'whatever-123' })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.json.error).toBe('The email or password is incorrect.')
    expect(unknown.json.error).toBe(wrong.json.error)
    const empty = await c.post('/api/auth/login', { email: '', password: '' })
    expect(empty.status).toBe(400)
  })

  it('returns 401 without a session and 401 after logout', async () => {
    const c = app.client()
    expect((await c.get('/api/auth/me')).status).toBe(401)
    expect((await c.get('/api/dashboard')).status).toBe(401)
    await c.login(EMAIL.manager)
    expect((await c.get('/api/dashboard')).status).toBe(200)
    expect((await c.post('/api/auth/logout')).status).toBe(204)
    expect((await c.get('/api/dashboard')).status).toBe(401)
  })

  it('treats an expired session as signed out', async () => {
    const c = await app.as(EMAIL.reviewer)
    expect((await c.get('/api/review')).status).toBe(200)
    await app.db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await c.get('/api/review')).status).toBe(401)
  })

  it('requires the data-use notice before any data (FR-17)', async () => {
    const c = app.client()
    await c.login(EMAIL.leader, password(EMAIL.leader), false)
    const before = await c.get('/api/dashboard')
    expect(before.status).toBe(428)
    expect(before.json.code).toBe('NOTICE_REQUIRED')
    const page = await c.get('/app')
    expect(page.status).toBe(302)
    expect(page.headers.get('location')).toMatch(/^\/welcome/)
    expect((await c.post('/api/auth/accept-notice')).json.user.noticeAccepted).toBe(true)
    expect((await c.get('/api/dashboard')).status).toBe(200)
  })

  it('has no sign-up route (accounts are invitation-only)', async () => {
    const c = app.client()
    expect((await c.post('/api/auth/register', { email: 'x@example.com', password: 'Abcdefgh-123' })).status).toBe(404)
    expect((await c.post('/api/auth/signup', { email: 'x@example.com', password: 'Abcdefgh-123' })).status).toBe(404)
  })

  it('blocks cross-site writes and non-JSON bodies', async () => {
    const c = await app.as(EMAIL.manager)
    const cross = await c.req('POST', '/api/check-ins/1', { response: 'Done as planned' }, { origin: 'https://evil.example' })
    expect(cross.status).toBe(403)
    const form = await fetch(`${app.url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'email=a&password=b' })
    expect(form.status).toBe(415)
  })

  it('limits repeated failed sign-ins', async () => {
    const c = app.client()
    let last = 0
    for (let i = 0; i < 22; i++) last = (await c.post('/api/auth/login', { email: EMAIL.admin, password: `wrong-${i}` })).status
    expect(last).toBe(429)
  })
})
