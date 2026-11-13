// The top bar (the workspace, the synthetic-data label, Help and the demo role) is there for the demo, so it can go (the
// owner's request of November 5, 2026, D167): an arrow at its end hides it, a tab hanging under the header's right end
// brings it back, and this browser remembers the choice for the account. The covering Ask view's strip, the bar's copy
// there, follows it.
import { expect, signIn, test } from './fixtures'

const headerHeight = (page: import('@playwright/test').Page) => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')))

test('the demo bar hides with its arrow and comes back with the tab under the header, and the choice holds across pages and reloads', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/app')
  const role = page.getByLabel('Demo role')
  const hide = page.getByRole('button', { name: 'Hide demo bar' })
  const show = page.getByRole('button', { name: 'Show demo bar' })
  // Shown at first.
  await expect(role).toBeVisible()
  await expect(hide).toHaveAttribute('aria-expanded', 'true')
  await expect(show).toHaveCount(0)

  await hide.click()
  await expect(role).toHaveCount(0)
  await expect(page.getByText('Synthetic data', { exact: true })).toHaveCount(0)
  // Focus moves to the tab, the control that brings the bar back.
  await expect(show).toBeFocused()
  await expect(show).toHaveAttribute('aria-expanded', 'false')
  // The tab hangs from the header's bottom edge at its right end, under the account menu, at least 24 by 24 px.
  const tab = (await show.boundingBox())!
  expect(Math.abs(tab.y - (await headerHeight(page))), 'the tab starts at the header’s bottom edge').toBeLessThanOrEqual(1)
  const menu = (await page.getByRole('button', { name: /^JE, / }).boundingBox())!
  expect(Math.abs(tab.x + tab.width - (menu.x + menu.width)), 'the tab ends where the header’s last control does').toBeLessThanOrEqual(1)
  expect(Math.min(tab.width, tab.height), 'the tab is under 24 by 24 px').toBeGreaterThanOrEqual(24)

  // Another page and a reload keep it hidden.
  await page.goto('/interventions')
  await expect(show).toBeVisible()
  await expect(role).toHaveCount(0)
  await page.reload()
  await expect(show).toBeVisible()
  await expect(role).toHaveCount(0)

  // The tab brings it back, with focus on the arrow that hides it again; a reload keeps it shown.
  await show.click()
  await expect(role).toBeVisible()
  await expect(hide).toBeFocused()
  await expect(show).toHaveCount(0)
  await page.reload()
  await expect(role).toBeVisible()
})

test('while the demo bar is hidden, the Ask window opens below its tab and the tab scrolls away under the header', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/app')
  await page.getByRole('button', { name: 'Hide demo bar' }).click()
  const show = page.getByRole('button', { name: 'Show demo bar' })
  const tab = (await show.boundingBox())!

  // The compact window keeps clear of the tab, as it does of the header.
  await page.getByRole('button', { name: 'Open Loopy' }).click()
  const ask = page.getByRole('dialog', { name: 'Loopy', exact: true })
  await expect(ask).toBeVisible()
  // The window keeps its 24 px gap under the tab, as under the header (--chrome-top counts the tab).
  expect((await ask.boundingBox())!.y - (tab.y + tab.height), 'the gap between the tab and the Ask window').toBeGreaterThanOrEqual(24)
  // The covering view's strip, the demo bar's copy, is hidden with it: its Help link, and any Synthetic data label but
  // the window's own, under the question box (X15).
  // Exact since S6b: an HR business partner's starter "Results by next step: expand or discontinue" also holds the word.
  await ask.getByRole('button', { name: 'Expand', exact: true }).click()
  await expect(ask.getByRole('button', { name: 'Collapse' })).toBeVisible()
  await expect(ask.locator('form').getByText('Synthetic data', { exact: true })).toBeVisible()
  await expect(ask.getByRole('link', { name: 'Help' })).toHaveCount(0)
  await expect(ask.getByText('Synthetic data', { exact: true }).filter({ visible: true })).toHaveCount(1)
  await ask.getByRole('button', { name: 'Close' }).click()
  await expect(ask).toBeHidden()

  // Scrolled down the page, the tab has gone with the page's top, under the sticky header.
  await page.mouse.move(700, 600)
  await page.mouse.wheel(0, 800)
  await expect(show).not.toBeInViewport()
  await page.mouse.wheel(0, -2000)
  await expect(show).toBeInViewport()
})

test('the covering Ask view shows the demo bar’s strip while the bar is shown', async ({ page }) => {
  await signIn(page, 'jordan')
  // /ask opens the widget expanded over Home (D165).
  await page.goto('/ask')
  const ask = page.getByRole('dialog', { name: 'Loopy', exact: true })
  await expect(ask.getByRole('button', { name: 'Collapse' })).toBeVisible()
  // The strip carries Help; the window's one Synthetic data label is its own, under the question box (X15).
  const help = ask.getByRole('link', { name: 'Help' })
  await expect(help).toBeVisible()
  await expect(help.locator('..').getByText('Synthetic data', { exact: true })).toHaveCount(0)
  await expect(ask.locator('form').getByText('Synthetic data', { exact: true })).toBeVisible()
  await expect(ask.getByText('Synthetic data', { exact: true }).filter({ visible: true })).toHaveCount(1)
})

for (const width of [540, 600]) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 800 } })
    test('the hide arrow stays clear of the role switch, with or without Switch', async ({ page }) => {
      await signIn(page, 'jordan')
      await page.goto('/app')
      const arrow = page.getByRole('button', { name: 'Hide demo bar' })
      const role = page.getByLabel('Demo role')
      const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
      expect(apart((await arrow.boundingBox())!, (await role.boundingBox())!), 'the arrow covers the Demo role select').toBe(true)
      await role.selectOption({ label: 'Leader' })
      const switchButton = page.getByRole('button', { name: 'Switch', exact: true })
      await expect(switchButton).toBeVisible()
      expect(apart((await arrow.boundingBox())!, (await switchButton.boundingBox())!), 'the arrow covers Switch').toBe(true)
      expect(apart((await arrow.boundingBox())!, (await role.boundingBox())!), 'the arrow covers the Demo role select').toBe(true)
    })
  })
}

// From 640 px to lg the bar can wrap too, when the workspace name, Help and the role switch fill its row: the hide arrow
// keeps the first row's end, beside Help, and never takes a row of its own (the 2026-11-07 UI pass).
for (const width of [768, 900]) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 800 } })
    test('the hide arrow keeps the first row’s end, beside Help and clear of the role switch', async ({ page }) => {
      await signIn(page, 'jordan')
      await page.goto('/app')
      const bar = page.locator('#demo-bar')
      const arrow = (await bar.getByRole('button', { name: 'Hide demo bar' }).boundingBox())!
      const help = (await bar.getByRole('link', { name: 'Help' }).boundingBox())!
      const role = (await page.getByLabel('Demo role').boundingBox())!
      const middle = (b: { y: number; height: number }) => b.y + b.height / 2
      expect(Math.abs(middle(arrow) - middle(help)), 'the arrow sits on Help’s row').toBeLessThanOrEqual(2)
      const edge = (await bar.boundingBox())!
      expect(Math.abs(edge.x + edge.width - 24 - (arrow.x + arrow.width)), 'the arrow ends at the 24 px gutter').toBeLessThanOrEqual(1)
      const apart = (a: typeof arrow, b: typeof arrow) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
      expect(apart(arrow, role), 'the arrow covers the Demo role select').toBe(true)
      expect(apart(arrow, help), 'the arrow covers Help').toBe(true)
      // With room for every item, the bar keeps its one 36 px row (at 768 its fit depends on the font's width).
      if (width >= 900) expect(edge.height, 'the demo bar takes a second row').toBeLessThanOrEqual(37)
    })
  })
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('the tab sits under the header’s right end and the page stays its width', async ({ page }) => {
    await signIn(page, 'jordan')
    await page.goto('/app')
    await page.getByRole('button', { name: 'Hide demo bar' }).click()
    const tab = (await page.getByRole('button', { name: 'Show demo bar' }).boundingBox())!
    expect(Math.abs(tab.y - (await headerHeight(page))), 'the tab starts at the header’s bottom edge').toBeLessThanOrEqual(1)
    expect(tab.x + tab.width, 'the tab keeps the 24 px gutter').toBeLessThanOrEqual(390 - 24 + 1)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `the page is ${overflow}px wider than the screen`).toBeLessThanOrEqual(1)
  })
})
