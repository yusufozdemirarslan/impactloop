// States the audit found missing (UX-14): Log intervention says when no menu option is active, so only Other is left,
// and an intervention whose chart the privacy minimum holds back says so in the chart's place. (The bell's loading and
// error states are in notices.spec.ts.) Both are answered here, so nothing in the database changes.
import type { MetaDto } from '../../shared/api'
import { expect, signIn, signOut, test } from './fixtures'

test('Log says when no menu option is active, and who can restore one (UX-14)', async ({ page }) => {
  // Every option retired, as the organization data would show it.
  await page.route(
    (url) => url.pathname === '/api/meta',
    async (route) => {
      const response = await route.fetch()
      const meta = (await response.json()) as MetaDto
      await route.fulfill({ response, json: { ...meta, menu: meta.menu.map((m) => ({ ...m, status: 'Retired' })) } })
    },
  )
  // An HR business partner can restore one on Menu.
  await signIn(page, 'jordan')
  await page.goto('/log')
  const types = page.getByRole('group', { name: '1. Intervention' })
  await expect(types.getByText('No menu options are active right now', { exact: true })).toBeVisible()
  await expect(types.getByText('Choose Other, or restore an option on Menu.', { exact: true })).toBeVisible()
  await expect(types.getByRole('link', { name: 'Open Menu' })).toHaveAttribute('href', '/menu')
  await expect(types.getByRole('radio')).toHaveCount(1)
  await expect(types.getByRole('radio', { name: /^Other/ })).toBeVisible()

  // A people manager cannot, so the note names who can.
  await signOut(page)
  await signIn(page, 'sam')
  await page.goto('/log')
  await expect(types.getByText('Choose Other, or ask an HR business partner to restore an option on Menu.', { exact: true })).toBeVisible()
  await expect(types.getByRole('link')).toHaveCount(0)
})

test('a stopped intervention on a team below the privacy minimum says why it has no chart (UX-14)', async ({ page }) => {
  await signIn(page, 'jordan')
  // The server sends no chart for a team below the privacy minimum, and the only result still reportable there is a
  // stopped intervention. No seeded intervention is one, so a stopped one is served with its team below the minimum.
  const real = await (await page.request.get('/api/interventions/IL-1055')).json()
  expect(real.intervention.assessment.state).toBe('stopped')
  await page.route(
    (url) => url.pathname === '/api/interventions/IL-1055',
    async (route) => {
      const response = await route.fetch()
      const d = await response.json()
      await route.fulfill({ response, json: { ...d, charts: [], team: { ...d.team, suppressed: true } } })
    },
  )
  await page.goto('/interventions/IL-1055')
  await expect(page.getByText('No chart: below the privacy minimum', { exact: true })).toBeVisible()
  await expect(page.getByText(`${real.team.name} has fewer than 4 members, so its survey results and outcomes are excluded from every view and calculation, charts included.`, { exact: true })).toBeVisible()
  // The chart's heading names what the team is compared with (IV-08, D193); none shows here.
  await expect(page.getByRole('heading', { name: new RegExp(`^${real.team.name} vs `) })).toHaveCount(0)
})
