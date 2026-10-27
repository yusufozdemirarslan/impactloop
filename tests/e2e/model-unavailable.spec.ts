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
