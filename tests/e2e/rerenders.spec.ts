// Typing and loading redraw only what changes (UX-16): typing a question leaves the answers above it as drawn, typing a
// summary's wording leaves its charts as drawn, the team search writes the address once typing pauses (and never after a
// link has moved the list on), and Playbook keeps its results on screen while another outcome loads. Nothing here asks
// the model: the answer is a stored one, and the summary is served by the test.
import type { Locator } from '@playwright/test'
import { expect, signIn, test } from './fixtures'
import { serveDraftSummary, storeAnswer } from './helpers'

/**
 * React keeps each element's current props on the element itself, and a render that reaches the element gives it new
 * ones: watch() notes them, and redrawn() tells whether a render has reached the element since.
 */
const watch = (locator: Locator) =>
  locator.evaluate((el) => {
    const props = Object.entries(el).find(([key]) => key.startsWith('__reactProps$'))?.[1]
    if (!props) throw new Error('This element carries no React props.')
    const w = window as unknown as { watched?: WeakMap<Element, unknown> }
    w.watched ??= new WeakMap()
    w.watched.set(el, props)
  })
const redrawn = (locator: Locator) =>
  locator.evaluate((el) => (window as unknown as { watched: WeakMap<Element, unknown> }).watched.get(el) !== Object.entries(el).find(([key]) => key.startsWith('__reactProps$'))?.[1])

test('typing a question leaves the answers above it as they were drawn', async ({ page }) => {
  const question = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'
  const conversationId = await storeAnswer('jordan', question)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${conversationId}`)
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(question, { exact: true })).toBeVisible()
  const chip = answer.getByText('Synthetic data', { exact: true })
  const box = page.getByLabel('Your question')
  await watch(chip)
  await watch(box)
  await box.pressSequentially('Is Deposit Account Services on track')
  // The box is drawn again on every keystroke; the answer is not.
  expect(await redrawn(box)).toBe(true)
  expect(await redrawn(chip)).toBe(false)
})

test('typing a summary’s wording leaves its charts as they were drawn', async ({ page }) => {
  await signIn(page, 'jordan')
  await serveDraftSummary(page)
  await page.goto('/summary')
  await page.getByRole('button', { name: 'Edit wording' }).click()
  const intro = page.getByLabel('Intro wording')
  // Each chart's table of numbers, drawn with it.
  const charts = [page.getByRole('table', { name: 'Verdicts by intervention type' }), page.getByRole('table', { name: 'Voluntary turnover by quarter' })]
  for (const element of [intro, ...charts]) await watch(element)
  await intro.press('End')
  await intro.pressSequentially(' Each figure covers at least 4 teams.')
  expect(await redrawn(intro)).toBe(true)
  for (const chart of charts) expect(await redrawn(chart)).toBe(false)
})

test('the team search writes the address once typing pauses, and never after a link has moved the list on', async ({ page }) => {
  await signIn(page, 'jordan')
  // The page's own clock, which the test stops while the search is typed: on a busy machine the keys can arrive more than
  // the 300 ms pause apart in real time, but typing pauses only when the test moves the clock on (K4).
  await page.clock.install()
  await page.goto('/interventions')
  const search = page.getByLabel('Team', { exact: true })
  await expect(search).toBeVisible()
  // Counts the writes to the address: the box's own edits replace the history entry.
  await page.evaluate(() => {
    const w = window as unknown as { writes: number }
    const replace = history.replaceState.bind(history)
    w.writes = 0
    history.replaceState = (...args: Parameters<History['replaceState']>) => {
      w.writes++
      replace(...args)
    }
  })
  await page.clock.pauseAt(Date.now() + 5_000)
  await search.pressSequentially('Mortgage Servicing')
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => (window as unknown as { writes: number }).writes)).toBe(0)
  await page.clock.runFor(300)
  await expect(page).toHaveURL(/\/interventions\?team=Mortgage(%20|\+)Servicing$/)
  expect(await page.evaluate(() => (window as unknown as { writes: number }).writes)).toBe(1)
  await page.clock.resume()

  // A search typed, then the main navigation's link within the pause: the list opens without a search, and the write
  // that was waiting never brings it back.
  await page.evaluate(() => {
    const box = document.querySelector<HTMLInputElement>('main input[type="search"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'Deposit Account Services')
    box.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector<HTMLAnchorElement>('nav[aria-label="Main"] a[href="/interventions"]')!.click()
  })
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(search).toHaveValue('')
  await page.waitForTimeout(800)
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(search).toHaveValue('')
})

test('Playbook keeps its results on screen while another outcome loads, and is busy only meanwhile', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/playbook')
  const panel = page.getByRole('tabpanel', { name: 'Customer service' })
  const types = panel.getByRole('heading', { name: 'Intervention types', exact: true })
  await expect(types).toBeVisible()
  await expect(panel).not.toHaveAttribute('aria-busy')
  // Another outcome's results wait until the test lets them through.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname === '/api/playbook' && url.searchParams.get('outcome') !== 'all',
    async (route) => {
      await held
      await route.continue()
    },
  )
  await page.getByLabel('Intended outcome').selectOption({ index: 1 })
  await expect(panel).toHaveAttribute('aria-busy', 'true')
  await expect(types).toBeVisible()
  await expect(page.getByText('Loading the playbook…')).toHaveCount(0)
  release()
  await expect(panel).not.toHaveAttribute('aria-busy')
  await expect(types).toBeVisible()
})
