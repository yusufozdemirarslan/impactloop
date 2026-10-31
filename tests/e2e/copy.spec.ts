// Copy and consistency: a not-reportable intervention states its privacy reason once, as Ask does (FR-17), the
// data guide names who runs the evaluation instead of a command, and the page description is current.
import { expect, signIn, test } from './fixtures'

test('a not-reportable intervention states its privacy reason once and shows no numbers', async ({ page }) => {
  await signIn(page, 'jordan')
  // Team K: fewer than 4 members.
  await page.goto('/interventions/IL-1051')
  await expect(page.getByRole('heading', { level: 2, name: 'Not reportable', exact: true })).toBeVisible()
  await expect(page.getByText(/has fewer than 4 members/)).toHaveCount(1)
  await expect(page.getByText('What is missing', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('figure')).toHaveCount(0)
  // Team L: too few baseline quarters met the privacy minimum; the panel keeps the server's reason.
  await page.goto('/interventions/IL-1048')
  await expect(page.getByRole('heading', { level: 2, name: 'Not reportable', exact: true })).toBeVisible()
  await expect(page.getByText(/baseline quarters meet the privacy minimum/)).toHaveCount(1)
  await expect(page.getByText('What is missing', { exact: true })).toHaveCount(0)
})

test('the data guide says who runs the evaluation, with no command', async ({ page }) => {
  await signIn(page, 'morgan')
  await page.goto('/data-guide')
  await page.getByRole('tab', { name: 'Test reports' }).click()
  // The end-to-end database starts with no evaluation report.
  await expect(page.getByText('An administrator can run the evaluation to create one.', { exact: true })).toBeVisible()
  await expect(page.getByText(/npm run/)).toHaveCount(0)
})

test('the page description is current', async ({ page }) => {
  await page.goto('/login')
  const description = page.locator('meta[name="description"]')
  await expect(description).toHaveAttribute('content', /synthetic/)
  await expect(description).not.toHaveAttribute('content', /prototype/i)
})
