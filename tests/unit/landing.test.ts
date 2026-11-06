// The public landing page (landing.html, server/landing.ts) and the one place its price is set (shared/pricing.ts): every
// value the page names is filled in and escaped, the rules and words it states are the code's own, the header offers
// Sign in or Open app to the role's own first screen, the page runs no script, its pictures are the sizes it declares,
// and no file but the price config writes the price.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Request } from 'express'
import { describe, expect, it } from 'vitest'
import { ROLE_HOME } from '../../shared/access'
import {
  BASELINE_QUARTERS,
  CHECK_IN_RESPONSES,
  COMPARISON_MIN,
  ITEM_THRESHOLD,
  LOG_LIMIT_DAYS,
  MENU_TYPES,
  MIN_AFTER_QUARTERS,
  MIN_AFTER_QUARTERS_Q12,
  MIN_BASELINE_QUARTERS,
  MIN_COUNTING_RESPONSE_RATE,
  PRIVACY_MIN,
  SIMILAR_BAND,
  TIER_NAMES,
} from '../../shared/domain'
import { formatUsd, managerSeats, monthlyTotalUsd, PRICE, PRICE_EXAMPLE, PRICE_EXAMPLE_SEATS, PRICE_LABEL, PRICE_PER_MANAGER_SEAT_USD, PRICE_UNIT } from '../../shared/pricing'
import { accountLink, fillLanding, RULE_VALUES, siteOrigin } from '../../server/landing'
import { LOGO_SRC, Wordmark } from '../../src/components/layout/Logo'
import { linkButtonClass, TEXT_LINK } from '../../src/components/ui/primitives'

const PAGE = readFileSync('landing.html', 'utf8')
const VALUES = {
  origin: 'https://impactloop.example',
  accountHref: '/login',
  accountLabel: 'Sign in',
  price: PRICE,
  priceUnit: PRICE_UNIT,
  exampleSeats: String(PRICE_EXAMPLE_SEATS),
  exampleTotal: PRICE_EXAMPLE,
  ...RULE_VALUES,
  gallupNotice: 'Q12 notice',
  year: '2026',
}
/** The page as a visitor reads it: filled in, without its notes and markup, with its spaces collapsed. */
const TEXT = fillLanding(PAGE, VALUES)
  .replace(/<(head|svg)\b[\s\S]*?<\/\1>/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#8288;/g, ' ')
  .replace(/\s+/g, ' ')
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

  it('works the landing page’s example out from the price', () => {
    expect(PRICE_EXAMPLE_SEATS).toBe(10)
    expect(PRICE_EXAMPLE).toBe(formatUsd(monthlyTotalUsd(PRICE_EXAMPLE_SEATS)))
    expect(PRICE_EXAMPLE).toBe('US$250')
    expect(TEXT).toContain('10 people managers: US$250 a month.')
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
    // The content pictures; the logo images in the header and footer are decorative (alt="", the name beside them).
    const images = [...PAGE.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((img) => !img.includes('src="/brand/'))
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
  const signInLinks = () => [...fillLanding(PAGE, VALUES).matchAll(/<a\b[^>]*>(?=Sign in<\/a>)/g)].map((m) => m[0])

  it('draws the hero and pricing buttons with the app’s primary button at its compact size, as Gallup’s are (linkButtonClass)', () => {
    // The solid ones: the header's outline Sign in takes the brand tint under the pointer (hover:bg-brand-tint), not the fill.
    const buttons = signInLinks().filter((tag) => classesOf(tag).has('bg-brand'))
    expect(buttons).toHaveLength(2)
    for (const tag of buttons) for (const c of linkButtonClass('primary', 'md').split(' ')) expect(classesOf(tag).has(c), `${c} in ${tag}`).toBe(true)
  })

  it('draws its text links as the app’s TextLink does, hover and press included (TEXT_LINK)', () => {
    const links = [...PAGE.matchAll(/<!-- The app's text link[^>]*-->\s*(<a\b[^>]*>)/g)].map((m) => m[1])
    expect(links).toHaveLength(2)
    for (const tag of links) for (const c of TEXT_LINK.split(' ')) expect(classesOf(tag).has(c), `${c} in ${tag}`).toBe(true)
  })

  it('has one kicker, the app’s brand kicker, above the title', () => {
    const kickers = [...PAGE.matchAll(/<[a-z]+\b[^>]*class="[^"]*\beyebrow\b[^"]*"[^>]*>([^<]*)</g)]
    expect(kickers.map((m) => m[1])).toEqual(['Engagement action tracking'])
    expect(kickers[0][0]).toContain('!text-brand-strong')
    expect(PAGE.indexOf('eyebrow')).toBeLessThan(PAGE.indexOf('<h1'))
  })

  it('draws the header’s and footer’s logo as the app’s Wordmark does: the brand file, its size, and the hidden name', () => {
    const attributes = (tag: string) => Object.fromEntries([...tag.matchAll(/\s([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]))
    // The header shares its phone row with Pricing and Sign in, as the app's header does with its actions (compact); the
    // footer has the room for the full 200 px.
    const header = PAGE.slice(PAGE.indexOf('<header'), PAGE.indexOf('</header>'))
    const footer = PAGE.slice(PAGE.indexOf('<footer'), PAGE.indexOf('</footer>'))
    for (const [part, compact] of [
      [header, true],
      [footer, false],
    ] as const) {
      const app = renderToStaticMarkup(createElement(Wordmark, { compact }))
      const logo = attributes(/<img\b[^>]*>/.exec(app)![0])
      expect(logo.src).toBe(LOGO_SRC)
      expect(existsSync(join('public', logo.src))).toBe(true)
      expect(app).toContain('<span translate="no" class="sr-only">ImpactLoop</span>')
      expect(attributes(/<img\b[^>]*>/.exec(part)![0]), compact ? 'header' : 'footer').toEqual(logo)
      expect(part).toContain('<span translate="no" class="sr-only">ImpactLoop</span>')
    }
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

describe('the rules and words the page states, kept to the code', () => {
  it('states the evidence minimum, the privacy minimum and the comparison group with the rules engine’s constants', () => {
    // Each sentence built from the constants the engine uses, so swapping two values on the page fails here.
    for (const sentence of [
      `${MIN_BASELINE_QUARTERS} of ${BASELINE_QUARTERS} quarters before the start have results for both headline measures`,
      `${MIN_AFTER_QUARTERS} or more quarters after the start have them too (${MIN_AFTER_QUARTERS_Q12} for item Q12, a past-year question)`,
      `${PRIVACY_MIN} or more responses (the privacy minimum), and half the team, make a survey quarter count`,
      `${LOG_LIMIT_DAYS} days at most between the start and logging it`,
      `logged more than ${LOG_LIMIT_DAYS} days after its start, or with results in fewer than ${MIN_BASELINE_QUARTERS} of the ${BASELINE_QUARTERS} quarters before it, never gets a verdict`,
      `at least ${COMPARISON_MIN} similar teams in the same function, starting within ${SIMILAR_BAND.toFixed(2)} points on the focus item`,
      `A team’s survey result needs at least ${PRIVACY_MIN} responses`,
    ])
      expect(TEXT).toContain(sentence)
    // Phrases the PRD writes word for word (Section 7).
    const prd = readFileSync(join('docs', 'PRD.md'), 'utf8')
    for (const phrase of [`within ${SIMILAR_BAND.toFixed(2)} points`, `${ITEM_THRESHOLD.toFixed(2)} points on a survey item, 5 percentage points of annual turnover`]) {
      expect(prd, phrase).toContain(phrase)
      expect(TEXT, phrase).toContain(phrase)
    }
  })

  it('formats those numbers as the PRD writes them (Sections 7 and 9)', () => {
    expect(RULE_VALUES).toEqual({
      baselineQuarters: '4',
      minBaselineQuarters: '3',
      minAfterQuarters: '2',
      minAfterQuartersQ12: '4',
      logLimitDays: '30',
      privacyMin: '4',
      comparisonMin: '5',
      similarBand: '0.30',
      itemThreshold: '0.20',
      turnoverThreshold: '5',
      absenteeismThreshold: '1.0',
      productivityThreshold: '3',
      csatThreshold: '3',
    })
    expect(TEXT).toContain('3 of 4 quarters before the start have results for both headline measures')
    expect(TEXT).toContain(
      'a change whose likely range excludes zero and that reaches 0.20 points on a survey item, 5 percentage points of annual turnover, 1.0 percentage point of absenteeism, 3 productivity index points or 3 customer satisfaction points',
    )
  })

  it('names the menu, the check-in choices and the tiers as the app does', () => {
    expect(MENU_TYPES).toHaveLength(5)
    expect(TEXT).toContain('a menu of five common interventions')
    expect(TEXT).toContain(`${CHECK_IN_RESPONSES.slice(0, -1).join(', ')} or ${CHECK_IN_RESPONSES.at(-1)}`)
    for (const [n, name] of Object.entries(TIER_NAMES)) expect(TEXT).toContain(`Tier ${n} · ${name}`)
    // A survey quarter counts only when at least half the team responded.
    expect(MIN_COUNTING_RESPONSE_RATE).toBe(0.5)
    expect(TEXT).toContain('and half the team, make a survey quarter count')
  })

  it('quotes only what the PRD says, word for word', () => {
    const prd = readFileSync(join('docs', 'PRD.md'), 'utf8')
    const quotes = [...TEXT.matchAll(/“([^”]+)”/g)].map((m) => m[1])
    expect(quotes.length).toBeGreaterThanOrEqual(4)
    for (const quote of quotes) expect(prd, quote).toContain(quote)
  })

  it('states the AI’s limits, the review rate and the false-start test as the code has them', () => {
    expect(readFileSync(join('server', 'agent', 'check.ts'), 'utf8')).toContain('wordCount(text) > 80')
    expect(TEXT).toContain('In Ask, explains each verdict in at most 80 words')
    expect(readFileSync(join('server', 'agent', 'agent.ts'), 'utf8')).toContain('Math.random() < 0.1')
    expect(TEXT).toContain('a random 1 in 10 of the others')
    expect(readFileSync(join('server', 'analysis', 'falseStart.ts'), 'utf8')).toContain("members < 10 ? 'Under 10 members'")
    expect(TEXT).toContain('separately for teams under 10 members and larger teams')
  })

  it('names Gallup only to say ImpactLoop is not a Gallup product (the notice is filled in apart)', () => {
    const mentions = [...TEXT.matchAll(/[^.]*\bGallup\b[^.]*\./g)].map((m) => m[0].trim())
    expect(mentions).toEqual(['ImpactLoop is not a Gallup product and is not endorsed by Gallup.'])
  })

  it('says what this release is: synthetic data, no sign-up, nothing billed', () => {
    expect(TEXT).toContain('All data in this release is synthetic, and there is no sign-up.')
    expect(TEXT).toContain('Shown for reference: nothing is billed.')
    expect(TEXT).toContain('It does not import an organization’s own data or connect to survey or HR systems.')
    expect(TEXT).not.toMatch(/invitation-only/i)
  })
})

describe('the pictures', () => {
  /** A WebP file's size in pixels, read from its header (lossy VP8, lossless VP8L or extended VP8X). */
  function webpSize(file: string): [number, number] {
    const b = readFileSync(file)
    expect(b.toString('ascii', 0, 4) + b.toString('ascii', 8, 12), file).toBe('RIFFWEBP')
    const chunk = b.toString('ascii', 12, 16)
    if (chunk === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
    if (chunk === 'VP8L') {
      const bits = b.readUInt32LE(21)
      return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
    }
    if (chunk === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
    throw new Error(`${file} is a WebP of an unknown kind (${chunk})`)
  }

  it('declares each picture’s real size, so nothing moves as it loads, and each file’s density matches its descriptor', () => {
    // The screenshots; the logo files are vector (their sizes are their viewBox's, checked against the Wordmark above).
    const tags = [...PAGE.matchAll(/<(img|source)\b[^>]*>/g)].map((m) => m[0]).filter((tag) => !tag.includes('src="/brand/'))
    expect(tags.length).toBeGreaterThan(5)
    for (const tag of tags) {
      const width = Number(/\swidth="(\d+)"/.exec(tag)?.[1])
      const height = Number(/\sheight="(\d+)"/.exec(tag)?.[1])
      const files = [...tag.matchAll(/\/src\/landing\/img\/([\w-]+\.webp) (\d)x/g)]
      expect(files.length, tag).toBeGreaterThan(0)
      for (const [, file, density] of files) expect(webpSize(join('src', 'landing', 'img', file)), file).toEqual([width * Number(density), height * Number(density)])
    }
  })

  it('uses every picture in src/landing/img, and no other', () => {
    const used = new Set([...PAGE.matchAll(/\/src\/landing\/img\/([\w-]+\.webp)/g)].map((m) => m[1]))
    expect([...used].sort()).toEqual(readdirSync(join('src', 'landing', 'img')).sort())
  })
})
