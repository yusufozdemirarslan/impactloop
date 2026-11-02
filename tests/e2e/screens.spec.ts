// Every screen for every role loads from the API without console errors or failed requests, names itself in
// the browser title (WCAG 2.4.2), labels the data synthetic and shows the current date (FR-26); the phone
// screens fit a 390 px viewport (PRD Screens and devices).
import type { Page } from '@playwright/test'
import { CURRENT_DATE } from '../../server/data/generator'
import { ROLE_SCREENS } from '../../shared/access'
import { formatDate } from '../../shared/dates'
import { BELL, expect, signIn, test } from './fixtures'

const PATHS: Record<string, string> = {
  home: '/',
  ask: '/ask',
  interventions: '/interventions',
  log: '/log',
  checkins: '/check-ins',
  teams: '/teams',
  playbook: '/playbook',
  summary: '/summary',
  library: '/library',
  menu: '/menu',
  review: '/review',
  dataguide: '/data-guide',
  admin: '/admin',
}
const DETAILS: Record<string, string[]> = { hrbp: ['/interventions/IL-1042', '/teams/C', '/teams/K'], manager: ['/interventions/IL-1050', '/teams/G'] }
const ACCOUNTS = { hrbp: 'jordan', manager: 'sam', leader: 'avery', reviewer: 'morgan', admin: 'riley' } as const
/** Each screen's browser title: its name in the navigation, then the app's; a detail page puts its id first. */
const TITLES: Record<string, string> = {
  '/': 'Home',
  '/ask': 'Ask',
  '/interventions': 'Interventions',
  '/log': 'Log intervention',
  '/check-ins': 'Check-ins',
  '/teams': 'Team results',
  '/playbook': 'Playbook',
  '/summary': 'Leadership summary',
  '/library': 'Library',
  '/menu': 'Menu',
  '/review': 'Review queue',
  '/data-guide': 'Data guide',
  '/admin': 'Administration',
  '/interventions/IL-1042': 'IL-1042 · Interventions',
  '/interventions/IL-1050': 'IL-1050 · Interventions',
  '/teams/C': 'Team C · Team results',
  '/teams/G': 'Team G · Team results',
  '/teams/K': 'Team K · Team results',
}

async function expectScreen(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState('networkidle')
  await expect(page, path).toHaveTitle(`${TITLES[path]} · ImpactLoop`)
  await expect(page.getByRole('heading', { level: 1 }).first(), path).toBeVisible()
  await expect(page.getByText('Synthetic data', { exact: true }).first(), path).toBeVisible()
  // The current date shows on every screen and size; phones drop only its label (still read by screen readers).
  await expect(page.locator('span', { hasText: 'Current date:' }).first(), path).toBeVisible()
  await expect(page.getByText(formatDate(CURRENT_DATE), { exact: true }).first(), path).toBeVisible()
  // Closed disclosures load their content when opened, so only visible loading states count.
  await expect(page.getByText(/^Loading/).filter({ visible: true }), path).toHaveCount(0)
  await expect(page.getByText(/Something went wrong/i), path).toHaveCount(0)
}

for (const [role, key] of Object.entries(ACCOUNTS)) {
  test(`every ${role} screen loads cleanly`, async ({ page }) => {
    await signIn(page, key)
    for (const screen of ROLE_SCREENS[role as keyof typeof ROLE_SCREENS]) await expectScreen(page, PATHS[screen])
    for (const path of DETAILS[role] ?? []) await expectScreen(page, path)
  })
}

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  for (const path of ['/', '/ask', '/log', '/check-ins']) {
    test(`${path} fits a phone screen without sideways scrolling`, async ({ page }) => {
      await signIn(page, 'sam')
      await expectScreen(page, path)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, `${path} is ${overflow}px wider than the screen`).toBeLessThanOrEqual(1)
    })
  }

  test('/ask puts the question box on the first screen, before the suggested questions', async ({ page }) => {
    await signIn(page, 'sam')
    await expectScreen(page, '/ask')
    const box = (await page.getByLabel('Your question').boundingBox())!
    expect(box.y + box.height, 'the question box ends below the first screen').toBeLessThanOrEqual(844)
    const suggestions = (await page.getByRole('region', { name: 'Suggested questions' }).boundingBox())!
    expect(suggestions.y, 'the suggested questions come after the question box').toBeGreaterThan(box.y + box.height)
  })

  test('the main navigation reaches every screen, and the synthetic label and date stay readable', async ({ page }) => {
    // The HR business partner has the longest navigation (seven items).
    await signIn(page, 'jordan')
    await page.goto('/summary')
    const nav = page.getByRole('navigation', { name: 'Main' })
    // The navigation is a full-width row of its own, never squeezed beside the logo (F-01).
    const row = (await nav.boundingBox())!
    expect(row.width, 'the navigation spans the screen').toBeGreaterThanOrEqual(388)
    expect(row.height, 'the navigation row has room for its links').toBeGreaterThanOrEqual(40)
    // The current screen's item starts fully in view, even at the end of a row that scrolls sideways.
    await expect(nav.getByRole('link', { name: 'Leadership summary', exact: true })).toBeInViewport({ ratio: 1 })
    for (const name of ['Home', 'Ask', 'Interventions', 'Check-ins', 'Team results', 'Playbook']) await expect(nav.getByRole('link', { name, exact: true })).toBeAttached()
    // A reader scrolls the row back to its first items with a swipe or the wheel, not from a script.
    await nav.hover()
    await page.mouse.wheel(-2000, 0)
    await expect(nav.getByRole('link', { name: 'Home', exact: true })).toBeInViewport({ ratio: 1 })
    const chip = (await page.getByText('Synthetic data', { exact: true }).boundingBox())!
    const date = (await page.getByText(formatDate(CURRENT_DATE), { exact: true }).boundingBox())!
    const apart = chip.x + chip.width <= date.x || date.x + date.width <= chip.x || chip.y + chip.height <= date.y || date.y + date.height <= chip.y
    expect(apart, 'the synthetic label and the current date overlap').toBe(true)
    const help = (await page.getByRole('link', { name: 'Help' }).boundingBox())!
    expect(Math.min(help.width, help.height), 'Help is under 24 by 24 px').toBeGreaterThanOrEqual(24)
  })
})

test('Ask keeps the suggested questions beside the conversation on a computer', async ({ page }) => {
  await signIn(page, 'sam')
  await expectScreen(page, '/ask')
  const suggestions = (await page.getByRole('region', { name: 'Suggested questions' }).boundingBox())!
  const conversation = (await page.getByRole('region', { name: 'Conversation', exact: true }).boundingBox())!
  expect(suggestions.x + suggestions.width, 'the suggestions sit left of the conversation').toBeLessThanOrEqual(conversation.x)
})

test.describe('narrow phone width', () => {
  test.use({ viewport: { width: 360, height: 800 } })
  test('the logo and the header actions share the first row', async ({ page }) => {
    await signIn(page, 'jordan')
    const logo = (await page.getByRole('link', { name: 'ImpactLoop home' }).boundingBox())!
    const bell = (await page.getByRole('button', { name: BELL }).boundingBox())!
    expect(Math.abs(bell.y + bell.height / 2 - (logo.y + logo.height / 2)), 'the bell sits on the logo row').toBeLessThan(8)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `the page is ${overflow}px wider than the screen`).toBeLessThanOrEqual(1)
  })
})

test('an empty Home or Interventions list offers Log intervention as a secondary button, so the header keeps the one primary action (UX-25)', async ({ page }) => {
  await signIn(page, 'jordan')
  // As for teams that have logged nothing yet: no recent results on Home, and an empty intervention list.
  await page.route('**/api/dashboard', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), recent: [] } })
  })
  await page.route('**/api/interventions', (route) => route.fulfill({ json: { interventions: [] } }))
  for (const [path, empty] of [
    ['/', 'No results yet'],
    ['/interventions', 'No interventions logged yet'],
  ]) {
    await page.goto(path)
    const title = page.getByText(empty, { exact: true })
    await expect(title, path).toBeVisible()
    const inEmptyState = title.locator('..').getByRole('link', { name: 'Log intervention' })
    await expect(inEmptyState, path).toHaveCount(1)
    await expect(inEmptyState, path).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    // Gallup green (#009d4e) fills only the header's Log intervention.
    const green = await page.getByRole('link', { name: 'Log intervention' }).evaluateAll((links) => links.filter((l) => getComputedStyle(l).backgroundColor === 'rgb(0, 157, 78)').length)
    expect(green, path).toBe(1)
  }
})
