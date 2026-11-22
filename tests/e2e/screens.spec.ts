// Every screen for every role loads from the API without console errors or failed requests, names itself in
// the browser title (WCAG 2.4.2) and labels the data synthetic (FR-26; the owner took the current date out of the top
// bar, D167); the phone screens fit a 390 px viewport (PRD Screens and devices). Ask's screen is the Ask widget, which
// /ask opens over the role's home, expanded on a computer and full screen on a phone (D165).
import type { Locator, Page } from '@playwright/test'
import { ROLE_SCREENS } from '../../shared/access'
import { ACCOUNT, BELL, expect, signIn, signOut, test } from './fixtures'
import { serveDraftSummary } from './helpers'

const PATHS: Record<string, string> = {
  home: '/app',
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
  '/app': 'Home',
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
  '/teams/C': 'Mortgage Servicing · Team results',
  '/teams/G': 'Deposit Account Services · Team results',
  '/teams/K': 'Identity Theft Response · Team results',
}

async function expectScreen(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState('networkidle')
  await expect(page, path).toHaveTitle(`${TITLES[path]} · ImpactLoop`)
  await expect(page.getByRole('heading', { level: 1 }).first(), path).toBeVisible()
  await expect(page.getByText('Synthetic data', { exact: true }).first(), path).toBeVisible()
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
  for (const path of ['/app', '/ask', '/log', '/check-ins']) {
    test(`${path} fits a phone screen without sideways scrolling`, async ({ page }) => {
      await signIn(page, 'sam')
      await expectScreen(page, path)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, `${path} is ${overflow}px wider than the screen`).toBeLessThanOrEqual(1)
    })
  }

  test('wide tables keep what readers need in view: the result under each intervention, the recommendation pinned, an account’s links under its name (UX-02)', async ({ page }) => {
    /** Whether an element lies within the screen's width (a table that scrolls sideways can hold it off to the right). */
    const across = async (target: Locator, what: string) => {
      const box = (await target.boundingBox())!
      expect(box.x, what).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, what).toBeLessThanOrEqual(390)
    }
    // The end-to-end database holds no leadership summary, so a draft is served.
    await serveDraftSummary(page)
    await signIn(page, 'jordan')

    // Interventions: the Current result column is for wider screens; on a phone each result sits under its intervention,
    // led by its verdict chip (the tier shows on the verdict page, D193).
    await page.goto('/interventions')
    await expect(page.locator('main tbody tr').first()).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'Current result' })).toHaveCount(0)
    const results = page.locator('main tbody tr span.rounded-sm').filter({ visible: true })
    expect(await results.count()).toBe(await page.locator('main tbody tr').count())
    for (const result of (await results.all()).slice(0, 5)) await across(result, 'a result is on screen')

    // Leadership summary: Recommendation is pinned to the right edge, wherever the table is scrolled.
    await page.goto('/summary')
    const recommendation = page.getByRole('columnheader', { name: 'Recommendation', exact: true })
    for (const left of [0, 120, 10_000]) {
      await recommendation.locator('xpath=ancestor::table[1]/..').evaluate((box, x) => box.scrollTo({ left: x }), left)
      await across(recommendation, `Recommendation, with the table scrolled to ${left}`)
    }
    // Scrolled to the end, the column before it keeps a gap from its rule, as the columns keep between them.
    const gap = await recommendation.evaluate((th) => {
      let right = 0
      for (const cell of th.closest('table')!.querySelectorAll('tr > :nth-last-child(2)')) {
        const range = document.createRange()
        range.selectNodeContents(cell)
        for (const r of range.getClientRects()) if (r.width) right = Math.max(right, r.right)
      }
      return th.getBoundingClientRect().left - right
    })
    expect(gap, 'the outcome change column runs into the rule of the pinned column').toBeGreaterThanOrEqual(12)

    // Team results: the change column's header drops "(last quarter)" from view, and keeps it in its name.
    await page.goto('/teams/C')
    const change = page.getByRole('columnheader', { name: /^change since q\d \d{4}\s+\(last quarter\)$/i })
    await expect(change).toBeVisible()
    expect(await change.getByText('(last quarter)').evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(1)

    // Administration: an account's links show under its name, and with the demo's one account the table fits the screen.
    await signOut(page)
    await signIn(page, 'riley')
    await page.goto('/admin')
    await expect(page.getByRole('columnheader', { name: 'Role', exact: true })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'Linked to' })).toHaveCount(0)
    const avery = page.getByRole('row').filter({ hasText: ACCOUNT.avery.email })
    await expect(avery.getByRole('cell').first()).toContainText('Steering committee · all units, unit level only')
    await page.route('**/api/admin/users', async (route) => {
      const response = await route.fetch()
      const data = (await response.json()) as { users: { email: string }[] }
      await route.fulfill({ response, json: { ...data, users: data.users.filter((u) => u.email === ACCOUNT.jordan.email) } })
    })
    await page.reload()
    const table = page.getByRole('columnheader', { name: 'Role', exact: true }).locator('xpath=ancestor::table[1]')
    await expect(table.getByRole('row')).toHaveCount(2)
    const [wide, room] = await table.locator('xpath=..').evaluate((box) => [box.scrollWidth, box.clientWidth])
    expect(wide, 'the accounts table scrolls sideways').toBeLessThanOrEqual(room)
  })

  test('on narrower phones too, each intervention and the result under it end within the screen, beside the pinned Team column (UX-02)', async ({ page }) => {
    await signIn(page, 'jordan')
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto('/interventions')
      const table = page.locator('main table')
      await expect(table.locator('tbody tr').first()).toBeVisible()
      // Every line of each Intervention cell, the result included, ends inside the box the table scrolls in.
      const cut = await table.evaluate((t) => {
        const edge = t.parentElement!.getBoundingClientRect().right
        const out = new Set<string>()
        for (const cell of t.querySelectorAll('tbody tr > td:first-of-type')) {
          const range = document.createRange()
          range.selectNodeContents(cell)
          for (const r of range.getClientRects()) if (r.width && r.right > edge + 0.5) out.add(cell.textContent!.trim().slice(0, 60))
        }
        return [...out]
      })
      expect(cut, `at ${width} px, cut off at the screen's edge`).toEqual([])
    }
  })

  test('on a tablet the interventions table fits its box, with each result under its intervention as on a phone (UX-02, the 2026-11-07 UI pass)', async ({ page }) => {
    await signIn(page, 'jordan')
    // 640 px is the narrowest tablet width, where the columns' minimums leave the least room.
    for (const width of [640, 768]) {
      await page.setViewportSize({ width, height: 1024 })
      await page.goto('/interventions')
      const table = page.locator('main table')
      await expect(table.locator('tbody tr').first()).toBeVisible()
      await expect(page.getByRole('columnheader', { name: 'Current result' })).toHaveCount(0)
      const spill = await table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)
      expect(spill, `at ${width} px the table is wider than its box`).toBeLessThanOrEqual(1)
      // Each result's verdict chip, under its intervention.
      const results = table.locator('tbody tr span.rounded-sm').filter({ visible: true })
      expect(await results.count()).toBe(await table.locator('tbody tr').count())
    }
  })

  test('/ask docks the question box at the foot of the first screen, under the greeting and the suggested questions (D168)', async ({ page }) => {
    await signIn(page, 'sam')
    await expectScreen(page, '/ask')
    const box = (await page.getByLabel('Your question').boundingBox())!
    expect(box.y + box.height, 'the question box ends below the first screen').toBeLessThanOrEqual(844)
    expect(box.y + box.height, 'the question box sits at the screen’s foot').toBeGreaterThan(844 - 120)
    const suggestions = (await page.getByRole('region', { name: 'Suggested questions' }).boundingBox())!
    expect(suggestions.y, 'the suggested questions come before the question box').toBeLessThan(box.y)
  })

  test('the main navigation reaches every screen, and the synthetic label stays readable', async ({ page }) => {
    // The HR business partner has the most screens, in five items (Reports opens Playbook and Leadership summary, D193; Ask
    // is the Ask widget, D165).
    await signIn(page, 'jordan')
    await page.goto('/summary')
    const nav = page.getByRole('navigation', { name: 'Main' })
    // The navigation is a full-width row of its own, never squeezed beside the logo (F-01).
    const row = (await nav.boundingBox())!
    expect(row.width, 'the navigation spans the screen').toBeGreaterThanOrEqual(388)
    expect(row.height, 'the navigation row has room for its links').toBeGreaterThanOrEqual(40)
    // The current screen's item starts fully in view, even at the end of a row that scrolls sideways.
    const reports = nav.getByRole('link', { name: 'Reports', exact: true })
    await expect(reports).toHaveAttribute('aria-current', 'page')
    await expect(reports).toBeInViewport({ ratio: 1 })
    for (const name of ['Home', 'Interventions', 'Check-ins', 'Team results']) await expect(nav.getByRole('link', { name, exact: true })).toBeAttached()
    // Reports' own navigation reaches its two screens.
    for (const name of ['Playbook', 'Leadership summary']) await expect(page.getByRole('navigation', { name: 'Reports' }).getByRole('link', { name, exact: true })).toBeAttached()
    // A reader scrolls the row back to its first items with a swipe or the wheel, not from a script.
    await nav.hover()
    await page.mouse.wheel(-2000, 0)
    await expect(nav.getByRole('link', { name: 'Home', exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.getByText('Synthetic data', { exact: true })).toBeInViewport({ ratio: 1 })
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

test('Reports joins Playbook and Leadership summary only for a role that opens both (D193)', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main' })
  const tabs = page.getByRole('navigation', { name: 'Reports' })
  // The HR business partner: one Reports item, current on both screens, which its own links switch between.
  await signIn(page, 'jordan')
  await page.goto('/playbook')
  const reports = nav.getByRole('link', { name: 'Reports', exact: true })
  await expect(reports).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Leadership summary', exact: true })).toHaveCount(0)
  await tabs.getByRole('link', { name: 'Leadership summary', exact: true }).click()
  await expect(page).toHaveURL(/\/summary$/)
  await expect(tabs.getByRole('link', { name: 'Leadership summary', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(reports).toHaveAttribute('aria-current', 'page')
  // A role that opens only one of them keeps that screen's own item, with no Reports links.
  for (const [who, path, name] of [
    ['sam', '/playbook', 'Playbook'],
    ['morgan', '/playbook', 'Playbook'],
    ['avery', '/summary', 'Leadership summary'],
  ] as const) {
    await signOut(page)
    await signIn(page, who)
    await page.goto(path)
    await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('link', { name: 'Reports', exact: true })).toHaveCount(0)
    await expect(tabs).toHaveCount(0)
  }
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
    ['/app', 'No results yet'],
    ['/interventions', 'No interventions logged yet'],
  ]) {
    await page.goto(path)
    const title = page.getByText(empty, { exact: true })
    await expect(title, path).toBeVisible()
    const inEmptyState = title.locator('..').getByRole('link', { name: 'Log intervention' })
    await expect(inEmptyState, path).toHaveCount(1)
    await expect(inEmptyState, path).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    // The brand's action teal (#007F73, --il-primary) fills only the header's Log intervention.
    const teal = await page.getByRole('link', { name: 'Log intervention' }).evaluateAll((links) => links.filter((l) => getComputedStyle(l).backgroundColor === 'rgb(0, 127, 115)').length)
    expect(teal, path).toBe(1)
  }
})
