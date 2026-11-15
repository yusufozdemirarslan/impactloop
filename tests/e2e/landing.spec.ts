// The public landing page at / (landing.html, server/landing.ts) and the way in through the existing sign-in page: its
// sections (Gallup's product-page structure, D162), header, links and assets, the rules it states from the rules
// engine's constants, the price from the one config (shared/pricing.ts) here and in the app, signing in from it
// with each seeded role, Open app, signing out, accessibility (axe, WCAG 2.2 AA), focus and motion, and screenshots at
// four widths for review (design-review/website/, gitignored). The landing page runs no script and calls no API; no test
// here asks the model, and a tripwire fails any test whose page sends an AI request.
// Tests tagged @smoke use only the demo account, so they also run against any production server:
//   E2E_BASE=http://localhost:3000 npx playwright test landing.spec.ts --project=chromium --grep @smoke
import { mkdirSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { ROLE_HOME } from '../../shared/access'
import { BASELINE_QUARTERS, COMPARISON_MIN, ITEM_THRESHOLD, MIN_BASELINE_QUARTERS, PRIVACY_MIN, type Role } from '../../shared/domain'
import { formatUsd, monthlyTotalUsd, PRICE, PRICE_EXAMPLE, PRICE_EXAMPLE_SEATS, PRICE_LABEL, PRICE_UNIT } from '../../shared/pricing'
import { ACCOUNT, allowed, BELL, expect, noticeLinks, signIn, signOut, test } from './fixtures'

/** WCAG 2.0, 2.1 and 2.2 at levels A and AA, as the brief and the parity suite check. */
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const WIDTHS = [1440, 1024, 768, 390]
/** One seeded account per role: the demo account signs in as HR business partner (D35). */
const ROLE_ACCOUNTS: [Role, string, string][] = [
  ['hrbp', 'jordan', 'Interventions across your units'],
  ['manager', 'sam', 'Your teams’ interventions'],
  ['leader', 'avery', 'Engagement interventions by unit'],
  ['reviewer', 'morgan', 'Keep answers accurate and safe'],
  ['admin', 'riley', 'Keep ImpactLoop running'],
]

const header = (page: Page) => page.getByRole('banner')
const site = (page: Page) => page.getByRole('navigation', { name: 'Site' })
const account = (page: Page) => site(page).getByRole('link').last()

/** The AI requests a test's pages sent: Ask, the Log form's AI fill and a summary's wording. These tests should send none. */
let aiSent: string[] = []
test.beforeEach(async ({ context }) => {
  aiSent = []
  // Answered here, never passed on, so even a mistaken request cannot reach the model.
  await context.route(/\/api\/(ask|interventions\/parse|summaries)(\/|\?|$)/, async (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    aiSent.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`)
    await route.fulfill({ status: 503, json: { error: 'No model in this test.' } })
  })
})
test.afterEach(() => {
  expect(aiSent, 'AI requests the page sent').toEqual([])
})

/** Loads every image now, as a reader scrolling the whole page would, and waits for the fonts. */
async function loadEverything(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    for (const img of Array.from(document.images)) img.loading = 'eager'
    await Promise.all(Array.from(document.images).map((img) => img.decode().catch(() => undefined)))
  })
}

async function box(locator: Locator) {
  const b = await locator.boundingBox()
  expect(b, 'element has a box').not.toBeNull()
  return b!
}

test.describe('the landing page', () => {
  test('loads with its title, one heading, no API call and no console error @smoke', async ({ page }) => {
    const api: string[] = []
    page.on('request', (r) => new URL(r.url()).pathname.startsWith('/api/') && api.push(r.url()))
    const res = await page.goto('/')
    expect(res?.status()).toBe(200)
    await expect(page).toHaveTitle('ImpactLoop · See what changed after your teams’ engagement actions')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ImpactLoop: See What Changed After Your Teams’ Engagement Actions')
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /before and after/)
    await loadEverything(page)
    expect(api).toEqual([])
    expect(await page.locator('script').count()).toBe(0)
  })

  test('has Gallup’s product-page sections, in order, with one kicker @smoke', async ({ page }) => {
    await page.goto('/')
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { level: 2 })).toHaveText([
      'How ImpactLoop Works',
      'What Each Role Does in ImpactLoop',
      'Fixed Rules Behind Every Verdict',
      'Fixed Rules Decide. The AI Explains.',
      'How ImpactLoop Protects Employee Privacy',
      'Pricing',
    ])
    await expect(main.getByRole('heading', { level: 3 })).toHaveText([
      'Log the intervention',
      'Record check-ins',
      'Ask in your own words',
      'Decide what comes next',
      'People managers',
      'HR business partners',
      'Leaders',
      'A verdict waits for enough evidence.',
      'Three tiers, worded to match the evidence.',
      'What the AI does',
      'How answers are checked',
      `No result for fewer than ${PRIVACY_MIN} people`,
      'Never about individuals',
      'Never ranks or evaluates managers',
      'Never linked to pay',
      'Each role sees only its part',
      'No real employee data',
    ])
    await expect(main.getByRole('heading', { level: 4 })).toHaveText(['Tier 1 · Descriptive', 'Tier 2 · Before/after', 'Tier 3 · Compared with similar teams'])
    // One kicker on the page, above the title, as on Gallup's product pages (DESIGN.md).
    await expect(page.locator('.eyebrow')).toHaveCount(1)
    await expect(page.locator('.eyebrow')).toHaveText(/^engagement action tracking$/i)
    // Every screenshot is labeled as synthetic sample data, beside it: each picture's own figure carries the caption.
    const pictures = main.locator('img')
    await expect(pictures).toHaveCount(6)
    for (const picture of await pictures.all()) {
      const caption = picture.locator('xpath=ancestor::figure[1]/figcaption')
      await expect(caption, await picture.getAttribute('src') ?? '').toHaveText(/^Synthetic sample data[.:]/)
    }
    await expect(main.locator('figcaption')).toHaveCount(6)
    // What this release is, said where a visitor decides: under the hero's Sign in, on the price card and in the footer.
    await expect(main.getByText('All data in this release is synthetic, and there is no sign-up.')).toBeVisible()
    await expect(page.locator('#pricing')).toContainText('Shown for reference: nothing is billed. This release runs with one demo account.')
    const footer = page.getByRole('contentinfo')
    await expect(footer).toContainText(`© ${new Date().getFullYear()} ImpactLoop. All data in this release is synthetic`)
    await expect(footer).toContainText('ImpactLoop is not a Gallup product and is not endorsed by Gallup.')
  })

  test('states the rules engine’s own numbers @smoke', async ({ page }) => {
    await page.goto('/')
    const rules = page.locator('#rules')
    await expect(rules.getByText(`${MIN_BASELINE_QUARTERS} of ${BASELINE_QUARTERS}`, { exact: true })).toBeVisible()
    await expect(rules).toContainText(`at least ${COMPARISON_MIN} similar teams in the same function`)
    await expect(rules).toContainText(`${ITEM_THRESHOLD.toFixed(2)} points on a survey item`)
    await expect(page.locator('#privacy')).toContainText(`needs at least ${PRIVACY_MIN} responses`)
  })

  // 320 px too: there the header gives Pricing and Sign in a row of their own (WCAG 1.4.10, reflow).
  for (const width of [...WIDTHS, 320]) {
    test(`at ${width} px the Sign in button sits at the top right of the header and stays in view @smoke`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')
      const signInLink = account(page)
      await expect(signInLink).toHaveText(/^sign in$/i)
      await expect(signInLink).toBeInViewport()
      const b = await box(signInLink)
      const bar = await box(header(page))
      // In the header's band at the top, the last thing on its right, inside the page's 24 px gutter or the 1232 px column.
      expect(b.y).toBeGreaterThanOrEqual(bar.y)
      expect(b.y + b.height).toBeLessThanOrEqual(bar.y + bar.height)
      expect(b.x + b.width).toBeLessThanOrEqual(width - Math.max(24, (width - 1232) / 2) + 1)
      expect(b.x + b.width).toBeGreaterThan(width - Math.max(24, (width - 1232) / 2) - 2)
      const wordmark = await box(header(page).getByRole('link', { name: 'ImpactLoop home' }))
      const pricing = await box(site(page).getByRole('link', { name: 'Pricing' }))
      expect(wordmark.x).toBeLessThan(pricing.x)
      expect(pricing.x + pricing.width).toBeLessThanOrEqual(b.x)
      // From 64rem the header lists the page's sections, as Gallup's product pages do; below that only Pricing.
      await expect(site(page).getByRole('link')).toHaveText(width >= 1024 ? ['How it works', 'Privacy', 'Pricing', /^sign in$/i] : ['Pricing', /^sign in$/i])
      // The header stays at the top while the page scrolls, so Sign in is always one tap away. The 2400 px go in four
      // turns of the wheel: Firefox scrolls one wheel event by a page at most (on this page, 670 px), Chromium by all of it.
      for (let turn = 0; turn < 4; turn++) await page.mouse.wheel(0, 600)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
      await expect(signInLink).toBeInViewport()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, `the page is ${overflow}px wider than the screen`).toBeLessThanOrEqual(1)
    })
  }

  test('Sign in opens the existing sign-in page @smoke', async ({ page }) => {
    await page.goto('/')
    await expect(account(page)).toHaveAttribute('href', '/login')
    await account(page).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page).toHaveTitle('Sign in · ImpactLoop')
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.getByLabel('Password')).toBeVisible()
  })

  for (const width of [1440, 390, 320]) {
    test(`at ${width} px Pricing scrolls to the pricing section, just below the sticky header @smoke`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      // With reduced motion the jump is instant, so the position read below is the final one.
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto('/')
      const pricing = page.getByRole('heading', { level: 2, name: 'Pricing' })
      await expect(pricing).not.toBeInViewport()
      await site(page).getByRole('link', { name: 'Pricing' }).click()
      await expect(page).toHaveURL(/\/#pricing$/)
      await expect(pricing).toBeInViewport()
      // The section meets the header's rule, neither under it nor below a strip of the band above (landing.css's scroll
      // margins); sub-pixel layout can round its edge by half a pixel either way.
      const bar = await box(header(page))
      const section = await box(page.locator('#pricing'))
      expect(Math.abs(section.y - (bar.y + bar.height)), `the section starts at ${section.y}, the header ends at ${bar.y + bar.height}`).toBeLessThanOrEqual(1)
    })
  }

  test('every button and link goes where it says @smoke', async ({ page }) => {
    await page.goto('/')
    const main = page.getByRole('main')
    const footer = page.getByRole('contentinfo')
    const targets: [string, Locator, RegExp][] = [
      ['header Sign in', account(page), /\/login$/],
      ['hero Sign in', main.getByRole('link', { name: 'Sign in' }).first(), /\/login$/],
      ['pricing Sign in', page.locator('#pricing').getByRole('link', { name: 'Sign in' }), /\/login$/],
      ['footer Sign in', footer.getByRole('link', { name: 'Sign in' }), /\/login$/],
      ['wordmark', header(page).getByRole('link', { name: 'ImpactLoop home' }), /\/$/],
      ['header How it works', site(page).getByRole('link', { name: 'How it works' }), /\/#how-it-works$/],
      ['header Privacy', site(page).getByRole('link', { name: 'Privacy' }), /\/#privacy$/],
      ['header Pricing', site(page).getByRole('link', { name: 'Pricing' }), /\/#pricing$/],
      ['hero See how it works', main.getByRole('link', { name: 'See how it works' }), /\/#how-it-works$/],
      ['footer How it works', footer.getByRole('link', { name: 'How it works' }), /\/#how-it-works$/],
      ['footer Privacy', footer.getByRole('link', { name: 'Privacy' }), /\/#privacy$/],
      ['footer Pricing', footer.getByRole('link', { name: 'Pricing' }), /\/#pricing$/],
    ]
    expect(await page.getByRole('link').count()).toBe(targets.length + 1) // plus Skip to content
    for (const [name, link, url] of targets) {
      await page.goto('/')
      await link.click()
      await expect(page, name).toHaveURL(url)
    }
    await page.goto('/')
    await page.getByRole('link', { name: 'Skip to content' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/#main$/)
  })

  test('shows the price from the one config @smoke', async ({ page }) => {
    await page.goto('/')
    const card = page.locator('#pricing')
    await expect(card.getByText(PRICE, { exact: true })).toBeVisible()
    await expect(card.getByText(PRICE_UNIT, { exact: true })).toBeVisible()
    // The amount and its unit are two elements; together they read as the config's label.
    await expect(card.locator('p').filter({ has: page.getByText(PRICE, { exact: true }) })).toHaveText(PRICE_LABEL)
    // The worked example comes from the same config.
    await expect(card.getByText(`${PRICE_EXAMPLE_SEATS} people managers: ${PRICE_EXAMPLE} a month.`, { exact: true })).toBeVisible()
  })

  test('every link, image and file it uses answers 200, and no image is broken @smoke', async ({ page, baseURL }) => {
    await page.goto('/')
    await loadEverything(page)
    const origin = new URL(baseURL!).origin
    const urls = await page.evaluate(() => {
      const out = new Set<string>()
      const add = (u: string | null) => u && out.add(new URL(u, location.href).href)
      document.querySelectorAll('a[href]').forEach((a) => add(a.getAttribute('href')))
      document.querySelectorAll('link[href]').forEach((l) => add(l.getAttribute('href')))
      document.querySelectorAll('img[src]').forEach((i) => add(i.getAttribute('src')))
      document.querySelectorAll('img[srcset], source[srcset]').forEach((s) => s.getAttribute('srcset')!.split(',').forEach((c) => add(c.trim().split(/\s+/)[0])))
      document.querySelectorAll('meta[property^="og:"][content^="http"]').forEach((m) => add(m.getAttribute('content')))
      return [...out]
    })
    // Same site only, and every in-page anchor has its target.
    expect(urls.filter((u) => new URL(u).origin !== origin)).toEqual([])
    for (const u of urls.filter((u) => new URL(u).hash)) expect(await page.locator(new URL(u).hash).count(), u).toBe(1)
    const files = [...new Set(urls.map((u) => u.split('#')[0])), `${origin}/robots.txt`, `${origin}/favicon.ico`]
    expect(files.length).toBeGreaterThan(15)
    // Each answers itself: a missing file is sent on to sign-in, so a followed redirect would hide it.
    const pictures = await page.evaluate(() => {
      const out = new Set<string>()
      const add = (u: string | null) => u && out.add(new URL(u, location.href).href)
      document.querySelectorAll('img[src]').forEach((i) => add(i.getAttribute('src')))
      document.querySelectorAll('img[srcset], source[srcset]').forEach((s) => s.getAttribute('srcset')!.split(',').forEach((c) => add(c.trim().split(/\s+/)[0])))
      document.querySelectorAll('meta[property="og:image"]').forEach((m) => add(m.getAttribute('content')))
      return [...out]
    })
    for (const u of files) {
      const r = await page.request.get(u, { maxRedirects: 0 })
      expect(r.status(), u).toBe(200)
      if (pictures.includes(u)) expect(r.headers()['content-type'], u).toMatch(/^image\//)
    }
    const broken = await page.evaluate(() => Array.from(document.images).filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.currentSrc || i.src))
    expect(broken).toEqual([])
    // Link previews: an absolute image URL on this site, its size, and a summary card.
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', `${origin}/brand/social/impactloop-og-1200x630.png`)
    // The brand package's icons and manifest (D163).
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/site.webmanifest')
    await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute('href', '/brand/icons/favicon.svg')
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${origin}/`)
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image')
  })

  test('its template is never sent unfilled, under any spelling of its name @smoke', async ({ page }) => {
    // Each spelling reaches the page guard: the landing page itself, or sign-in, never the raw file.
    for (const path of ['/landing.html', '/LANDING.HTML', '/landing%2Ehtml', '/Landing%2EHTML', '/%6Canding.html', '/./landing%2ehtml', '/index.html']) {
      const body = await (await page.request.get(path)).text()
      expect(body, path).not.toMatch(/\{\{\w+\}\}/)
      expect(body, path).not.toContain('public landing page, served at')
    }
    // The page as sent carries none of the template's notes.
    expect(await (await page.request.get('/')).text()).not.toContain('<!--')
  })

  test('shows keyboard focus, and its smooth scrolling stops with reduced motion @smoke', async ({ page }) => {
    // The suite asks for reduced motion (D199); this test starts without it, to see the smooth scroll it then stops.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/')
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Skip to content' })
    await expect(skip).toBeFocused()
    await expect(skip).toBeInViewport()
    for (const name of ['ImpactLoop home', 'How it works', 'Privacy', 'Pricing', 'Sign in']) {
      await page.keyboard.press('Tab')
      const focused = page.locator(':focus')
      await expect(focused).toHaveAccessibleName(name)
      const outline = await focused.evaluate((e) => getComputedStyle(e).outlineStyle + ' ' + getComputedStyle(e).outlineWidth)
      expect(outline, name).toBe('solid 2px')
    }
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('smooth')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto')
  })
})

test.describe('signing in from the landing page', () => {
  for (const [role, key, title] of ROLE_ACCOUNTS) {
    test(`a ${role} lands on its usual first screen, then sees Open app on the landing page${key === 'jordan' ? ' @smoke' : ''}`, async ({ page }) => {
      await page.goto('/')
      await account(page).click()
      await expect(page).toHaveURL(/\/login$/)
      await signIn(page, key)
      await expect(page).toHaveURL(new RegExp(`${ROLE_HOME[role]}$`))
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
      // Back on the landing page, the header offers Open app, which goes straight into the product, and so do the hero's,
      // the price card's and the footer's links, which said Sign in.
      await page.goto('/')
      await expect(account(page)).toHaveText(/^open app$/i)
      await expect(account(page)).toHaveAttribute('href', ROLE_HOME[role])
      const accountLinks = page.getByRole('link', { name: /^open app$/i })
      await expect(accountLinks).toHaveCount(4)
      for (const link of await accountLinks.all()) await expect(link).toHaveAttribute('href', ROLE_HOME[role])
      await expect(page.getByRole('link', { name: /^sign in$/i })).toHaveCount(0)
      await account(page).click()
      await expect(page).toHaveURL(new RegExp(`${ROLE_HOME[role]}$`))
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    })
  }

  test('a wrong password still shows the existing error @smoke', async ({ page }) => {
    allowed.statuses.add('401 /api/auth/login')
    await page.goto('/')
    await account(page).click()
    await page.getByLabel('Email').fill(ACCOUNT.jordan.email)
    await page.getByLabel('Password').fill('not-the-right-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toHaveText('The email or password is incorrect.')
    await expect(page).toHaveURL(/\/login$/)
  })

  test('Sign out works, the landing page offers Sign in again, and product pages need sign-in again @smoke', async ({ page }) => {
    await page.goto('/')
    await account(page).click()
    await signIn(page, 'jordan')
    await expect(page).toHaveURL(/\/app$/)
    await signOut(page)
    await expect(page).toHaveURL(/\/login$/)
    await page.goto('/')
    await expect(account(page)).toHaveText(/^sign in$/i)
    for (const path of ['/app', '/ask', '/review', '/admin', '/interventions']) {
      await page.goto(path)
      await expect(page, path).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path)}$`))
    }
    // Signing in from there returns to the page asked for (the last one, which the demo account's first role opens).
    await signIn(page, 'jordan')
    await expect(page).toHaveURL(/\/interventions$/)
  })
})

test.describe('Home’s old address', () => {
  test('a notice stored while Home was at "/" opens Home, or the role’s own first screen', async ({ page }) => {
    // The bell's list is served here, with the quarter notice as it was stored before Home moved to /app (D159).
    await page.route(
      (url) => url.pathname === '/api/notifications',
      (route) => route.fulfill({ json: { notifications: [{ id: 9201, kind: 'quarter', text: 'Q3 2026 results arrived. Verdicts and charts are up to date.', link: '/', createdAt: '2026-10-26T12:00:00.000Z', readAt: null }], unread: 1 } }),
    )
    await page.route(
      (url) => url.pathname === '/api/notifications/read',
      (route) => route.fulfill({ status: 204 }),
    )
    await signIn(page, 'jordan')
    const notice = () => noticeLinks(page).filter({ hasText: 'Q3 2026 results arrived.' })
    await page.getByRole('button', { name: BELL }).click()
    await expect(notice()).toHaveAttribute('href', '/app')
    await notice().click()
    await expect(page).toHaveURL(/\/app$/)
    // A reviewer has no Home: the same notice opens the review queue, its first screen.
    expect((await page.request.post('/api/auth/role', { data: { role: 'reviewer' } })).status()).toBe(200)
    await page.goto('/review')
    await page.getByRole('button', { name: BELL }).click()
    await expect(notice()).toHaveAttribute('href', '/review')
  })
})

test.describe('the price in the app', () => {
  test('Administration shows the config’s price and what the manager seats come to @smoke', async ({ page }) => {
    await page.goto('/')
    await account(page).click()
    await signIn(page, 'jordan')
    // Off the app first, as layout.spec.ts does: Home's own requests must not meet the role switch below.
    await page.goto('about:blank')
    expect((await page.request.post('/api/auth/role', { data: { role: 'admin' } })).status()).toBe(200)
    await page.goto('/admin')
    // Seats: active accounts that can act as a people manager (a manager, or the account that holds every role).
    const users = (await (await page.request.get('/api/admin/users')).json()).users as { active: boolean; role: Role; allRoles: boolean }[]
    const seats = users.filter((u) => u.active && (u.role === 'manager' || u.allRoles)).length
    expect(seats).toBeGreaterThan(0)
    const line = page.getByText(/^Price: /)
    await expect(line).toHaveText(`Price: ${PRICE_LABEL}. ${seats} manager seat${seats === 1 ? '' : 's'} × ${PRICE} = ${formatUsd(monthlyTotalUsd(seats))} per month, shown for reference: nothing is billed.`)
  })
})

test.describe('accessibility', () => {
  const pages: [string, string][] = [
    ['landing page', '/'],
    ['sign-in page', '/login'],
  ]
  for (const [name, path] of pages) {
    for (const width of [1440, 390]) {
      test(`the ${name} has no axe violations at ${width} px (WCAG 2.2 AA) @smoke`, async ({ page }) => {
        await page.setViewportSize({ width, height: width < 600 ? 844 : 900 })
        await page.goto(path)
        await loadEverything(page)
        const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze()
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
      })
    }
  }

  test('the landing page with Open app has no axe violations', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/')
    await expect(account(page)).toHaveText(/^open app$/i)
    await loadEverything(page)
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze()
    expect(violations.map((v) => v.id)).toEqual([])
  })
})

test.describe('looks', () => {
  // Full-page screenshots for review, kept out of git (design-review/website/). Each page fits its width.
  for (const [name, path] of [
    ['landing', '/'],
    ['sign-in', '/login'],
  ]) {
    test(`the ${name} page at 1440, 1024, 768 and 390 px`, async ({ page }, info) => {
      mkdirSync('design-review/website', { recursive: true })
      const browser = info.project.name === 'chromium' ? '' : `-${info.project.name}`
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width < 600 ? 844 : 900 })
        await page.goto(path)
        await loadEverything(page)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        expect(overflow, `${name} at ${width}px`).toBeLessThanOrEqual(1)
        await page.screenshot({ path: `design-review/website/${name}-${width}${browser}.png`, fullPage: true, animations: 'disabled' })
      }
    })
  }
})
