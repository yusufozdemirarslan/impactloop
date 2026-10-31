// Check-ins (FR-03): the three answers look alike, a recorded check-in stays in place with its answer and
// Undo, the confirmation names it, and Undo brings the answers back. Overdue work leads, with the upcoming
// check-ins waiting under their count.
import { expect, signIn, test } from './fixtures'

test('a manager records a check-in, sees what was recorded, and undoes it', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/check-ins')
  const main = page.locator('main')
  const upcoming = main.locator('details').filter({ hasText: 'Next check-ins' })
  await expect(upcoming.locator('summary')).toContainText('due in the next two weeks')
  await expect(upcoming).not.toHaveAttribute('open')

  const group = main.getByRole('group', { name: /^Record the check-in for/ }).first()
  const label = (await group.getAttribute('aria-label'))!
  const [, typeLabel, team] = /^Record the check-in for (.+), (Team \w+)$/.exec(label)!
  // No answer is styled as the expected one.
  const styles = await group.getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.className))
  expect(styles).toHaveLength(3)
  expect(new Set(styles).size).toBe(1)

  const row = main.locator('li').filter({ has: page.getByRole('link', { name: typeLabel, exact: true }) }).filter({ hasText: `· ${team}` }).first()
  await group.getByRole('button', { name: 'Partly done' }).click()
  await expect(row.getByText('Recorded:')).toBeVisible()
  await expect(row).toContainText('Partly done')
  await expect(page.getByRole('status').filter({ hasText: `Partly done for ${typeLabel} on ${team}` })).toBeVisible()

  await row.getByRole('button', { name: /^Undo/ }).click()
  await expect(row.getByRole('group', { name: label })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: /^Undone: Partly done/ })).toBeVisible()
})
