// The exploratory QA round of the agentic Loopy, in the browser (X2, X3, X6, X7, X10, X12, X13). No live model: Ask's
// answers and pauses are built here, and the cards run against the real server. Each test leaves the data as it found it.
import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { ACTIONS_PAUSED } from '../../shared/actions'
import { ASK_PAUSED } from '../../shared/ai'
import type { BriefingDto, CheckInRowDto, MetaDto, PendingActionDto } from '../../shared/api'
import { BRIEFING_TEXT } from '../../shared/briefing'
import { formatDate } from '../../shared/dates'
import { ACCOUNT, allowed, expect, signIn, test } from './fixtures'
import { askQuestion } from './helpers'

const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const conversation = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true })
const cardOf = (page: Page) => widget(page).getByRole('group', { name: 'Record this check-in?', exact: true })
const answersOf = (page: Page) => widget(page).getByRole('group', { name: /^Record the check-in due / })
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T
const dueRows = async (page: Page) => (await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due
const isOpen = async (page: Page, id: number) => (await dueRows(page)).some((r) => r.id === id)
/** A check-in's row under the newest answer, by its due date (the agenda above may list it too). */
const rowOf = (page: Page, row: CheckInRowDto) => conversation(page).locator('article').last().locator('li').filter({ hasText: `Due ${formatDate(row.dueDate)}` }).first()
let answerId = 950_000

/** A completion answer about `row`'s entry, served for every question, so the entry's open check-ins show under it. */
async function askAboutRows(page: Page, row: CheckInRowDto) {
  const { intervention } = await get<{ intervention: { assessment: Record<string, unknown> } }>(page, `/api/interventions/${row.intervention.id}`)
  const { id, teamId, teamName, typeLabel, status } = row.intervention
  const verdict = { interventionId: id, teamId, teamName, typeLabel, status, assessment: { ...intervention.assessment, state: 'completion-unknown', stateLabel: 'Completion unknown', label: undefined, confidence: undefined }, charts: [], discussion: null }
  const question = 'Was this carried out?'
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { id: ++answerId, conversationId: randomUUID(), question, answerType: 'completion', verdicts: [verdict], explanation: 'Completion is unknown.', explanationSource: 'rules', restatement: null, clarifyingQuestion: null, notes: [], decline: null, checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false } }))
  await askQuestion(page, question)
}

test('X6: a check-in recorded through its card no longer reads as overdue above its receipt', async ({ page }) => {
  await signIn(page, 'sam')
  const row = (await dueRows(page)).find((r) => r.overdue && r.intervention.status !== 'Stopped')!
  expect(row, 'an overdue check-in in the seed').toBeDefined()
  try {
    await askAboutRows(page, row)
    const item = rowOf(page, row)
    await expect(item.getByText(/^\d+ days? overdue$/)).toBeVisible()
    await item.getByRole('button', { name: 'Not done', exact: true }).click()
    await cardOf(page).getByRole('button', { name: /^Confirm: / }).click()
    await expect(cardOf(page).getByText(/^Recorded/)).toBeVisible()
    await expect(item.getByText(/^\d+ days? overdue$/)).toHaveCount(0)
  } finally {
    if (!(await isOpen(page, row.id))) await page.request.post(`/api/check-ins/${row.id}/undo`, { data: {} })
  }
})

test('X3: once reviewers pause Loopy’s actions, a refused Confirm offers no other answer, and Loopy offers no answers and no logging mode', { annotation: { type: 'expect-4xx' } }, async ({ page, playwright, baseURL }) => {
  await signIn(page, 'sam')
  // An entry with two open check-ins: one gets the card, the other keeps its answers until the pause.
  const due = (await dueRows(page)).filter((r) => r.intervention.status !== 'Stopped')
  const row = due.find((r) => due.filter((x) => x.intervention.id === r.intervention.id).length > 1)!
  expect(row, 'an entry with two open check-ins in the seed').toBeDefined()
  await askAboutRows(page, row)
  await expect(widget(page).getByRole('button', { name: 'Log an intervention', exact: true })).toBeVisible()
  await rowOf(page, row).getByRole('button', { name: 'Done as planned', exact: true }).click()
  const confirm = cardOf(page).getByRole('button', { name: /^Confirm: / })
  await expect(confirm).toBeEnabled()
  await expect(answersOf(page).first()).toBeVisible()
  const reviewer = await playwright.request.newContext({ baseURL })
  expect((await reviewer.post('/api/auth/login', { data: { email: ACCOUNT.morgan.email, password: ACCOUNT.morgan.password } })).ok()).toBe(true)
  await reviewer.post('/api/auth/accept-notice', { data: {} })
  try {
    expect((await reviewer.patch('/api/reviewer-modes', { data: { pauseActions: true } })).ok()).toBe(true)
    // This browser has not heard of the pause: the server refuses the Confirm, and the refusal brings the pause here.
    await confirm.click()
    await expect(cardOf(page).getByRole('alert')).toContainText(ACTIONS_PAUSED)
    await expect(cardOf(page).getByRole('button', { name: /^Choose an answer again/ })).toHaveCount(0)
    await expect(answersOf(page)).toHaveCount(0)
    // The answer's rows say why, once beside the card's own refusal, and where to go instead.
    const turn = conversation(page).locator('article').last()
    await expect(turn.getByText(ACTIONS_PAUSED, { exact: true })).toHaveCount(2)
    await expect(turn.getByRole('link', { name: 'Go to check-ins', exact: true })).toHaveAttribute('href', '/check-ins')
    await expect(widget(page).getByRole('button', { name: 'Log an intervention', exact: true })).toHaveCount(0)
    expect(await isOpen(page, row.id)).toBe(true)
  } finally {
    await reviewer.patch('/api/reviewer-modes', { data: { pauseActions: false } })
    await reviewer.dispose()
  }
})

test('X2: in the expanded view the quarter briefing and its cards are in the conversation column, never the narrow left one', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await signIn(page, 'jordan')
  const { quarterId, label } = await get<BriefingDto>(page, '/api/ask/briefing')
  await page.goto(`/ask?briefing=${quarterId}`)
  const briefing = conversation(page).getByRole('region', { name: BRIEFING_TEXT.heading(label), exact: true })
  await expect(briefing).toBeVisible()
  await expect(widget(page).getByRole('region', { name: BRIEFING_TEXT.heading(label), exact: true })).toHaveCount(1)
  expect((await briefing.boundingBox())!.width).toBeGreaterThan(500)
})

test('X7: a logging request asked as a question offers logging mode with its words and the Log form, with nothing to rate', async ({ page }) => {
  await signIn(page, 'jordan')
  const words = 'Log coaching for Retail Lending Operations and Auto Loan Servicing starting today'
  const asked: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && /^\/api\/(ask|ask\/log-request)$/.test(new URL(r.url()).pathname)) asked.push(new URL(r.url()).pathname)
  })
  const reply = { id: ++answerId, conversationId: randomUUID(), question: words, answerType: 'general', mode: 'log', restatement: 'Log request for Retail Lending Operations, Auto Loan Servicing', explanation: 'Loopy logs interventions in its own mode.', explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', model: 'rules', synthetic: true, fromCache: false, latencyMs: 1 }
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: reply }))
  const { answer } = await askQuestion(page, words)
  await expect(answer.getByRole('link', { name: 'Open the Log form', exact: true })).toHaveAttribute('href', '/log')
  await expect(answer.getByText('Was this answer helpful?')).toHaveCount(0)
  await expect(answer.getByRole('button', { name: 'Helpful', exact: true })).toHaveCount(0)
  await answer.getByRole('button', { name: 'Log an intervention', exact: true }).click()
  const box = widget(page).getByLabel('Your description', { exact: true })
  await expect(box).toBeFocused()
  await expect(box).toHaveValue(words)
  // Typed in, never sent: the asker sends it.
  expect(asked).toEqual(['/api/ask'])
})

test('X10: a log card’s announcement names its own Save', async ({ page }) => {
  await signIn(page, 'sam')
  const { currentDate } = await get<MetaDto>(page, '/api/meta')
  let made: PendingActionDto | null = null
  await page.route(
    (url) => url.pathname === '/api/ask/log-request',
    async (route) => {
      const r = await page.request.post('/api/ask/actions', { data: { kind: 'log', input: { teamIds: ['G'], type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', startDate: currentDate, owner: 'Manager', checkInWeeks: 4 } } })
      made = ((await r.json()) as { action: PendingActionDto }).action
      await route.fulfill({ status: 201, json: { kind: 'card', action: made, note: 'Check each field before saving. Your description was not stored.', readBy: 'fill' } })
    },
  )
  await page.goto('/app')
  await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
  const box = widget(page).getByLabel('Your description', { exact: true })
  await box.fill('Deposit Account Services starts workload rebalancing today.')
  await box.press('Enter')
  const card = widget(page).getByRole('group', { name: 'Log this intervention?', exact: true })
  await expect(card.locator('[aria-live="polite"]').first()).toHaveText('Card ready: Log this intervention? Workload rebalancing for Deposit Account Services. Save or cancel it.')
  await card.getByRole('button', { name: 'Cancel: Workload rebalancing for Deposit Account Services', exact: true }).click()
  await expect(card.getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
  expect(made).not.toBeNull()
})

test('X12: with the AI unreachable, the paused panel links the team the question names', async ({ page }) => {
  await signIn(page, 'jordan')
  allowed.statuses.add('503 /api/ask')
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ status: 503, json: { error: ASK_PAUSED.down, code: 'AI_UNAVAILABLE' } }))
  await page.goto('/app')
  await page.getByRole('button', { name: /^Open Loopy/ }).click()
  const box = widget(page).getByLabel('Your question', { exact: true })
  await box.fill('Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?')
  await box.press('Enter')
  await expect(widget(page).getByRole('status').filter({ hasText: /^Ask is paused/ })).toBeVisible()
  await expect(widget(page).getByRole('link', { name: 'Open Team results for Mortgage Servicing', exact: true })).toHaveAttribute('href', '/teams/C')
  await expect(widget(page).getByRole('link', { name: 'Open Mortgage Servicing’s interventions', exact: true })).toHaveAttribute('href', '/interventions?teamId=C')
})

test('X13: the Loopy actions tab has its own pause switch, and its counts include the open cards', async ({ page }) => {
  await signIn(page, 'morgan')
  await page.goto('/review?tab=actions')
  const panel = page.getByRole('tabpanel')
  await expect(panel.getByRole('switch', { name: 'Pause Loopy’s actions', exact: true })).toHaveAttribute('aria-checked', 'false')
  await expect(panel.getByRole('switch', { name: 'Pause verdicts', exact: true })).toHaveCount(0)
  await page.route(
    (url) => url.pathname === '/api/loopy-actions',
    (route) => route.fulfill({ json: { counts: [{ kind: 'check-in.record', made: 3, open: 1, saved: 1, undone: 0, cancelled: 1, refused: 0, expired: 0 }], signals: [] } }),
  )
  await page.reload()
  // A row for each kind and a column for each count (RQ-7), the open card counted under Open.
  const counts = panel.getByRole('table')
  await expect(counts.getByRole('columnheader')).toHaveText(['Kind', 'Made', 'Open', 'Saved', 'Undone', 'Cancelled', 'Refused', 'Expired'])
  await expect(counts.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Check-in', exact: true }) }).getByRole('cell')).toHaveText(['3', '1', '1', '0', '1', '0', '0'])
})
