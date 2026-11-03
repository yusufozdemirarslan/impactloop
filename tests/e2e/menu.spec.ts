// "Other" entries (FR-01, R-15): categorizing asks for confirmation first, the row then stays with Undo, and Undo
// puts the entry back in the waiting list, with focus following each step. Each run undoes what it categorizes.
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures'

async function categorizeAndUndo(page: Page) {
  await signIn(page, 'jordan')
  await page.goto('/menu')
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Waiting to be categorized' }) })
  const row = card.getByRole('listitem').first()
  const name = (await row.getByRole('link').innerText()).trim()
  // The labels also name the team (the row's second line starts with it): one entry logged for several teams is listed once per team.
  const team = (await row.locator('p').nth(1).innerText()).split(' · ')[0].trim()
  const select = row.getByLabel(`Category for ${name}, ${team}`, { exact: true })
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/categorize')) posts.push(new URL(r.url()).pathname)
  })
  await select.selectOption('Coaching')
  await row.getByRole('button', { name: 'Categorize', exact: true }).click()
  // Nothing is saved until the category is confirmed.
  await expect(row.getByText('Categorize as Coaching?')).toBeVisible()
  await expect(row.getByRole('button', { name: 'Confirm category' })).toBeFocused()
  // The confirmation fits the screen: only the options table scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  await row.getByRole('button', { name: 'Cancel' }).click()
  await expect(select).toBeFocused()
  expect(posts).toEqual([])

  await row.getByRole('button', { name: 'Categorize', exact: true }).click()
  await row.getByRole('button', { name: 'Confirm category' }).click()
  await expect(row.getByText('Categorized as')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: `${name} is now categorized as Coaching.` })).toBeVisible()
  const undo = row.getByRole('button', { name: `Undo the category for ${name}, ${team}`, exact: true })
  await expect(undo).toBeFocused()

  await undo.click()
  await expect(page.getByRole('status').filter({ hasText: `Undone: ${name} on ${team} is no longer categorized as Coaching.` })).toBeVisible()
  await expect(select).toHaveValue('')
  await expect(select).toBeFocused()
  expect(posts.map((p) => p.split('/').pop())).toEqual(['categorize', 'undo'])
}

test('an HR business partner confirms a category for an "Other" entry, then undoes it', async ({ page }) => categorizeAndUndo(page))

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('an HR business partner confirms and undoes a category on a phone', async ({ page }) => categorizeAndUndo(page))
})

test('a Needs attention item opens Menu at its entry, marked, with focus on it', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/menu?entry=IL-1016')
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Waiting to be categorized' }) })
  const marked = card.locator('li[aria-current="true"]')
  await expect(marked).toHaveCount(1)
  await expect(marked.getByRole('link')).toHaveAttribute('href', '/interventions/IL-1016')
  await expect(marked.getByRole('link')).toBeFocused()
})
