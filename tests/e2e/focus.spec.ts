// Keyboard focus after a page change (A11Y-01): a page change inside the app moves focus to the new page's title,
// which the browser title names (A11Y-02), Back does the same, and focus a page places itself (an entry it was opened
// at) or that the reader moved meanwhile stays where it is. A newly loaded page keeps the browser's own focus.
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures'

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' })

test('a page change inside the app moves focus to the new page’s title, and Back does too', async ({ page }) => {
  await signIn(page, 'jordan')
  const home = page.getByRole('heading', { level: 1, name: 'Interventions across your units' })
  await expect(home).toBeVisible()
  await expect(page).toHaveTitle('Home · ImpactLoop')
  await expect(home).not.toBeFocused()

  // Ask shows its title at once.
  await nav(page).getByRole('link', { name: 'Ask', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Ask about your interventions' })).toBeFocused()
  await expect(page).toHaveTitle('Ask · ImpactLoop')

  // Interventions loads its list first, and focus waits for the title.
  await nav(page).getByRole('link', { name: 'Interventions', exact: true }).click()
  const list = page.getByRole('heading', { level: 1, name: 'Logged interventions' })
  await expect(list).toBeFocused()
  await expect(page).toHaveTitle('Interventions · ImpactLoop')
  // The title holds focus only until it loses it: then it is out of the tab order again.
  await page.keyboard.press('Tab')
  await expect(list).not.toBeFocused()
  await expect(list).not.toHaveAttribute('tabindex')

  // A link on the page itself goes with the old page; the detail page's title takes focus, and the browser title its id.
  const link = page.locator('main tbody a[href^="/interventions/IL-"]').first()
  const id = (await link.getAttribute('href'))!.split('/').pop()!
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/interventions/${id}$`))
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page).toHaveTitle(`${id} · Interventions · ImpactLoop`)

  await page.goBack()
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(list).toBeFocused()
  await expect(page).toHaveTitle('Interventions · ImpactLoop')
  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await expect(home).toBeFocused()
  await expect(page).toHaveTitle('Home · ImpactLoop')
})

test('an entry a Needs attention item opens Menu at keeps its focus after the page change', async ({ page }) => {
  await signIn(page, 'jordan')
  const items = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Needs attention', exact: true }) })
  await expect(items).toBeVisible()
  const entry = items.locator('a[href^="/menu?entry="]').first()
  if (!(await entry.count())) await items.getByRole('button', { name: /^Show \d+ more$/ }).click()
  const id = new URLSearchParams((await entry.getAttribute('href'))!.split('?')[1]).get('entry')!
  await entry.click()
  await expect(page).toHaveURL(new RegExp(`/menu\\?entry=${id}$`))
  await expect(page).toHaveTitle('Menu · ImpactLoop')
  const marked = page.locator('main li[aria-current="true"]').getByRole('link')
  await expect(marked).toHaveAttribute('href', `/interventions/${id}`)
  await expect(marked).toBeFocused()
  await expect(page.getByRole('heading', { level: 1 })).not.toBeFocused()
})

test('focus the reader moves while the new page loads stays where the reader put it', async ({ page }) => {
  await signIn(page, 'jordan')
  // The list is held back, so the page is still loading when the reader moves on.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/interventions', async (route) => {
    await held
    await route.continue()
  })
  await nav(page).getByRole('link', { name: 'Interventions', exact: true }).click()
  await expect(page.getByText('Loading interventions…')).toBeVisible()
  const bell = page.getByRole('button', { name: /notices$/i })
  await bell.focus()
  release()
  await expect(page.getByRole('heading', { level: 1, name: 'Logged interventions' })).toBeVisible()
  await expect(page).toHaveTitle('Interventions · ImpactLoop')
  await expect(bell).toBeFocused()
})
