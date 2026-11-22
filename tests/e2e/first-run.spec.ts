// First run: the sign-in page says where the demo sign-in is, and Home's "Start here" card takes a new user from
// Mortgage Servicing's verdict to Ask (the question typed in, not sent) and to Log, until that person dismisses it.
import { ACCOUNT, expect, signIn, signOut, test } from './fixtures'

const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'

test('the sign-in page points to ACCOUNTS.md and shows no password', async ({ page }) => {
  await page.goto('/login')
  await expect(page.locator('p', { hasText: 'ACCOUNTS.md' })).toHaveText('The demo email and password are in ACCOUNTS.md, in the ImpactLoop project folder.')
  const html = await page.content()
  // Checked this way so that a failure never prints a password.
  for (const a of Object.values(ACCOUNT)) expect(html.includes(a.password), `${a.email}'s password is on the page`).toBe(false)
})

test('Start here opens Mortgage Servicing’s verdict, Ask with its question typed in but not sent, and Log', async ({ page }) => {
  await signIn(page, 'jordan')
  const card = page.getByRole('region', { name: 'Start here' })
  await card.getByRole('link', { name: 'Weekly one-on-ones on Mortgage Servicing' }).click()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await expect(page.getByRole('heading', { level: 2, name: 'Meaningful improvement', exact: true })).toBeVisible()

  await page.goto('/app')
  const asked: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/ask') asked.push(r.url())
  })
  await card.getByRole('link', { name: `“${QUESTION}”` }).click()
  // The Ask widget opens beside Home with the question typed in; the address stays Home's, so a reload starts clean (D165).
  await expect(page).toHaveURL(/\/app$/)
  const ask = page.getByRole('dialog', { name: 'Loopy', exact: true })
  await expect(ask.getByLabel('Your question')).toHaveValue(QUESTION)
  await expect(ask.getByRole('button', { name: 'Ask', exact: true })).toBeEnabled()
  await expect(ask.getByRole('region', { name: 'Suggested questions' }).getByRole('listitem').first()).toContainText(QUESTION)
  expect(asked).toEqual([])

  await page.goto('/app')
  await card.getByRole('link', { name: 'Log intervention' }).click()
  await expect(page).toHaveURL(/\/log$/)
})

test('one dismissal hides Start here for that person in this browser, in every demo role', async ({ page }) => {
  await signIn(page, 'jordan')
  const card = page.getByRole('region', { name: 'Start here' })
  await card.getByRole('button', { name: 'Dismiss' }).click()
  await expect(card).toHaveCount(0)
  // Focus moves to the first link after the card, the key numbers' (Ask Loopy, by the title, comes before the card, D193).
  await expect(page.getByRole('main').getByRole('link', { name: /^View the \d+ improvements?$/ })).toBeFocused()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Interventions across your units' })).toBeVisible()
  await expect(card).toHaveCount(0)
  expect((await page.request.post('/api/auth/role', { data: { role: 'manager' } })).status()).toBe(200)
  await page.goto('/app')
  await expect(page.getByRole('heading', { level: 1, name: 'Your teams’ interventions' })).toBeVisible()
  await expect(card).toHaveCount(0)
})

test('Start here shows only where Mortgage Servicing is in scope, and never on a leader’s Home', async ({ page }) => {
  await signIn(page, 'priya')
  await expect(page.getByRole('heading', { level: 1, name: 'Interventions across your units' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Start here' })).toHaveCount(0)
  await signOut(page)
  await signIn(page, 'avery')
  await expect(page.getByRole('heading', { level: 1, name: 'Engagement interventions by unit' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Start here' })).toHaveCount(0)
})

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('Start here fits a phone, with a dismiss target of at least 24 px', async ({ page }) => {
    await signIn(page, 'sam')
    const card = page.getByRole('region', { name: 'Start here' })
    await expect(card).toBeVisible()
    const dismiss = (await card.getByRole('button', { name: 'Dismiss' }).boundingBox())!
    expect(Math.min(dismiss.width, dismiss.height)).toBeGreaterThanOrEqual(24)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  })
})
