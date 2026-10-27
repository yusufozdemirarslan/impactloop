// Every screen for every role loads from the API without console errors or failed requests, labels
// the data synthetic and shows the current date (FR-26); the phone screens fit a 390 px viewport
// (PRD Screens and devices).
import type { Page } from '@playwright/test'
import { CURRENT_DATE } from '../../server/data/generator'
import { ROLE_SCREENS } from '../../shared/access'
import { formatDate } from '../../shared/dates'
import { expect, signIn, test } from './fixtures'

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

async function expectScreen(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState('networkidle')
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
})
