// The one account in ACCOUNTS.md (D35): it signs in as the HR business partner of all four sites, asks a
// question (verdict and chart), then opens every other role through "Demo role" in the top bar, each with that
// role's home screen and limits, and signs out.
import type { Page } from '@playwright/test'
import { ACCOUNT, allowed, expect, signIn, signOut, test } from './fixtures'
import { askQuestion, homeTeams } from './helpers'

const VALUE: Record<string, string> = { 'HR business partner': 'hrbp', 'People manager': 'manager', Leader: 'leader', Reviewer: 'reviewer', Administrator: 'admin' }

/** Picks a role under "Demo role" and waits for that role's home screen to load, with the role shown as chosen. */
async function switchRole(page: Page, label: string, home: RegExp) {
  const loaded = page.waitForEvent('load')
  await page.getByLabel('Demo role').selectOption({ label })
  await loaded
  await expect(page).toHaveURL(home)
  await expect(page.getByLabel('Demo role')).toHaveValue(VALUE[label])
}

const noAsk = async (page: Page) => expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Ask', exact: true })).toHaveCount(0)

test(`${ACCOUNT.jordan.name} holds every role: all 48 teams as HR business partner, then each other role`, async ({ page }) => {
  await signIn(page, 'jordan')
  await expect(page).toHaveURL(/\/$/)
  const demoRole = page.getByLabel('Demo role')
  await expect(demoRole.locator('option')).toHaveText(['HR business partner', 'People manager', 'Leader', 'Reviewer', 'Administrator'])

  // HR business partner: every team, and Ask answers with a verdict and its chart.
  const teams = await homeTeams(page)
  expect(teams).toHaveLength(48)
  for (const t of teams) expect(t).toMatch(/^Team [A-Z]{1,2}$/)
  const { answer, json } = await askQuestion(page, 'Did the flexible hours pilot reduce absenteeism on Team QQ?')
  expect(json.answerType).toBe('verdict')
  await expect(answer.getByRole('heading', { name: 'No meaningful change', exact: true })).toBeVisible()
  const chart = answer.getByRole('figure').first()
  await expect(chart).toBeVisible()
  await expect(chart.getByText('Start', { exact: true })).toBeVisible()
  await expect(answer.getByText('Recommended next step')).toBeVisible()

  // People manager: Teams C and G only; the server refuses other teams whatever the screen shows.
  await switchRole(page, 'People manager', /\/$/)
  expect(await homeTeams(page)).toEqual(['Team C', 'Team G'])
  allowed.statuses.add('403 /api/teams/QQ')
  expect((await page.request.get('/api/teams/QQ')).status()).toBe(403)

  // Leader: four unit cards, no team names and no Ask.
  await switchRole(page, 'Leader', /\/$/)
  await expect(page.getByRole('heading', { name: 'Engagement interventions by unit' })).toBeVisible()
  for (const unit of ['Ashford Center', 'Bellmont Center', 'Carrow Center', 'Dunmore Center']) await expect(page.getByRole('heading', { name: unit })).toBeVisible()
  await expect(page.getByRole('rowheader')).toHaveCount(0)
  await expect(page.getByText(/\bTeam [A-Z]{1,2}\b/)).toHaveCount(0)
  await noAsk(page)
  allowed.statuses.add('403 /ask')
  await page.goto('/ask')
  await expect(page.getByRole('heading', { name: 'Not available for the leader role' })).toBeVisible()
  await expect(page.getByText('Choose another demo role at the top of the screen.')).toBeVisible()

  // Reviewer: the review queue; no Ask.
  await switchRole(page, 'Reviewer', /\/review$/)
  await expect(page.getByRole('heading', { name: 'Keep answers accurate and safe' })).toBeVisible()
  await noAsk(page)

  // Administrator: data loads and the accounts list; nothing to invite, and the all-roles account cannot be edited.
  // (The end-to-end database also seeds the one-role test accounts, so the list is longer here than in the demo.)
  await switchRole(page, 'Administrator', /\/admin$/)
  await expect(page.getByRole('heading', { name: 'Keep ImpactLoop running' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Invite account' })).toHaveCount(0)
  const mine = page.getByRole('row').filter({ hasText: ACCOUNT.jordan.email })
  await expect(mine.getByRole('cell', { name: 'Every role' })).toBeVisible()
  await expect(mine.getByRole('button')).toHaveCount(0)
  allowed.statuses.add('403 /api/admin/users')
  expect((await page.request.post('/api/admin/users', { data: { name: 'New Person', email: 'new.person@example.com', role: 'manager', teamIds: ['C'] } })).status()).toBe(403)
  await noAsk(page)

  // Back to HR business partner: every team again.
  await switchRole(page, 'HR business partner', /\/$/)
  expect(await homeTeams(page)).toHaveLength(48)
  // Another role's screen names the role as written (exact: the default match ignores case).
  allowed.statuses.add('403 /review')
  await page.goto('/review')
  await expect(page.getByRole('heading', { name: 'Not available for the HR business partner role', exact: true })).toBeVisible()
  await signOut(page)

  // The next sign-in starts as HR business partner.
  await signIn(page, 'jordan')
  await expect(page.getByLabel('Demo role')).toHaveValue('hrbp')
  await signOut(page)
})
