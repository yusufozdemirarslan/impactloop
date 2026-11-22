// Loopy's cards (F2, F18, F19, F11, F6, A1, SM): a tap or a model makes a card and only Confirm records the one check-in. No live model:
// each question is answered with a built answer, and the cards themselves run against the real server. Each test undoes
// what it records, so the check-in rows stay open for the specs after it.
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { CheckInRowDto, PendingActionDto } from '../../shared/api'
import { E2E_DATABASE_URL } from '../../scripts/test-databases'
import { ACCOUNT, allowed, expect, signIn, signOut, test } from './fixtures'
import { askQuestion } from './helpers'

const QUESTION = 'Was this carried out?'
const NOTE = 'A check-in was recorded after this answer. Ask again for the current result.'
/** The server's sentence once saved, and not the card's "Recorded now, ..." note about lateness. */
const RECEIPT = /^Recorded( on time)?: /
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const answersOf = (page: Page) => widget(page).getByRole('group', { name: /^Record the check-in due / })
const cardOf = (page: Page) => widget(page).getByRole('group', { name: 'Record this check-in?', exact: true })
const confirmOf = (page: Page) => cardOf(page).getByRole('button', { name: /^Confirm: Check-in \d+ for IL-\d+ on / })
const cancelOf = (page: Page) => cardOf(page).getByRole('button', { name: /^Cancel: Check-in \d+ for IL-\d+ on / })
const undoOf = (page: Page) => cardOf(page).getByRole('button', { name: /^Undo: Check-in \d+ for IL-\d+ on / })
const dueRows = async (page: Page) => (await (await page.request.get('/api/check-ins')).json()).due as CheckInRowDto[]
const isOpen = async (page: Page, id: number) => (await dueRows(page)).some((r) => r.id === id)
/** The three answers of the row under test, wherever they show. */
const answersOfRow = async (page: Page) => widget(page).getByRole('group', { name: `Record the check-in due ${await formatted(row)} for ${row.intervention.typeLabel}, ${row.intervention.teamName}` })
const lastAnswer = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()

let row: CheckInRowDto
let answerId = 900_000

/** The first open check-in of the signed-in account, and an answer showing it as completion unknown, served for every question. */
async function serveAnswer(page: Page, over: Record<string, unknown> = {}) {
  const open = (await dueRows(page)).filter((r) => r.intervention.status !== 'Stopped')
  row = open[0]
  const detail = await (await page.request.get(`/api/interventions/${row.intervention.id}`)).json()
  const { assessment } = detail.intervention
  const verdict = { interventionId: row.intervention.id, teamId: row.intervention.teamId, teamName: row.intervention.teamName, typeLabel: row.intervention.typeLabel, status: row.intervention.status, assessment: { ...assessment, state: 'completion-unknown', stateLabel: 'Completion unknown', label: undefined, confidence: undefined }, charts: [], discussion: null }
  const answer = { id: ++answerId, conversationId: randomUUID(), question: QUESTION, answerType: 'completion', verdicts: [verdict], explanation: 'Completion is unknown.', explanationSource: 'rules', restatement: null, clarifyingQuestion: null, notes: [], decline: null, checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false, ...over }
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
  return answer
}

/** Asks, then taps an answer on the first row: the card that makes, and its id. */
async function tapped(page: Page, response = 'Done as planned') {
  await askQuestion(page, QUESTION)
  const made = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/actions' && r.request().method() === 'POST')
  await answersOf(page).first().getByRole('button', { name: response, exact: true }).click()
  const { action } = (await (await made).json()) as { action: PendingActionDto }
  await expect(cardOf(page)).toBeVisible()
  return action
}

async function inDatabase<T>(work: (db: Awaited<ReturnType<typeof dbOf>>) => Promise<T>) {
  const db = await dbOf()
  try {
    return await work(db)
  } finally {
    await db.$disconnect()
  }
}
const dbOf = async () => (await import('../../server/db')).createDb(E2E_DATABASE_URL)

const violations = async (page: Page) => (await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)

test.beforeEach(async ({ page }) => {
  await signIn(page, 'sam')
})
// Whatever a failing test left recorded goes back, so the next test finds the row open.
test.afterEach(async ({ page }) => {
  if (row && !(await isOpen(page, row.id).catch(() => true))) await page.request.post(`/api/check-ins/${row.id}/undo`, { data: {} }).catch(() => undefined)
  const conversations = stored.splice(0)
  if (conversations.length) await inDatabase((db) => db.agentQuery.deleteMany({ where: { conversationId: { in: conversations } } }))
})

test('a tap shows the card and writes nothing until Confirm; Cancel returns to the answers', async ({ page }) => {
  await serveAnswer(page)
  const action = await tapped(page)
  await expect(cardOf(page)).toContainText('Not recorded')
  await expect(cardOf(page)).toContainText('Done as planned')
  await expect(cardOf(page).getByRole('link', { name: 'Edit in the form' })).toHaveAttribute('href', `/check-ins?intervention=${row.intervention.id}`)
  expect(action.status).toBe('pending')
  expect(await isOpen(page, row.id)).toBe(true)

  await cancelOf(page).click()
  await expect(answersOf(page).first()).toBeFocused()
  await expect(cardOf(page)).toHaveCount(0)
  expect(await isOpen(page, row.id)).toBe(true)
})

test('Confirm records one check-in and moves focus to the receipt; Undo brings the answers back', async ({ page }) => {
  await serveAnswer(page)
  await tapped(page, 'Partly done')
  await confirmOf(page).click()
  const receipt = cardOf(page).getByText(RECEIPT)
  await expect(receipt).toBeVisible()
  await expect(receipt.locator('xpath=ancestor-or-self::p[1]')).toBeFocused()
  expect(await isOpen(page, row.id)).toBe(false)
  await expect(widget(page).getByText('A check-in was recorded after this answer. Ask again for the current result.')).toBeVisible()

  await undoOf(page).click()
  await expect(answersOf(page).first()).toBeFocused()
  expect(await isOpen(page, row.id)).toBe(true)
})

test('Undo and Cancel on a row’s card leave a receipt in the row until the next answer (X9)', async ({ page }) => {
  await serveAnswer(page)
  await tapped(page)
  const rowsLoaded = () => page.waitForResponse((r) => new URL(r.url()).pathname === '/api/check-ins')
  // Confirm's own reload of the rows first, so the one awaited below is Undo's.
  const confirmed = rowsLoaded()
  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await confirmed
  // Undo: the answers come back with focus on their group, and the server's own sentence says what happened, on screen in
  // the row and once to a screen reader.
  const reloaded = rowsLoaded()
  await undoOf(page).click()
  await expect(answersOf(page).first()).toBeFocused()
  const undone = /^Undone: Done as planned for .+ on .+ is no longer recorded\.$/
  const receipt = widget(page).getByRole('listitem').getByText(undone)
  await expect(receipt).toBeVisible()
  const item = widget(page).getByRole('listitem').filter({ hasText: /Undone: Done as planned for .+ is no longer recorded\./ })
  await expect(item).toHaveCount(1)
  await expect(item.getByRole('group', { name: /^Record the check-in due / })).toBeVisible()
  await expect(widget(page).locator('[aria-live="polite"]').filter({ hasText: /^Undone: Done as planned/ })).toHaveCount(1)
  expect(await isOpen(page, row.id)).toBe(true)
  // The rows load again (dataChanged), and the receipt stays.
  await reloaded
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await expect(receipt).toBeVisible()
  // Once heard, the polite line empties, so browsing the block reads the receipt once, in its row (A1).
  await expect(widget(page).locator('[aria-live="polite"]').filter({ hasText: /^Undone: / })).toHaveCount(0, { timeout: 10_000 })
  await expect(receipt).toBeVisible()

  // The next answer in the row takes the receipt away and makes a new card.
  await answersOf(page).first().getByRole('button', { name: 'Partly done', exact: true }).click()
  await expect(cardOf(page)).toBeVisible()
  await expect(receipt).toHaveCount(0)
  // Cancel says so the same way.
  await cancelOf(page).click()
  await expect(answersOf(page).first()).toBeFocused()
  await expect(widget(page).getByRole('listitem').getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
  await expect(widget(page).locator('[aria-live="polite"]').filter({ hasText: /^Cancelled\. Nothing changed\.$/ })).toHaveCount(1)
  expect(await isOpen(page, row.id)).toBe(true)
  expect(await violations(page)).toEqual([])
})

test('a card to decide is a tinted callout; once saved it keeps only the teal rule (7b)', async ({ page }) => {
  await serveAnswer(page)
  await tapped(page)
  await expect(cardOf(page)).toHaveCSS('background-color', 'rgb(231, 247, 243)')
  await expect(cardOf(page)).toHaveCSS('border-left-color', 'rgb(0, 127, 115)')
  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await expect(cardOf(page)).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(cardOf(page)).toHaveCSS('border-left-color', 'rgb(0, 127, 115)')
  await undoOf(page).click()
  await expect(answersOf(page).first()).toBeFocused()
})

test('an answer asked after a Confirm shows no card for that check-in, takes no focus and carries no note', async ({ page }) => {
  const answer = await serveAnswer(page)
  await tapped(page)
  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()

  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { ...answer, id: ++answerId } }))
  await widget(page).getByRole('button', { name: 'Ask again', exact: true }).click()
  await expect(widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article')).toHaveCount(2)
  await expect(lastAnswer(page).getByRole('link', { name: 'Open intervention' })).toBeVisible()

  await expect(cardOf(page)).toHaveCount(1)
  await expect(confirmOf(page)).toHaveCount(0)
  await expect(await answersOfRow(page)).toHaveCount(0)
  await expect(widget(page).getByText(NOTE)).toHaveCount(1)
  await expect(lastAnswer(page).getByText(NOTE)).toHaveCount(0)
  await expect(lastAnswer(page).locator('[role="group"]:focus')).toHaveCount(0)
})

test('a check-in recorded on this visit stays out of later answers even while the list could not reload', async ({ page }) => {
  const answer = await serveAnswer(page)
  await tapped(page)
  await page.route((url) => url.pathname === '/api/check-ins', (route) => route.abort('aborted'))
  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { ...answer, id: ++answerId } }))
  await widget(page).getByRole('button', { name: 'Ask again', exact: true }).click()
  await expect(widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article')).toHaveCount(2)
  await expect(lastAnswer(page).getByRole('link', { name: 'Open intervention' })).toBeVisible()
  await expect(await answersOfRow(page)).toHaveCount(0)
})

/** Makes the served answer's conversation one that can be left and reopened; the function it gives mounts the card again. */
async function reopenable(page: Page, answer: Awaited<ReturnType<typeof serveAnswer>>) {
  await page.route((url) => url.pathname === '/api/ask/conversations', (route) => route.fulfill({ json: { conversations: [{ id: answer.conversationId, title: QUESTION, questions: 1 }] } }))
  await page.route((url) => url.pathname === '/api/ask/history', (route) => route.fulfill({ json: { conversationId: answer.conversationId, turns: [answer], hidden: 0 } }))
  return async () => {
    await widget(page).getByRole('button', { name: 'New conversation' }).click()
    await expect(cardOf(page)).toHaveCount(0)
    await widget(page).locator(`a[href="/ask?c=${answer.conversationId}"]`).first().click()
    await expect(cardOf(page)).toBeVisible()
  }
}

test('a card refused at Confirm mounts again as it ended', async ({ page }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  const reopen = await reopenable(page, await serveAnswer(page))
  await tapped(page)
  await page.route((url) => url.pathname.endsWith('/confirm'), (route) => route.fulfill({ status: 409, json: { error: 'This record changed after the card was made. Check the new values and ask again.', code: 'ACTION_CHANGED' } }))
  await confirmOf(page).click()
  await expect(cardOf(page).getByRole('alert')).toBeVisible()
  await reopen()
  await expect(cardOf(page).getByText('This change was not saved.')).toBeVisible()
  await expect(confirmOf(page)).toHaveCount(0)
})

test('a card whose time ran out mounts again as expired', async ({ page }) => {
  const reopen = await reopenable(page, await serveAnswer(page))
  await page.route(
    (url) => url.pathname === '/api/ask/actions',
    async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const response = await route.fetch()
      const json = await response.json()
      json.action.expiresAt = new Date(Date.parse(json.action.createdAt) + 1200).toISOString()
      await route.fulfill({ response, json })
    },
  )
  await tapped(page)
  await expect(confirmOf(page)).toHaveCount(0)
  await reopen()
  // Not retried: a card that forgot would show Confirm until its 1.2 seconds ran out again.
  expect(await confirmOf(page).count()).toBe(0)
  await expect(cardOf(page).locator('p', { hasText: 'This card expired.' }).last()).toBeVisible()
})

test('a card that mounts again in its conversation keeps its status and does not take focus', async ({ page }) => {
  const leaveAndReturn = await reopenable(page, await serveAnswer(page))

  await tapped(page)
  await leaveAndReturn()
  await expect(confirmOf(page)).toBeVisible()
  await expect(cardOf(page)).not.toBeFocused()

  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await leaveAndReturn()
  // The server's own receipt stays when the card mounts again, never the generic "Done." (client-5).
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await expect(confirmOf(page)).toHaveCount(0)
  await expect(cardOf(page).getByText(/^Card ready/)).toHaveCount(0)
  await expect(cardOf(page)).not.toBeFocused()
})

test('Escape in a card means Cancel, and the widget stays open', async ({ page }) => {
  await serveAnswer(page)
  await tapped(page)
  await expect(cardOf(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(answersOf(page).first()).toBeFocused()
  await expect(widget(page)).toBeVisible()
  expect(await isOpen(page, row.id)).toBe(true)
})

test('a card past its time refuses Confirm, says so, and offers the answers again', async ({ page }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  await serveAnswer(page)
  const action = await tapped(page)
  await inDatabase((db) => db.pendingAction.update({ where: { id: action.id }, data: { expiresAt: new Date(Date.now() - 1000) } }))
  await confirmOf(page).click()
  const alert = cardOf(page).getByRole('alert')
  await expect(alert).toContainText('This card expired.')
  await expect(alert).toBeFocused()
  await expect(confirmOf(page)).toHaveCount(0)
  expect(await isOpen(page, row.id)).toBe(true)

  await widget(page).getByRole('button', { name: /^Choose an answer again/ }).click()
  await expect(answersOf(page).first()).toBeFocused()
})

test('a card whose time runs out on screen turns inert without moving focus', async ({ page }) => {
  await serveAnswer(page)
  await page.route(
    (url) => url.pathname === '/api/ask/actions',
    async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const response = await route.fetch()
      const json = await response.json()
      json.action.expiresAt = new Date(Date.parse(json.action.createdAt) + 1200).toISOString()
      await route.fulfill({ response, json })
    },
  )
  await tapped(page)
  await page.getByLabel('Your question').focus()
  await expect(cardOf(page).locator('p', { hasText: 'This card expired.' }).last()).toBeVisible()
  await expect(confirmOf(page)).toHaveCount(0)
  await expect(page.getByLabel('Your question')).toBeFocused()
})

test('a double click on Confirm sends one request and records one check-in', async ({ page }) => {
  await serveAnswer(page)
  await tapped(page)
  const sent: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/confirm')) sent.push(r.url())
  })
  await confirmOf(page).dblclick()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  expect(sent).toHaveLength(1)
  await undoOf(page).click()
  await expect(answersOf(page).first()).toBeFocused()
})

test('a double click on Undo sends one request and takes the answer back once (gap-11)', async ({ page }) => {
  await serveAnswer(page)
  await tapped(page)
  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  const sent: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/undo')) sent.push(r.url())
  })
  await undoOf(page).dblclick()
  await expect(answersOf(page).first()).toBeFocused()
  expect(sent).toHaveLength(1)
  expect(await isOpen(page, row.id)).toBe(true)
})

test('Confirm after the session ended in another tab goes to sign in and saves nothing; signed in again, the reopened card is inert (gap-10)', async ({ page, context }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  const { action, conversationId, words } = await proposed(page)
  await askQuestion(page, words)
  await expect(confirmOf(page)).toBeVisible()
  // Signed out in another tab of the same browser.
  const other = await context.newPage()
  await other.goto('/app')
  await signOut(other)
  await other.close()
  await confirmOf(page).click()
  await page.waitForURL(/\/login/)
  const [card, checkIn] = await inDatabase((db) => Promise.all([db.pendingAction.findUniqueOrThrow({ where: { id: action.id } }), db.checkIn.findUniqueOrThrow({ where: { id: row.id } })]))
  expect(card.status).toBe('pending')
  expect(checkIn.recordedDate).toBeNull()
  // A new session: the card was the old one's, so it reopens inert and nothing can confirm it.
  await signIn(page, 'sam')
  await page.goto(`/ask?c=${conversationId}`)
  await expect(cardOf(page)).toContainText('This card expired.')
  await expect(widget(page).getByRole('button', { name: /^(Confirm|Cancel|Undo):/ })).toHaveCount(0)
  expect((await page.request.post(`/api/ask/actions/${action.id}/confirm`, { data: {} })).status()).toBe(404)
  expect(await isOpen(page, row.id)).toBe(true)
})

test('two tabs: one check-in tapped in both is recorded once and the other tab says so', async ({ page, context }) => {
  const answer = await serveAnswer(page)
  const other = await context.newPage()
  await other.goto('/app')
  await other.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { ...answer, id: answer.id + 1 } }))
  await tapped(page)
  await askQuestion(other, QUESTION)
  await answersOf(other).first().getByRole('button', { name: 'Done as planned', exact: true }).click()
  await expect(cardOf(other)).toBeVisible()

  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  const reloaded = other.waitForResponse((r) => new URL(r.url()).pathname === '/api/check-ins')
  await confirmOf(other).click()
  const alert = cardOf(other).getByRole('alert')
  await expect(alert).toContainText('This check-in is already recorded.')
  await expect(alert.getByRole('link', { name: 'Open the check-in to see it as it is now.' })).toBeVisible()
  // The list has already reloaded without the row, so choosing again finds nothing left to answer.
  await reloaded
  await cardOf(other).getByRole('button', { name: /^Choose an answer again/ }).click()
  await expect(await answersOfRow(other)).toHaveCount(0)
  await undoOf(page).click()
  await expect(answersOf(page).first()).toBeVisible()
  await other.close()
})

test('two tabs on one card: the second sees it was already decided', async ({ page, context }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  await serveAnswer(page)
  const made = await (await page.request.post('/api/ask/actions', { data: { kind: 'check-in.record', input: { checkInId: row.id, response: 'Not done' } } })).json()
  const action = made.action as PendingActionDto
  const fresh = (id: number) => ({ id, conversationId: randomUUID(), question: QUESTION, answerType: 'general', explanation: 'Here is a card.', notes: [], checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: action.id, kind: action.kind, targetTeams: [row.intervention.teamId], preview: action.preview } })
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: fresh(++answerId) }))
  const other = await context.newPage()
  await other.goto('/app')
  await other.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: fresh(++answerId) }))
  await askQuestion(page, QUESTION)
  await askQuestion(other, QUESTION)
  await expect(confirmOf(page)).toBeVisible()
  await expect(confirmOf(other)).toBeVisible()

  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await confirmOf(other).click()
  await expect(cardOf(other).getByRole('alert')).toContainText('This card was already decided.')
  await expect(cardOf(other).getByText(RECEIPT)).toBeVisible()
  await expect(undoOf(other)).toHaveCount(0)
  await undoOf(page).click()
  await expect(cardOf(page).getByText(/^Undo/)).toBeVisible()
  await other.close()
})

test('a card that arrives in an answer never takes focus, and the polite live region says it is ready', async ({ page }) => {
  await serveAnswer(page)
  const action = (await (await page.request.post('/api/ask/actions', { data: { kind: 'check-in.record', input: { checkInId: row.id, response: 'Not done' } } })).json()).action as PendingActionDto
  await page.unrouteAll()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { id: ++answerId, conversationId: randomUUID(), question: QUESTION, answerType: 'general', explanation: 'Here is a card.', notes: [], checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: action.id, kind: action.kind, targetTeams: [row.intervention.teamId], preview: action.preview } } }))
  await page.getByRole('button', { name: /^Open Loopy/ }).click()
  const box = widget(page).getByLabel('Your question')
  await box.fill(QUESTION)
  await box.press('Enter')
  await expect(cardOf(page)).toBeVisible()
  await expect(box).toBeFocused()
  await expect(cardOf(page).getByText(/^Card ready: Record this check-in\?/)).toBeAttached()
  await cancelOf(page).click()
  await expect(cardOf(page).locator('p', { hasText: 'Cancelled. Nothing changed.' })).toBeFocused()
})

test('a card in an answer that could not save still ends in a next step', async ({ page }) => {
  await serveAnswer(page)
  const action = (await (await page.request.post('/api/ask/actions', { data: { kind: 'check-in.record', input: { checkInId: row.id, response: 'Not done' } } })).json()).action as PendingActionDto
  allowed.statuses.add(`500 /api/ask/actions/${action.id}/confirm`)
  await page.unrouteAll()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { id: ++answerId, conversationId: randomUUID(), question: QUESTION, answerType: 'general', explanation: 'Here is a card.', notes: [], checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: action.id, kind: action.kind, targetTeams: [row.intervention.teamId], preview: action.preview } } }))
  await page.route((url) => url.pathname.endsWith('/confirm'), (route) => route.fulfill({ status: 500, json: { error: 'That could not be saved, and nothing changed. Try again.', code: 'ACTION_FAILED' } }))
  await askQuestion(page, QUESTION)
  await confirmOf(page).click()
  const alert = cardOf(page).getByRole('alert')
  await expect(alert).toContainText('That could not be saved, and nothing changed.')
  await expect(alert).toContainText('Ask again to get a new one.')
  await expect(confirmOf(page)).toHaveCount(0)
})

test('a Confirm that may have saved reloads the rows and pages and offers no second try', async ({ page }) => {
  await serveAnswer(page)
  const action = await tapped(page)
  allowed.statuses.add(`500 /api/ask/actions/${action.id}/confirm`)
  await page.route((url) => url.pathname.endsWith('/confirm'), (route) => route.fulfill({ status: 500, json: { error: 'May have saved. Open the record to check.', code: 'ACTION_UNKNOWN' } }))
  const reloaded = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/check-ins')
  await confirmOf(page).click()
  await reloaded
  await expect(cardOf(page).getByText('This change may have saved. Open the record to check.')).toBeVisible()
  await expect(confirmOf(page)).toHaveCount(0)
})

test('an Undo that may have saved takes Undo away and reloads the rows and pages', async ({ page }) => {
  await serveAnswer(page)
  const action = await tapped(page)
  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  allowed.statuses.add(`500 /api/ask/actions/${action.id}/undo`)
  await page.route((url) => url.pathname.endsWith('/undo'), (route) => route.fulfill({ status: 500, json: { error: 'May have saved. Open the record to check.', code: 'ACTION_UNKNOWN' } }))
  const reloaded = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/check-ins')
  await undoOf(page).click()
  await reloaded
  await expect(cardOf(page).getByRole('alert')).toContainText('May have saved.')
  await expect(undoOf(page)).toHaveCount(0)
})

test('a reload under an open Correct form keeps the values it opened with, so a stale save is still refused', async ({ page }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  await serveAnswer(page)
  const id = row.intervention.id
  const path = `/api/interventions/${id}`
  const { intervention: opened } = await (await page.request.get(path)).json()
  const theirs = opened.checkInWeeks === 5 ? 4 : 5
  const mine = opened.checkInWeeks === 7 ? 6 : 7
  // Someone else moved the owner and the interval: every GET from here on says so. The form's save is answered here, as
  // the server answers a stale one (tests/integration/qa-stale-guards.test.ts).
  let moved = false
  const saves: Record<string, unknown>[] = []
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      if (route.request().method() === 'PATCH') {
        saves.push(route.request().postDataJSON())
        return route.fulfill({ status: 409, json: { error: 'This intervention changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.' } })
      }
      if (!moved) return route.continue()
      const response = await route.fetch()
      const json = await response.json()
      json.intervention.owner = opened.owner === 'Manager' ? 'Team member' : 'Manager'
      json.intervention.checkInWeeks = theirs
      return route.fulfill({ response, json })
    },
  )
  await page.goto(`/interventions/${id}`)
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  await expect(page.getByLabel('Owner')).toHaveValue(opened.owner)
  moved = true

  await tapped(page)
  const reloaded = page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === 'GET')
  await confirmOf(page).click()
  await reloaded
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()

  await page.getByRole('button', { name: 'Save correction' }).click()
  await expect(page.getByText('Nothing to save yet: change at least one field.')).toBeVisible()
  expect(saves).toEqual([])

  await page.getByLabel('Check-in interval').selectOption(String(mine))
  await page.getByRole('button', { name: 'Save correction' }).click()
  await expect(page.getByText(/^This intervention changed meanwhile/)).toBeVisible()
  expect(saves).toEqual([{ checkInWeeks: mine, from: { checkInWeeks: opened.checkInWeeks } }])
})

test('a dropped connection keeps the card and offers Try again', async ({ page }) => {
  await serveAnswer(page)
  await tapped(page)
  let dropped = false
  await page.route(
    (url) => url.pathname.endsWith('/confirm'),
    (route) => {
      if (dropped) return route.continue()
      dropped = true
      return route.abort('aborted')
    },
  )
  await confirmOf(page).click()
  const alert = cardOf(page).getByRole('alert')
  await expect(alert).toContainText('The server could not be reached.')
  await expect(alert).toBeFocused()
  await expect(confirmOf(page)).toBeVisible()
  await alert.getByRole('button', { name: /^Try again/ }).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await undoOf(page).click()
  await expect(answersOf(page).first()).toBeVisible()
})

test('a 403 on the card names the role that may act', async ({ page }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  await serveAnswer(page)
  await tapped(page)
  await page.route((url) => url.pathname.endsWith('/confirm'), (route) => route.fulfill({ status: 403, json: { error: 'This card was made in another role. Switch back to act on it.', code: 'ACTION_ROLE' } }))
  await confirmOf(page).click()
  await expect(cardOf(page).getByRole('alert')).toContainText('The People manager role can act on it.')
  await cancelOf(page).click()
  await expect(answersOf(page).first()).toBeVisible()
})

test('changed values show on the refused card', async ({ page }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  await serveAnswer(page)
  await tapped(page)
  await page.route((url) => url.pathname.endsWith('/confirm'), (route) => route.fulfill({ status: 409, json: { error: 'This record changed after the card was made. Check the new values and ask again.', code: 'ACTION_CHANGED', nextStep: 'Open the check-in to see it as it is now.', fresh: [{ label: 'Answer', before: 'Partly done', after: 'Done as planned' }] } }))
  await confirmOf(page).click()
  await expect(cardOf(page).getByRole('alert')).toContainText('This record changed after the card was made.')
  await expect(cardOf(page)).toContainText('Partly done')
  await expect(confirmOf(page)).toHaveCount(0)
})

test('a page refreshes after a Confirm, and a failed background reload keeps what it shows', async ({ page }) => {
  await page.goto('/check-ins')
  await serveAnswer(page)
  const pageRow = page.locator('main').getByRole('group', { name: `Record the check-in due ${await formatted(row)} for ${row.intervention.typeLabel}, ${row.intervention.teamName}` })
  await expect(pageRow).toBeVisible()
  await tapped(page)
  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await expect(pageRow).toHaveCount(0)

  // The next data change's reloads all fail: the page and the app stay, with no error in their place.
  let failed = 0
  await page.route(
    (url) => url.pathname === '/api/check-ins' || url.pathname === '/api/meta',
    (route) => {
      failed += 1
      return route.abort('aborted')
    },
  )
  await undoOf(page).click()
  await expect.poll(() => failed).toBeGreaterThan(1)
  await expect(page.locator('main').getByRole('heading', { name: 'Did we do what we said we would?' })).toBeVisible()
  await expect(page.locator('main').getByText('This could not be loaded')).toHaveCount(0)
  await expect(widget(page)).toBeVisible()
})

/** The due date as the row's name spells it, read from the page's own row. */
async function formatted(r: CheckInRowDto) {
  const { formatDate } = await import('../../shared/dates')
  return formatDate(r.dueDate)
}

test('a card reopened with its conversation is inert: a receipt, or This card expired', async ({ page }) => {
  await serveAnswer(page)
  const conversationId = randomUUID()
  const preview = { title: 'Check-in 1 for IL-1 on Mortgage Servicing', question: 'Record this check-in?', form: null, rows: [{ label: 'Answer', before: 'Not recorded', after: 'Done as planned' }], notes: [] }
  const turn = (id: number, status: string, message: string | null) => ({ id, conversationId, question: `Turn ${id}`, answerType: 'general', explanation: 'Here is a card.', notes: [], checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: randomUUID(), kind: 'check-in.record', targetTeams: ['C'], preview, outcome: { status, message } } })
  await page.route((url) => url.pathname === '/api/ask/history', (route) => route.fulfill({ json: { conversationId, turns: [turn(800_001, 'done', 'Recorded on time: Done as planned for Coaching on Mortgage Servicing.'), turn(800_002, 'pending', null), turn(800_003, 'cancelled', null)], hidden: 0 } }))
  await page.goto(`/ask?c=${conversationId}`)
  const cards = cardOf(page)
  await expect(cards).toHaveCount(3)
  await expect(cards.nth(0)).toContainText('Recorded on time: Done as planned for Coaching on Mortgage Servicing.')
  await expect(cards.nth(1)).toContainText('This card expired.')
  await expect(cards.nth(2)).toContainText('Cancelled. Nothing changed.')
  // 7b: settled, none is tinted; a saved one keeps the teal rule, one that changed nothing a slate one.
  for (const [i, rule] of [
    [0, 'rgb(0, 127, 115)'],
    [1, 'rgb(115, 137, 152)'],
    [2, 'rgb(115, 137, 152)'],
  ] as const) {
    await expect(cards.nth(i)).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(cards.nth(i)).toHaveCSS('border-left-color', rule)
  }
  await expect(widget(page).getByRole('button', { name: /^(Confirm|Cancel|Undo):/ })).toHaveCount(0)
  expect(await violations(page)).toEqual([])
})

test('an HR business partner gets the link, not the answer buttons (Q15b)', async ({ page }) => {
  await signOut(page)
  await signIn(page, 'jordan')
  await serveAnswer(page)
  await askQuestion(page, QUESTION)
  await expect(widget(page).getByRole('link', { name: 'Record check-ins' })).toBeVisible()
  await expect(answersOf(page)).toHaveCount(0)
})

test('with no open check-in the Record check-ins link goes too (D178)', async ({ page }) => {
  await signOut(page)
  await signIn(page, 'jordan')
  const answer = await serveAnswer(page)
  const verdict = (answer.verdicts as Record<string, unknown>[])[0]
  await page.unrouteAll()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { ...answer, verdicts: [{ ...verdict, interventionId: 'IL-999999' }] } }))
  // The rows load once an answer with a result shows; with none for this entry, nothing promises recording.
  const loaded = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/check-ins')
  await askQuestion(page, QUESTION)
  await loaded
  await expect(widget(page).getByRole('link', { name: 'Open intervention' })).toBeVisible()
  await expect(widget(page).getByRole('link', { name: 'Record check-ins' })).toHaveCount(0)
})

test('rows must match the entry by intervention, team and type, since ids are reused after a reset', async ({ page }) => {
  const answer = await serveAnswer(page)
  const verdict = (answer.verdicts as Record<string, unknown>[])[0]
  await page.unrouteAll()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { ...answer, verdicts: [{ ...verdict, typeLabel: 'Some other type' }] } }))
  await askQuestion(page, QUESTION)
  await expect(widget(page).getByRole('link', { name: 'Open intervention' })).toBeVisible()
  await expect(answersOf(page)).toHaveCount(0)
})

test('a row of another team with the same intervention and type is not offered under the answer', async ({ page }) => {
  const answer = await serveAnswer(page)
  const verdict = (answer.verdicts as Record<string, unknown>[])[0]
  await page.unrouteAll()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { ...answer, verdicts: [{ ...verdict, teamId: 'ZZ' }] } }))
  await askQuestion(page, QUESTION)
  await expect(widget(page).getByRole('link', { name: 'Open intervention' })).toBeVisible()
  await expect(answersOf(page)).toHaveCount(0)
})

test('a tap on a row already recorded elsewhere says so, links the record, and the row leaves', async ({ page }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  await serveAnswer(page)
  await askQuestion(page, QUESTION)
  await expect(answersOf(page).first()).toBeVisible()
  const before = await answersOf(page).count()
  expect((await page.request.post(`/api/check-ins/${row.id}`, { data: { response: 'Partly done' } })).status()).toBe(200)
  await answersOf(page).first().getByRole('button', { name: 'Not done', exact: true }).click()
  const alert = widget(page).getByRole('alert').filter({ hasText: 'This check-in is already recorded.' })
  await expect(alert).toBeFocused()
  await expect(alert.getByRole('link', { name: 'Open the record to see it as it is now.' })).toBeVisible()
  await widget(page).getByRole('button', { name: /^Choose an answer again/ }).click()
  await expect(answersOf(page)).toHaveCount(before - 1)
})

// SM: a card a model proposed. The turn is stored as agent.ts stores an action turn (its code-built summary in place of
// the words, the card made by the one insert, source 'model'), and the live reply, which carries the typed words back,
// is served in the browser, since no spec here may reach the model.
const MADE = 'Check the card: nothing changes until you confirm it.'
const stored: string[] = []

async function proposed(page: Page, conversationId: string = randomUUID()) {
  row = (await dueRows(page)).filter((r) => r.intervention.status !== 'Stopped')[0]
  const words = `Record Done as planned for ${row.intervention.id}`
  const action = (await (await page.request.post('/api/ask/actions', { data: { kind: 'check-in.record', input: { checkInId: row.id, response: 'Done as planned' } } })).json()).action as PendingActionDto
  const summary = `Change request: ${action.preview.title}`
  const answer = { answerType: 'general', restatement: summary, explanation: MADE, explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', model: 'fake-model', synthetic: true, proposal: { actionId: action.id, kind: action.kind, targetTeams: [row.intervention.teamId], preview: action.preview } }
  const id = await inDatabase(async (db) => {
    const user = await db.user.findUniqueOrThrow({ where: { email: ACCOUNT.sam.email } })
    const q = await db.agentQuery.create({ data: { userId: user.id, conversationId, question: summary, answerType: 'general', answer: JSON.stringify({ ...answer, scopeTeams: [row.intervention.teamId] }), model: 'fake-model', toolsCalled: JSON.stringify([{ name: 'propose_check_in', args: {} }]), latencyMs: 1, cacheKey: `e2e-action-${randomUUID()}`, checkStatus: 'passed' } })
    await db.pendingAction.update({ where: { id: action.id }, data: { source: 'model', conversationId, agentQueryId: q.id } })
    return q.id
  })
  stored.push(conversationId)
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { ...answer, id, conversationId, question: words, fromCache: false, latencyMs: 1, retracted: false } }))
  return { action, conversationId, words, summary }
}

/** Leaves the conversation and opens it again from Your conversations, as the server lists and returns it. */
async function reopen(page: Page, conversationId: string) {
  await widget(page).getByRole('button', { name: 'New conversation' }).click()
  await expect(cardOf(page)).toHaveCount(0)
  await widget(page).locator(`a[href="/ask?c=${conversationId}"]`).first().click()
}

async function axeAtBothSizes(page: Page, state: string) {
  for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size)
    if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    expect(await violations(page), `${state} at ${size.width} px`).toEqual([])
  }
  await page.setViewportSize({ width: 1280, height: 800 })
}

test('a card a model proposed shows under the code’s words, live, and saves only on Confirm; reopened, the turn reads its summary once and the card is inert (SM)', async ({ page }) => {
  const { action, conversationId, words, summary } = await proposed(page)
  const { answer } = await askQuestion(page, words)
  await expect(answer.getByText(summary, { exact: true })).toBeVisible()
  await expect(confirmOf(page)).toBeVisible()
  expect((await cardOf(page).boundingBox())!.y).toBeGreaterThan((await answer.getByText(MADE, { exact: true }).boundingBox())!.y)
  expect(await isOpen(page, row.id)).toBe(true)
  await axeAtBothSizes(page, 'live')

  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  expect(await isOpen(page, row.id)).toBe(false)
  expect((await inDatabase((db) => db.pendingAction.findUniqueOrThrow({ where: { id: action.id } }))).status).toBe('done')

  await reopen(page, conversationId)
  const turn = lastAnswer(page)
  await expect(turn.getByText(summary, { exact: true })).toHaveCount(1)
  await expect(turn.getByText(words)).toHaveCount(0)
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  await expect(widget(page).getByRole('button', { name: /^(Confirm|Cancel|Undo):/ })).toHaveCount(0)
  await axeAtBothSizes(page, 'reopened')
})

test('Cancel on a proposed card changes nothing, and a card left open past its time reopens as expired (SM)', async ({ page }) => {
  const first = await proposed(page)
  await askQuestion(page, first.words)
  await cancelOf(page).click()
  await expect(cardOf(page).locator('p', { hasText: 'Cancelled. Nothing changed.' })).toBeFocused()
  expect(await isOpen(page, row.id)).toBe(true)
  expect((await inDatabase((db) => db.pendingAction.findUniqueOrThrow({ where: { id: first.action.id } }))).status).toBe('cancelled')

  const second = await proposed(page, first.conversationId)
  await askQuestion(page, second.words)
  await expect(confirmOf(page)).toBeVisible()
  await inDatabase((db) => db.pendingAction.update({ where: { id: second.action.id }, data: { expiresAt: new Date(Date.now() - 1000) } }))

  await reopen(page, first.conversationId)
  const cards = cardOf(page)
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText('Cancelled. Nothing changed.')
  await expect(cards.nth(1)).toContainText('This card expired.')
  await expect(widget(page).getByRole('button', { name: /^(Confirm|Cancel|Undo):/ })).toHaveCount(0)
  // Once in each turn: its question, never its restatement as well.
  await expect(widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').getByText(first.summary, { exact: true })).toHaveCount(2)
  expect(await isOpen(page, row.id)).toBe(true)
  await axeAtBothSizes(page, 'reopened')
})

for (const [name, size] of [
  ['desktop', { width: 1280, height: 800 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`keyboard and axe, ${name}`, () => {
    test.use({ viewport: size })
    const target = name === 'phone' ? 44 : 24

    test('every card state passes axe and works from the keyboard', async ({ page }, info) => {
      info.annotations.push({ type: 'expect-4xx' })
      await serveAnswer(page)
      await askQuestion(page, QUESTION)
      // The rows fit the window: nothing runs past its edge.
      const dialog = (await widget(page).boundingBox())!
      const group = (await answersOf(page).first().boundingBox())!
      expect(group.x + group.width).toBeLessThanOrEqual(dialog.x + dialog.width)
      for (const button of await answersOf(page).first().getByRole('button').all()) {
        const b = (await button.boundingBox())!
        expect(b.x + b.width).toBeLessThanOrEqual(group.x + group.width + 1)
        expect(b.height).toBeGreaterThanOrEqual(target)
      }
      // The answers sit under the row's name, not beside it, in the narrow window as on a phone.
      const heading = (await widget(page).getByRole('link', { name: row.intervention.typeLabel, exact: true }).first().boundingBox())!
      expect(group.y).toBeGreaterThanOrEqual(heading.y + heading.height)
      expect(await violations(page), 'the rows').toEqual([])

      await answersOf(page).first().getByRole('button', { name: 'Done as planned', exact: true }).focus()
      await page.keyboard.press('Enter')
      await expect(cardOf(page)).toBeFocused()
      expect(await violations(page), 'open').toEqual([])
      const confirmBox = (await confirmOf(page).boundingBox())!
      expect(confirmBox.height).toBeGreaterThanOrEqual(target)
      if (name === 'phone') {
        const frame = (await cardOf(page).boundingBox())!
        expect(confirmBox.width).toBeGreaterThan(frame.width * 0.75)
      }
      await page.keyboard.press('Tab')
      await expect(confirmOf(page)).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(cancelOf(page)).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(cardOf(page).getByRole('link', { name: 'Edit in the form' })).toBeFocused()

      // A refusal: its alert takes focus, and passes.
      await page.route((url) => url.pathname.endsWith('/confirm'), (route) => route.fulfill({ status: 409, json: { error: 'This change is already being saved.', code: 'ACTION_RUNNING' } }), { times: 1 })
      await confirmOf(page).focus()
      await page.keyboard.press('Enter')
      await expect(cardOf(page).getByRole('alert')).toBeFocused()
      expect(await violations(page), 'refused').toEqual([])

      // Try again takes it to the receipt, which takes focus; Undo is next.
      await cardOf(page).getByRole('button', { name: /^Try again/ }).focus()
      await page.keyboard.press('Enter')
      await expect(cardOf(page).getByText(RECEIPT).locator('xpath=ancestor-or-self::p[1]')).toBeFocused()
      expect(await violations(page), 'receipt').toEqual([])
      await page.keyboard.press('Tab')
      await expect(undoOf(page)).toBeFocused()
      expect((await undoOf(page).boundingBox())!.height).toBeGreaterThanOrEqual(target)
      await page.keyboard.press('Enter')
      await expect(answersOf(page).first()).toBeFocused()
      expect(await isOpen(page, row.id)).toBe(true)
    })

    test('an expired card passes axe', async ({ page }, info) => {
      info.annotations.push({ type: 'expect-4xx' })
      await serveAnswer(page)
      const action = await tapped(page)
      await inDatabase((db) => db.pendingAction.update({ where: { id: action.id }, data: { expiresAt: new Date(Date.now() - 1000) } }))
      await confirmOf(page).click()
      await expect(cardOf(page).getByRole('alert')).toBeFocused()
      expect(await violations(page), 'expired').toEqual([])
    })
  })
}

// gap-9, last in this file: it resets the end-to-end database, as every later spec expects to find it.
test('an administrator’s Reset demo data restores the data, and a manager’s open card says it expired on Confirm while a done card loses its Undo', async ({ page, browser }, info) => {
  info.annotations.push({ type: 'expect-4xx' })
  // A done card, confirmed in the browser.
  const first = await serveAnswer(page)
  const confirmed = row
  await tapped(page)
  await confirmOf(page).click()
  await expect(cardOf(page).getByText(RECEIPT)).toBeVisible()
  expect(await isOpen(page, confirmed.id)).toBe(false)
  // A pending card for another open row, in the next answer.
  const other = (await dueRows(page)).find((r) => r.id !== confirmed.id && r.intervention.status !== 'Stopped')!
  const made = (await (await page.request.post('/api/ask/actions', { data: { kind: 'check-in.record', input: { checkInId: other.id, response: 'Not done' } } })).json()).action as PendingActionDto
  await page.unrouteAll()
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { id: ++answerId, conversationId: first.conversationId, question: QUESTION, answerType: 'general', explanation: MADE, notes: [], checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: made.id, kind: made.kind, targetTeams: [other.intervention.teamId], preview: made.preview } } }))
  await askQuestion(page, QUESTION)
  const pendingCard = cardOf(page).last()
  await expect(pendingCard.getByRole('button', { name: /^Confirm: / })).toBeVisible()

  // The administrator resets the data in their own browser, through the page's two steps.
  const adminContext = await browser.newContext()
  const admin = await adminContext.newPage()
  try {
    await signIn(admin, 'riley')
    await admin.goto('/admin')
    await admin.getByRole('button', { name: 'Reset demo data' }).click()
    await admin.getByRole('group', { name: 'Reset to the original data?' }).getByRole('button', { name: 'Reset demo data' }).click()
    await expect(admin.getByRole('status').filter({ hasText: 'Original data restored,' })).toBeVisible({ timeout: 120_000 })
  } finally {
    await adminContext.close()
  }

  // The data is the original again: the check-in confirmed above is open, under its new id.
  const reopened = (await dueRows(page)).find((r) => r.intervention.id === confirmed.intervention.id && r.dueDate === confirmed.dueDate)
  expect(reopened).toBeDefined()
  row = reopened!
  // The open card is void: Confirm says it expired and records nothing.
  await pendingCard.getByRole('button', { name: /^Confirm: / }).click()
  await expect(pendingCard.getByRole('alert')).toContainText('This card expired.')
  await expect(pendingCard.getByRole('button', { name: /^Confirm: / })).toHaveCount(0)
  expect((await dueRows(page)).some((r) => r.intervention.id === other.intervention.id && r.dueDate === other.dueDate)).toBe(true)
  // X1: the done card's change went with the reset. Its Undo, still shown, says so in place of the receipt, and goes.
  const doneCard = cardOf(page).first()
  const undoButton = doneCard.getByRole('button', { name: /^Undo: / })
  await expect(undoButton).toBeVisible()
  await undoButton.click()
  const ended = doneCard.getByText('Reset demo data removed this change.', { exact: true })
  await expect(ended).toBeVisible()
  await expect(ended.locator('xpath=ancestor-or-self::p[1]')).toBeFocused()
  await expect(doneCard.getByText(RECEIPT)).toHaveCount(0)
  await expect(doneCard.getByRole('alert')).toHaveCount(0)
  await expect(undoButton).toHaveCount(0)
  expect(await isOpen(page, row.id)).toBe(true)
  // What I changed through Loopy no longer lists it as saved: this session's cards are the reset one and the expired one.
  const listed = ((await (await page.request.get('/api/ask/actions')).json()).actions as PendingActionDto[]).map((a) => a.status).sort()
  expect(listed).toEqual(['expired', 'reset'])
})
