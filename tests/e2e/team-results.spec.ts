// Team results (FR-15) beside the verdict: the change column names last quarter, a disclosure under the items says
// how verdicts compare (PRD Section 7), and the current focus item links to its intervention's result. The team
// list reads out how many teams its filters leave (WCAG 4.1.3).
import { expect, signIn, test } from './fixtures'

test('the team list reads out how many teams a filter or search leaves, or that none match', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/teams')
  const cards = page.locator('main a[href^="/teams/"]')
  await expect(cards.first()).toBeVisible()
  // The list's status line, in main: the toast's polite live region is not this list's.
  const status = page.locator('main div[aria-live="polite"][aria-atomic="true"]')
  await expect(status).toHaveText('')
  const search = page.getByLabel('Team', { exact: true })
  await search.fill('Mortgage Servicing')
  await expect(status).toHaveText(/^\d+ teams? shown$/)
  await expect(cards).toHaveCount(Number(/^\d+/.exec((await status.textContent())!)![0]))
  await search.fill('Team XYZ')
  await expect(status).toHaveText('No teams match these filters')
  await page.getByRole('button', { name: 'Show all teams' }).click()
  await expect(status).toHaveText(/^\d+ teams shown$/)
})

test('Mortgage Servicing names the change column, says how verdicts compare, and links its focus item to the verdict', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/teams/C')
  await expect(page.getByRole('columnheader', { name: /^change since q\d \d{4}\s+\(last quarter\)$/i })).toBeVisible()
  // PRD Section 7's wording (FR-05), inside the closed How verdicts compare disclosure (D193).
  await page.getByText('How verdicts compare', { exact: true }).click()
  await expect(page.getByText('Verdicts compare each after quarter with the same season’s baseline quarter, and at Tier 3 with similar teams.', { exact: true })).toBeVisible()
  const focus = page.getByRole('rowheader', { name: /^Q05 Someone Cares About Me/ })
  await expect(focus.getByText('Current focus item', { exact: true })).toBeVisible()
  await focus.getByRole('link', { name: 'Weekly one-on-ones · Meaningful improvement', exact: true }).click()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await expect(page.getByRole('heading', { level: 2, name: 'Meaningful improvement', exact: true })).toBeVisible()
})
