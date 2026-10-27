// Logging a new decision (FR-02): it saves with its earliest verdict date, appears on the team's
// timeline, and stays "too early to tell" (Below the evidence minimum) until after quarters arrive.
import { expect, signIn, test } from './fixtures'

test('a manager logs coaching for Team G; it appears on the timeline as too early to tell', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/log')
  await page.getByRole('radio', { name: /^Coaching/ }).check()
  await page.getByRole('group', { name: 'Team' }).getByRole('button', { name: 'Team G' }).click()
  await page.getByLabel('Focus item').selectOption('Q06')
  await page.getByLabel('Intended outcome').selectOption('csat')
  // Each browser project logs its own entry: an identical second entry is refused (one per team, type and start).
  if (test.info().project.name !== 'chromium') await page.getByLabel('Start date').fill('2026-10-23')
  // The live preview promises a date before saving: Q06 needs two after quarters (Q4 2026 opens too soon).
  await expect(page.getByText('July 1, 2027').filter({ visible: true }).first()).toBeVisible()

  const saved = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Save intervention' }).click()
  const res = await saved
  expect(res.status()).toBe(201)
  const { created } = await res.json()
  expect(created).toEqual([expect.objectContaining({ teamId: 'G', earliestVerdictDate: '2027-07-01' })])
  await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
  await expect(page.getByText('July 1, 2027').filter({ visible: true }).first()).toBeVisible()

  // The team's timeline lists the new entry first, too early to tell.
  await page.goto('/teams/G')
  await expect(page.getByRole('heading', { name: 'Interventions on this team' })).toBeVisible()
  // The entry this test logged (each browser project logs its own, so pick it by id).
  const logged = page.locator(`a[href="/interventions/${created[0].id}"]`)
  await expect(logged).toContainText('Coaching')
  await expect(logged).toContainText('Below the evidence minimum')
  await logged.click()
  await expect(page).toHaveURL(new RegExp(`/interventions/${created[0].id}$`))
  await expect(page.getByRole('heading', { level: 2, name: 'Below the evidence minimum' })).toBeVisible()
  await expect(page.getByText('Earliest verdict date', { exact: false }).first()).toBeVisible()
})
