// With an invalid AI key (server on port 3101), Ask shows a friendly error and the rest of the app works.
import { allowed, expect, signIn, test } from './fixtures'

test.use({ baseURL: 'http://localhost:3101' })

test('model unavailable: friendly error on Ask while other screens keep working', async ({ page }) => {
  allowed.statuses.add('503 /api/ask')
  await signIn(page, 'sam')
  await page.goto('/ask')
  await page.getByRole('textbox').first().fill('Did weekly one-on-ones on Team C lower turnover?')
  await page.getByRole('button', { name: /^Ask/ }).click()
  await expect(page.getByText(/Ask is paused/i).first()).toBeVisible()
  await page.goto('/interventions')
  await expect(page.getByRole('link', { name: /Weekly one-on-ones/ }).first()).toBeVisible()
  await page.goto('/teams/C')
  await expect(page.getByText(/Team C/).first()).toBeVisible()
})

test('model unavailable: the AI fill says it is paused, beside the description, and the form still works (B17)', async ({ page }) => {
  allowed.statuses.add('503 /api/interventions/parse')
  await signIn(page, 'sam')
  await page.goto('/log')
  const describe = page.locator('details').filter({ hasText: 'Prefer to describe it?' })
  await describe.getByText('Prefer to describe it?').click()
  await describe.getByLabel('Describe it in a sentence').fill('Weekly one-on-ones on Team C from next Monday, to help with turnover.')
  await describe.getByRole('button', { name: 'Fill the form' }).click()
  // In Ask's words for the same cause, and kept beside the box rather than in a toast that leaves after a few seconds.
  await expect(describe.getByRole('status')).toHaveText(/^The AI fill is paused(?::| because) .+ fill in the form instead\.$/i)
  await expect(page.getByRole('button', { name: 'Save intervention' })).toBeEnabled()
})
