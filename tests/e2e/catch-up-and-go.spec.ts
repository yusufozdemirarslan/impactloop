// S10 in the browser: a catch-up of check-ins said in one sentence (A3), placed by fixed rules on the team's open
// check-ins, each placed one a card of its own that only its Confirm records, the rest blank with the three answers; and
// links for a plain request to go somewhere (P4), answered by rules while Ask is paused. Neither calls the model (the
// model's routes are counted, and Ask's is answered here as paused); every new state passes axe at a computer's and a
// phone's width.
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
  test('one card per placed check-in, the rest blank with three answers, no record-all, and only a Confirm records', async ({ page }) => {
    await signIn(page, 'sam')
    const model = countModelCalls(page)
    const due = (await (await page.request.get('/api/check-ins')).json() as CheckInsDto).due.filter((c) => c.intervention.id === 'IL-1050')
    const overdue = due.filter((c) => c.overdue)
    expect(overdue.length, 'Team G’s recognition routine has three overdue check-ins').toBeGreaterThanOrEqual(3)
    // "The last two times" are the newest two overdue ones; "the time before" the one before them.
    const placed = overdue.slice(-3)
    const blank = due.filter((c) => !placed.includes(c))

    await page.goto('/app')
    await openLoopy(page)
    await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
    const box = widget(page).getByLabel('Your description', { exact: true })
    await box.fill("Team G's routine was done as planned the last two times, partly the time before")
    await box.press('Enter')
    const turn = newest(page)
    await expect(turn.getByText(/^Your words give answers for 3 check-ins of Recognition routine on Team G\. /)).toBeVisible()
    await expect(turn.getByText('Read by fixed rules, with no AI. Your description was not stored.', { exact: true })).toBeVisible()
    const confirm = (c: (typeof due)[number]) => turn.getByRole('button', { name: `Confirm: Check-in ${c.number} for IL-1050 on Team G`, exact: true })
    for (const c of placed) {
      await expect(confirm(c)).toBeVisible()
      await expect(turn.getByRole('button', { name: `Cancel: Check-in ${c.number} for IL-1050 on Team G`, exact: true })).toBeVisible()
    }
    for (const c of blank) await expect(turn.getByRole('group', { name: `Record the check-in due ${formatDate(c.dueDate)} for Recognition routine, Team G`, exact: true })).toBeVisible()
    // Never all at once (FR-03).
    await expect(turn.getByRole('button', { name: /\ball\b/i })).toHaveCount(0)
    await axeAtBothSizes(page)

    // One Confirm records its one check-in: the other cards still wait.
    const newestOne = placed[2]
    await confirm(newestOne).click()
    const undo = turn.getByRole('button', { name: `Undo: Check-in ${newestOne.number} for IL-1050 on Team G`, exact: true })
    await expect(undo).toBeVisible()
    const open = (await (await page.request.get('/api/check-ins')).json() as CheckInsDto).due.map((c) => c.id)
    expect(open).not.toContain(newestOne.id)
    for (const c of [...placed.slice(0, 2), ...blank]) expect(open).toContain(c.id)
    await axeAtBothSizes(page)
    await undo.click()
    await expect(undo).toHaveCount(0)
    for (const c of placed.slice(0, 2)) await turn.getByRole('button', { name: `Cancel: Check-in ${c.number} for IL-1050 on Team G`, exact: true }).click()
    await expect(confirm(placed[0])).toHaveCount(0)
    expect((await (await page.request.get('/api/check-ins')).json() as CheckInsDto).due.map((c) => c.id)).toEqual(expect.arrayContaining(due.map((c) => c.id)))
    expect(model).toEqual([])
  })
})

test.describe('P4: links for a plain request to go somewhere', () => {
  test('while Ask is paused, "open Team C" gets links with no model call; a question still goes to Ask, with no links', async ({ page }) => {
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
    await box.fill('open Team C')
    await box.press('Enter')
    const turn = newest(page)
    await expect(turn.getByText(GO_TEXT.intro, { exact: true })).toBeVisible()
    await expect(turn.getByRole('link', { name: 'Open Team results for Team C', exact: true })).toHaveAttribute('href', '/teams/C')
    await expect(turn.getByRole('link', { name: 'Open Team C’s interventions', exact: true })).toHaveAttribute('href', '/interventions?teamId=C')
    await expect(box).toHaveValue('')
    expect(model).toEqual([])
    await axeAtBothSizes(page)

    // The links never move by themselves; a tap opens the page.
    await expect(page).toHaveURL(/\/app$/)
    await turn.getByRole('link', { name: 'Open Team results for Team C', exact: true }).click()
    await expect(page).toHaveURL(/\/teams\/C$/)

    // A request that needs data goes to Ask (paused here), with no links.
    await openLoopy(page)
    await box.fill('Show the engagement trend for Team C')
    await box.press('Enter')
    await expect.poll(() => model.length).toBe(1)
    await expect(widget(page).getByRole('region', { name: 'Conversation', exact: true }).getByRole('link', { name: /^Open Team/ })).toHaveCount(2)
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
