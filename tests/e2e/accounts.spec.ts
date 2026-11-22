// The one account in ACCOUNTS.md (D35): it signs in as the HR business partner of all four sites, then opens every
// other role through "Demo role" and "Switch" in the top bar, each with that role's home screen and limits, and signs
// out; the account button names each role after the initials it shows (A11Y-03). Choosing a role alone changes nothing
// (F-14), a failed switch keeps the current role and says why, and the header menus close on Escape (F-15). Its question
// to Ask (verdict and chart) goes to the live model, in the full check only.
import type { Page } from '@playwright/test'
import { ACCOUNT, allowed, BELL, expect, signIn, signOut, test } from './fixtures'
import { askQuestion, homeTeams } from './helpers'
import { ANY_TEAM } from '../helpers/teams'
import { TEAMS } from '../../server/data/org'

const VALUE: Record<string, string> = { 'HR business partner': 'hrbp', 'People manager': 'manager', Leader: 'leader', Reviewer: 'reviewer', Administrator: 'admin' }

/**
 * The account button's name starts with the initials it shows, then the account's name and the active role, so voice
 * control finds it by what is on screen (WCAG 2.5.3, A11Y-03).
 */
async function expectAccountButton(page: Page, role: string) {
  const button = page.getByRole('button', { name: /,\s/ }).first()
  await expect(button).toHaveText('JE')
  await expect(button).toHaveAccessibleName(`JE, ${ACCOUNT.jordan.name}, ${role}`)
}

/** Picks a role under "Demo role", applies it with "Switch" and waits for that role's home screen to load, with the role shown as chosen. */
async function switchRole(page: Page, label: string, home: RegExp) {
  await page.getByLabel('Demo role').selectOption({ label })
  const loaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Switch', exact: true }).click()
  await loaded
  await expect(page).toHaveURL(home)
  await expect(page.getByLabel('Demo role')).toHaveValue(VALUE[label])
  await expectAccountButton(page, label)
}

/** A role that does not ask: no Ask in the main navigation (D165 moved it to the widget), and no Ask widget. */
const noAsk = async (page: Page) => {
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Ask', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Open Loopy/ })).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Loopy', exact: true })).toHaveCount(0)
}

test(`${ACCOUNT.jordan.name} holds every role: all 48 teams as HR business partner, then each other role`, async ({ page }) => {
  await signIn(page, 'jordan')
  await expect(page).toHaveURL(/\/app$/)
  await expectAccountButton(page, 'HR business partner')
  const demoRole = page.getByLabel('Demo role')
  await expect(demoRole.locator('option')).toHaveText(['HR business partner', 'People manager', 'Leader', 'Reviewer', 'Administrator'])

  // HR business partner: every team (Ask's answer is checked with the live model, below).
  const teams = await homeTeams(page)
  expect(teams).toHaveLength(48)
  expect([...teams].sort()).toEqual(TEAMS.map((t) => t.name).sort())

  // People manager: Mortgage Servicing and Deposit Account Services only; the server refuses other teams whatever the screen shows.
  await switchRole(page, 'People manager', /\/app$/)
  expect(await homeTeams(page)).toEqual(['Deposit Account Services', 'Mortgage Servicing'])
  allowed.statuses.add('403 /api/teams/QQ')
  expect((await page.request.get('/api/teams/QQ')).status()).toBe(403)

  // Leader: four unit cards, no team names and no Ask.
  await switchRole(page, 'Leader', /\/app$/)
  await expect(page.getByRole('heading', { name: 'Engagement interventions by unit' })).toBeVisible()
  for (const unit of ['Ashford Center', 'Bellmont Center', 'Carrow Center', 'Dunmore Center']) await expect(page.getByRole('heading', { name: unit })).toBeVisible()
  await expect(page.getByRole('rowheader')).toHaveCount(0)
  await expect(page.getByText(ANY_TEAM)).toHaveCount(0)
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
  await switchRole(page, 'HR business partner', /\/app$/)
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

test('a demo role applies only on "Switch", and header menus close on Escape', async ({ page }) => {
  await signIn(page, 'jordan')
  const switches: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/auth/role') switches.push(r.method())
  })
  // Arrow keys and a new choice send nothing: Ask's compact window keeps a typed question and the page does not reload.
  await page.getByRole('button', { name: 'Open Loopy' }).click()
  const askWindow = page.getByRole('dialog', { name: 'Loopy', exact: true })
  const question = askWindow.getByLabel('Your question')
  await question.fill('UX TEST unsaved question')
  await page.evaluate(() => ((window as unknown as { sameLoad?: boolean }).sameLoad = true))
  const demoRole = page.getByLabel('Demo role')
  const apply = page.getByRole('button', { name: 'Switch', exact: true })
  await expect(apply).toHaveCount(0)
  await demoRole.focus()
  // On Windows and Linux, ArrowDown on a closed select changes its value; on macOS it opens the list instead.
  if (process.platform !== 'darwin') {
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
  }
  await demoRole.selectOption({ label: 'Leader' })
  await expect(apply).toBeVisible()
  // Escape keeps the current role, and leaves Ask open: the key is the role switch's.
  await demoRole.press('Escape')
  await expect(demoRole).toHaveValue('hrbp')
  await expect(apply).toHaveCount(0)
  await expect(askWindow).toBeVisible()
  await expect(question).toHaveValue('UX TEST unsaved question')
  expect(await page.evaluate(() => (window as unknown as { sameLoad?: boolean }).sameLoad)).toBe(true)
  // On a phone the chosen role and "Switch" sit side by side in the top bar, without sideways scrolling.
  await page.setViewportSize({ width: 390, height: 844 })
  await demoRole.selectOption({ label: 'Administrator' })
  await expect(apply).toBeInViewport()
  const select = (await demoRole.boundingBox())!
  const button = (await apply.boundingBox())!
  expect(Math.abs(button.y + button.height / 2 - (select.y + select.height / 2)), '"Switch" sits beside the select').toBeLessThan(8)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  // Escape on "Switch" itself does the same, and focus goes back to the select.
  await apply.press('Escape')
  await expect(apply).toHaveCount(0)
  await expect(demoRole).toHaveValue('hrbp')
  await expect(demoRole).toBeFocused()
  await page.setViewportSize({ width: 1280, height: 720 })
  expect(switches).toEqual([])

  // Header menus: Escape closes and puts focus back on the button, Shift+Tab out closes, and a click outside still closes.
  for (const menu of [page.getByRole('button', { name: /,\s/ }).first(), page.getByRole('button', { name: BELL })]) {
    await menu.focus()
    await page.keyboard.press('Enter')
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await expect(menu).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Shift+Tab')
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await menu.click()
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await page.getByRole('heading', { level: 1 }).first().click()
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
  }
  // A click on a menu's own text keeps it open, and Escape from there still closes it and puts focus back on its button.
  const userMenu = page.getByRole('button', { name: /,\s/ }).first()
  await userMenu.click()
  await page.getByText(ACCOUNT.jordan.name, { exact: true }).click()
  await expect(userMenu).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(userMenu).toHaveAttribute('aria-expanded', 'false')
  await expect(userMenu).toBeFocused()

  // A role chosen but not switched to is dropped when the page changes. (The test is on Home, so it goes elsewhere.)
  await demoRole.selectOption({ label: 'Reviewer' })
  await expect(apply).toBeVisible()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Interventions', exact: true }).click()
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(demoRole).toHaveValue('hrbp')
  await expect(apply).toHaveCount(0)
  expect(switches).toEqual([])
})

test('a failed role switch keeps the current role and says why', async ({ page }) => {
  await signIn(page, 'jordan')
  // The server refuses the switch, as it does for a role the account does not hold; nothing reaches the database.
  allowed.statuses.add('403 /api/auth/role')
  await page.route('**/api/auth/role', (r) => r.fulfill({ status: 403, json: { error: 'This account cannot switch to that role.' } }))
  const demoRole = page.getByLabel('Demo role')
  const apply = page.getByRole('button', { name: 'Switch', exact: true })
  await demoRole.selectOption({ label: 'Reviewer' })
  await apply.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'This account cannot switch to that role.' })).toBeVisible()
  await expect(demoRole).toHaveValue('hrbp')
  await expect(demoRole).toBeEnabled()
  await expect(apply).toHaveCount(0)
  // "Switch" is gone, so focus goes back to the select instead of falling to the page.
  await expect(demoRole).toBeFocused()
  await expect(page).toHaveURL(/\/app$/)
})

test.describe('live model', { tag: '@live' }, () => {
  // One retry, for an AI service failure. Any answer but a withheld one comes back from the cache on the retry (FR-19),
  // so a wrong answer still fails; a withheld answer is not stored, so the retry asks again (the eval counts those).
  test.describe.configure({ retries: 1 })

  test('as HR business partner, Ask answers with a verdict and its chart', async ({ page }) => {
    await signIn(page, 'jordan')
    const { answer, json } = await askQuestion(page, 'Did the flexible hours pilot reduce absenteeism on Digital Wallet Support?')
    expect(json.answerType).toBe('verdict')
    await expect(answer.getByRole('heading', { name: 'No meaningful change', exact: true })).toBeVisible()
    const chart = answer.getByRole('figure').first()
    await expect(chart).toBeVisible()
    await expect(chart.getByText('Start', { exact: true })).toBeVisible()
    await expect(answer.getByText('Recommended next step')).toBeVisible()
  })
})
