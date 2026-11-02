// Login, wrong password, signed-out redirect, the data-use notice (FR-17) and logout.
import { ACCOUNT, allowed, expect, signIn, signOut, test } from './fixtures'

test('a wrong password shows a clear error and stays on the login page', async ({ page }) => {
  allowed.statuses.add('401 /api/auth/login')
  await page.goto('/login')
  await expect(page).toHaveTitle('Sign in · ImpactLoop')
  await page.getByLabel('Email').fill(ACCOUNT.sam.email)
  await page.getByLabel('Password').fill('not-the-right-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText(/email or password is incorrect/i)
  await expect(page).toHaveURL(/\/login/)
})

test('opening a protected page while signed out redirects to login, then back after sign-in', async ({ page }) => {
  await page.goto('/check-ins')
  await expect(page).toHaveURL(/\/login\?next=%2Fcheck-ins/)
  await signIn(page, 'sam')
  await expect(page).toHaveURL(/\/check-ins$/)
})

test('the first sign-in shows the data-use notice, and sign-out ends the session', async ({ page }) => {
  // A test-only account no other test signs in with, one per browser, so every run sees a first sign-in.
  const account = ACCOUNT[test.info().project.name === 'firefox' ? 'luis' : 'dana']
  await page.goto('/login')
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/welcome/)
  await expect(page).toHaveTitle('Data-use notice · ImpactLoop')
  await expect(page.getByText(/never feeds ratings, rankings, or pay/i)).toBeVisible()
  await page.getByRole('button', { name: 'I understand and agree' }).click()
  await expect(page).toHaveURL(/\/$/)
  await signOut(page)
  await page.goto('/interventions')
  await expect(page).toHaveURL(/\/login/)
})
