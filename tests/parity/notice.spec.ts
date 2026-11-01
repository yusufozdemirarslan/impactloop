// Parity before sign-in, at both sizes: the sign-in page, and the data-use notice the demo account sees at its first
// sign-in on a new database. The phone test then accepts the notice, so the screen and flow tests sign in past it.
import { expect, test } from '../e2e/fixtures'
import { checkScreen, DEMO, settle, VIEWPORTS } from './support'

for (const [size, options] of Object.entries(VIEWPORTS)) {
  test.describe(size, () => {
    test.use(options)

    test(`sign-in page and data-use notice (${size})`, async ({ page }) => {
      await page.goto('/login')
      await settle(page)
      await checkScreen(page, `login-${size}`)
      await page.getByLabel('Email').fill(DEMO.email)
      await page.getByLabel('Password').fill(DEMO.password)
      await page.getByRole('button', { name: 'Sign in' }).click()
      await page.waitForURL(/\/welcome/)
      await settle(page)
      await checkScreen(page, `welcome-${size}`)
      if (size !== 'phone') return
      await page.getByRole('button', { name: 'I understand and agree' }).click()
      await expect(page).not.toHaveURL(/\/welcome/)
    })
  })
}
