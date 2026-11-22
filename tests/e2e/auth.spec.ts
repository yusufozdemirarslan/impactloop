// Login, wrong password, signed-out redirect, the data-use notice (FR-17) under sign-in's utility bar (UX-20), and logout,
// Back after it (E2E-03, B09), and a page the back-forward cache brings back after the session changed (K12).
import { ACCOUNT, allowed, expect, signIn, signOut, test } from './fixtures'

/**
 * What the back-forward cache sends a page it brings back. The browsers under test keep no such copy (Playwright turns
 * the cache off), so the event is sent here to the page as it stands.
 */
const bringBack = (page: import('@playwright/test').Page) => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))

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
  await expect(page).toHaveURL(/\/app$/)
  await signOut(page)
  await page.goto('/interventions')
  await expect(page).toHaveURL(/\/login/)
})

test('Back after Sign out goes to sign in, and signing in again returns to that page (E2E-03, B09)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/teams/C')
  await expect(page.getByRole('heading', { level: 1, name: 'Mortgage Servicing' })).toBeVisible()
  await signOut(page)
  // The server keeps the page from the browser's stores, so Back asks it again and it sends a signed-out reader to sign in.
  await page.goBack()
  await expect(page).toHaveURL(/\/login\?next=%2Fteams%2FC$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
  await signIn(page, 'jordan')
  await expect(page).toHaveURL(/\/teams\/C$/)
})

test('an app page that opens once the session has ended goes to sign in instead of loading for ever (E2E-03)', async ({ page }) => {
  allowed.statuses.add('401 /api/auth/me').add('401 /api/meta')
  await signIn(page, 'jordan')
  // The app's page as a browser could still hold it from before Sign out; the server itself no longer sends it then.
  const kept = await (await page.request.get('/teams/C')).text()
  await signOut(page)
  await page.route(
    (url) => url.pathname === '/teams/C',
    (route) => route.fulfill({ contentType: 'text/html', body: kept }),
  )
  await page.goto('/teams/C')
  await expect(page).toHaveURL(/\/login\?next=%2Fteams%2FC$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
})

test('a page the back-forward cache brings back loads again once the role has changed or the reader has signed out, and otherwise stays (K12)', async ({ page }) => {
  allowed.statuses.add('401 /api/auth/me')
  await signIn(page, 'jordan')
  await page.goto('/interventions')
  const account = page.getByRole('button', { name: /^JE, / })
  await expect(account).toHaveAccessibleName('JE, Jordan Ellery, HR business partner')
  // Nothing has changed: once the server has said who is signed in, the page stays as it was, not loaded again.
  await page.evaluate(() => Object.assign(window, { kept: true }))
  const asked = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/me')
  const loaded = page.waitForEvent('load', { timeout: 1500 }).then(
    () => 'loaded again',
    () => 'stayed',
  )
  await bringBack(page)
  expect((await asked).status()).toBe(200)
  expect(await loaded).toBe('stayed')
  expect(await page.evaluate(() => (window as Window & { kept?: boolean }).kept)).toBe(true)

  // The role changed on a page the reader went on to: the page loads again in the role now in use.
  expect((await page.request.post('/api/auth/role', { data: { role: 'manager' } })).status()).toBe(200)
  const reloaded = page.waitForEvent('load')
  // The reloaded page's own list, which a sign-out sent before it answers would refuse with a 401.
  const listed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions')
  await bringBack(page)
  await reloaded
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(account).toHaveAccessibleName('JE, Jordan Ellery, People manager')
  expect((await listed).status()).toBe(200)

  // Signed out on a later page: the page goes to sign in.
  expect((await page.request.post('/api/auth/logout')).status()).toBe(204)
  await bringBack(page)
  await expect(page).toHaveURL(/\/login\?next=%2Finterventions$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
})
