// The Ask widget (D165): Ask lives in a floating window instead of a page of its own. A launcher at the bottom right of
// every screen of the roles that ask opens a compact window, which expands to cover the page with everything the Ask page
// showed and collapses or closes again; phones and short windows open it full screen. The launcher drags to either side
// and remembers its place, or moves from the window's Move menu. The conversation, a draft and a typed flag reason stay
// through every view and page change, and /ask with its old links (?c=, ?q=) opens the widget over the role's home.
// Nothing here asks the model: questions get the stored answer the live model gave (the parity fixture).
import AxeBuilder from '@axe-core/playwright'
import { test as unguarded, type Locator, type Page } from '@playwright/test'
import type { AgendaDto, CapabilitiesDto, ConversationsDto } from '../../shared/api'
import { BELL, expect, signIn, signOut, test } from './fixtures'
import { askQuestion, storeAnswer } from './helpers'

const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'
const DECLINED = 'Tell me a joke about bankers.'
const DRAFT = 'Is Deposit Account Services on track?'
const REASON = 'The comparison group looks too small.'
const LEAVE = 'Leave this page? Changes you have not saved will be lost.'
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const launcher = (page: Page) => page.getByRole('button', { name: /^Open Loopy/ })
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
/** The question box's button while Loopy answers: the spinner alone, named for it (D174). */
const busyButton = (page: Page) => widget(page).getByRole('button', { name: 'Loopy is answering', exact: true })
const bar = (page: Page, name: 'Move' | 'Expand' | 'Collapse' | 'Close') => widget(page).getByRole('button', { name, exact: true })
const conversation = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true })
const newest = (page: Page) => conversation(page).locator('article').last()
const box = (page: Page) => widget(page).getByLabel('Your question')
const askButton = (page: Page) => widget(page).getByRole('button', { name: 'Ask', exact: true })
const yours = (page: Page) => widget(page).getByRole('region', { name: 'Your conversations' })
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true })
const pageTitle = (page: Page) => page.locator('main h1')
const rect = async (l: Locator) => (await l.boundingBox())!
const isInert = (l: Locator) => l.evaluate((el) => !!el.closest('[inert]'))
/** The part of the window fixed boxes are placed in. */
const screen = (page: Page) => page.evaluate(() => ({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight }))
/** Where this browser keeps the launcher's place for the signed-in person, if anywhere. */
const placementStored = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith('impactloop.ask.launcher.')).map((k) => window.localStorage.getItem(k)))
/** Questions sent to the server. */
function questionsSent(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/ask') sent.push(r.url())
  })
  return sent
}

/**
 * Answers every question with the stored answer to QUESTION in the account's own conversation, listing what each request
 * sent, so a question asked in the widget gets the answer the live model gave without reaching it. Call once signed in.
 */
async function serveStoredAnswer(page: Page, key = 'jordan') {
  const id = await storeAnswer(key, QUESTION)
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()
  const bodies: Record<string, unknown>[] = []
  await page.route(
    (url) => url.pathname === '/api/ask',
    (route) => {
      bodies.push(route.request().postDataJSON())
      return route.fulfill({ json: turns.at(-1) })
    },
  )
  return { id, bodies }
}

/** Answers every dialog the page opens as `next` says, and lists it: a confirm by its message, any other by its type. */
function answerDialogs(page: Page) {
  const dialogs = { next: 'dismiss' as 'accept' | 'dismiss', seen: [] as string[] }
  page.on('dialog', async (dialog) => {
    dialogs.seen.push(dialog.type() === 'confirm' ? dialog.message() : dialog.type())
    await (dialogs.next === 'accept' ? dialog.accept() : dialog.dismiss())
  })
  return dialogs
}

/** Waits for the fonts a page is loading: Firefox logs a font download cut short by the next page as a console error. */
const fontsLoaded = (page: Page) => page.evaluate(() => document.fonts.ready.then(() => undefined))

const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

test('the launcher sits at the bottom right of every screen of the roles that ask, after the header, and Ask has left the top bar', async ({ page }) => {
  const reads: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.startsWith('/api/ask') || path === '/api/ai/status') reads.push(path)
  })
  await signIn(page, 'jordan')
  for (const path of ['/app', '/interventions', '/interventions/IL-1042', '/teams/C', '/playbook', '/library']) {
    await page.goto(path)
    await expect(launcher(page), path).toBeVisible()
    await expect(nav(page, 'Ask'), path).toHaveCount(0)
    // The screen's own code loads on its first visit (D197): its title shows once it has.
    await expect(page.locator('main h1'), path).toBeVisible()
    await fontsLoaded(page)
  }
  // A 60 px disc 24 px in from the corner, which says it opens a dialog.
  const { w, h } = await screen(page)
  expect(await rect(launcher(page))).toEqual({ x: w - 84, y: h - 84, width: 60, height: 60 })
  await expect(launcher(page)).toHaveAccessibleName('Open Loopy')
  await expect(launcher(page)).toHaveAttribute('aria-haspopup', 'dialog')
  // Nothing of Ask loads before someone opens it: its reads count against the API's budget.
  await expect(widget(page)).toHaveCount(0)
  expect(reads).toEqual([])
  // In Tab order between the header and the page, the same on every screen (WCAG 3.2.6).
  await launcher(page).focus()
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true)
  await page.keyboard.press('Shift+Tab')
  await expect(launcher(page)).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  expect(await page.evaluate(() => !document.activeElement?.closest('main') && !!(document.activeElement!.compareDocumentPosition(document.querySelector('main')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  // Opening it is what loads Ask.
  await launcher(page).click()
  await expect(widget(page)).toBeVisible()
  await expect.poll(() => reads.length).toBeGreaterThan(0)
  await signOut(page)

  // The people manager asks too.
  await signIn(page, 'sam')
  await expect(launcher(page)).toBeVisible()
  await signOut(page)
  // Leaders, reviewers and administrators never asked: no launcher and no widget on any of their screens.
  for (const [key, paths] of [
    ['avery', ['/app', '/summary', '/library']],
    ['morgan', ['/review', '/data-guide', '/library']],
    ['riley', ['/admin', '/menu', '/library']],
  ] as const) {
    await signIn(page, key)
    for (const path of paths) {
      await page.goto(path)
      await expect(pageTitle(page), `${key} ${path}`).toBeVisible()
      await expect(launcher(page), `${key} ${path}`).toHaveCount(0)
      await expect(widget(page), `${key} ${path}`).toHaveCount(0)
      await fontsLoaded(page)
    }
    await signOut(page)
  }
  // Nor is it anywhere outside the signed-in product.
  for (const path of ['/login', '/']) {
    await page.goto(path)
    await expect(launcher(page), path).toHaveCount(0)
  }
})

test('the launcher opens a compact window, which expands to cover the page, collapses, and closes back to the launcher', async ({ page }) => {
  await signIn(page, 'jordan')
  const main = page.locator('main')
  const { w, h } = await screen(page)
  await launcher(page).click()
  await expect(widget(page)).toBeVisible()
  await expect(launcher(page)).toBeHidden()
  await expect(box(page)).toBeFocused()
  // Its description is its request not to type names, which a screen reader hears as focus enters it; What I can do
  // says what Ask covers (D193).
  await expect(widget(page)).toHaveAccessibleDescription(/^Please don’t type names\.$/)
  // Compact: a 400 px window at the bottom right, beside the page, which stays usable; the address and the title stay the page's.
  const compact = await rect(widget(page))
  expect(compact.width).toBe(400)
  expect(compact.x + compact.width).toBe(w - 24)
  expect(compact.y + compact.height).toBe(h - 24)
  expect(await isInert(main)).toBe(false)
  await expect(page).toHaveURL(/\/app$/)
  await expect(page).toHaveTitle('Home · ImpactLoop')
  await expect(widget(page).getByRole('heading', { level: 1, name: 'Ask about your interventions' })).toBeVisible()
  await expect(widget(page).getByRole('region', { name: 'Suggested questions' })).toBeAttached()
  await expect(bar(page, 'Move')).toBeVisible()
  // The header's Log shortcut keeps its solid teal while the window is open, as on every screen (D166).
  await expect(page.locator('a[title="Log intervention"]')).toHaveCSS('background-color', 'rgb(0, 127, 115)')

  // Expanded: the whole window, with the synthetic label and the footer's notice; the page behind is inert.
  await bar(page, 'Expand').click()
  await expect(bar(page, 'Collapse')).toBeFocused()
  expect(await rect(widget(page))).toEqual({ x: 0, y: 0, width: w, height: h })
  expect(await isInert(main)).toBe(true)
  expect(await isInert(page.getByRole('navigation', { name: 'Main' }))).toBe(true)
  expect(await isInert(page.getByLabel('Demo role'))).toBe(true)
  await expect(page).toHaveTitle('Ask · ImpactLoop')
  await expect(page).toHaveURL(/\/app$/)
  await expect(widget(page).getByText('Synthetic data', { exact: true }).first()).toBeVisible()
  await expect(widget(page).getByText('All data shown is synthetic: a fictional bank’s contact centers with no real employees.')).toBeAttached()
  await expect(widget(page).getByRole('link', { name: 'Help' })).toHaveAttribute('href', '/library')
  await expect(bar(page, 'Move')).toHaveCount(0)
  // As on the Ask page, the suggestions sit beside the conversation on a computer.
  const suggestions = await rect(widget(page).getByRole('region', { name: 'Suggested questions' }))
  expect(suggestions.x + suggestions.width).toBeLessThanOrEqual((await rect(conversation(page))).x)
  // The page behind cannot scroll.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden')

  // Collapse: the compact window again, with focus on the same button, now Expand.
  await bar(page, 'Collapse').click()
  await expect(bar(page, 'Expand')).toBeFocused()
  expect(await rect(widget(page))).toEqual(compact)
  expect(await isInert(main)).toBe(false)
  await expect(page).toHaveTitle('Home · ImpactLoop')

  // Close: back to the launcher, which takes focus; a draft waits for next time, and Enter or Space opens it again.
  await box(page).fill(DRAFT)
  await bar(page, 'Close').click()
  await expect(widget(page)).toBeHidden()
  await expect(launcher(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(box(page)).toBeFocused()
  await expect(box(page)).toHaveValue(DRAFT)
  await page.keyboard.press('Escape')
  await expect(launcher(page)).toBeFocused()
  await page.keyboard.press('Space')
  await expect(box(page)).toHaveValue(DRAFT)
})

test('a question gets the same request, answer, chart and controls in the compact window and the expanded view', async ({ page }) => {
  await signIn(page, 'jordan')
  const { bodies } = await serveStoredAnswer(page)
  // Asked in the compact window.
  await launcher(page).click()
  const { answer, json } = await askQuestion(page, QUESTION)
  expect(json.question).toBe(QUESTION)
  // The answer, taller than the window, comes into view from its start above the docked question box.
  const fromTop = () => answer.evaluate((el) => el.getBoundingClientRect().top - el.closest('.overflow-y-auto')!.getBoundingClientRect().top)
  await expect.poll(fromTop).toBeGreaterThanOrEqual(0)
  await expect.poll(fromTop).toBeLessThan(40)
  await expect(answer.getByRole('table').first()).toBeAttached()
  await expect(answer.locator('svg.recharts-surface').first()).toBeVisible()
  for (const name of ['Helpful', 'Not helpful', 'Flag with a reason']) await expect(answer.getByRole('button', { name, exact: true })).toBeVisible()
  const inCompact = await answer.ariaSnapshot()
  const compactChart = (await rect(answer.locator('svg.recharts-surface').first())).width

  // The same answer in the expanded view: the same words, figures, controls and chart table, the chart drawn wider.
  await bar(page, 'Expand').click()
  await expect(answer.ariaSnapshot()).resolves.toBe(inCompact)
  await expect.poll(async () => (await rect(answer.locator('svg.recharts-surface').first())).width).toBeGreaterThan(compactChart)

  // Asked again in the expanded view, in a new conversation: the same request, and the same answer.
  await widget(page).getByRole('button', { name: 'New conversation' }).click()
  await expect(conversation(page).locator('article')).toHaveCount(0)
  const again = await askQuestion(page, QUESTION)
  expect(await again.answer.ariaSnapshot()).toBe(inCompact)
  // Each question also carries the path of the page in view (P2, S7a).
  const at = new URL(page.url()).pathname
  expect(bodies).toEqual([{ question: QUESTION, at }, { question: QUESTION, at }])

  // A suggested question is asked as it was on the Ask page, in either view.
  await widget(page).getByRole('button', { name: 'New conversation' }).click()
  await bar(page, 'Collapse').click()
  const suggestion = widget(page).getByRole('region', { name: 'Suggested questions' }).getByRole('button').first()
  const text = (await suggestion.textContent())!.trim()
  await suggestion.click()
  await expect.poll(() => bodies.length).toBe(3)
  expect(bodies[2]).toEqual({ question: text, at })
})

test('the conversation and a draft stay through page changes, and a covering view gives way to the page a link opens', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${id}`)
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await box(page).fill(DRAFT)
  // A link in the expanded view opens its page: Ask collapses beside it, and the page's title takes focus (A11Y-01).
  await newest(page).getByRole('link', { name: 'Open intervention' }).click()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await expect(pageTitle(page)).toBeFocused()
  await expect(bar(page, 'Expand')).toBeVisible()
  await expect(page).toHaveTitle('IL-1042 · Interventions · ImpactLoop')
  expect(await isInert(page.locator('main'))).toBe(false)
  // The compact window stays open through the app, with the conversation and the draft.
  await nav(page, 'Team results').click()
  await expect(page).toHaveURL(/\/teams$/)
  await expect(pageTitle(page)).toBeFocused()
  await expect(box(page)).toHaveValue(DRAFT)
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  // Back while expanded collapses it too.
  await bar(page, 'Expand').click()
  await page.goBack()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await expect(bar(page, 'Expand')).toBeVisible()
  await expect(pageTitle(page)).toBeFocused()
  // Closed, Ask keeps it all for next time, on any page.
  await bar(page, 'Close').click()
  await nav(page, 'Home').click()
  await launcher(page).click()
  await expect(box(page)).toHaveValue(DRAFT)
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  // A full page load starts afresh, reopening the conversation last open here (the draft is not kept, as before).
  await page.reload()
  await launcher(page).click()
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await expect(box(page)).toHaveValue('')
})

test('below 1024 px a link in the compact window closes it as its page shows; a cancelled leave keeps it', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await page.setViewportSize({ width: 900, height: 900 })
  await signIn(page, 'jordan')
  const dialogs = answerDialogs(page)
  await page.goto(`/ask?c=${id}`)
  await bar(page, 'Collapse').click()
  const open = newest(page).getByRole('link', { name: 'Open intervention' })
  await open.click()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await expect(widget(page)).toBeHidden()
  await expect(pageTitle(page)).toBeFocused()

  // With unsaved input on the page, the leave asks first; Cancel keeps the page, the window, and focus on the link.
  await page.goto('/log')
  await page.getByRole('radio', { name: /^Coaching/ }).check()
  await launcher(page).click()
  await expect(open).toBeVisible()
  await open.click()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE])
  await expect(page).toHaveURL(/\/log$/)
  await expect(widget(page)).toBeVisible()
  await expect(open).toBeFocused()
  // OK leaves, and the window closes as the page shows.
  dialogs.next = 'accept'
  await open.click()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await expect(widget(page)).toBeHidden()
  await expect(pageTitle(page)).toBeFocused()
})

test('a link in Ask to the page underneath shows that page: the expanded view collapses, the full screen closes', async ({ page }) => {
  await signIn(page, 'jordan')
  const { id } = await serveStoredAnswer(page)
  await page.goto('/interventions/IL-1042')
  await launcher(page).click()
  await yours(page).locator(`a[href="/ask?c=${id}"]`).first().click()
  const open = newest(page).getByRole('link', { name: 'Open intervention' })
  await expect(open).toBeVisible()
  await bar(page, 'Expand').click()
  // The link names the page the expanded view covers: no page change follows, so the view collapses beside it at once.
  await open.click()
  await expect(bar(page, 'Expand')).toBeVisible()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  expect(await isInert(page.locator('main'))).toBe(false)
  await expect(open).toBeFocused()
  // Full screen, the same link closes Ask, and the page's title takes focus, as after a page change.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(widget(page)).toBeVisible()
  await open.click()
  await expect(widget(page)).toBeHidden()
  await expect(pageTitle(page)).toBeFocused()
})

test('/ask and its old links open Ask over the role’s home: a conversation, a question typed in but not sent, or the last conversation', async ({ page, browser }) => {
  const first = await storeAnswer('jordan', QUESTION)
  const second = await storeAnswer('jordan', DECLINED)
  const sent = questionsSent(page)
  // Signed out, the address waits for sign-in, then opens Ask.
  await page.goto('/ask')
  await expect(page).toHaveURL(/\/login\?next=%2Fask$/)
  await signIn(page, 'jordan')
  await expect(page).toHaveURL(/\/app$/)
  await expect(bar(page, 'Collapse')).toBeVisible()
  await expect(box(page)).toBeFocused()
  await expect(page).toHaveTitle('Ask · ImpactLoop')

  // A conversation's link (a bookmark, a review notice) opens it, expanded; the address becomes Home's.
  await page.goto(`/ask?c=${first}`)
  await expect(page).toHaveURL(/\/app$/)
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await expect(bar(page, 'Collapse')).toBeVisible()
  // Your conversations marks the open one; each keeps its address, for a new tab.
  const firstLink = yours(page).getByRole('link', { name: QUESTION, exact: true }).first()
  const secondLink = yours(page).getByRole('link', { name: DECLINED, exact: true }).first()
  await expect(firstLink).toHaveAttribute('href', `/ask?c=${first}`)
  await expect(firstLink).toHaveAttribute('aria-current', 'true')
  await expect(secondLink).not.toHaveAttribute('aria-current')
  // Another conversation opens in place, without a page change.
  await secondLink.click()
  await expect(newest(page).getByText(DECLINED, { exact: true })).toBeVisible()
  await expect(secondLink).toHaveAttribute('aria-current', 'true')
  await expect(page).toHaveURL(/\/app$/)

  // A question in the address is typed in, never sent, in the conversation last open here.
  await page.goto(`/ask?q=${encodeURIComponent(DRAFT)}`)
  await expect(page).toHaveURL(/\/app$/)
  await expect(box(page)).toHaveValue(DRAFT)
  await expect(newest(page).getByText(DECLINED, { exact: true })).toBeVisible()
  // Plain /ask, and an address naming no conversation, reopen the last one.
  for (const path of ['/ask', '/ask?c=not-a-conversation']) {
    await page.goto(path)
    await expect(newest(page).getByText(DECLINED, { exact: true }), path).toBeVisible()
  }

  // A new tab opens the conversation its link names, not the one this browser remembers.
  const tab = await page.context().newPage()
  await tab.goto(`/ask?c=${first}`)
  await expect(newest(tab).getByText(QUESTION, { exact: true })).toBeVisible()
  await tab.close()

  // Another browser, signed in afresh, opens it from its address; someone else following the link sees nothing of it.
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  try {
    const fresh = await other.newPage()
    await signIn(fresh, 'jordan')
    await fresh.goto(`/ask?c=${second}`)
    await expect(newest(fresh).getByText(DECLINED, { exact: true })).toBeVisible()
    await bar(fresh, 'Collapse').click()
    await signOut(fresh)
    await signIn(fresh, 'sam')
    const history = fresh.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/history')
    await fresh.goto(`/ask?c=${second}`)
    expect(await (await history).json()).toMatchObject({ conversationId: second, turns: [], hidden: 0 })
    await expect(widget(fresh).getByRole('heading', { level: 1, name: 'Ask about your interventions' })).toBeVisible()
    await expect(conversation(fresh).locator('article')).toHaveCount(0)
    await expect(fresh.getByText(DECLINED, { exact: true })).toHaveCount(0)
  } finally {
    await other.close()
  }
  expect(sent).toEqual([])
})

test('links to Ask in the app open the widget where the reader is; a link opened in a new tab opens it there', async ({ page, context }) => {
  await signIn(page, 'jordan')
  const sent = questionsSent(page)
  // Home's Ask Loopy button, by the title (D193): the compact window, on Home.
  const askLoopy = page.getByRole('link', { name: 'Ask Loopy', exact: true })
  await askLoopy.click()
  await expect(bar(page, 'Expand')).toBeVisible()
  await expect(box(page)).toBeFocused()
  await expect(page).toHaveURL(/\/app$/)
  expect(await isInert(page.locator('main'))).toBe(false)
  await bar(page, 'Close').click()
  // Start here's question is typed in, never sent.
  await page.getByRole('region', { name: 'Start here' }).getByRole('link', { name: `“${QUESTION}”` }).click()
  await expect(box(page)).toHaveValue(QUESTION)
  await expect(page).toHaveURL(/\/app$/)
  await bar(page, 'Close').click()
  // A new tab follows the address, so Ask opens there, expanded.
  const opened = context.waitForEvent('page')
  await askLoopy.click({ modifiers: ['ControlOrMeta'] })
  const tab = await opened
  await expect(bar(tab, 'Collapse')).toBeVisible()
  await expect(tab).toHaveURL(/\/app$/)
  await tab.close()
  await expect(widget(page)).toBeHidden()
  expect(sent).toEqual([])
})

test('Escape collapses the expanded view and closes the compact window; menus and the role switch keep Escape for themselves', async ({ page }) => {
  await signIn(page, 'jordan')
  await launcher(page).click()
  await expect(box(page)).toBeFocused()
  // From inside the compact window, Escape closes it, and focus returns to the launcher.
  await page.keyboard.press('Escape')
  await expect(widget(page)).toBeHidden()
  await expect(launcher(page)).toBeFocused()
  // From the page beside it, Escape closes it without moving focus, so the window never hides what has focus.
  await page.keyboard.press('Enter')
  await expect(box(page)).toBeFocused()
  await nav(page, 'Interventions').focus()
  await page.keyboard.press('Escape')
  await expect(widget(page)).toBeHidden()
  await expect(nav(page, 'Interventions')).toBeFocused()
  // Expanded, Escape collapses, and focus stays on its button.
  await launcher(page).click()
  await bar(page, 'Expand').click()
  await page.keyboard.press('Escape')
  await expect(bar(page, 'Expand')).toBeFocused()
  await expect(widget(page)).toBeVisible()
  // The Move menu, the bell and the role switch each take Escape for themselves: the window stays open.
  await bar(page, 'Move').click()
  await expect(bar(page, 'Move')).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(bar(page, 'Move')).toHaveAttribute('aria-expanded', 'false')
  await expect(bar(page, 'Move')).toBeFocused()
  await expect(widget(page)).toBeVisible()
  const bell = page.getByRole('button', { name: BELL })
  await bell.click()
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await expect(widget(page)).toBeVisible()
  const demoRole = page.getByLabel('Demo role')
  await demoRole.selectOption({ label: 'Leader' })
  await demoRole.press('Escape')
  await expect(demoRole).toHaveValue('hrbp')
  await expect(widget(page)).toBeVisible()
  // With nothing of its own to undo, Escape on a select closes the window, so it never hides the select.
  await demoRole.press('Escape')
  await expect(widget(page)).toBeHidden()
  await expect(demoRole).toBeFocused()
})

test('the launcher drags to the nearer side and keeps its place; a short press opens Ask; the Move menu does it without dragging', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page, 'jordan')
  const { w, h } = await screen(page)
  const start = await rect(launcher(page))
  const centre = { x: start.x + 30, y: start.y + 30 }
  // A press that wanders under 5 px is a click: Ask opens.
  await page.mouse.move(centre.x, centre.y)
  await page.mouse.down()
  await page.mouse.move(centre.x + 3, centre.y + 2)
  await page.mouse.up()
  await expect(widget(page)).toBeVisible()
  await bar(page, 'Close').click()

  // A drag carries it under the pointer; let go, it settles on the nearer side at that height, and Ask does not open.
  await page.mouse.move(centre.x, centre.y)
  await page.mouse.down()
  await page.mouse.move(300, 400, { steps: 12 })
  expect(await rect(launcher(page))).toMatchObject({ x: 270, y: 370 })
  await page.mouse.up()
  await expect.poll(async () => (await rect(launcher(page))).x).toBe(24)
  expect((await rect(launcher(page))).y).toBe(370)
  await expect(widget(page)).toBeHidden()
  expect(await placementStored(page)).toEqual([JSON.stringify({ side: 'left', bottom: h - 430 })])

  // Kept for this person in this browser: a reload keeps the place, and the window opens on that side.
  await page.reload()
  expect(await rect(launcher(page))).toMatchObject({ x: 24, y: 370 })
  await launcher(page).click()
  expect((await rect(widget(page))).x).toBe(24)

  // The Move menu moves it without dragging (WCAG 2.5.7): across, a step down, and back to its first place.
  const item = (name: string) => widget(page).getByRole('button', { name, exact: true })
  await bar(page, 'Move').click()
  await expect(item('Reset position')).toBeEnabled()
  await item('Move to the right').click()
  await expect(bar(page, 'Move')).toBeFocused()
  await expect.poll(async () => (await rect(widget(page))).x).toBe(w - 424)
  await bar(page, 'Move').click()
  await item('Move down').click()
  await bar(page, 'Close').click()
  expect(await rect(launcher(page))).toMatchObject({ x: w - 84, y: 370 + 96 })
  await launcher(page).click()
  await bar(page, 'Move').click()
  await item('Reset position').click()
  await bar(page, 'Close').click()
  expect(await rect(launcher(page))).toMatchObject({ x: w - 84, y: h - 84 })
  expect(await placementStored(page)).toEqual([])
  // At its first place it cannot go lower, and there is nothing to reset.
  await launcher(page).click()
  await bar(page, 'Move').click()
  await expect(item('Move down')).toBeDisabled()
  await expect(item('Reset position')).toBeDisabled()
  await expect(item('Move up')).toBeEnabled()
})

test('let go after a drag, the launcher slides on from where it was dropped, never from where the drag began', async ({ page }) => {
  // The slide itself, so not the suite's reduced motion (D199).
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await signIn(page, 'jordan')
  const start = await rect(launcher(page))
  await page.mouse.move(start.x + 30, start.y + 30)
  await page.mouse.down()
  await page.mouse.move(300, 400, { steps: 12 })
  await page.mouse.up()
  // Mid-slide (150 ms), it lies between the drop point (x 270) and the left edge (x 24), far from its first place.
  const sliding = (await rect(launcher(page))).x
  expect(sliding).toBeLessThanOrEqual(271)
  await expect.poll(async () => (await rect(launcher(page))).x).toBe(24)
})

test('Move down steps from where the launcher shows when its kept place no longer fits the window', async ({ page }) => {
  await signIn(page, 'jordan')
  // A place kept in a taller window, higher than this one allows: the launcher shows as high as it can.
  await page.evaluate(() => {
    const key = Object.keys(window.localStorage).find((k) => k.startsWith('impactloop.ask.launcher.'))
    if (key) window.localStorage.removeItem(key)
  })
  await launcher(page).click()
  await bar(page, 'Move').click()
  await widget(page).getByRole('button', { name: 'Move up', exact: true }).click()
  const key = (await page.evaluate(() => Object.keys(window.localStorage).find((k) => k.startsWith('impactloop.ask.launcher.'))))!
  await page.evaluate((k) => window.localStorage.setItem(k, JSON.stringify({ side: 'right', bottom: 5000 })), key)
  await page.reload()
  const high = await rect(launcher(page))
  await launcher(page).click()
  await bar(page, 'Move').click()
  await expect(widget(page).getByRole('button', { name: 'Move up', exact: true })).toBeDisabled()
  await widget(page).getByRole('button', { name: 'Move down', exact: true }).click()
  await bar(page, 'Close').click()
  expect((await rect(launcher(page))).y).toBe(high.y + 96)
})

test('opening Ask never moves the page: the footer keeps its room for the launcher', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/playbook')
  await page.waitForLoadState('networkidle')
  const height = () => page.evaluate(() => document.documentElement.scrollHeight)
  const closed = await height()
  await launcher(page).click()
  expect(await height()).toBe(closed)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('Ask opens full screen, without Expand; a link in it closes it on the way to its page', async ({ page }) => {
    const id = await storeAnswer('sam', QUESTION)
    await signIn(page, 'sam')
    expect(await rect(launcher(page))).toEqual({ x: 390 - 76, y: 844 - 76, width: 60, height: 60 })
    await launcher(page).click()
    expect(await rect(widget(page))).toEqual({ x: 0, y: 0, width: 390, height: 844 })
    await expect(bar(page, 'Expand')).toHaveCount(0)
    await expect(bar(page, 'Move')).toBeVisible()
    await expect(bar(page, 'Close')).toBeVisible()
    expect(await isInert(page.locator('main'))).toBe(true)
    await expect(page).toHaveTitle('Ask · ImpactLoop')
    // The synthetic label stays on screen (FR-26), and nothing scrolls sideways.
    await expect(widget(page).getByText('Synthetic data', { exact: true }).first()).toBeInViewport()
    expect(await widget(page).evaluate((el) => [...el.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > 391).length)).toBe(0)
    await bar(page, 'Close').click()
    await expect(launcher(page)).toBeFocused()
    await expect(page).toHaveTitle('Home · ImpactLoop')

    await page.goto(`/ask?c=${id}`)
    await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
    expect(await rect(widget(page))).toEqual({ x: 0, y: 0, width: 390, height: 844 })
    // The question box stays docked at the bottom under the long answer, as in any chat.
    await expect(box(page)).toBeInViewport()
    const docked = await rect(box(page))
    expect(docked.y + docked.height).toBeGreaterThan(844 - 120)
    await newest(page).getByRole('link', { name: 'Open intervention' }).click()
    await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
    await expect(widget(page)).toBeHidden()
    await expect(pageTitle(page)).toBeFocused()
    await expect(launcher(page)).toBeVisible()
  })

  test('the footer ends below the launcher, so it never covers the notice', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/playbook')
    await page.waitForLoadState('networkidle')
    // Scrolled to the very end of the page.
    await expect
      .poll(() =>
        page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight)
          return Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight
        }),
      )
      .toBe(true)
    const notice = page.locator('footer p').last()
    await expect(notice).toBeInViewport()
    expect(overlap(await rect(launcher(page)), await rect(notice))).toBe(false)
  })
})

test('a window too small for the compact one shows Ask full screen; a resize carries an open window across with focus in it, or closes it', async ({ page }) => {
  await signIn(page, 'jordan')
  // A short window (and 200 % zoom) has no room for the compact one.
  await page.setViewportSize({ width: 1280, height: 560 })
  await launcher(page).click()
  expect(await rect(widget(page))).toEqual({ x: 0, y: 0, width: 1280, height: 560 })
  await expect(bar(page, 'Expand')).toHaveCount(0)
  await bar(page, 'Close').click()
  // Open with focus in it, it goes full screen and back.
  await page.setViewportSize({ width: 1280, height: 720 })
  await launcher(page).click()
  await box(page).fill(DRAFT)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await rect(widget(page))).toEqual({ x: 0, y: 0, width: 390, height: 844 })
  await expect(box(page)).toBeFocused()
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(bar(page, 'Expand')).toBeVisible()
  expect((await rect(widget(page))).width).toBe(400)
  // With focus on the page, it closes instead, so the page never turns inert under the reader, and keeps the draft.
  await nav(page, 'Interventions').focus()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(widget(page)).toBeHidden()
  await expect(nav(page, 'Interventions')).toBeFocused()
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(widget(page)).toBeHidden()
  await launcher(page).click()
  await expect(box(page)).toHaveValue(DRAFT)
})

test.describe('by touch', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'touch input through the Chrome DevTools Protocol')
  // A phone: touch, no hover, a coarse pointer (as the parity suite's phone).
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('opened from the keyboard, the full screen itself takes focus and shows its focus ring', async ({ page }) => {
    await signIn(page, 'sam')
    await launcher(page).focus()
    await page.keyboard.press('Enter')
    await expect(widget(page)).toBeFocused()
    await expect(widget(page)).toHaveCSS('outline-style', 'solid')
    await expect(widget(page)).toHaveCSS('outline-width', '2px')
  })

  test('a tap opens Ask full screen without raising the keyboard, and a drag of 10 px or more moves the launcher', async ({ page }) => {
    await signIn(page, 'sam')
    const start = await rect(launcher(page))
    const centre = { x: start.x + 30, y: start.y + 30 }
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    // A tap that wanders under 10 px opens Ask, with focus on the window, not in the box (no keyboard over the answers).
    await touch('touchStart', centre.x, centre.y)
    await touch('touchMove', centre.x - 6, centre.y - 5)
    await touch('touchEnd')
    await expect(widget(page)).toBeVisible()
    await expect(widget(page)).toBeFocused()
    await bar(page, 'Close').click()
    // A drag moves it to the side it is let go nearer to.
    await touch('touchStart', centre.x, centre.y)
    for (let i = 1; i <= 10; i++) await touch('touchMove', centre.x - i * 25, centre.y - i * 30)
    await touch('touchEnd')
    await expect.poll(async () => (await rect(launcher(page))).x).toBe(16)
    await expect(widget(page)).toBeHidden()
    expect((await rect(launcher(page))).y).toBeLessThan(start.y - 200)
  })
})

test('a flag’s reason typed in Ask survives page changes, and Ask asks first only where it would be lost', async ({ page }) => {
  const first = await storeAnswer('jordan', QUESTION)
  await storeAnswer('jordan', DECLINED)
  await signIn(page, 'jordan')
  const dialogs = answerDialogs(page)
  await page.goto(`/ask?c=${first}`)
  await newest(page).getByRole('button', { name: 'Flag with a reason' }).click()
  const reason = conversation(page).getByLabel('Reason for the flag')
  await reason.fill(REASON)
  // Page changes keep Ask, and the reason in it, so they ask nothing.
  await bar(page, 'Collapse').click()
  await nav(page, 'Interventions').click()
  await expect(page).toHaveURL(/\/interventions$/)
  await nav(page, 'Home').click()
  await expect(page).toHaveURL(/\/app$/)
  await expect(reason).toHaveValue(REASON)
  expect(dialogs.seen).toEqual([])
  // Another conversation and New conversation would drop it: each asks first, and Cancel keeps it.
  const other = yours(page).getByRole('link', { name: DECLINED, exact: true }).first()
  await other.click()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE])
  await expect(reason).toHaveValue(REASON)
  await widget(page).getByRole('button', { name: 'New conversation' }).click()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE, LEAVE])
  await expect(reason).toHaveValue(REASON)
  // Leaving the app would lose it too: the browser asks before a reload. (The page reloads itself, as in unsaved.spec.)
  await page.evaluate(() => window.location.reload())
  await expect.poll(() => dialogs.seen).toEqual([LEAVE, LEAVE, 'beforeunload'])
  await expect(reason).toHaveValue(REASON)
  // OK opens the other conversation.
  dialogs.next = 'accept'
  await other.click()
  await expect(newest(page).getByText(DECLINED, { exact: true })).toBeVisible()
  expect(dialogs.seen).toEqual([LEAVE, LEAVE, 'beforeunload', LEAVE])
})

test('an answer that arrives while Ask is closed marks the launcher and is announced, and waits in the conversation', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()
  const held: (() => void)[] = []
  await page.route(
    (url) => url.pathname === '/api/ask',
    async (route) => {
      await new Promise<void>((resolve) => held.push(resolve))
      await route.fulfill({ json: turns[0] })
    },
  )
  await launcher(page).click()
  await box(page).fill(QUESTION)
  await askButton(page).click()
  await expect(busyButton(page)).toBeVisible()
  await bar(page, 'Close').click()
  await nav(page, 'Interventions').click()
  await expect.poll(() => held.length).toBe(1)
  held.shift()!()
  await expect(launcher(page)).toHaveAccessibleName('Open Loopy: new answer')
  await expect(page.getByText('Loopy has an answer ready.', { exact: true })).toBeAttached()
  // The dot stays visible in forced-colors mode, which drops fills: its border, transparent otherwise, takes a system color.
  await page.emulateMedia({ forcedColors: 'active' })
  expect(await launcher(page).locator('span[aria-hidden]').evaluate((dot) => getComputedStyle(dot).borderTopColor)).not.toBe('rgba(0, 0, 0, 0)')
  await page.emulateMedia({ forcedColors: 'none' })
  await expect(page).toHaveURL(/\/interventions$/)
  await launcher(page).click()
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await bar(page, 'Close').click()
  await expect(launcher(page)).toHaveAccessibleName('Open Loopy')
  await expect(page.getByText('Loopy has an answer ready.', { exact: true })).toHaveCount(0)
})

test('Ask’s messages show inside its window, clear of the question box', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await page.route('**/api/answers/*/rate', (route) => route.fulfill({ json: { rating: 'helpful' } }))
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${id}`)
  await bar(page, 'Collapse').click()
  await newest(page).getByRole('button', { name: 'Helpful', exact: true }).click()
  const toast = widget(page).getByRole('status').filter({ hasText: 'Thanks for the rating.' })
  await expect(toast).toBeVisible()
  const [t, b, d] = [await rect(toast), await rect(box(page)), await rect(widget(page))]
  expect(t.y + t.height).toBeLessThan(b.y)
  expect(t.x).toBeGreaterThanOrEqual(d.x)
  expect(t.x + t.width).toBeLessThanOrEqual(d.x + d.width)
})

test('axe finds no WCAG problem in the launcher, the compact window, its Move menu, the expanded view or the full screen', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  const check = async (state: string) => {
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), state).toEqual([])
  }
  await check('launcher')
  await page.goto(`/ask?c=${id}`)
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await check('expanded')
  await bar(page, 'Collapse').click()
  await check('compact')
  await bar(page, 'Move').click()
  await check('Move menu')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(bar(page, 'Expand')).toHaveCount(0)
  await check('full screen')
})

test('printing the expanded view prints the conversation alone; the compact window and the launcher never print', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${id}`)
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('main')).toBeHidden()
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await expect(bar(page, 'Collapse')).toBeHidden()
  await page.emulateMedia({ media: 'screen' })
  await bar(page, 'Collapse').click()
  await page.emulateMedia({ media: 'print' })
  await expect(widget(page)).toBeHidden()
  await expect(page.locator('main')).toBeVisible()
  await page.emulateMedia({ media: 'screen' })
  await bar(page, 'Close').click()
  await page.emulateMedia({ media: 'print' })
  await expect(launcher(page)).toBeHidden()
})

// Unguarded: the widget's own error is the point here, and it logs one console error.
unguarded('a window that fails to draw closes and leaves the page in use, and the next opening draws it afresh', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await signIn(page, 'jordan')
  // A conversation the window cannot draw.
  const history = (url: URL) => url.pathname === '/api/ask/history'
  await page.route(history, (route) => route.fulfill({ json: { conversationId: '00000000-0000-4000-8000-000000000000', turns: [null], hidden: 0 } }))
  await page.goto('/ask?c=00000000-0000-4000-8000-000000000000')
  await expect(launcher(page)).toBeVisible()
  await expect(launcher(page)).toBeFocused()
  await expect(widget(page)).toHaveCount(0)
  expect(await isInert(page.locator('main'))).toBe(false)
  await expect(page).toHaveTitle('Home · ImpactLoop')
  expect(errors.some((e) => e.startsWith('The Ask widget stopped working'))).toBe(true)
  // Next time, with a conversation it can draw, it opens as usual.
  await page.unroute(history)
  await page.evaluate(() => {
    for (const k of Object.keys(window.localStorage)) if (k.startsWith('impactloop.ask.conversation.')) window.localStorage.removeItem(k)
  })
  await page.reload()
  await launcher(page).click()
  await expect(box(page)).toBeFocused()
})

test('a question a link types in while an answer is on its way stays in the box when that answer arrives', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname === '/api/ask',
    async (route) => {
      await held
      await route.fulfill({ json: turns[0] })
    },
  )
  await launcher(page).click()
  await box(page).fill(DRAFT)
  await askButton(page).click()
  await expect(busyButton(page)).toBeVisible()
  await bar(page, 'Close').click()
  // Start here hands Ask its question meanwhile; the answer to the first question then arrives.
  await page.getByRole('region', { name: 'Start here' }).getByRole('link', { name: `“${QUESTION}”` }).click()
  await expect(box(page)).toHaveValue(QUESTION)
  release()
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  await expect(askButton(page)).toBeEnabled()
  await expect(box(page)).toHaveValue(QUESTION)
})

test('each opening reads the AI status afresh, and an earlier opening’s pause never shows meanwhile', async ({ page }) => {
  await signIn(page, 'jordan')
  let paused = true
  let release = () => {}
  let held: Promise<void> = Promise.resolve()
  await page.route(
    (url) => url.pathname === '/api/ai/status',
    async (route) => {
      const reply = paused ? { paused: true, reason: 'down' } : { paused: false, reason: null }
      await held
      await route.fulfill({ json: reply })
    },
  )
  const pause = widget(page).getByRole('status').filter({ hasText: /^Ask is paused/ })
  await launcher(page).click()
  await expect(pause).toBeVisible()
  await bar(page, 'Close').click()
  // The AI is back; the next read is slow.
  paused = false
  held = new Promise<void>((resolve) => (release = resolve))
  const read = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/ai/status')
  await launcher(page).click()
  await read
  await expect(pause).toHaveCount(0)
  release()
  await expect(box(page)).toBeEditable()
  await expect(pause).toHaveCount(0)
})

test('the compact window reads as a chat: a navy bar, the suggestions under the greeting, the question box docked at its foot (D168)', async ({ page }) => {
  // A screen with more room under the header than a chat window needs.
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn(page, 'jordan')
  await launcher(page).click()
  await expect(box(page)).toBeFocused()
  const win = await rect(widget(page))
  // A chat window's height, at the launcher's corner, with room under the page's header.
  const chrome = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chrome-top')))
  expect(win.y - chrome, 'the gap under the header').toBeGreaterThanOrEqual(24)
  expect(win.height).toBe(640)
  expect(win.y + win.height).toBe(900 - 24)
  // The bar is navy, as the launcher is, with white controls whose focus ring is white (the focus blue is 2.2:1 on navy).
  const fill = await bar(page, 'Close').evaluate((el) => {
    let e = el.parentElement
    while (e && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)') e = e.parentElement
    return e ? getComputedStyle(e).backgroundColor : ''
  })
  expect(fill, 'the bar is the brand navy').toBe('rgb(11, 53, 84)')
  await expect(bar(page, 'Close')).toHaveCSS('color', 'rgb(255, 255, 255)')
  await bar(page, 'Close').focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(bar(page, 'Close')).toBeFocused()
  await expect(bar(page, 'Close')).toHaveCSS('outline-color', 'rgb(255, 255, 255)')
  // The greeting, then the suggested questions under it, then the question box at the window's foot.
  const greeting = await rect(conversation(page).getByText(/^Hello Jordan, I’m Loopy\./))
  const suggestions = await rect(widget(page).getByRole('region', { name: 'Suggested questions' }))
  const form = await rect(widget(page).locator('form'))
  expect(suggestions.y, 'the suggestions come under the greeting').toBeGreaterThan(greeting.y + greeting.height)
  expect(suggestions.y, 'the suggestions start above the question box').toBeLessThan(form.y)
  expect(Math.abs(form.y + form.height - (win.y + win.height)), 'the question box sits at the window’s foot').toBeLessThanOrEqual(2)
  // The scroll box keeps a control brought into focus clear of the docked box (WCAG 2.4.11), from the first opening.
  const padding = await widget(page).locator('.overflow-y-auto').evaluate((el) => parseFloat(getComputedStyle(el).scrollPaddingBottom))
  expect(padding, 'the scroll padding under the conversation').toBeGreaterThan(form.height)
})

test('in the compact window a new answer keeps its place above the box while the lists above it load (D168)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const declined = await storeAnswer('jordan', DECLINED)
  await signIn(page, 'jordan')
  // A short answer, served for the question: the decline.
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${declined}`)).json()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: turns.at(-1) }))
  // Your conversations: none at first; after the answer, the list arrives once the answer is in place.
  let calls = 0
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname === '/api/ask/conversations',
    async (route) => {
      calls++
      if (calls === 1) return route.fulfill({ json: { conversations: [] } })
      await held
      await route.fulfill({ response: await route.fetch() })
    },
  )
  await launcher(page).click()
  await expect(yours(page)).toHaveCount(0)
  await box(page).fill(DECLINED)
  await askButton(page).click()
  await expect(newest(page).getByText(turns.at(-1).decline.reason, { exact: true })).toBeVisible()
  await expect.poll(() => calls).toBe(2)
  const before = await rect(newest(page))
  // The list appears above the conversation; the answer stays where it was, whole above the box.
  release()
  await expect(yours(page)).toBeVisible()
  const after = await rect(newest(page))
  expect((await rect(yours(page))).y, 'the list came in above the answer').toBeLessThan(after.y)
  expect(Math.abs(after.y - before.y), 'the answer moved').toBeLessThanOrEqual(1)
})

test('a smooth scroll placing a new answer still ends at its place when the lists above it load on the way (D168)', async ({ page }) => {
  // The smooth scroll itself, so not the suite's reduced motion (D199).
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await signIn(page, 'jordan')
  // A verdict, taller than the room above the box; the decline, without its two bold labels (D193), now fits there.
  await serveStoredAnswer(page)
  // Your conversations: none at first; after the answer, the list comes 150 ms later, while the scroll is on its way.
  let calls = 0
  await page.route(
    (url) => url.pathname === '/api/ask/conversations',
    async (route) => {
      calls++
      if (calls === 1) return route.fulfill({ json: { conversations: [] } })
      await new Promise((resolve) => setTimeout(resolve, 150))
      await route.fulfill({ response: await route.fetch() })
    },
  )
  await launcher(page).click()
  await box(page).fill(QUESTION)
  await askButton(page).click()
  await expect(yours(page)).toBeVisible()
  const scroller = widget(page).locator('.overflow-y-auto')
  const settled = async () => {
    const a = await scroller.evaluate((el) => el.scrollTop)
    await page.waitForTimeout(200)
    return a === (await scroller.evaluate((el) => el.scrollTop))
  }
  await expect.poll(settled).toBe(true)
  // Taller than the room above the box, the answer shows from its start, 16 px under the scroll box's top.
  expect(Math.abs((await rect(newest(page))).y - (await rect(scroller)).y - 16), 'the answer’s place').toBeLessThanOrEqual(2)
})

test('focus on a suggested question carries over to its twin when the expanded view collapses (D168)', async ({ page }) => {
  await signIn(page, 'jordan')
  // /ask opens the widget expanded, the suggestions in its left column.
  await page.goto('/ask')
  await expect(bar(page, 'Collapse')).toBeVisible()
  const suggestion = widget(page).getByRole('region', { name: 'Suggested questions' }).getByRole('button').first()
  const name = (await suggestion.textContent())!.trim()
  await suggestion.focus()
  await page.keyboard.press('Escape')
  await expect(bar(page, 'Expand')).toBeVisible()
  // The compact window's copy, under the greeting, now holds focus.
  await expect(widget(page).getByRole('region', { name: 'Suggested questions' }).getByRole('button', { name, exact: true })).toBeFocused()
})

test('focus on the agenda’s Show button or Log an intervention carries over to its twin as the view changes, not to the box (A6)', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/ask')
  for (const name of ['Show what needs you', 'Log an intervention']) {
    await expect(bar(page, 'Collapse')).toBeVisible()
    const control = widget(page).getByRole('button', { name, exact: true }).filter({ visible: true })
    await control.focus()
    await page.keyboard.press('Escape')
    await expect(bar(page, 'Expand')).toBeVisible()
    // The compact window's copy, inside the Conversation, now holds focus.
    await expect(control).toBeFocused()
    await bar(page, 'Expand').click()
  }
})

test('the expanded view keeps the Ask page’s spacing: the box follows the greeting at the list’s own gap (D168)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/ask')
  await expect(bar(page, 'Collapse')).toBeVisible()
  const greeting = await rect(conversation(page).getByText(/^Hello Jordan, I’m Loopy\./).locator('xpath=ancestor::div[contains(@class, "gap-3")][1]'))
  const form = await rect(widget(page).locator('form'))
  // The message list's 24 px bottom padding, and no gap left by the hidden chat copy of the starters.
  expect(form.y - (greeting.y + greeting.height)).toBeLessThanOrEqual(25)
})

test('a busy Ask button keeps its teal under the pointer while the answer is on its way (D166)', async ({ page }) => {
  await signIn(page, 'jordan')
  // The stored answer, held until the test has hovered the busy button.
  const id = await storeAnswer('jordan', QUESTION)
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname === '/api/ask',
    async (route) => {
      await held
      await route.fulfill({ json: turns.at(-1) })
    },
  )
  await launcher(page).click()
  await box(page).fill(DRAFT)
  await askButton(page).click()
  const busy = busyButton(page)
  await expect(busy).toBeDisabled()
  await busy.hover({ force: true })
  await expect(busy).toHaveCSS('background-color', 'rgb(0, 127, 115)')
  await expect(busy).toHaveCSS('color', 'rgb(255, 255, 255)')
  release()
  await expect(askButton(page)).toBeVisible()
})

test.describe('a full screen 640 px or wider', () => {
  // A phone turned sideways: too short for the compact window, wide enough for the Ask page's own layout.
  test.use({ viewport: { width: 844, height: 390 } })
  test('keeps the Ask page’s layout and its white bar, as the expanded view does (D168)', async ({ page }) => {
    await signIn(page, 'jordan')
    await launcher(page).click()
    await expect(bar(page, 'Close')).toBeVisible()
    expect(await rect(widget(page))).toEqual({ x: 0, y: 0, width: 844, height: 390 })
    const fill = await bar(page, 'Close').evaluate((el) => {
      let e = el.parentElement
      while (e && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)') e = e.parentElement
      return e ? getComputedStyle(e).backgroundColor : ''
    })
    expect(fill, 'the bar is white').toBe('rgb(255, 255, 255)')
    // The page's order: the question box, then the suggested questions.
    const form = await rect(widget(page).locator('form'))
    const suggestions = await rect(widget(page).getByRole('region', { name: 'Suggested questions' }))
    expect(suggestions.y).toBeGreaterThan(form.y)
  })
})

test('the compact window sits at the launcher’s height: Move up raises it, shorter, as far as it can follow', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page, 'jordan')
  await launcher(page).click()
  const low = await rect(widget(page))
  await bar(page, 'Move').click()
  await widget(page).getByRole('button', { name: 'Move up', exact: true }).click()
  // Its bottom rises a step; its top stays below the header.
  await expect.poll(async () => { const r = await rect(widget(page)); return r.y + r.height }).toBe(low.y + low.height - 96)
  expect((await rect(widget(page))).y).toBe(low.y)
  // Up again until it is at its shortest (440 px): there Move up stops.
  const up = widget(page).getByRole('button', { name: 'Move up', exact: true })
  for (let i = 0; i < 10; i++) {
    await bar(page, 'Move').click()
    if (await up.isDisabled()) break
    await up.click()
  }
  await expect(up).toBeDisabled()
  await expect.poll(async () => (await rect(widget(page))).height).toBe(440)
  await page.keyboard.press('Escape')
  // Help, in the expanded view's strip, opens the Library beside the collapsed window.
  await bar(page, 'Expand').click()
  await widget(page).getByRole('link', { name: 'Help' }).click()
  await expect(page).toHaveURL(/\/library$/)
  await expect(bar(page, 'Expand')).toBeVisible()
  // In the expanded view the question box is docked at the bottom too.
  await page.goto('/app')
  await launcher(page).click()
  await yours(page).locator(`a[href="/ask?c=${id}"]`).first().click()
  await expect(newest(page)).toBeVisible()
  await bar(page, 'Expand').click()
  await expect(box(page)).toBeInViewport()
})

// A calm opening (X15), a note instead of the footer on a full screen (X17) and 44 px targets on a phone (the owner's
// brief of November 12, 2026): the first suggestion shows as Loopy opens, What needs you starts closed with a summary, the
// window labels its data synthetic under the question box, and the question box never covers the conversation.

const scroller = (page: Page) => widget(page).locator('.overflow-y-auto')
const questionForm = (page: Page) => widget(page).locator('form:has(#ask-question)')
const suggestionButtons = (page: Page) => widget(page).getByRole('region', { name: 'Suggested questions', exact: true }).getByRole('button')
const agendaRegion = (page: Page) => widget(page).getByRole('region', { name: 'What needs you', exact: true })
const twoFrames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

/**
 * Opens Loopy from the launcher and waits for its opening: the suggestions, What needs you when it has items, and Your
 * conversations. Returns what Loopy itself read, since other specs change the same accounts' data meanwhile.
 */
async function openingShown(page: Page) {
  const read = <T,>(path: string) => page.waitForResponse((r) => new URL(r.url()).pathname === path).then(async (r) => (await r.json()) as T)
  const reads = [read<AgendaDto>('/api/ask/agenda'), read<CapabilitiesDto>('/api/ask/capabilities'), read<ConversationsDto>('/api/ask/conversations')] as const
  await launcher(page).click()
  const [agenda, capabilities, conversations] = [await reads[0], await reads[1], await reads[2]]
  await expect(suggestionButtons(page).first()).toBeVisible()
  if (agenda.attention.length + agenda.due.length > 0) await expect(agendaRegion(page)).toBeVisible()
  const listed = Math.min(conversations.conversations.length, 5)
  await expect(yours(page).getByRole('link')).toHaveCount(listed)
  await twoFrames(page)
  return { capabilities, listed }
}

/** With nothing scrolled, the first suggestion lies whole between the window's bar and the docked question box. */
async function firstSuggestionShown(page: Page) {
  expect(await scroller(page).evaluate((el) => el.scrollTop), 'nothing is scrolled').toBe(0)
  const top = await rect(scroller(page))
  const first = await rect(suggestionButtons(page).first())
  const form = await rect(questionForm(page))
  expect(first.y, 'the first suggestion starts under the bar').toBeGreaterThanOrEqual(top.y)
  expect(first.y + first.height, 'the first suggestion ends above the question box').toBeLessThanOrEqual(form.y)
}

const ROLE = { jordan: 'an HR business partner', sam: 'a manager' } as const

for (const opening of [
  { where: 'the compact window', viewport: { width: 1280, height: 800 }, phone: false },
  { where: 'a phone’s full screen', viewport: { width: 390, height: 844 }, phone: true },
]) {
  test.describe(`X15 in ${opening.where}`, () => {
    // A phone touches, as the parity suite's phone does; Firefox has no mobile emulation, so it gets the phone's size only.
    test.use({ viewport: opening.viewport, hasTouch: opening.phone, isMobile: async ({ browserName }, use) => use(opening.phone && browserName === 'chromium') })
    for (const user of ['jordan', 'sam'] as const) {
      test(`the opening shows the first suggestion without scrolling, as ${ROLE[user]} (X15)`, async ({ page }) => {
        await signIn(page, user)
        const { capabilities, listed } = await openingShown(page)
        await firstSuggestionShown(page)
        // At most three suggestions, and What needs you closed.
        expect(await suggestionButtons(page).count()).toBeLessThanOrEqual(3)
        const agendaShown = (await agendaRegion(page).count()) > 0
        if (agendaShown) await expect(agendaRegion(page).getByRole('button', { name: 'Show what needs you', exact: true })).toHaveAttribute('aria-expanded', 'false')
        // In order: what needs the reader, the suggestions, the actions, then earlier conversations.
        const top = async (l: Locator) => (await rect(l)).y
        const order = [
          ...(agendaShown ? [await top(agendaRegion(page))] : []),
          await top(widget(page).getByRole('region', { name: 'Suggested questions', exact: true })),
          await top(widget(page).getByRole('button', { name: 'Log an intervention', exact: true })),
          ...(listed ? [await top(yours(page))] : []),
        ]
        expect(order, 'What needs you, Suggested questions, Log an intervention, Your conversations').toEqual([...order].sort((a, b) => a - b))
        // Everything else is one scroll away.
        const reach = async (l: Locator) => {
          await expect(l).toBeAttached()
          await l.scrollIntoViewIfNeeded()
          await expect(l).toBeInViewport()
        }
        await reach(widget(page).getByRole('button', { name: 'Log an intervention', exact: true }))
        for (const s of capabilities.starters) await reach(widget(page).getByRole('button', { name: s, exact: true }))
        for (const l of await yours(page).getByRole('link').all()) await reach(l)
        // What Loopy can do is one tap away.
        await scroller(page).evaluate((el) => el.scrollTo({ top: 0 }))
        const can = conversation(page).getByText(/^I can tell you whether a meaningful improvement followed an intervention/)
        await expect(can).toBeHidden()
        await widget(page).locator('summary', { hasText: 'What I can do' }).click()
        await expect(can).toBeVisible()
      })
    }
  })
}

test('at 1024 px the compact window sits beside the page, and its opening shows the first suggestion (X15)', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await signIn(page, 'jordan')
  await openingShown(page)
  const win = await rect(widget(page))
  const chrome = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chrome-top')))
  expect(win.width).toBe(400)
  expect(win.y + win.height).toBeCloseTo(768 - 24, 0)
  expect(win.y, 'under the header').toBeGreaterThanOrEqual(chrome)
  expect(win.height).toBeGreaterThanOrEqual(440)
  expect(await isInert(page.locator('main')), 'the page beside it stays in use').toBe(false)
  await firstSuggestionShown(page)
})

test('the window labels its data synthetic once, under the question box, in every view, with the demo bar shown or hidden; an answer’s label is fine print (X15, FR-26)', async ({ page }) => {
  const id = await storeAnswer('jordan', QUESTION)
  await page.setViewportSize({ width: 1280, height: 800 })
  await signIn(page, 'jordan')
  const label = widget(page).locator('form').getByText('Synthetic data', { exact: true })
  /** The box's label in view, and no second one in the window: the covering views' strip carries Help only. */
  const once = async (where: string) => {
    await expect(label, where).toBeInViewport()
    await expect(widget(page).getByText('Synthetic data', { exact: true }).filter({ visible: true }), where).toHaveCount(1)
  }
  for (const demoBar of ['shown', 'hidden'] as const) {
    await page.setViewportSize({ width: 1280, height: 800 })
    if (demoBar === 'hidden') await page.getByRole('button', { name: 'Hide demo bar' }).click()
    await launcher(page).click()
    await expect(bar(page, 'Expand')).toBeVisible()
    await once(`the compact window, demo bar ${demoBar}`)
    await bar(page, 'Expand').click()
    await expect(bar(page, 'Collapse')).toBeVisible()
    await once(`the expanded view, demo bar ${demoBar}`)
    await bar(page, 'Collapse').click()
    await bar(page, 'Close').click()
    await expect(widget(page)).toBeHidden()
    await page.setViewportSize({ width: 390, height: 844 })
    await launcher(page).click()
    await expect(bar(page, 'Close')).toBeVisible()
    await once(`the full screen, demo bar ${demoBar}`)
    await bar(page, 'Close').click()
    await expect(widget(page)).toBeHidden()
  }
  // 7a: every answer still says it, as 12 px fine print beside the rating, not a box.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`/ask?c=${id}`)
  await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
  const tag = newest(page).getByText('Synthetic data', { exact: true })
  await expect(tag).toHaveCSS('font-size', '12px')
  await expect(tag).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
})

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test(`a full screen ends with one 12 px note instead of the site footer, at ${viewport.width} x ${viewport.height} (X17)`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await signIn(page, 'sam')
    await launcher(page).click()
    await expect(bar(page, 'Close')).toBeVisible()
    expect(await rect(widget(page))).toEqual({ x: 0, y: 0, ...viewport })
    const note = widget(page).getByText(/^All data shown is synthetic: a fictional bank’s contact centers with no real employees\. Q12 item wording/)
    await expect(note).toHaveCount(1)
    await expect(note).toHaveCSS('font-size', '12px')
    // No wordmark (its hidden name).
    await expect(widget(page).getByText('ImpactLoop', { exact: true })).toHaveCount(0)
  })
}

test.describe('X15 on a phone, 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('phone targets are 44 px: the bar, the opening, the question box, Help and an answer’s rating', async ({ page }) => {
    const id = await storeAnswer('sam', QUESTION)
    await signIn(page, 'sam')
    const { capabilities } = await openingShown(page)
    await expect(yours(page).getByRole('link').first()).toBeVisible()
    const small: string[] = []
    const check = async (l: Locator, name: string) => {
      await l.scrollIntoViewIfNeeded()
      const r = await rect(l)
      if (Math.min(r.width, r.height) < 44) small.push(`${name}: ${r.width} x ${r.height}`)
    }
    await check(bar(page, 'Close'), 'Close')
    await check(bar(page, 'Move'), 'Move')
    await check(widget(page).locator('summary', { hasText: 'What I can do' }), 'What I can do')
    await check(agendaRegion(page).getByRole('button', { name: 'Show what needs you', exact: true }), 'Show what needs you')
    for (const [i, s] of (await suggestionButtons(page).all()).entries()) await check(s, `suggestion ${i + 1}`)
    await check(widget(page).getByRole('button', { name: 'Log an intervention', exact: true }), 'Log an intervention')
    for (const s of capabilities.starters) await check(widget(page).getByRole('button', { name: s, exact: true }), s)
    for (const l of await yours(page).getByRole('link').all()) await check(l, 'a conversation')
    for (const b of await yours(page).getByRole('button', { name: /^Delete conversation: / }).all()) await check(b, 'a conversation’s delete button')
    await check(askButton(page), 'Ask')
    // The strip's Help, shown with the demo bar.
    await check(widget(page).getByRole('link', { name: 'Help' }), 'Help')
    // An answer's rating and flag.
    await page.goto(`/ask?c=${id}`)
    await expect(newest(page).getByText(QUESTION, { exact: true })).toBeVisible()
    await check(newest(page).getByRole('button', { name: 'Helpful', exact: true }), 'Helpful')
    await check(newest(page).getByRole('button', { name: 'Not helpful', exact: true }), 'Not helpful')
    await check(newest(page).getByRole('button', { name: 'Flag with a reason' }), 'Flag with a reason')
    expect(small).toEqual([])
  })
})

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`the question box never covers the end of the conversation or a suggestion that takes focus, at ${viewport.width} px (X15)`, async ({ page }) => {
    await storeAnswer('jordan', QUESTION)
    await page.setViewportSize(viewport)
    await signIn(page, 'jordan')
    await openingShown(page)
    await expect(yours(page).getByRole('link').first()).toBeVisible()
    // Scrolled to its end, the conversation's last block ends at or above the box.
    await scroller(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
    await twoFrames(page)
    const end = await conversation(page)
      .locator(':scope > div')
      .first()
      .evaluate((el) => el.lastElementChild!.getBoundingClientRect().bottom)
    expect(end, 'the conversation ends above the box').toBeLessThanOrEqual((await rect(questionForm(page))).y + 1)
    // Tab from the top: each suggestion that takes focus shows whole above the box.
    await bar(page, 'Close').focus()
    for (const suggestion of await suggestionButtons(page).all()) {
      for (let i = 0; i < 12 && !(await suggestion.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
      await expect(suggestion).toBeFocused()
      await twoFrames(page)
      const r = await rect(suggestion)
      expect(r.y, 'the focused suggestion starts under the bar').toBeGreaterThanOrEqual((await rect(scroller(page))).y - 1)
      expect(r.y + r.height, 'the focused suggestion ends above the box').toBeLessThanOrEqual((await rect(questionForm(page))).y + 1)
    }
  })
}
