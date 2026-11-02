// Login, wrong password, signed-out redirect, the data-use notice (FR-17) under sign-in's utility bar (UX-20), and logout.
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

test('a sign-in problem is read from both fields, and focus goes to the first empty one, otherwise Email (A11Y-07)', async ({ page }) => {
  allowed.statuses.add('401 /api/auth/login')
  await page.goto('/login')
  const email = page.getByLabel('Email')
  const password = page.getByLabel('Password')
  const submit = page.getByRole('button', { name: 'Sign in' })
  // At rest neither field points at a message.
  await expect(email).not.toHaveAttribute('aria-describedby')
  await submit.click()
  await expect(email).toBeFocused()
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toHaveAccessibleDescription('Enter your email and password.')
  await expect(password).toHaveAccessibleDescription('Enter your email and password.')
  // With an email, the empty password is the first empty field.
  await email.fill(ACCOUNT.sam.email)
  await submit.click()
  await expect(password).toBeFocused()
  // A wrong password: Sign in was busy, and Email takes focus and reads the server's message.
  await password.fill('not-the-right-password')
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText(/email or password is incorrect/i)
  await expect(email).toBeFocused()
  await expect(email).toHaveAccessibleDescription(/email or password is incorrect/i)
  await expect(password).toHaveAccessibleDescription(/email or password is incorrect/i)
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
  // Sign-in's utility bar stays, so the Synthetic data label shows at every step on the way in (UX-20).
  await expect(page.getByText('Corvane Bank · Contact Centers', { exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic data', { exact: true })).toBeVisible()
  await expect(page.getByText(/never feeds ratings, rankings, or pay/i)).toBeVisible()
  await page.getByRole('button', { name: 'I understand and agree' }).click()
  await expect(page).toHaveURL(/\/$/)
  await signOut(page)
  await page.goto('/interventions')
  await expect(page).toHaveURL(/\/login/)
})
