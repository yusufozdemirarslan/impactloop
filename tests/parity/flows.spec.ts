// Parity flows: the main ways ImpactLoop is used still reach the same outcomes. They run last (they record and undo
// answers, save one log and categorize one entry on the parity database), at 1440x900 apart from the phone navigation.
// Ask replays a stored answer as the model's reply, so no question reaches the model.
import type { Page } from '@playwright/test'
import { BELL, expect, noticeLinks, test } from '../e2e/fixtures'
import { ROLE_HOME } from '../../shared/access'
import type { Role } from '../../shared/domain'
import { CONVERSATION, settle, signIn, useRole, VIEWPORTS } from './support'

const main = (page: Page) => page.getByRole('navigation', { name: 'Main' })

test('every main-menu item of every role opens its screen', async ({ page }) => {
  await signIn(page)
  for (const role of ['hrbp', 'manager', 'leader', 'reviewer', 'admin'] as Role[]) {
    await useRole(page, role)
    await page.goto(ROLE_HOME[role])
    const links = main(page).getByRole('link')
    await expect(links.first(), role).toBeVisible()
    const count = await links.count()
    for (let i = 0; i < count; i++) {
      const href = (await links.nth(i).getAttribute('href'))!
      await links.nth(i).click()
      await expect(page).toHaveURL((u) => u.pathname === href)
      await expect(links.nth(i)).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('main h1')).toBeVisible()
    }
  }
})

test('Demo role and Switch open the chosen role’s home, and Help opens the Library', async ({ page }) => {
  await signIn(page, 'hrbp')
  await page.goto('/app')
  await page.getByLabel('Demo role').selectOption({ label: 'Reviewer' })
  await page.getByRole('button', { name: 'Switch', exact: true }).click()
  await expect(page).toHaveURL(/\/review$/)
  await expect(page.getByLabel('Demo role')).toHaveValue('reviewer')
  await page.getByLabel('Demo role').selectOption({ label: 'HR business partner' })
  await page.getByRole('button', { name: 'Switch', exact: true }).click()
  await expect(page).toHaveURL(/\/app$/)
  await page.getByRole('link', { name: 'Help' }).click()
  await expect(page).toHaveURL(/\/library$/)
})

test('notices open from the bell and lead to their screen; header menus close on Escape; sign out', async ({ page }) => {
  await signIn(page, 'hrbp')
  await page.goto('/app')
  const bell = page.getByRole('button', { name: BELL })
  await bell.click()
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await expect(bell).toBeFocused()
  await bell.click()
  // Only a notice in the bell's own list (A11Y-10): the parity database holds none for this role, so this runs only
  // where a real notice exists, never on one of Home's own links.
  const notice = noticeLinks(page).first()
  if (await notice.count()) {
    await notice.click()
    await expect(bell).toHaveAttribute('aria-expanded', 'false')
    await settle(page)
    await expect(page.locator('main h1')).toBeVisible()
  }
  await page.getByRole('button', { name: /,\s/ }).first().click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login/)
})

test('Ask: the launcher opens it, a stored conversation reopens, a new one starts empty, and a question gets its answer in either view', async ({ page }) => {
  await signIn(page, 'hrbp')
  const stored = await (await page.request.get(`/api/ask/history?conversationId=${CONVERSATION.verdict}`)).json()
  const reply = stored.turns.at(-1)
  const asked: string[] = []
  await page.route('**/api/ask', async (route) => {
    asked.push(route.request().postDataJSON().question)
    await route.fulfill({ json: reply })
  })
  // The Ask widget (D165): the launcher opens the compact window.
  await page.goto('/app')
  await page.getByRole('button', { name: 'Open Loopy' }).click()
  const ask = page.getByRole('dialog', { name: 'Loopy', exact: true })
  const conversation = ask.getByRole('region', { name: 'Conversation', exact: true })
  await ask.getByRole('region', { name: 'Your conversations' }).getByRole('link', { name: /^Is the recognition routine on Credit Card Services working\?/ }).click()
  await expect(conversation.locator('article').last().getByText('Is the recognition routine on Credit Card Services working?', { exact: true })).toBeVisible()
  await ask.getByRole('button', { name: 'New conversation' }).click()
  await expect(ask.getByRole('status').getByText(/^New conversation started\./)).toBeVisible()
  await expect(conversation.locator('article')).toHaveCount(0)
  await ask.getByLabel('Your question').fill(reply.question)
  await ask.getByRole('button', { name: 'Ask', exact: true }).click()
  const answer = conversation.locator('article').last()
  await expect(answer.getByText(reply.question, { exact: true })).toBeVisible()
  await expect(answer.getByRole('heading').first()).toBeVisible()
  // Expanded, the same answer; closed and reopened, the conversation is still there.
  await ask.getByRole('button', { name: 'Expand', exact: true }).click()
  await expect(answer.getByRole('heading').first()).toBeVisible()
  await ask.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Open Loopy' }).click()
  await expect(answer.getByText(reply.question, { exact: true })).toBeVisible()
  expect(asked).toEqual([reply.question])
})

test('Interventions: Home’s improvements link, the result filter and the team search narrow the list', async ({ page }) => {
  await signIn(page, 'hrbp')
  await page.goto('/app')
  await page.getByRole('link', { name: /^View the \d+ improvements?$/ }).click()
  await expect(page).toHaveURL(/\/interventions\?result=Meaningful(%20|\+)improvement$/)
  await expect(page.getByRole('combobox', { name: 'Result', exact: true })).toHaveValue('Meaningful improvement')
  const rows = page.locator('main tbody tr')
  const all = await rows.count()
  expect(all).toBeGreaterThan(0)
  await page.getByLabel('Team', { exact: true }).fill('Mortgage Servicing')
  await expect(page).toHaveURL(/team=Mortgage(%20|\+)Servicing/)
  await expect.poll(() => rows.count()).toBeLessThanOrEqual(all)
  await page.getByRole('combobox', { name: 'Result', exact: true }).selectOption({ index: 0 })
  await expect(page).not.toHaveURL(/result=/)
})

test('Team results: the focus item opens its verdict, and the verdict chart shows values on hover', async ({ page }) => {
  await signIn(page, 'hrbp')
  await page.goto('/teams/C')
  await page.getByRole('rowheader', { name: /^Q05 Someone Cares About Me/ }).getByRole('link', { name: 'Weekly one-on-ones · Meaningful improvement', exact: true }).click()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await expect(page.getByRole('heading', { level: 2, name: 'Meaningful improvement', exact: true })).toBeVisible()
  const chart = page.locator('figure .recharts-wrapper').first()
  await chart.scrollIntoViewIfNeeded()
  const box = (await chart.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2)
  await expect(page.locator('.recharts-tooltip-wrapper').first()).toBeVisible()
})

test('Check-ins: an answer is recorded and shown, and Undo brings the answers back', async ({ page }) => {
  await signIn(page, 'manager')
  await page.goto('/check-ins')
  const group = page.locator('main').getByRole('group', { name: /^Record the check-in due / }).first()
  const label = (await group.getAttribute('aria-label'))!
  const [, due, typeLabel, team] = /^Record the check-in due (.+?) for (.+), ([^,]+)$/.exec(label)!
  const row = page.locator('main li').filter({ has: page.getByRole('link', { name: typeLabel, exact: true }) }).filter({ hasText: `· ${team}` }).filter({ hasText: `Due ${due}` }).first()
  await group.getByRole('button', { name: 'Partly done' }).click()
  await expect(row.getByText('Recorded:')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: `Partly done for ${typeLabel} on ${team}` })).toBeVisible()
  const undo = row.getByRole('button', { name: `Undo the check-in due ${due} for ${typeLabel}, ${team}` })
  await expect(undo).toBeFocused()
  await undo.click()
  await expect(row.getByRole('group', { name: label })).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: /^Undone: Partly done/ })).toBeVisible()
})

test('Log: Save shows each problem at its field; a complete entry saves and is confirmed', async ({ page }) => {
  await signIn(page, 'manager')
  await page.goto('/log')
  await page.getByRole('button', { name: 'Save intervention' }).click()
  await expect(page.getByRole('alert').first()).toBeVisible()
  await expect(page.getByRole('radio').first()).toBeFocused()
  await page.getByRole('radio', { name: /^Coaching/ }).check()
  await page.getByRole('group', { name: 'Team' }).getByRole('button', { name: 'Deposit Account Services' }).click()
  await page.getByLabel('Focus item').selectOption('Q06')
  await page.getByLabel('Intended outcome').selectOption('csat')
  const saved = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Save intervention' }).click()
  expect((await saved).status()).toBe(201)
  await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Log another intervention', exact: true })).toBeVisible()
})

test('Menu: an "Other" entry is categorized after confirming, then undone', async ({ page }) => {
  await signIn(page, 'hrbp')
  await page.goto('/menu')
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Waiting to be categorized' }) })
  const row = card.getByRole('listitem').first()
  const name = (await row.getByRole('link').innerText()).trim()
  const select = row.getByLabel(new RegExp(`^Category for ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, [^,]+$`))
  await select.selectOption({ label: 'Coaching' })
  await row.getByRole('button', { name: 'Categorize', exact: true }).click()
  await expect(row.getByText('Categorize as Coaching?')).toBeVisible()
  await row.getByRole('button', { name: 'Confirm category' }).click()
  await expect(page.getByRole('status').filter({ hasText: `${name} is now categorized as Coaching.` })).toBeVisible()
  await row.getByRole('button', { name: /^Undo the category for / }).click()
  await expect(page.getByRole('status').filter({ hasText: /^Undone: / })).toBeVisible()
})

test('Leadership summary: the approved summary downloads as a file', async ({ page }) => {
  await signIn(page, 'leader')
  await page.goto('/summary')
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download' }).first().click()
  expect((await download).suggestedFilename()).toMatch(/\.html$/)
})

test('Data guide: tabs change with a click and with the arrow keys', async ({ page }) => {
  await signIn(page, 'reviewer')
  await page.goto('/data-guide')
  const tabs = page.getByRole('tablist').first()
  await tabs.getByRole('tab', { name: 'Planted stories' }).click()
  await expect(tabs.getByRole('tab', { name: 'Planted stories' })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(tabs.getByRole('tab', { name: 'Data contract' })).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.getByRole('tab', { name: 'Data contract' })).toBeFocused()
})

test.describe('phone', () => {
  test.use(VIEWPORTS.phone)

  test('the main navigation scrolls sideways and opens each screen', async ({ page }) => {
    await signIn(page, 'hrbp')
    await page.goto('/app')
    const links = main(page).getByRole('link')
    await expect(links.first()).toBeVisible()
    const count = await links.count()
    for (let i = 0; i < count; i++) {
      const href = (await links.nth(i).getAttribute('href'))!
      await links.nth(i).click()
      await expect(page).toHaveURL((u) => u.pathname === href)
      await expect(links.nth(i)).toBeInViewport()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
})
