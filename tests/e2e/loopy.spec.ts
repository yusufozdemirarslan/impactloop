// Loopy (D170 to D174, the owner's request of November 6, 2026): Ask's assistant is named Loopy; a conversation can be
// deleted from Your conversations, in either layout, once a confirmation in place of its row says so (D171); and while
// Loopy answers, the question box's button shows only a spinner (D174). Nothing here asks the model: stored answers stand
// in for live ones (the parity fixture), and a held /api/ask keeps an answer on its way.
import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { allowed, expect, signIn, test } from './fixtures'
import { storeAnswer } from './helpers'

const TEAM_C = 'Did adding weekly one-on-ones reduce turnover on Team C?'
const TEAM_D = 'Did workload rebalancing on Team D work?'
const TEAM_F = 'Is the recognition routine on Team F working?'
const BANKERS = 'Tell me a joke about bankers.'
/** The confirmation's sentence, which describes its Delete. */
const SENTENCE = 'It leaves Your conversations, and Loopy will not use it again. Answers already sent to reviewers stay with them.'
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const launcher = (page: Page) => page.getByRole('button', { name: /^Open Loopy/ })
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const bar = (page: Page, name: 'Expand' | 'Collapse' | 'Close') => widget(page).getByRole('button', { name, exact: true })
const conversation = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true })
const box = (page: Page) => widget(page).getByLabel('Your question')
const askButton = (page: Page) => widget(page).getByRole('button', { name: 'Ask', exact: true })
const busyButton = (page: Page) => widget(page).getByRole('button', { name: 'Loopy is answering', exact: true })
/** Your conversations, in the copy the view shows (each layout keeps one, the other hidden). */
const yours = (page: Page) => widget(page).getByRole('region', { name: 'Your conversations', exact: true })
/** A conversation's link in Your conversations, by its address. */
const link = (page: Page, id: string) => yours(page).locator(`a[href="/ask?c=${id}"]`)
/** A conversation's delete button, beside its link in the same row. */
const trash = (page: Page, id: string) =>
  yours(page)
    .getByRole('listitem')
    .filter({ has: page.locator(`a[href="/ask?c=${id}"]`) })
    .getByRole('button', { name: /^Delete conversation: / })
const confirmation = (page: Page) => yours(page).getByRole('group', { name: 'Delete this conversation?', exact: true })
const confirmButton = (page: Page) => confirmation(page).getByRole('button', { name: 'Delete', exact: true })
const cancelButton = (page: Page) => confirmation(page).getByRole('button', { name: 'Cancel', exact: true })
const deletedToast = (page: Page) => widget(page).getByRole('status').filter({ hasText: 'Conversation deleted.' })
/** The conversation this browser reopens next time, for each role it remembers one for. */
const remembered = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith('impactloop.ask.conversation.')).map((k) => window.localStorage.getItem(k)))
const rect = async (l: Locator) => (await l.boundingBox())!
/** Two animation frames: the widget's ResizeObserver reports after the first one's callbacks. */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
/** Where an element's top sits in the widget's scroll box, and how far the box is scrolled. */
const inBox = (l: Locator) =>
  l.evaluate((el) => {
    const box = el.closest('.overflow-y-auto')!
    return { top: el.getBoundingClientRect().top - box.getBoundingClientRect().top, scrolled: box.scrollTop }
  })
/** How much further down the widget's scroll box can scroll. */
const roomBelow = (l: Locator) =>
  l.evaluate((el) => {
    const box = el.closest('.overflow-y-auto')!
    return box.scrollHeight - box.clientHeight - box.scrollTop
  })
/** The conversations Your conversations lists, newest first, as the server gives them. */
const listed = async (page: Page) => ((await (await page.request.get('/api/ask/conversations')).json()) as { conversations: { id: string }[] }).conversations.map((c) => c.id)
/** The text a sighted reader sees in an element: text in boxes that show, leaving out what only a screen reader gets. */
const shownText = (l: Locator) =>
  l.evaluate((el) => {
    const shown: string[] = []
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const parent = n.parentElement!
      const r = parent.getBoundingClientRect()
      if (n.textContent!.trim() && getComputedStyle(parent).visibility === 'visible' && r.width > 1 && r.height > 1) shown.push(n.textContent!.trim())
    }
    return shown
  })
/** Answers every question with the stored answer in `id`'s conversation, each held until the test lets it go. */
async function holdAnswers(page: Page, id: string) {
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${id}`)).json()
  const held: (() => void)[] = []
  await page.route(
    (url) => url.pathname === '/api/ask',
    async (route) => {
      await new Promise<void>((resolve) => held.push(resolve))
      await route.fulfill({ json: turns.at(-1) })
    },
  )
  return held
}
/** Fails the next deletions of `id` with the server's error, until unrouted. */
async function failDeletes(page: Page, id: string, error: string) {
  allowed.statuses.add(`500 /api/ask/conversations/${id}`)
  const failing = (url: URL) => url.pathname === `/api/ask/conversations/${id}`
  await page.route(failing, (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 500, json: { error } }) : route.fallback()))
  return () => page.unroute(failing)
}

test('the assistant is Loopy: the launcher, the window, its greeting and Home’s Ask band say so; the screen is still Ask (D170)', async ({ page }) => {
  await signIn(page, 'jordan')
  await expect(launcher(page)).toHaveAccessibleName('Open Loopy')
  await expect(launcher(page)).toHaveAttribute('title', 'Open Loopy')
  // Home's band names Loopy; its title and its link stay as they were.
  const band = page.getByRole('region', { name: 'Ask Loopy', exact: true })
  await expect(band.getByRole('heading', { level: 2, name: 'Did your last intervention make a difference?', exact: true })).toBeVisible()
  await expect(band.getByRole('link', { name: 'Ask a question' })).toHaveAttribute('href', '/ask')
  // The window's bar names it, and so the dialog; the greeting introduces it.
  await launcher(page).click()
  await expect(widget(page)).toBeVisible()
  await expect(widget(page).locator('#ask-widget-title')).toHaveText('Loopy')
  // X15: one short line; what Loopy can do is one tap away.
  await expect(conversation(page).getByText('Hello Jordan, I’m Loopy. Fixed, tested rules produce every number and verdict; I explain them.', { exact: true })).toBeVisible()
  const can = conversation(page).getByText(/^I can tell you whether a meaningful improvement followed an intervention, how complete it was,/)
  await expect(can).toBeHidden()
  await widget(page).locator('summary', { hasText: 'What I can do' }).click()
  await expect(can).toBeVisible()
  await expect(can).toContainText('what has worked for similar teams, and summarize results for leaders.')
  await expect(can).toContainText('For the teams in your units I can also record check-ins and prepare log entries for you to check. Nothing changes until you confirm.')
  // The screen keeps its name, its title and its Ask button (PRD wording).
  await expect(widget(page).getByRole('heading', { level: 1, name: 'Ask about your interventions', exact: true })).toBeVisible()
  await expect(askButton(page)).toBeVisible()
  await bar(page, 'Expand').click()
  await expect(page).toHaveTitle('Ask · ImpactLoop')
  // The old name is nowhere, in the page's text or its attributes.
  expect(await page.content()).not.toContain('Ask ImpactLoop')
})

test('while reviewers pause Loopy’s actions, the greeting says so without opening anything, and What I can do offers no changes (X15, I5)', async ({ page }) => {
  await signIn(page, 'sam')
  // The pause as the capabilities route reports it (I5): no actions and no starters.
  await page.route(
    (url) => url.pathname === '/api/ask/capabilities',
    (route) => route.fulfill({ json: { actions: [], starters: [], paused: true } }),
  )
  await launcher(page).click()
  await expect(conversation(page).getByText(/^Hello \S+, I’m Loopy\. Fixed, tested rules produce every number and verdict; I explain them\. Reviewers have paused my actions for now, so I cannot prepare changes\. Every page still works\.$/)).toBeVisible()
  await widget(page).locator('summary', { hasText: 'What I can do' }).click()
  const can = conversation(page).getByText(/^I can tell you whether a meaningful improvement followed an intervention/)
  await expect(can).toHaveText('I can tell you whether a meaningful improvement followed an intervention, how complete it was, and what has worked for similar teams.')
})

test('a conversation is deleted after a confirmation in place of its row, which Cancel and Escape take back; a reload keeps it gone (D171)', async ({ page }) => {
  // Three conversations, listed newest first ahead of any earlier ones: bankers, then Team F, then Team D.
  const older = await storeAnswer('jordan', TEAM_D)
  const middle = await storeAnswer('jordan', TEAM_F)
  const newest = await storeAnswer('jordan', BANKERS)
  await signIn(page, 'jordan')
  await launcher(page).click()
  // Every row has a delete button after its link, never inside it, named for its conversation.
  for (const [id, title] of [
    [older, TEAM_D],
    [middle, TEAM_F],
    [newest, BANKERS],
  ] as const) {
    await expect(trash(page, id)).toHaveAccessibleName(`Delete conversation: ${title}`)
    await expect(trash(page, id)).toHaveAttribute('title', 'Delete conversation')
    await expect(link(page, id).getByRole('button')).toHaveCount(0)
  }
  await expect(yours(page).getByRole('button', { name: /^Delete conversation: / })).toHaveCount(await yours(page).getByRole('link').count())

  // The confirmation takes the row's place, with focus on Delete, which its sentence describes.
  await trash(page, middle).click()
  await expect(confirmation(page)).toBeVisible()
  await expect(link(page, middle)).toHaveCount(0)
  await expect(confirmButton(page)).toBeFocused()
  await expect(confirmButton(page)).toHaveAccessibleDescription(SENTENCE)
  await expect(cancelButton(page)).toBeEnabled()
  // Cancel brings the row back, with focus on its delete button.
  await cancelButton(page).click()
  await expect(confirmation(page)).toHaveCount(0)
  await expect(link(page, middle)).toBeVisible()
  await expect(trash(page, middle)).toBeFocused()
  // So does Escape in the confirmation, which leaves the window open.
  await page.keyboard.press('Enter')
  await expect(confirmButton(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(confirmation(page)).toHaveCount(0)
  await expect(widget(page)).toBeVisible()
  await expect(trash(page, middle)).toBeFocused()

  // Delete: one request with no body; the row leaves, the toast says so, and focus goes to the conversation now in its
  // place, the next one.
  await page.keyboard.press('Enter')
  const deleted = page.waitForResponse((r) => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/ask/conversations/${middle}`)
  await confirmButton(page).click()
  const response = await deleted
  expect(response.status()).toBe(200)
  expect(response.request().postData()).toBeNull()
  expect(await response.json()).toEqual({ conversationId: middle, deleted: 1 })
  await expect(link(page, middle)).toHaveCount(0)
  await expect(confirmation(page)).toHaveCount(0)
  await expect(deletedToast(page)).toBeVisible()
  await expect(link(page, older)).toBeFocused()
  await expect(link(page, newest)).toBeVisible()

  // Gone for good: after a reload the list no longer has it.
  await page.reload()
  await launcher(page).click()
  await expect(link(page, older)).toBeVisible()
  await expect(link(page, newest)).toBeVisible()
  await expect(link(page, middle)).toHaveCount(0)
})

test('deleting the open conversation leaves an empty conversation, with focus in the question box, which its link reopens empty (D171)', async ({ page }) => {
  const open = await storeAnswer('jordan', TEAM_C)
  await signIn(page, 'jordan')
  await launcher(page).click()
  await link(page, open).click()
  await expect(conversation(page).locator('article').last().getByText(TEAM_C, { exact: true })).toBeVisible()
  await expect(link(page, open)).toHaveAttribute('aria-current', 'true')
  expect(await remembered(page)).toContain(open)
  await trash(page, open).click()
  await confirmButton(page).click()
  // An empty conversation, as New conversation leaves, with this toast instead of its own; Ask no longer reopens it.
  await expect(conversation(page).locator('article')).toHaveCount(0)
  await expect(box(page)).toBeFocused()
  await expect(link(page, open)).toHaveCount(0)
  await expect(widget(page).getByRole('button', { name: 'New conversation' })).toHaveCount(0)
  await expect(deletedToast(page)).toBeVisible()
  await expect(widget(page).getByText(/^New conversation started/)).toHaveCount(0)
  expect(await remembered(page)).not.toContain(open)
  await page.reload()
  await launcher(page).click()
  await expect(box(page)).toBeFocused()
  await expect(conversation(page).locator('article')).toHaveCount(0)
  // Its old link (a bookmark, an earlier notice) opens an empty conversation, with nothing to load and no error.
  await page.goto(`/ask?c=${open}`)
  await expect(bar(page, 'Collapse')).toBeVisible()
  await expect(widget(page).getByRole('heading', { level: 1, name: 'Ask about your interventions', exact: true })).toBeVisible()
  await expect(conversation(page).locator('article')).toHaveCount(0)
  await expect(widget(page).getByText('This could not be loaded')).toHaveCount(0)
  await expect(link(page, open)).toHaveCount(0)
})

test('deleting another conversation leaves the open one as it was: its answer, its mark in the list, the draft, and the conversation Ask reopens (D171)', async ({ page }) => {
  const other = await storeAnswer('jordan', TEAM_D)
  const open = await storeAnswer('jordan', BANKERS)
  const draft = 'A draft to keep'
  await signIn(page, 'jordan')
  await launcher(page).click()
  await link(page, open).click()
  const answer = conversation(page).locator('article').last()
  await expect(answer.getByText(BANKERS, { exact: true })).toBeVisible()
  await expect(link(page, open)).toHaveAttribute('aria-current', 'true')
  expect(await remembered(page)).toContain(open)
  await box(page).fill(draft)
  // The conversation that comes into the deleted one's place: the next one in the list, else the one before.
  const ids = await listed(page)
  const next = ids[ids.indexOf(other) + 1] ?? ids[ids.indexOf(other) - 1]
  await trash(page, other).click()
  await confirmButton(page).click()
  await expect(link(page, other)).toHaveCount(0)
  await expect(deletedToast(page)).toBeVisible()
  // Only the deleted conversation goes: the open one keeps its answer, its mark, the draft and its place in storage, and
  // focus goes to the list, not to the question box.
  await expect(answer.getByText(BANKERS, { exact: true })).toBeVisible()
  await expect(link(page, open)).toHaveAttribute('aria-current', 'true')
  await expect(box(page)).toHaveValue(draft)
  expect(await remembered(page)).toContain(open)
  await expect(link(page, next)).toBeFocused()
  await expect(box(page)).not.toBeFocused()
  // Ask reopens it next time.
  await page.reload()
  await launcher(page).click()
  await expect(link(page, open)).toHaveAttribute('aria-current', 'true')
  await expect(conversation(page).locator('article').last().getByText(BANKERS, { exact: true })).toBeVisible()
})

test('while the open conversation’s deletion is on its way a question waits: none is sent, nothing on screen changes, and the empty conversation follows (D171)', async ({ page }) => {
  const open = await storeAnswer('jordan', BANKERS)
  await signIn(page, 'jordan')
  // A question that went would be listed here and answered with the stored answer, so none reaches the model.
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${open}`)).json()
  const sent: unknown[] = []
  await page.route(
    (url) => url.pathname === '/api/ask',
    (route) => {
      sent.push(route.request().postDataJSON())
      return route.fulfill({ json: turns.at(-1) })
    },
  )
  // The deletion is held until the test lets it go.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname === `/api/ask/conversations/${open}`,
    async (route) => {
      await held
      await route.fallback()
    },
  )
  await launcher(page).click()
  await link(page, open).click()
  await expect(conversation(page).locator('article').last().getByText(BANKERS, { exact: true })).toBeVisible()
  await trash(page, open).click()
  await confirmButton(page).click()
  await expect(confirmation(page).getByRole('button', { name: 'Deleting…', exact: true })).toBeDisabled()
  // A question typed and sent meanwhile, and a suggested one, wait: the box keeps the question and Ask stays as it was.
  await box(page).fill(TEAM_C)
  await box(page).press('Enter')
  await widget(page).getByRole('region', { name: 'Suggested questions', exact: true }).getByRole('button').first().click()
  await expect(askButton(page)).toBeEnabled()
  await expect(box(page)).toHaveValue(TEAM_C)
  await expect(conversation(page).locator('article')).toHaveCount(1)
  release()
  await expect(deletedToast(page)).toBeVisible()
  await expect(conversation(page).locator('article')).toHaveCount(0)
  expect(sent).toEqual([])
})

test('while an answer is on its way the delete buttons wait, dimmed, and an open confirmation stays with its Delete disabled (D171)', async ({ page }) => {
  const first = await storeAnswer('jordan', TEAM_D)
  const second = await storeAnswer('jordan', TEAM_F)
  // The answer comes from a conversation of its own, so the two under test stay as they are.
  const served = await storeAnswer('jordan', BANKERS)
  await signIn(page, 'jordan')
  const held = await holdAnswers(page, served)
  await launcher(page).click()
  await trash(page, first).click()
  await expect(confirmButton(page)).toBeFocused()
  // A question goes while the confirmation is open.
  await box(page).fill(TEAM_C)
  await box(page).press('Enter')
  await expect(busyButton(page)).toBeVisible()
  await expect.poll(() => held.length).toBe(1)
  await expect(confirmation(page)).toBeVisible()
  await expect(confirmButton(page)).toBeDisabled()
  await expect(cancelButton(page)).toBeEnabled()
  // The other rows' delete buttons wait as their links do: marked disabled, dimmed, and a press opens nothing.
  await expect(trash(page, second)).toHaveAttribute('aria-disabled', 'true')
  await expect(trash(page, second)).toBeDisabled()
  await expect(trash(page, second)).toHaveCSS('opacity', '0.5')
  await expect(trash(page, second)).toHaveCSS('cursor', 'not-allowed')
  await expect(link(page, second)).toHaveAttribute('aria-disabled', 'true')
  // The click itself, wherever the button sits under the docked question box.
  await trash(page, second).dispatchEvent('click')
  await expect(link(page, second)).toBeVisible()
  await expect(confirmation(page)).toHaveCount(1)
  await expect(link(page, first)).toHaveCount(0)
  // Once the answer is in, they work again.
  held.shift()!()
  await expect(askButton(page)).toBeVisible()
  await expect(confirmButton(page)).toBeEnabled()
  await expect(trash(page, second)).toBeEnabled()
  await expect(trash(page, second)).not.toHaveAttribute('aria-disabled', 'true')
  await cancelButton(page).click()
  await expect(trash(page, first)).toBeFocused()
})

test('a failed deletion keeps the confirmation open with the server’s message, and focus goes back to Delete (D171)', async ({ page }) => {
  const id = await storeAnswer('jordan', TEAM_F)
  const error = 'The conversation could not be deleted. Try again.'
  const restore = await failDeletes(page, id, error)
  await signIn(page, 'jordan')
  await launcher(page).click()
  await trash(page, id).click()
  await confirmButton(page).click()
  const alert = confirmation(page).getByRole('alert')
  await expect(alert).toHaveText(error)
  await expect(confirmation(page)).toBeVisible()
  await expect(link(page, id)).toHaveCount(0)
  await expect(confirmButton(page)).toBeEnabled()
  await expect(confirmButton(page)).toBeFocused()
  await expect(deletedToast(page)).toHaveCount(0)
  // Once the server takes it, the same Delete goes through, and the message goes with the confirmation.
  await restore()
  await confirmButton(page).click()
  await expect(confirmation(page)).toHaveCount(0)
  await expect(link(page, id)).toHaveCount(0)
  await expect(deletedToast(page)).toBeVisible()
  await expect(widget(page).getByText(error)).toHaveCount(0)
})

test('a conversation deleted meanwhile in another tab leaves the list when its Delete finds nothing left (D171)', async ({ page }) => {
  const id = await storeAnswer('jordan', TEAM_F)
  await signIn(page, 'jordan')
  await launcher(page).click()
  await expect(link(page, id)).toBeVisible()
  // Another tab of the same account, or another viewer of the shared demo account, deletes it first.
  expect((await page.request.delete(`/api/ask/conversations/${id}`)).status()).toBe(200)
  allowed.statuses.add(`404 /api/ask/conversations/${id}`)
  await trash(page, id).click()
  await confirmButton(page).click()
  await expect(confirmation(page)).toHaveCount(0)
  await expect(link(page, id)).toHaveCount(0)
  await expect(deletedToast(page)).toBeVisible()
  await expect(widget(page).getByRole('alert')).toHaveCount(0)
})

test('the expanded view’s list deletes the same way, and a confirmation opened in the compact window is still open after Expand (D171)', async ({ page }) => {
  const older = await storeAnswer('jordan', TEAM_D)
  const newer = await storeAnswer('jordan', TEAM_F)
  await signIn(page, 'jordan')
  await launcher(page).click()
  await trash(page, newer).click()
  await expect(confirmButton(page)).toBeFocused()
  await bar(page, 'Expand').click()
  await expect(bar(page, 'Collapse')).toBeFocused()
  // The expanded view's copy of the list holds the same confirmation, in place of the same row.
  await expect(confirmation(page)).toBeVisible()
  await expect(link(page, newer)).toHaveCount(0)
  await expect(link(page, older)).toBeVisible()
  // Cancel and Escape take it back here too, and Escape in it leaves the view expanded.
  await cancelButton(page).click()
  await expect(trash(page, newer)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(confirmButton(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(confirmation(page)).toHaveCount(0)
  await expect(bar(page, 'Collapse')).toBeVisible()
  await expect(trash(page, newer)).toBeFocused()
  // Escape on a delete button collapses the view, and focus goes to the same row's button in the compact window.
  await page.keyboard.press('Escape')
  await expect(bar(page, 'Expand')).toBeVisible()
  await expect(trash(page, newer)).toBeFocused()
  // Expanded again, Delete removes the row, and focus goes to the conversation now in its place.
  await bar(page, 'Expand').click()
  await trash(page, newer).click()
  await expect(confirmButton(page)).toBeFocused()
  await confirmButton(page).click()
  await expect(link(page, newer)).toHaveCount(0)
  await expect(deletedToast(page)).toBeVisible()
  await expect(link(page, older)).toBeFocused()
  // The compact window's copy has lost it too.
  await bar(page, 'Collapse').click()
  await expect(link(page, older)).toBeVisible()
  await expect(link(page, newer)).toHaveCount(0)
})

test('with focus on the window itself, where Safari, Firefox on a Mac and touch screens leave it, a deletion still moves focus as D171 says', async ({ page }) => {
  const older = await storeAnswer('jordan', TEAM_D)
  const newer = await storeAnswer('jordan', TEAM_F)
  await signIn(page, 'jordan')
  await launcher(page).click()
  await expect(link(page, older)).toBeVisible()
  // There a press on a button focuses the nearest box that takes focus, the dialog, and never the button (a touch screen
  // gives the dialog focus as the widget opens): the dialog has focus, and a click that moves no focus presses the button.
  const press = async (button: Locator) => {
    await widget(page).focus()
    await expect(widget(page)).toBeFocused()
    await button.dispatchEvent('click')
  }
  await press(trash(page, newer))
  await expect(confirmButton(page)).toBeFocused()
  await press(cancelButton(page))
  await expect(confirmation(page)).toHaveCount(0)
  await expect(trash(page, newer)).toBeFocused()
  await press(trash(page, newer))
  await expect(confirmButton(page)).toBeFocused()
  await press(confirmButton(page))
  await expect(link(page, newer)).toHaveCount(0)
  await expect(deletedToast(page)).toBeVisible()
  await expect(link(page, older)).toBeFocused()
})

test('in the compact window a confirmation opens in place of its row and closes there, and a deletion takes the row, while the conversation shows below: nothing above them moves (D171, D168)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const older = await storeAnswer('jordan', TEAM_D)
  const target = await storeAnswer('jordan', TEAM_F)
  // A tall answer, so the box has room to keep its scroll position when the list above it gets shorter.
  const open = await storeAnswer('jordan', TEAM_C)
  await signIn(page, 'jordan')
  await launcher(page).click()
  await link(page, open).click()
  const turn = conversation(page).locator('article').first()
  await expect(turn.getByText(TEAM_C, { exact: true })).toBeVisible()
  // Newest first: the open conversation, the one to delete, then the one that takes its place.
  const rows = yours(page).getByRole('listitem')
  await expect(rows.nth(0).locator(`a[href="/ask?c=${open}"]`)).toBeVisible()
  await expect(rows.nth(1).locator(`a[href="/ask?c=${target}"]`)).toBeVisible()
  await expect(rows.nth(2).locator(`a[href="/ask?c=${older}"]`)).toBeVisible()
  const row = rows.nth(1)
  const trashButton = row.getByRole('button', { name: /^Delete conversation: / })
  await frames(page)
  // The row near the top of the window, the conversation's first turn on screen below the list: where the starters'
  // observer keeps the turns in place while a list loads.
  await row.evaluate((li) => {
    const box = li.closest('.overflow-y-auto')!
    box.scrollTop += li.getBoundingClientRect().top - box.getBoundingClientRect().top - 24
  })
  await frames(page)
  const before = await inBox(row)
  const above = await inBox(rows.nth(0))
  expect(await turn.evaluate((el) => el.getBoundingClientRect().top < el.closest('.overflow-y-auto')!.getBoundingClientRect().bottom), 'the first turn shows').toBe(true)
  // The confirmation takes the row's place, opening downward: its top stays where the row's was, and the box keeps its
  // scroll position.
  await trashButton.click()
  await expect(confirmButton(page)).toBeFocused()
  await frames(page)
  const opened = await inBox(confirmation(page))
  expect(Math.abs(opened.top - before.top), 'the confirmation’s top').toBeLessThanOrEqual(2)
  expect(Math.abs(opened.scrolled - before.scrolled), 'the scroll position').toBeLessThanOrEqual(1)
  // Cancel puts the row back where it was.
  await cancelButton(page).click()
  await expect(trashButton).toBeFocused()
  await frames(page)
  const closed = await inBox(row)
  expect(Math.abs(closed.top - before.top), 'the row’s top').toBeLessThanOrEqual(2)
  expect(Math.abs(closed.scrolled - before.scrolled), 'the scroll position').toBeLessThanOrEqual(1)
  // The deletion, drawn once its response is in: the next row comes into the deleted one's place, and the row above it
  // and the scroll position stay.
  await trashButton.click()
  await expect(confirmButton(page)).toBeFocused()
  expect(await roomBelow(row), 'room below to keep the scroll position').toBeGreaterThan((await rect(confirmation(page))).height)
  await confirmButton(page).click()
  await expect(link(page, target)).toHaveCount(0)
  await expect(link(page, older)).toBeFocused()
  await frames(page)
  const taken = await inBox(link(page, older))
  expect(Math.abs(taken.top - before.top), 'the next row’s top').toBeLessThanOrEqual(2)
  expect(Math.abs(taken.scrolled - before.scrolled), 'the scroll position').toBeLessThanOrEqual(1)
  expect(Math.abs((await inBox(rows.nth(0))).top - above.top), 'the row above').toBeLessThanOrEqual(2)
})

test('while Loopy answers, the question box’s button shows only a spinner, and its name and the live region say Loopy is answering (D174)', async ({ page }) => {
  const id = await storeAnswer('jordan', TEAM_C)
  await signIn(page, 'jordan')
  const held = await holdAnswers(page, id)
  await launcher(page).click()
  await box(page).fill(TEAM_C)
  expect(await shownText(askButton(page))).toEqual(['Ask'])
  const idle = await rect(askButton(page))
  await askButton(page).click()
  // The spinner alone, at the compact window's size, in a button as wide as Ask's, named for what is happening.
  const busy = busyButton(page)
  await expect(busy).toBeDisabled()
  await expect(busy).toHaveAccessibleName('Loopy is answering')
  const spinner = busy.locator('svg.animate-spin')
  await expect(spinner).toBeVisible()
  await expect(spinner).toHaveCSS('width', '14px')
  expect(await shownText(busy)).toEqual([])
  expect((await rect(busy)).width).toBeGreaterThanOrEqual(idle.width)
  await expect(busy).toHaveCSS('cursor', 'wait')
  // The polite live region under the form says so; "Checking the data" is gone, from the widget and the page.
  await expect(widget(page).getByText('Loopy is answering.', { exact: true })).toBeAttached()
  await expect(widget(page)).not.toContainText('Checking the data')
  expect(await page.content()).not.toContain('Checking the data')
  await expect.poll(() => held.length).toBe(1)
  held.shift()!()
  await expect(conversation(page).locator('article').last().getByText(TEAM_C, { exact: true })).toBeVisible()
  await expect(askButton(page)).toBeVisible()
  await expect(widget(page).getByText('Loopy is answering.', { exact: true })).toHaveCount(0)
  await expect(widget(page).getByText('Answer ready above the question box.', { exact: true })).toBeAttached()

  // In the expanded view the spinner keeps that view's size.
  await bar(page, 'Expand').click()
  await box(page).fill(TEAM_C)
  await askButton(page).click()
  await expect(busy.locator('svg.animate-spin')).toHaveCSS('width', '16px')
  expect(await shownText(busy)).toEqual([])
  await expect.poll(() => held.length).toBe(1)
  held.shift()!()
  await expect(askButton(page)).toBeVisible()
})

test('axe finds no WCAG problem in the compact window with a delete confirmation open, with or without its error (D171)', async ({ page }) => {
  const id = await storeAnswer('jordan', BANKERS)
  await signIn(page, 'jordan')
  const check = async (state: string) => {
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), state).toEqual([])
  }
  await launcher(page).click()
  await trash(page, id).click()
  await expect(confirmButton(page)).toBeFocused()
  await check('the confirmation')
  await failDeletes(page, id, 'The conversation could not be deleted. Try again.')
  await confirmButton(page).click()
  await expect(confirmation(page).getByRole('alert')).toBeVisible()
  await check('the confirmation with its error')
})
