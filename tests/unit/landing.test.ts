// The public landing page (landing.html, server/landing.ts) and the one place its price is set (shared/pricing.ts): every
// value the page names is filled in and escaped, the header offers Sign in or Open app to the role's own first screen,
// the page runs no script, and no file but the price config writes the price.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Request } from 'express'
import { describe, expect, it } from 'vitest'
import { ROLE_HOME } from '../../shared/access'
import { formatUsd, managerSeats, monthlyTotalUsd, PRICE, PRICE_LABEL, PRICE_PER_MANAGER_SEAT_USD, PRICE_UNIT } from '../../shared/pricing'
import { accountLink, fillLanding, siteOrigin } from '../../server/landing'
import { LoopMark } from '../../src/components/layout/Logo'
import { linkButtonClass } from '../../src/components/ui/primitives'

const PAGE = readFileSync('landing.html', 'utf8')
const VALUES = { origin: 'https://impactloop.example', accountHref: '/login', accountLabel: 'Sign in', price: PRICE, priceUnit: PRICE_UNIT, gallupNotice: 'Q12 notice', year: '2026' }
const user = (role: keyof typeof ROLE_HOME) => ({ role }) as Express.User

describe('the price config', () => {
  it('writes the price as the app writes money', () => {
    expect(PRICE_PER_MANAGER_SEAT_USD).toBe(25)
    expect(PRICE).toBe('US$25')
    expect(PRICE_LABEL).toBe('US$25 per manager seat per month')
    expect(formatUsd(1250)).toBe('US$1,250')
  })

  it('totals a month for a number of manager seats', () => {
    expect(monthlyTotalUsd(1)).toBe(25)
    expect(monthlyTotalUsd(4)).toBe(100)
    expect(monthlyTotalUsd(0)).toBe(0)
  })

  it('counts as manager seats the active accounts that can act as a people manager (D160)', () => {
    const account = (role: string, active = true, allRoles = false) => ({ role, active, allRoles })
    // The demo: one account that holds every role.
    expect(managerSeats([account('hrbp', true, true)])).toBe(1)
    // The test seed: three managers and the demo account; HR business partners, leaders, reviewers and administrators are not seats.
    expect(managerSeats([account('hrbp', true, true), account('hrbp'), account('manager'), account('manager'), account('manager'), account('leader'), account('reviewer'), account('admin')])).toBe(4)
    // A deactivated account holds no seat.
    expect(managerSeats([account('manager', false), account('manager')])).toBe(1)
    expect(managerSeats([])).toBe(0)
  })

  it('is the only file that writes the price', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.(ts|tsx|html|css)$/.test(f) ? [join(dir, f)] : []))
    const price = /\$\s?25\b|\b25\s*(?:USD|dollars)|per manager seat/i
    const writers = [...files('src'), ...files('server'), ...files('shared'), 'landing.html', 'index.html'].filter((f) => price.test(readFileSync(f, 'utf8')))
    expect(writers.map((f) => f.replaceAll('\\', '/'))).toEqual(['shared/pricing.ts'])
  })
})

describe('the landing page template', () => {
  it('names only values the server fills in, and leaves none unfilled', () => {
    const names = [...new Set([...PAGE.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].sort()
    expect(names).toEqual(Object.keys(VALUES).sort())
    expect(fillLanding(PAGE, VALUES)).not.toMatch(/\{\{|\}\}/)
  })

  it('leaves out the notes for whoever maintains it', () => {
    expect(PAGE).toContain('<!--')
    expect(fillLanding(PAGE, VALUES)).not.toContain('<!--')
  })

  it('stops instead of showing a name it cannot fill', () => {
    expect(() => fillLanding('<p>{{nothing}}</p>', VALUES)).toThrow(/nothing/)
  })

  it('escapes every value, so a forged Host header cannot add markup', () => {
    expect(fillLanding('<link href="{{origin}}/">', { ...VALUES, origin: 'http://x"><script>alert(1)</script>' })).toBe('<link href="http://x&#34;&#62;&#60;script&#62;alert(1)&#60;/script&#62;/">')
  })

  it('shows the price from the config', () => {
    const html = fillLanding(PAGE, VALUES)
    expect(html).toContain(`>${PRICE}</span>`)
    expect(html).toContain(`>${PRICE_UNIT}</span>`)
  })

  it('runs no script, so it calls no API', () => {
    expect(PAGE).not.toMatch(/<script\b/i)
    expect(PAGE).not.toMatch(/\son[a-z]+=/i)
  })

  it('has one title, a main landmark, the Pricing anchor’s target, and a size and text for every image', () => {
    expect(PAGE.match(/<h1\b/g)).toHaveLength(1)
    expect(PAGE).toContain('<main id="main"')
    expect(PAGE).toContain('href="#pricing"')
    expect(PAGE).toContain('id="pricing"')
    const images = [...PAGE.matchAll(/<img\b[^>]*>/g)].map((m) => m[0])
    expect(images.length).toBeGreaterThan(0)
    for (const img of images) expect(img, img).toMatch(/\salt="[^"]{20,}"/)
    for (const img of images) expect(img, img).toMatch(/\swidth="\d+"/)
    for (const img of images) expect(img, img).toMatch(/\sheight="\d+"/)
    // The first picture is the hero, loaded at once; the rest wait until they are near the screen.
    expect(images[0]).toContain('fetchpriority="high"')
    for (const img of images.slice(1)) expect(img).toContain('loading="lazy"')
  })
})

describe('the site’s own address for the link-preview tags', () => {
  const req = (host: string, protocol = 'http') => ({ protocol, get: (h: string) => (h.toLowerCase() === 'host' ? host : undefined) }) as unknown as Request

  it('is the production domain on Vercel, whatever Host the request names', () => {
    expect(siteOrigin(req('impactloop-git-preview.vercel.app', 'https'), { VERCEL_PROJECT_PRODUCTION_URL: 'impactloop-app.vercel.app' })).toBe('https://impactloop-app.vercel.app')
    expect(siteOrigin(req('evil.example'), { VERCEL_PROJECT_PRODUCTION_URL: 'impactloop-app.vercel.app' })).toBe('https://impactloop-app.vercel.app')
  })

  it('is the address asked for elsewhere, such as npm start or a test server', () => {
    expect(siteOrigin(req('localhost:3000'), {})).toBe('http://localhost:3000')
    expect(siteOrigin(req('localhost:3100'), { VERCEL_PROJECT_PRODUCTION_URL: '  ' })).toBe('http://localhost:3100')
  })
})

describe('the copies of the app’s own parts, kept in step', () => {
  const classesOf = (tag: string) => new Set((/class="([^"]*)"/.exec(tag)?.[1] ?? '').split(/\s+/).filter(Boolean))
  /** The opening tags of the links whose whole text is Sign in. */
  const signInLinks = () => [...PAGE.matchAll(/<a\b[^>]*>(?=Sign in<\/a>)/g)].map((m) => m[0])

  it('draws the hero and pricing buttons with the app’s primary button (linkButtonClass)', () => {
    const buttons = signInLinks().filter((tag) => tag.includes('bg-brand'))
    expect(buttons).toHaveLength(2)
    for (const tag of buttons) for (const c of linkButtonClass('primary', 'lg').split(' ')) expect(classesOf(tag).has(c), `${c} in ${tag}`).toBe(true)
  })

  it('draws the wordmark’s mark with the app’s LoopMark', () => {
    const app = renderToStaticMarkup(createElement(LoopMark))
    const shapes = (svg: string) => [...svg.matchAll(/<(path|circle)\b[^>]*?(?:\sd="([^"]*)"|\sr="([^"]*)")/g)].map((m) => m[2] ?? `circle r=${m[3]}`)
    const mark = shapes(app)
    expect(mark).toHaveLength(3)
    const header = PAGE.slice(PAGE.indexOf('<header'), PAGE.indexOf('</header>'))
    const footer = PAGE.slice(PAGE.indexOf('<footer'), PAGE.indexOf('</footer>'))
    for (const part of [header, footer]) for (const d of mark) expect(part.includes(d.startsWith('circle') ? 'r="2.4"' : `d="${d}"`), d).toBe(true)
  })
})

describe('the header’s account link', () => {
  it('offers Sign in to a visitor who is not signed in', () => {
    expect(accountLink(undefined)).toEqual({ href: '/login', label: 'Sign in' })
  })

  it('offers Open app, to the signed-in role’s own first screen', () => {
    expect(accountLink(user('hrbp'))).toEqual({ href: '/app', label: 'Open app' })
    expect(accountLink(user('manager'))).toEqual({ href: '/app', label: 'Open app' })
    expect(accountLink(user('leader'))).toEqual({ href: '/app', label: 'Open app' })
    expect(accountLink(user('reviewer'))).toEqual({ href: '/review', label: 'Open app' })
    expect(accountLink(user('admin'))).toEqual({ href: '/admin', label: 'Open app' })
  })
})
