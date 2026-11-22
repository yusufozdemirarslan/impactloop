// With an invalid AI key (server on port 3101), Ask shows a friendly error and the rest of the app works. The server
// remembers such a failure, so Ask and the Log form say the AI is paused as they open (B17). With the status answered in
// the browser, both say so for each cause, in the words a failed question or fill gets, and both still try again; when
// no pause is reported, neither says anything.
import type { Locator, Page } from '@playwright/test'
import { AI_PAUSE_REASONS, ASK_PAUSED, FILL_PAUSED, type AiPauseReason } from '../../shared/ai'
import type { AiStatusDto } from '../../shared/api'
import { allowed, expect, signIn, test } from './fixtures'
import { keepAskReply, storeAnswer } from './helpers'

test.use({ baseURL: 'http://localhost:3101' })

const QUESTION = 'Did weekly one-on-ones on Mortgage Servicing lower turnover?'
const DESCRIPTION = 'Weekly one-on-ones on Mortgage Servicing from next Monday, to help with turnover.'

/** Ask's pause: its heading, why, and where to go instead. */
const askPause = (page: Page) => page.getByRole('status').filter({ hasText: /^Ask is paused/ })

/** Opens the Log form's "Prefer to describe it?" panel. */
async function openDescribe(page: Page) {
  const describe = page.locator('details').filter({ hasText: 'Prefer to describe it?' })
  await describe.getByText('Prefer to describe it?').click()
  return describe
}

/** Answers GET /api/ai/status in the browser, as the server would report it. */
const reportStatus = (page: Page, status: () => AiStatusDto) => page.route((url) => url.pathname === '/api/ai/status', (route) => route.fulfill({ json: status() }))

/** Loads a page and waits for the status it opens with, and for the two frames after that draw what it says. */
async function openWithStatus(page: Page, path: string) {
  const read = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ai/status')
  await page.goto(path)
  await read
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}

test('model unavailable: friendly error on Ask while other screens keep working', async ({ page }) => {
  allowed.statuses.add('503 /api/ask')
  await signIn(page, 'sam')
  await page.goto('/ask')
  await page.getByRole('textbox').first().fill('Did weekly one-on-ones on Mortgage Servicing lower turnover?')
  await page.getByRole('button', { name: /^Ask/ }).click()
  await expect(page.getByText(/Ask is paused/i).first()).toBeVisible()
  await page.goto('/interventions')
  await expect(page.getByRole('link', { name: /Weekly one-on-ones/ }).first()).toBeVisible()
  await page.goto('/teams/C')
  await expect(page.getByText(/Mortgage Servicing/).first()).toBeVisible()
})

test('model unavailable: the AI fill says it is paused, beside the description, and the form still works (B17)', async ({ page }) => {
  allowed.statuses.add('503 /api/interventions/parse')
  await signIn(page, 'sam')
  await page.goto('/log')
  const describe = page.locator('details').filter({ hasText: 'Prefer to describe it?' })
  await describe.getByText('Prefer to describe it?').click()
  await describe.getByLabel('Describe it in a sentence').fill('Weekly one-on-ones on Mortgage Servicing from next Monday, to help with turnover.')
  // The server may already report the pause the earlier test's question met, so this waits for the fill's own answer.
  const filled = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions/parse')
  await describe.getByRole('button', { name: 'Fill the form' }).click()
  const response = await filled
  expect(response.status()).toBe(503)
  // In Ask's words for the same cause, and kept beside the box rather than in a toast that leaves after a few seconds.
  await expect(describe.getByRole('status')).toHaveText((await response.json()).error)
  await expect(describe.getByRole('status')).toHaveText(/^The AI fill is paused(?::| because) .+ fill in the form instead\.$/i)
  await expect(page.getByRole('button', { name: 'Save intervention' })).toBeEnabled()
})

test('model unavailable: a failed question is remembered, so Ask and the Log form say the AI is paused as they open (B17)', async ({ page }) => {
  allowed.statuses.add('503 /api/ask')
  await signIn(page, 'sam')
  await page.goto('/ask')
  await page.getByLabel('Your question').fill(QUESTION)
  const asked = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask')
  const lastLine = await keepAskReply(page)
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  // A 503 before the stream's first line (the pause already known), or the stream's last line after it (S3).
  expect((await lastLine()).status ?? (await asked).status()).toBe(503)
  await expect(askPause(page)).toBeVisible()
  const failed = (await askPause(page).textContent())!
  // The server keeps why, and nothing else.
  const status = (await (await page.request.get('/api/ai/status')).json()) as AiStatusDto
  expect(Object.keys(status)).toEqual(['paused', 'reason'])
  expect(status.paused).toBe(true)
  // The Log form says why the AI fill is paused before a description is typed, in the fill's words for it.
  await openWithStatus(page, '/log')
  const describe = await openDescribe(page)
  await expect(describe.getByLabel('Describe it in a sentence')).toHaveValue('')
  await expect(describe.getByRole('status')).toHaveText(FILL_PAUSED[status.reason!])
  // Ask, opened again, says it before a question is typed, as the failed question did.
  await openWithStatus(page, '/ask')
  await expect(page.getByLabel('Your question')).toHaveValue('')
  await expect(askPause(page)).toHaveText(failed)
})

test.describe('as the server reports it (B17)', () => {
  test('Ask says the AI is paused as it opens, in the words a failed question gets, and still sends a question', async ({ page }) => {
    allowed.statuses.add('503 /api/ask')
    let reason: AiPauseReason = AI_PAUSE_REASONS[0]
    await reportStatus(page, () => ({ paused: true, reason }))
    const asked: string[] = []
    await page.route(
      (url) => url.pathname === '/api/ask',
      (route) => {
        asked.push(route.request().postDataJSON().question)
        return route.fulfill({ status: 503, json: { error: ASK_PAUSED[reason], code: 'AI_UNAVAILABLE' } })
      },
    )
    await signIn(page, 'sam')
    for (const cause of AI_PAUSE_REASONS) {
      reason = cause
      await openWithStatus(page, '/ask')
      // The panel's heading says Ask is paused, and the rest of Ask's sentence for the cause says why.
      await expect(askPause(page), cause).toContainText(ASK_PAUSED[cause].replace(/^Ask is paused(?::|\s+because)\s*/, ''), { ignoreCase: true })
      const opened = (await askPause(page).textContent())!
      // The question box stays open for a retry, and a question that fails for the same cause shows the same pause.
      await page.getByLabel('Your question').fill(QUESTION)
      const answered = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask')
      await page.getByRole('button', { name: 'Ask', exact: true }).click()
      await answered
      await expect(askPause(page), cause).toHaveText(opened)
    }
    expect(asked).toEqual(AI_PAUSE_REASONS.map(() => QUESTION))
  })

  test('Ask’s pause as it opens gives way to the answer a question gets', async ({ page }) => {
    await reportStatus(page, () => ({ paused: true, reason: 'down' }))
    await signIn(page, 'sam')
    // A stored answer stands in for the model's, so nothing reaches it.
    const question = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'
    const conversation = await storeAnswer('sam', question)
    const reply = (await (await page.request.get(`/api/ask/history?conversationId=${conversation}`)).json()).turns.at(-1)
    await page.route(
      (url) => url.pathname === '/api/ask',
      (route) => route.fulfill({ json: reply }),
    )
    await openWithStatus(page, '/ask')
    await expect(askPause(page)).toBeVisible()
    await page.getByLabel('Your question').fill(question)
    await page.getByRole('button', { name: 'Ask', exact: true }).click()
    const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
    await expect(answer.getByText(question, { exact: true })).toBeVisible()
    await expect(askPause(page)).toHaveCount(0)
  })

  test('the Log form says the AI fill is paused as it opens, in the words a failed fill gets, and Fill the form still tries', async ({ page }) => {
    allowed.statuses.add('503 /api/interventions/parse')
    let reason: AiPauseReason = AI_PAUSE_REASONS[0]
    let fills = true
    await reportStatus(page, () => ({ paused: true, reason }))
    const sent: string[] = []
    await page.route(
      (url) => url.pathname === '/api/interventions/parse',
      (route) => {
        sent.push(route.request().postDataJSON().description)
        if (fills) return route.fulfill({ status: 503, json: { error: FILL_PAUSED[reason], code: 'AI_UNAVAILABLE' } })
        const fields = { type: 'Weekly one-on-ones', other_name: null, team_ids: ['C'], start_date: null, focus_item: null, intended_outcome: null, owner: null, check_in_weeks: null }
        return route.fulfill({ json: { fields, note: 'Check each field before saving. Your description was not stored.' } })
      },
    )
    await signIn(page, 'sam')
    /** Describes the intervention in the open panel and sends it with Fill the form, which stays enabled for a retry. */
    const describeAndFill = async (describe: Locator) => {
      const fill = describe.getByRole('button', { name: 'Fill the form' })
      await describe.getByLabel('Describe it in a sentence').fill(DESCRIPTION)
      await expect(fill).toBeEnabled()
      const filled = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions/parse')
      await fill.click()
      await filled
    }
    for (const cause of AI_PAUSE_REASONS) {
      reason = cause
      await openWithStatus(page, '/log')
      // Said before a description is typed, in the fill's words for the cause (D85).
      const describe = await openDescribe(page)
      await expect(describe.getByRole('status'), cause).toHaveText(FILL_PAUSED[cause])
      // Fill the form still sends a description, and a fill that fails for the same cause says the same.
      await describeAndFill(describe)
      await expect(describe.getByRole('status'), cause).toHaveText(FILL_PAUSED[cause])
    }
    // A retry that fills the form says what it filled in the pause's place.
    fills = false
    await openWithStatus(page, '/log')
    const describe = await openDescribe(page)
    await describeAndFill(describe)
    await expect(describe.getByRole('status')).toHaveText(/^Filled the intervention and team\./)
    expect(sent).toEqual([...AI_PAUSE_REASONS.map(() => DESCRIPTION), DESCRIPTION])
  })

  test('neither Ask nor the Log form says the AI is paused when the server reports no pause', async ({ page }) => {
    await reportStatus(page, () => ({ paused: false, reason: null }))
    await signIn(page, 'sam')
    await openWithStatus(page, '/ask')
    await expect(page.getByLabel('Your question')).toBeEditable()
    await expect(page.getByText(/Ask is paused/)).toHaveCount(0)
    await openWithStatus(page, '/log')
    const describe = await openDescribe(page)
    await expect(describe.getByLabel('Describe it in a sentence')).toBeVisible()
    await expect(describe.getByRole('status')).toHaveCount(0)
    await expect(page.getByText(/AI fill is paused/)).toHaveCount(0)
  })
})
