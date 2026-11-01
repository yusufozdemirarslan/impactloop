// The reviewer loop (FR-22 to FR-24, R-16): a flag reaches reviewers as a notice that opens the review queue,
// reviewer modes apply only after the reviewer confirms, and "page not found" leads to the reader's own home.
// The loop flags a stored answer, so it asks no model; flagging a new live answer is checked in the full check (@live).
import { allowed, expect, signIn, signOut, test } from './fixtures'
import { askQuestion, storeAnswer } from './helpers'

const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Team C?'

test.describe('live model', { tag: '@live' }, () => {
  // One retry, for an AI service failure (a withheld answer is not stored, so the retry asks again). Running first keeps
  // the question on the stored answer the planted Ask test just got, when nothing has changed the data since.
  test.describe.configure({ retries: 1 })

  test('a live answer can be flagged for review', async ({ page }) => {
    await signIn(page, 'jordan')
    const { answer } = await askQuestion(page, QUESTION)
    await answer.getByRole('button', { name: 'Flag with a reason' }).click()
    await answer.getByLabel('Reason for the flag').fill('Checking that a live answer can be flagged.')
    await answer.getByRole('button', { name: 'Send flag' }).click()
    await expect(answer.getByText('Flagged for review')).toBeVisible()
  })
})

test('a flag reaches the reviewer as a notice that opens the review queue', async ({ page }) => {
  // The demo account's answer to the question, as the live model gave it, in a conversation of its own.
  const conversationId = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${conversationId}`)
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(QUESTION, { exact: true })).toBeVisible()
  await answer.getByRole('button', { name: 'Flag with a reason' }).click()
  await answer.getByLabel('Reason for the flag').fill('Checking that reviewers hear about flags.')
  await answer.getByRole('button', { name: 'Send flag' }).click()
  await expect(answer.getByText('Flagged for review')).toBeVisible()
  // As HR business partner, the bell holds no reviewer notice. It loads its list with the page, so reload first.
  // The list itself is read through the API: Firefox may answer the reload's request from its cache (304, no body).
  const listed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/notifications')
  await page.reload()
  await listed
  const { notifications } = await (await page.request.get('/api/notifications')).json()
  expect(notifications.filter((n: { kind: string }) => n.kind === 'flag')).toEqual([])
  await page.getByRole('button', { name: /notices/i }).click()
  await expect(page.getByText('Notices', { exact: true })).toBeVisible()
  await expect(page.getByText(/flagged for review, due/)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await signOut(page)

  await signIn(page, 'morgan')
  await expect(page).toHaveURL(/\/review$/)
  // Reviewers sign in to the review queue, so start from another screen: the notice itself must open the queue.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Library', exact: true }).click()
  await expect(page).toHaveURL(/\/library$/)
  await page.getByRole('button', { name: /unread notice/ }).click()
  await page.getByRole('button').filter({ hasText: 'An answer was flagged for review' }).filter({ hasText: QUESTION }).first().click()
  await expect(page).toHaveURL(/\/review$/)
  await expect(page.getByText(`“${QUESTION}”`).first()).toBeVisible()
})

test('reviewer modes change nothing until the reviewer confirms', async ({ page }) => {
  await signIn(page, 'morgan')
  const modes = page.locator('section').filter({ hasText: 'Corrections in effect' })
  const pause = modes.getByRole('switch', { name: 'Pause verdicts' })
  let patches = 0
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && new URL(r.url()).pathname === '/api/reviewer-modes') patches++
  })
  try {
    await pause.click()
    await expect(modes.getByText('Pause verdicts?', { exact: true })).toBeVisible()
    await expect(modes.getByRole('button', { name: 'Pause for everyone' })).toBeFocused()
    await modes.getByRole('button', { name: 'Cancel' }).click()
    await expect(pause).toHaveAttribute('aria-checked', 'false')
    await expect(pause).toBeFocused()
    expect(patches).toBe(0)
    await pause.click()
    await modes.getByRole('button', { name: 'Pause for everyone' }).click()
    await expect(pause).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('status').filter({ hasText: 'Verdicts are paused everywhere in ImpactLoop.' })).toBeVisible()
    await pause.click()
    await modes.getByRole('button', { name: 'Resume for everyone' }).click()
    await expect(pause).toHaveAttribute('aria-checked', 'false')
    expect(patches).toBe(2)
  } finally {
    await page.request.patch('/api/reviewer-modes', { data: { pauseVerdicts: false, limitToDescriptions: false } })
  }
})

test('a page that does not exist leads to the reader’s own home', async ({ page }) => {
  allowed.statuses.add('404 /no-such-page')
  await signIn(page, 'morgan')
  await page.goto('/no-such-page')
  await page.getByRole('link', { name: 'Go to my home screen' }).click()
  await expect(page).toHaveURL(/\/review$/)
})
