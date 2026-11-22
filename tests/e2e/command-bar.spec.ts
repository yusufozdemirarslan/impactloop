// S11 in the browser. P4 phase 2: Ctrl+K (Cmd+K on a Mac) opens a bar that goes to a page by Loopy's Go rules, used here by
// keyboard alone at a computer's and a phone's width: a combobox in a modal dialog, focus kept in it and given back,
// Escape closing it and never Loopy behind it, only pages the role may open, and no model call (Ask is paused here). J2:
// the links guide on the Library's Measures and methods tab, for HR business partners only. Every new state passes axe at
// both widths with no exceptions.
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { BAR_TEXT, GO_TEXT } from '../../src/lib/commands'
import { expect, signIn, test } from './fixtures'

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const SIZES = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } }
const KEY = 'ControlOrMeta+k'
const bar = (page: Page) => page.getByRole('dialog', { name: BAR_TEXT.title, exact: true })
const box = (page: Page) => bar(page).getByRole('combobox', { name: BAR_TEXT.title, exact: true })
const choice = (page: Page, name: string) => bar(page).getByRole('option', { name, exact: true })
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })

async function axe(page: Page, what: string, include?: string) {
  const builder = new AxeBuilder({ page }).withTags(WCAG)
  const found = (await (include ? builder.include(include) : builder).analyze()).violations
  expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), what).toEqual([])
}

/** Requests that reach the model (Ask and the Log form's AI fill). */
function countModelCalls(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && (path === '/api/ask' || path === '/api/ask/log-request' || path === '/api/interventions/parse')) sent.push(path)
  })
  return sent
}

/** Replaces the bar's words by keyboard. */
async function retype(page: Page, words: string) {
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(words)
}

/** Whether the app took the last key press as its own (a listener added after the app's sees the result). */
async function watchKeys(page: Page) {
  await page.evaluate(() => window.addEventListener('keydown', (e) => ((window as unknown as { taken: boolean }).taken = e.defaultPrevented)))
}
const taken = (page: Page) => page.evaluate(() => (window as unknown as { taken?: boolean }).taken)

for (const [size, viewport] of Object.entries(SIZES))
  test.describe(`P4 command bar, ${size}`, () => {
    test.use({ viewport })

    test('opens with the keys, goes to a page by keyboard alone with no AI while Ask is paused, keeps focus and gives it back', async ({ page }) => {
      await page.route('**/api/ai/status', (r) => r.fulfill({ json: { paused: true, reason: 'limit' } }))
      await signIn(page, 'sam')
      const model = countModelCalls(page)
      await page.goto('/app')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      // The first Tab stop holds focus when the keys are pressed, and has it back after.
      await page.keyboard.press('Tab')
      const skip = page.getByRole('link', { name: 'Skip to content', exact: true })
      await expect(skip).toBeFocused()

      await page.keyboard.press(KEY)
      await expect(box(page)).toBeFocused()
      await expect(box(page)).toHaveAttribute('aria-expanded', 'false')
      await page.keyboard.type('Mortgage Servicing')
      const results = choice(page, 'Open Team results for Mortgage Servicing')
      const list = choice(page, 'Open Mortgage Servicing’s interventions')
      await expect(results).toHaveAttribute('aria-selected', 'true')
      await expect(box(page)).toHaveAttribute('aria-expanded', 'true')
      await expect(box(page)).toHaveAttribute('aria-activedescendant', (await results.getAttribute('id'))!)
      await page.keyboard.press('ArrowDown')
      await expect(list).toHaveAttribute('aria-selected', 'true')
      await expect(results).toHaveAttribute('aria-selected', 'false')
      await expect(box(page)).toHaveAttribute('aria-activedescendant', (await list.getAttribute('id'))!)
      await page.keyboard.press('ArrowDown')
      await expect(results).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('ArrowUp')
      await expect(list).toHaveAttribute('aria-selected', 'true')
      // Focus stays in the bar until Escape or a choice.
      await page.keyboard.press('Tab')
      await expect(box(page)).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(box(page)).toBeFocused()
      await axe(page, `the bar with choices, ${size}`, 'dialog')
      await page.keyboard.press('Escape')
      await expect(bar(page)).toHaveCount(0)
      await expect(skip).toBeFocused()
      await expect(page).toHaveURL(/\/app$/)

      // Enter opens the highlighted page, whose title takes focus as after a link.
      await page.keyboard.press(KEY)
      await page.keyboard.type('Mortgage Servicing')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/interventions\?teamId=C$/)
      await expect(bar(page)).toHaveCount(0)
      await expect(page.getByRole('heading', { level: 1 })).toBeFocused()

      // Only what Sam may open: another team, an entry not in his list, a screen his role lacks, and a question that names
      // none of his pages give none.
      await page.keyboard.press(KEY)
      for (const words of ['Card Fraud Detection', 'IL-9999', 'Leadership summary', 'Show the engagement trend for Card Fraud Detection']) {
        await retype(page, words)
        await expect(bar(page).getByText(BAR_TEXT.none, { exact: true }), words).toBeVisible()
        await expect(bar(page).getByRole('option')).toHaveCount(0)
        await expect(box(page)).toHaveAttribute('aria-expanded', 'false')
      }
      await axe(page, `the bar with no match, ${size}`, 'dialog')
      // X14: words with a verb the bar does not read still offer the pages they name, and "log ..." the Log page.
      await retype(page, 'Show the engagement trend for Mortgage Servicing')
      await expect(choice(page, 'Open Team results for Mortgage Servicing')).toBeVisible()
      await retype(page, 'stop IL-1050')
      await expect(choice(page, 'Open IL-1050')).toBeVisible()
      await retype(page, 'log coaching for team c')
      await expect(bar(page).getByRole('option').first()).toHaveAccessibleName('Open Log intervention')
      await expect(choice(page, 'Open Mortgage Servicing’s interventions')).toBeVisible()
      // An entry in his own list.
      await retype(page, 'IL-1050')
      await expect(choice(page, 'Open IL-1050')).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/interventions\/IL-1050$/)
      expect(model).toEqual([])
    })
  })

test('a selection dragged out of the field keeps the bar open; a press outside or Close shuts it (D197)', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/app')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press(KEY)
  await expect(box(page)).toBeFocused()
  await page.keyboard.type('Mortgage Servicing')
  // Pressed in the field and released on the backdrop above the bar.
  const field = (await box(page).boundingBox())!
  await page.mouse.move(field.x + field.width - 4, field.y + field.height / 2)
  await page.mouse.down()
  await page.mouse.move(8, 8)
  await page.mouse.up()
  await expect(box(page)).toHaveValue('Mortgage Servicing')
  await page.mouse.click(8, 8)
  await expect(bar(page)).toHaveCount(0)
  await page.keyboard.press(KEY)
  await bar(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(bar(page)).toHaveCount(0)
})

test('Loopy’s Go links name the keys on a computer; Escape is the bar’s, so Loopy stays open and its box has focus back', async ({ page }) => {
  await page.setViewportSize(SIZES.desktop)
  await signIn(page, 'sam')
  await page.goto('/app')
  await page.getByRole('button', { name: /^Open Loopy/ }).click()
  const question = widget(page).getByLabel('Your question', { exact: true })
  await question.fill('open Mortgage Servicing')
  await question.press('Enter')
  await expect(widget(page).getByText(GO_TEXT.bar, { exact: true })).toBeVisible()
  await question.focus()
  await page.keyboard.press(KEY)
  await expect(box(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(bar(page)).toHaveCount(0)
  await expect(widget(page)).toBeVisible()
  await expect(question).toBeFocused()
  // Expanded, Loopy covers the page and the keys stay the browser's, so its Go links name no keys.
  await widget(page).getByRole('button', { name: 'Expand', exact: true }).click()
  await expect(widget(page).getByText(GO_TEXT.intro, { exact: true })).toBeVisible()
  await expect(widget(page).getByText(GO_TEXT.bar, { exact: true })).toHaveCount(0)
})

test('Back closes the bar, which belongs to the page it was opened on', async ({ page }) => {
  await page.setViewportSize(SIZES.desktop)
  await signIn(page, 'sam')
  await page.goto('/app')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // In-app moves, so Back stays in the app, as a person's Back would.
  await page.keyboard.press(KEY)
  await page.keyboard.type('check-ins')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/check-ins/)
  // The screen's code loads on its first visit (D197): the bar is opened on Check-ins once it shows.
  await expect(page.getByRole('heading', { level: 1, name: 'Did we do what we said we would?' })).toBeVisible()
  await page.keyboard.press(KEY)
  await expect(box(page)).toBeFocused()
  await page.goBack()
  await expect(page).toHaveURL(/\/app$/)
  await expect(bar(page)).toHaveCount(0)
})

test('while Loopy covers a phone’s screen the keys stay the browser’s, and its Go links name no keys there', async ({ page }) => {
  await page.setViewportSize(SIZES.phone)
  await signIn(page, 'sam')
  await page.goto('/app')
  await page.getByRole('button', { name: /^Open Loopy/ }).click()
  const question = widget(page).getByLabel('Your question', { exact: true })
  await question.focus()
  await watchKeys(page)
  await page.keyboard.press(KEY)
  expect(await taken(page)).toBe(false)
  await page.keyboard.type('open Mortgage Servicing')
  await expect(question).toHaveValue('open Mortgage Servicing')
  await expect(bar(page)).toHaveCount(0)
  await question.press('Enter')
  await expect(widget(page).getByText(GO_TEXT.intro, { exact: true })).toBeVisible()
  await expect(widget(page).getByText(GO_TEXT.bar, { exact: true })).toBeHidden()
})

test('for a role other than HR business partner or manager, the keys open nothing', async ({ page }) => {
  await signIn(page, 'avery')
  await page.goto('/app')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await watchKeys(page)
  await page.keyboard.press(KEY)
  expect(await taken(page)).toBe(false)
  await expect(bar(page)).toHaveCount(0)
})

test('J2: the Library’s Measures and methods tab lists the links into ImpactLoop for HR business partners only', async ({ page, baseURL }) => {
  await signIn(page, 'jordan')
  await page.goto('/library?tab=measures')
  const guide = page.getByRole('region', { name: 'Links into ImpactLoop', exact: true })
  await expect(guide).toBeVisible()
  // The link shapes wait in a closed disclosure under the guide's one-line intro (LMA-08).
  await guide.locator('summary', { hasText: 'Link shapes and tips' }).click()
  const origin = new URL(baseURL!).origin
  for (const shape of ['/ask?q=<request>', '/ask?mode=log&q=<description>', '/log?team=G&type=Coaching&focus=Q05&outcome=turnover', '/interventions/IL-1050'])
    await expect(guide.getByText(origin + shape, { exact: true })).toBeVisible()
  for (const size of Object.values(SIZES)) {
    await page.setViewportSize(size)
    await expect(guide).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll').toBe(true)
    await axe(page, `the Library with the links guide at ${size.width} px`)
  }
})

test('J2: a manager’s Measures and methods tab has no links guide', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/library?tab=measures')
  await expect(page.getByRole('tabpanel', { name: 'Measures and methods' }).getByRole('heading', { level: 2 }).first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'Links into ImpactLoop' })).toHaveCount(0)
})
