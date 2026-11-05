// The public landing page (landing.html, server/landing.ts) and the one place its price is set (shared/pricing.ts): every
// value the page names is filled in and escaped, the header offers Sign in or Open app to the role's own first screen,
// the page runs no script, and no file but the price config writes the price.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROLE_HOME } from '../../shared/access'
import { formatUsd, monthlyTotalUsd, PRICE, PRICE_LABEL, PRICE_PER_MANAGER_SEAT_USD, PRICE_UNIT } from '../../shared/pricing'
import { accountLink, fillLanding } from '../../server/landing'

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
