// Decision-ready lists (FR-13): Home's improvements link opens exactly those interventions, the result
// filter and team search live in the URL, and a Needs attention notice opens its check-ins, marked.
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
  for (const label of await rows.locator('td:nth-child(6)').allInnerTexts()) expect(label).toContain('Meaningful improvement')

  await page.getByLabel('Team', { exact: true }).fill('Team C')
  await expect(page).toHaveURL(/team=Team(%20|\+)C/)
  const teams = new Set((await rows.locator('td:first-child > span').allInnerTexts()).map((t) => t.trim()))
  expect([...teams].every((t) => t === 'Team C' || t === 'Team CC'), [...teams].join(', ')).toBe(true)
  expect(teams.has('Team C')).toBe(true)
  // The filters survive a reload, so the list can be shared as a link.
  await page.reload()
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue('Team C')
  await expect(page.getByRole('combobox', { name: 'Result', exact: true })).toHaveValue('Meaningful improvement')
})

test('a Needs attention notice opens Check-ins at its intervention, marked and focused', async ({ page }) => {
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
