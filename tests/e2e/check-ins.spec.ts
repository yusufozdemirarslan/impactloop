// Check-ins (FR-03): the three answers look alike, a recorded check-in stays in place with its answer and
// Undo, the confirmation names it, and Undo brings the answers back, with focus following each step. Overdue
// work leads, with the upcoming check-ins waiting under their count. Each run undoes what it records.
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures'

async function recordAndUndo(page: Page) {
  await signIn(page, 'sam')
  await page.goto('/check-ins')
  const main = page.locator('main')
  const upcoming = main.locator('details').filter({ hasText: 'Next check-ins' })
  await expect(upcoming.locator('summary')).toContainText('due in the next two weeks')
  await expect(upcoming).not.toHaveAttribute('open')

  const group = main.getByRole('group', { name: /^Record the check-in due / }).first()
  const label = (await group.getAttribute('aria-label'))!
  // Each name carries its due date, since one intervention can have several check-ins due.
  const [, due, typeLabel, team] = /^Record the check-in due (.+?) for (.+), (Team \w+)$/.exec(label)!
  // No answer is styled as the expected one.
  const styles = await group.getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.className))
  expect(styles).toHaveLength(3)
  expect(new Set(styles).size).toBe(1)

  const row = main.locator('li').filter({ has: page.getByRole('link', { name: typeLabel, exact: true }) }).filter({ hasText: `· ${team}` }).filter({ hasText: `Due ${due}` }).first()
  await group.getByRole('button', { name: 'Partly done' }).click()
  await expect(row.getByText('Recorded:')).toBeVisible()
  await expect(row).toContainText('Partly done')
  await expect(page.getByRole('status').filter({ hasText: `Partly done for ${typeLabel} on ${team}` })).toBeVisible()
  const undo = row.getByRole('button', { name: `Undo the check-in due ${due} for ${typeLabel}, ${team}` })
  await expect(undo).toBeFocused()

  await undo.click()
  const answers = row.getByRole('group', { name: label })
  await expect(answers).toBeVisible()
  await expect(answers).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: /^Undone: Partly done/ })).toBeVisible()
}

test('a manager records a check-in, sees what was recorded, and undoes it', async ({ page }) => recordAndUndo(page))

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('a manager records and undoes a check-in on a phone', async ({ page }) => recordAndUndo(page))

  // A11Y-09 (WCAG 2.4.11): the confirmation sits fixed at the bottom of the window, so a check-in recorded there must not
  // leave its Undo, which takes focus, under it.
  test('the confirmation never covers the Undo that takes focus at the bottom of the screen', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/check-ins')
    const main = page.locator('main')
    // The lowest check-in on the page, brought to the bottom edge of the window, where the confirmation appears.
    const group = main.getByRole('group', { name: /^Record the check-in due / }).last()
    await expect(group).toBeVisible()
    const label = (await group.getAttribute('aria-label'))!
    await group.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().bottom - window.innerHeight + 8))
    expect(await group.evaluate((el) => window.innerHeight - el.getBoundingClientRect().bottom)).toBeLessThan(40)

    // "Not done" keeps the recorded answer and Undo on one line, so Undo takes the answers' place at the bottom.
    await group.getByRole('button', { name: 'Not done' }).click()
    const undo = main.getByRole('button', { name: label.replace(/^Record/, 'Undo') })
    await expect(undo).toBeFocused()
    const toast = page.getByRole('status').filter({ hasText: /^Recorded/ })
    await expect(toast).toBeVisible()
    const [u, t] = [(await undo.boundingBox())!, (await toast.boundingBox())!]
    expect(u.y + u.height, 'Undo ends above the confirmation').toBeLessThanOrEqual(t.y)

    await undo.click()
    await expect(main.getByRole('group', { name: label })).toBeFocused()
    await expect(page.getByRole('status').filter({ hasText: /^Undone: Not done/ })).toBeVisible()
  })
})
