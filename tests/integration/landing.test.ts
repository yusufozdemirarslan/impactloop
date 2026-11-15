// The public landing page at / (server/landing.ts): open to everyone, sent private, no-cache and without starting a session, with
// the header's Sign in for a visitor and Open app, to the role's own first screen, for anyone signed in. Home moved to
// /app and keeps the page guard it had at /.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MOVED_BRAND_FILES } from '../../server/app'
import { PRICE, PRICE_UNIT } from '../../shared/pricing'
import { addAccount, type Client, EMAIL, startApp } from '../helpers/app'

let app: Awaited<ReturnType<typeof startApp>>
beforeAll(async () => {
  app = await startApp()
})
afterAll(async () => app?.close())

/** The header's account link: the last link in the "Site" navigation. */
async function accountLink(c: Client) {
  const r = await c.get('/')
  expect(r.status).toBe(200)
  const nav = /<nav aria-label="Site"[\s\S]*?<\/nav>/.exec(r.text)?.[0] ?? ''
  const links = [...nav.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)]
  const [, href, label] = links.at(-1) ?? []
  return { href, label }
}

describe('the landing page', () => {
  it('is public, sent private no-cache, and starts no session for a visitor', async () => {
    const r = await app.client().get('/')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toMatch(/^text\/html/)
    expect(r.headers.get('cache-control')).toBe('private, no-cache')
    expect(r.headers.getSetCookie()).toEqual([])
    expect(r.text).toContain('<h1 id="hero-title"')
    expect(r.text).not.toMatch(/\{\{\w+\}\}/)
  })

  it('shows the price from the one config', async () => {
    const r = await app.client().get('/')
    expect(r.text).toContain(`>${PRICE}</span>`)
    expect(r.text).toContain(`>${PRICE_UNIT}</span>`)
  })

  it('offers Sign in, to the existing sign-in page, when no one is signed in', async () => {
    expect(await accountLink(app.client())).toEqual({ href: '/login', label: 'Sign in' })
    // A query string, such as a campaign tag, still opens the page.
    expect((await app.client().get('/?ref=newsletter')).status).toBe(200)
  })

  it('offers Open app, to the role’s own first screen, to anyone signed in', async () => {
    expect(await accountLink(await app.as(EMAIL.hrbp))).toEqual({ href: '/app', label: 'Open app' })
    expect(await accountLink(await app.as(EMAIL.manager))).toEqual({ href: '/app', label: 'Open app' })
    expect(await accountLink(await app.as(EMAIL.leader))).toEqual({ href: '/app', label: 'Open app' })
    expect(await accountLink(await app.as(EMAIL.reviewer))).toEqual({ href: '/review', label: 'Open app' })
    expect(await accountLink(await app.as(EMAIL.admin))).toEqual({ href: '/admin', label: 'Open app' })
  })

  it('shows itself, not the data-use notice, to a signed-in account that has not accepted the notice yet', async () => {
    // A new account, so its first sign-in still has the notice to accept.
    const added = await addAccount(app.db, { name: 'Robin Firstday', email: 'robin.firstday@example.com', role: 'leader' })
    const c = app.client()
    await c.login(added.email, added.password, false)
    expect(await accountLink(c)).toEqual({ href: '/app', label: 'Open app' })
    // Open app then reaches the notice first, as every page does (FR-17).
    const home = await c.get('/app')
    expect(home.status).toBe(302)
    expect(home.headers.get('location')).toBe('/welcome?next=%2Fapp')
  })

  it('offers Sign in again after Sign out', async () => {
    const c = await app.as(EMAIL.manager)
    expect((await accountLink(c)).label).toBe('Open app')
    expect((await c.post('/api/auth/logout')).status).toBe(204)
    expect(await accountLink(c)).toEqual({ href: '/login', label: 'Sign in' })
  })

  it('answers only at /: the template’s own address leads there', async () => {
    const r = await app.client().get('/landing.html')
    expect(r.status).toBe(301)
    expect(r.headers.get('location')).toBe('/')
  })

  it('sends the icons and link-preview picture from before the brand package to the brand files that replaced them', async () => {
    expect(Object.keys(MOVED_BRAND_FILES).sort()).toEqual(['/favicon-32.png', '/favicon.svg', '/og-image.png'])
    for (const [from, to] of Object.entries(MOVED_BRAND_FILES)) {
      const r = await app.client().get(from)
      expect(r.status, from).toBe(301)
      expect(r.headers.get('location'), from).toBe(to)
      expect(existsSync(join('public', to)), to).toBe(true)
      expect(existsSync(join('public', from)), `${from} is gone from public/`).toBe(false)
    }
  })
})

describe('Home at /app', () => {
  it('asks a visitor to sign in first, and comes back to Home afterwards', async () => {
    const r = await app.client().get('/app')
    expect(r.status).toBe(302)
    expect(r.headers.get('location')).toBe('/login?next=%2Fapp')
  })

  it('opens for the roles with a Home screen and is not available to the others, as Home at / was', async () => {
    expect((await (await app.as(EMAIL.hrbp)).get('/app')).status).toBe(200)
    expect((await (await app.as(EMAIL.manager)).get('/app')).status).toBe(200)
    expect((await (await app.as(EMAIL.leader)).get('/app')).status).toBe(200)
    expect((await (await app.as(EMAIL.reviewer)).get('/app')).status).toBe(403)
    expect((await (await app.as(EMAIL.admin)).get('/app')).status).toBe(403)
  })

  it('sends a signed-in visitor of the sign-in page to the role’s own home, which for Home is /app', async () => {
    const c = await app.as(EMAIL.manager)
    const r = await c.get('/login')
    expect(r.status).toBe(302)
    expect(r.headers.get('location')).toBe('/app')
    expect((await c.get('/api/auth/me')).json.user.home).toBe('/app')
  })
})
