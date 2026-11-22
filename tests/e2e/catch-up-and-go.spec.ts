// S10 in the browser: a catch-up of check-ins said in one sentence (A3), placed by fixed rules on the team's open
// check-ins, each placed one a card of its own that only its Confirm records, the rest blank with the three answers; and
// links for a plain request to go somewhere (P4), answered by rules while Ask is paused. Neither calls the model (the
// model's routes are counted, and Ask's is answered here as paused); every new state passes axe at a computer's and a
// phone's width.
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import type { CheckInsDto } from '../../shared/api'
import { ASK_PAUSED } from '../../shared/ai'
import { formatDate } from '../../src/lib/format'
import { GO_TEXT } from '../../src/lib/commands'
import { ACCOUNT, allowed, expect, signIn, test } from './fixtures'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const newest = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()

async function openLoopy(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await expect(widget(page)).toBeVisible()
}

/** axe on Loopy's window at both widths, with no exceptions. */
async function axeAtBothSizes(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await openLoopy(page)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    // A new turn comes into view with a smooth scroll: axe reads the window once it has stopped, not while the turn's
    // links are still under the question box (target-size then counts them as covered).
    const scroller = widget(page).locator('.overflow-y-auto')
    const settled = async () => {
      const top = await scroller.evaluate((el) => el.scrollTop)
      await page.waitForTimeout(200)
      return top === (await scroller.evaluate((el) => el.scrollTop))
    }
    await expect.poll(settled).toBe(true)
    const found = (await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `Loopy at ${size.width} px`).toEqual([])
  }
  await page.setViewportSize(SIZES[0])
}

/** Requests that reach the model (Ask and the two AI fills). */
function countModelCalls(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && (path === '/api/ask' || path === '/api/interventions/parse')) sent.push(path)
  })
  return sent
}

let admin: APIRequestContext
test.beforeAll(async ({ playwright }, info) => {
  admin = await playwright.request.newContext({ baseURL: info.project.use.baseURL })
  const riley = ACCOUNT.riley
  expect((await admin.post('/api/auth/login', { data: { email: riley.email, password: riley.password } })).ok()).toBe(true)
  await admin.post('/api/auth/accept-notice', { data: {} })
})
// The catch-up records a check-in and takes it back; the end-to-end database still goes back to its original data after.
test.afterAll(async () => {
  expect((await admin.post('/api/admin/reset', { data: { confirm: 'RESET' } })).ok()).toBe(true)
  await admin.dispose()
})

test.describe('A3: a catch-up of check-ins in one sentence', () => {
  // The fixed rules read these sentences; one they no longer read whole would go to the AI fill, which the counter below
  // does not see, so it runs on the server whose AI key is invalid: such a call fails here, never billed (scripts-tests-1).
  test.use({ baseURL: 'http://localhost:3101' })
  test('one card per placed check-in, the rest blank with three answers, no record-all, and only a Confirm records', async ({ page }) => {
    await signIn(page, 'sam')
    const model = countModelCalls(page)
    const due = (await (await page.request.get('/api/check-ins')).json() as CheckInsDto).due.filter((c) => c.intervention.id === 'IL-1050')
    const overdue = due.filter((c) => c.overdue)
    expect(overdue.length, 'Deposit Account Services’s recognition routine has three overdue check-ins').toBeGreaterThanOrEqual(3)
    // "The last two times" are the newest two overdue ones; "the time before" the one before them.
    const placed = overdue.slice(-3)
    const blank = due.filter((c) => !placed.includes(c))

    await page.goto('/app')
    await openLoopy(page)
    await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
    const box = widget(page).getByLabel('Your description', { exact: true })
    await box.fill("Deposit Account Services's routine was done as planned the last two times, partly the time before")
    await box.press('Enter')
    const turn = newest(page)
    await expect(turn.getByText(/^Your words give answers for 3 check-ins of Recognition routine on Deposit Account Services\. /)).toBeVisible()
    await expect(turn.getByText('Read by fixed rules, with no AI. Your description was not stored.', { exact: true })).toBeVisible()
    const confirm = (c: (typeof due)[number]) => turn.getByRole('button', { name: `Confirm: Check-in ${c.number} for IL-1050 on Deposit Account Services`, exact: true })
    for (const c of placed) {
      await expect(confirm(c)).toBeVisible()
      await expect(turn.getByRole('button', { name: `Cancel: Check-in ${c.number} for IL-1050 on Deposit Account Services`, exact: true })).toBeVisible()
    }
    for (const c of blank) await expect(turn.getByRole('group', { name: `Record the check-in due ${formatDate(c.dueDate)} for Recognition routine, Deposit Account Services`, exact: true })).toBeVisible()
    // Never all at once (FR-03).
    await expect(turn.getByRole('button', { name: /\ball\b/i })).toHaveCount(0)
    await axeAtBothSizes(page)

    // One Confirm records its one check-in: the other cards still wait.
    const newestOne = placed[2]
    await confirm(newestOne).click()
    const undo = turn.getByRole('button', { name: `Undo: Check-in ${newestOne.number} for IL-1050 on Deposit Account Services`, exact: true })
    await expect(undo).toBeVisible()
    const open = (await (await page.request.get('/api/check-ins')).json() as CheckInsDto).due.map((c) => c.id)
    expect(open).not.toContain(newestOne.id)
    for (const c of [...placed.slice(0, 2), ...blank]) expect(open).toContain(c.id)
    await axeAtBothSizes(page)
    await undo.click()
    await expect(undo).toHaveCount(0)
    for (const c of placed.slice(0, 2)) await turn.getByRole('button', { name: `Cancel: Check-in ${c.number} for IL-1050 on Deposit Account Services`, exact: true }).click()
    await expect(confirm(placed[0])).toHaveCount(0)
    expect((await (await page.request.get('/api/check-ins')).json() as CheckInsDto).due.map((c) => c.id)).toEqual(expect.arrayContaining(due.map((c) => c.id)))
    expect(model).toEqual([])
  })
})

test.describe('P4: links for a plain request to go somewhere', () => {
  test('"open IL-…" sent twice while the role’s list loads is asked once; a conversation opened meanwhile keeps it out (client-1)', async ({ page }) => {
    await signIn(page, 'sam')
    // Ask is answered here, so the model is never reached; each question it receives is counted.
    const asked: string[] = []
    const reply = (question: string) => ({ id: 970_000 + asked.length, conversationId: randomUUID(), question, answerType: 'general', restatement: null, explanation: 'There is no such entry in your list.', explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false })
    await page.route((url) => url.pathname === '/api/ask', (route) => {
      const { question } = route.request().postDataJSON() as { question: string }
      asked.push(question)
      return route.fulfill({ json: reply(question) })
    })
    // The role's list arrives only when the test lets it.
    let release = () => {}
    let held = new Promise<void>((done) => (release = done))
    await page.route((url) => url.pathname === '/api/interventions', async (route) => {
      await held
      await route.continue()
    })
    await page.goto('/app')
    await openLoopy(page)
    const box = widget(page).getByLabel('Your question', { exact: true })
    await box.fill('open IL-9999')
    const listed = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/interventions')
    await box.press('Enter')
    await listed
    // A second Enter while it loads: as a double press of the key.
    await box.press('Enter')
    release()
    await expect(newest(page).getByText('There is no such entry in your list.', { exact: true })).toBeVisible()
    expect(asked).toEqual(['open IL-9999'])

    // While the list loads Loopy is busy, so no other conversation can open and take the question in.
    held = new Promise<void>((done) => (release = done))
    await box.fill('open IL-9998')
    const again = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/interventions')
    await box.press('Enter')
    await again
    await expect(widget(page).getByRole('button', { name: 'New conversation' }).first()).toBeDisabled()
    release()
    await expect(widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').filter({ hasText: 'open IL-9998' })).toHaveCount(1)
    expect(asked).toEqual(['open IL-9999', 'open IL-9998'])
  })

  test('while Ask is paused, "open Mortgage Servicing" gets links with no model call; a question still goes to Ask, with no links', async ({ page }) => {
    // Ask's paused reply, as at the spending limit: expected here.
    allowed.statuses.add('503 /api/ask')
    await page.route('**/api/ai/status', (r) => r.fulfill({ json: { paused: true, reason: 'limit' } }))
    await page.route('**/api/ask', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 503, json: { error: ASK_PAUSED.limit, code: 'AI_UNAVAILABLE' } }) : r.fallback()))
    await signIn(page, 'sam')
    const model = countModelCalls(page)
    await page.goto('/app')
    await openLoopy(page)
    await expect(widget(page).getByText('Ask is paused', { exact: true })).toBeVisible()
    const box = widget(page).getByLabel('Your question', { exact: true })
    await box.fill('open Mortgage Servicing')
    await box.press('Enter')
    const turn = newest(page)
    await expect(turn.getByText(GO_TEXT.intro, { exact: true })).toBeVisible()
    await expect(turn.getByRole('link', { name: 'Open Team results for Mortgage Servicing', exact: true })).toHaveAttribute('href', '/teams/C')
    await expect(turn.getByRole('link', { name: 'Open Mortgage Servicing’s interventions', exact: true })).toHaveAttribute('href', '/interventions?teamId=C')
    await expect(box).toHaveValue('')
    expect(model).toEqual([])
    await axeAtBothSizes(page)

    // The links never move by themselves; a tap opens the page.
    await expect(page).toHaveURL(/\/app$/)
    await turn.getByRole('link', { name: 'Open Team results for Mortgage Servicing', exact: true }).click()
    await expect(page).toHaveURL(/\/teams\/C$/)

    // A request that needs data goes to Ask (paused here), with no links.
    await openLoopy(page)
    await box.fill('Show the engagement trend for Mortgage Servicing')
    await box.press('Enter')
    await expect.poll(() => model.length).toBe(1)
    // No Go turn for it; the paused panel links the team it names, by the same rules (X12), beside the first turn's two.
    await expect(widget(page).getByRole('region', { name: 'Conversation', exact: true }).getByText(GO_TEXT.intro, { exact: true })).toHaveCount(1)
    await expect(widget(page).getByRole('region', { name: 'Conversation', exact: true }).getByRole('link', { name: /^Open (?:Team results for )?Mortgage Servicing/ })).toHaveCount(4)
    // "Ask Loopy instead" sends the request itself to Ask.
    await widget(page).getByRole('button', { name: GO_TEXT.ask, exact: true }).click()
    await expect.poll(() => model.length).toBe(2)

    // An entry only from Sam's own list: IL-1050 is his; IL-9999 is none, so it goes to Ask, with no link.
    const conversation = widget(page).getByRole('region', { name: 'Conversation', exact: true })
    await box.fill('go to IL-1050')
    await box.press('Enter')
    await expect(conversation.getByRole('link', { name: 'Open IL-1050', exact: true })).toHaveAttribute('href', '/interventions/IL-1050')
    expect(model).toHaveLength(2)
    await box.fill('go to IL-9999')
    await box.press('Enter')
    await expect.poll(() => model.length).toBe(3)
    await expect(conversation.getByRole('link', { name: 'Open IL-9999', exact: true })).toHaveCount(0)
  })
})
