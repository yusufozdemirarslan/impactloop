// Slice S11's blocks in Loopy, with no live model: each question is answered with a built answer, as loopy-cards.spec does,
// while the review set (P6), the check-in rows and their cards (A3) run against the real server. Also the lock date on a
// saved entry's check-in rows (E3), on an entry logged and removed the same day.
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { AnswerDto, CheckInRowDto, PendingActionDto } from '../../shared/api'
import { PLAN_TEXT } from '../../shared/briefing'
import { expect, signIn, test } from './fixtures'
import { askQuestion } from './helpers'

const QUESTION = 'Help me get ready for Deposit Account Services’s review.'
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const lastAnswer = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
/**
 * axe on Loopy. The docked question box floats over whatever the scroll has put under it, which axe's target size and
 * colour contrast rules count against that control, so it sits in the flow at the conversation's end meanwhile (as
 * rules-loopy.spec's axeAtBothSizes does), still checked.
 */
const violations = async (page: Page) => {
  const docked = (position: string) => page.locator('[role="dialog"] form:has(#ask-question)').evaluate((el: HTMLElement, position) => (el.style.position = position), position)
  await docked('static')
  try {
    return (await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  } finally {
    await docked('')
  }
}

/** Serves `over` on top of a plain general answer to `question`, for every question. */
async function serveAnswer(page: Page, over: Partial<AnswerDto>, question = QUESTION) {
  const answer = { id: 910_000 + Math.floor(Math.random() * 1000), conversationId: randomUUID(), question, answerType: 'general', verdicts: [], trend: null, playbook: null, summary: null, library: [], explanation: 'Here it is.', explanationSource: 'rule-based', restatement: '', clarifyingQuestion: null, notes: [], decline: null, checkStatus: 'passed', model: 'rules', synthetic: true, fromCache: false, latencyMs: 1, ...over }
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
}

test.beforeEach(async ({ page }) => {
  await signIn(page, 'sam')
})

test('a typed team review shows the rules’ review set, and planned starts their dates with the Log form one tap away', async ({ page }) => {
  const timeline = { rows: [{ teamId: 'G', title: PLAN_TEXT.ifStarts('Deposit Account Services', 'Monday, November 2, 2026'), lines: [PLAN_TEXT.verdicts('July 1, 2027', 'January 1, 2028'), PLAN_TEXT.firstCheckIn('Monday, November 30, 2026', 4)] }], form: '/log?team=G&type=Recognition+routine', formState: { startDate: '2026-11-02' } }
  await serveAnswer(page, { scene: { teamId: 'G' }, timeline })
  await askQuestion(page, QUESTION)
  const answer = lastAnswer(page)
  await expect(answer.getByText(/review set, built by the rules/)).toBeVisible()
  await expect(answer.getByText(timeline.rows[0].title)).toBeVisible()
  await expect(answer.getByText(timeline.rows[0].lines[0])).toBeVisible()
  await expect(answer.getByRole('link', { name: PLAN_TEXT.logLink })).toHaveAttribute('href', timeline.form)
  // At a phone's width too (gap-14), Loopy opened again where the width change closed it.
  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
    await expect(answer.getByText(timeline.rows[0].title)).toBeVisible()
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    expect(await violations(page), `the review set and planned dates at ${size.width} px`).toEqual([])
  }
})

test('a catch-up’s cards sit in their rows’ places, each with its own Confirm and Cancel, the other rows blank', async ({ page }) => {
  const due = ((await (await page.request.get('/api/check-ins')).json()).due as CheckInRowDto[]).filter((r) => r.intervention.id === 'IL-1050')
  expect(due.length).toBeGreaterThan(1)
  const made = await page.request.post('/api/ask/actions', { data: { kind: 'check-in.record', input: { checkInId: due[0].id, response: 'Partly done' } } })
  expect(made.status()).toBe(201)
  const { action } = (await made.json()) as { action: PendingActionDto }
  try {
    const said = 'Deposit Account Services did the recognition routine partly in July, and the rest is still to come.'
    await serveAnswer(page, { checkIns: { interventionId: 'IL-1050', teamId: 'G', ids: due.map((r) => r.id), placed: [{ row: due[0], action }] } }, said)
    await askQuestion(page, said)
    const answer = lastAnswer(page)
    const card = answer.getByRole('group', { name: 'Record this check-in?', exact: true })
    await expect(card).toHaveCount(1)
    await expect(card).toContainText('Partly done')
    await expect(card.getByRole('button', { name: /^Confirm: / })).toBeVisible()
    // The rows the words did not name stay blank, with the three answers.
    await expect(answer.getByRole('group', { name: /^Record the check-in due / })).toHaveCount(due.length - 1)
    expect(await violations(page)).toEqual([])
    await card.getByRole('button', { name: /^Cancel: / }).click()
    await expect(card).toHaveCount(0)
  } finally {
    await page.request.post(`/api/ask/actions/${action.id}/cancel`).catch(() => undefined)
  }
})

test('an entry logged today shows the lock date under its check-ins, and one logged months ago none', async ({ page }) => {
  const LOCK = /^After \w{3} \d{1,2}, \d{4}, changes to the start date, focus item, or outcome no longer alter what is assessed\.$/
  const { currentDate } = await (await page.request.get('/api/meta')).json()
  const logged = await page.request.post('/api/interventions', { data: { teamIds: ['C'], type: 'Coaching', focusItem: 'Q03', outcome: 'turnover', startDate: currentDate, owner: 'Manager', checkInWeeks: 4 } })
  expect(logged.status(), await logged.text()).toBe(201)
  const ids = ((await logged.json()).created as { id: string }[]).map((c) => c.id)
  try {
    await page.goto(`/interventions/${ids[0]}`)
    // The check-ins sit in their own disclosure, closed as the page opens.
    await page.locator('summary', { hasText: 'Completion check-ins' }).click()
    await expect(page.getByText(LOCK)).toBeVisible()
  } finally {
    expect((await page.request.post('/api/interventions/remove', { data: { ids } })).status()).toBe(200)
  }
  // A seeded entry, past LOCK_DAYS, with its check-ins open: their list's Record check-ins (its next step has one too, D193).
  await page.goto('/interventions/IL-1050')
  const checkIns = page.locator('details', { has: page.locator('summary', { hasText: 'Completion check-ins' }) })
  await checkIns.locator('summary').click()
  await expect(checkIns.getByRole('link', { name: 'Record check-ins' })).toBeVisible()
  await expect(page.getByText(LOCK)).toHaveCount(0)
})
