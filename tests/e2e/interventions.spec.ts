// Decision-ready lists (FR-13): Home's improvements link opens exactly those interventions, the result
// filter and team search live in the URL, a Needs attention notice opens its check-ins, marked, and the logging
// tile opens the team dashboard that shows which teams logged.
import { expect, signIn, test } from './fixtures'

test('Home lists the meaningful improvements in one click, and the team search narrows them', async ({ page }) => {
  await signIn(page, 'jordan')
  const link = page.getByRole('link', { name: /^View the \d+ improvements?$/ })
  const count = Number(/\d+/.exec(await link.innerText())![0])
  expect(count).toBeGreaterThan(0)
  await link.click()
  await expect(page).toHaveURL(/\/interventions\?result=Meaningful(%20|\+)improvement$/)
  await expect(page.getByRole('combobox', { name: 'Result', exact: true })).toHaveValue('Meaningful improvement')
  const rows = page.locator('main tbody tr')
  await expect(rows).toHaveCount(count)
  // Each verdict shows its next step, so the list is ready to decide on without opening every row (F-05).
  for (const cell of await rows.locator('td:nth-child(6)').allInnerTexts()) {
    expect(cell).toContain('Meaningful improvement')
    expect(cell).toContain('Next step: ')
  }

  await page.getByLabel('Team', { exact: true }).fill('Team C')
  await expect(page).toHaveURL(/team=Team(%20|\+)C/)
  const teams = new Set((await rows.locator('td:first-child > span').allInnerTexts()).map((t) => t.trim()))
  expect([...teams].every((t) => t === 'Team C' || t === 'Team CC'), [...teams].join(', ')).toBe(true)
  expect(teams.has('Team C')).toBe(true)
  // The filters survive a reload, so the list can be shared as a link.
  await page.reload()
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue('Team C')
  await expect(page.getByRole('combobox', { name: 'Result', exact: true })).toHaveValue('Meaningful improvement')
  // The main navigation opens the whole list again: the team search follows the address.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Interventions', exact: true }).click()
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue('')
  await page.goBack()
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue('Team C')
})

test('Home counts its to-do list in items, keeping "notices" for the bell', async ({ page }) => {
  await signIn(page, 'jordan')
  const n = (await (await page.request.get('/api/dashboard')).json()).notices.length
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Needs attention', exact: true }) })
  await expect(card.getByText(n === 1 ? '1 item' : `${n} items`, { exact: true })).toBeVisible()
  await expect(card.getByText(/notices?\b/i)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /notices/i })).toBeVisible()
})

test('a Needs attention row opens Check-ins at its intervention, marked and focused', async ({ page }) => {
  await signIn(page, 'sam')
  const notice = page.locator('main a[href^="/check-ins?intervention="]').first()
  const id = new URLSearchParams((await notice.getAttribute('href'))!.split('?')[1]).get('intervention')!
  await notice.click()
  await expect(page).toHaveURL(new RegExp(`/check-ins\\?intervention=${id}$`))
  const marked = page.locator('main li[data-highlight]')
  await expect(marked.first()).toBeVisible()
  await expect(marked.first()).toBeInViewport()
  for (const href of await marked.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) expect(href).toBe(`/interventions/${id}`)
  await expect(marked.first().getByRole('link')).toBeFocused()
})

test('the logging tile opens the team dashboard, which shows each team’s logging', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.getByRole('link', { name: 'See logging by team' }).click()
  await expect(page).toHaveURL(/\/#intervention-dashboard$/)
  const dashboard = page.locator('details#intervention-dashboard')
  await expect(dashboard).toHaveAttribute('open', '')
  await expect(dashboard.locator('summary')).toBeFocused()
  await expect(dashboard.getByRole('columnheader', { name: 'Logging' })).toBeVisible()
})
