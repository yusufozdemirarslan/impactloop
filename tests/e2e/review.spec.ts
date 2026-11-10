// The reviewer loop (FR-22 to FR-24, R-16): a flag reaches reviewers as a notice that opens the review queue,
// reviewer modes apply only after the reviewer confirms, and "page not found" leads to the reader's own home.
// The loop flags a stored answer, so it asks no model; flagging a new live answer is checked in the full check (@live).
import AxeBuilder from '@axe-core/playwright'
import type { Route } from '@playwright/test'
import { allowed, BELL, expect, noticeLinks, signIn, signOut, test } from './fixtures'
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
  await page.getByRole('button', { name: BELL }).click()
  await expect(page.getByText('Notices', { exact: true })).toBeVisible()
  await expect(page.getByText(/flagged for review, due/)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await signOut(page)

  await signIn(page, 'morgan')
  await expect(page).toHaveURL(/\/review$/)
  // Reviewers sign in to the review queue, so start from another screen: the notice itself must open the queue.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Library', exact: true }).click()
  await expect(page).toHaveURL(/\/library$/)
  // The bell counts the flag among the unread notices, in the singular when it is the only one (A11Y-12).
  const bell = page.getByRole('button', { name: BELL })
  await expect(bell).toHaveAccessibleName(/^(1 unread notice|([2-9]|\d{2,}) unread notices)$/)
  await bell.click()
  // The notice is a link to the queue (A11Y-10).
  const notice = noticeLinks(page).filter({ hasText: 'An answer was flagged for review' }).filter({ hasText: QUESTION }).first()
  await expect(notice).toHaveAttribute('href', '/review')
  await notice.click()
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await expect(page).toHaveURL(/\/review$/)
  await expect(page.getByText(`“${QUESTION}”`).first()).toBeVisible()
})

test('a double click sends one rating and one flag, and the pressed thumb keeps focus (UX-12)', async ({ page }) => {
  const conversationId = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  // Requests, not toasts, are counted: one toast shows at a time, whatever was sent.
  const sent = { rate: 0, flag: 0 }
  page.on('request', (r) => {
    const kind = /^\/api\/answers\/\d+\/(rate|flag)$/.exec(new URL(r.url()).pathname)?.[1]
    if (r.method() === 'POST' && (kind === 'rate' || kind === 'flag')) sent[kind]++
  })
  // Answered here after a pause, as over a network, so the second click lands while the first is still sending; nothing
  // reaches the database.
  const slowly = (json: (body: { helpful?: boolean }) => unknown) => async (route: Route) => {
    await new Promise((resolve) => setTimeout(resolve, 400))
    await route.fulfill({ json: json(route.request().postDataJSON()) })
  }
  await page.route('**/api/answers/*/rate', slowly((b) => ({ rating: b.helpful ? 'helpful' : 'not-helpful' })))
  await page.route('**/api/answers/*/flag', slowly(() => ({ flagged: true, message: 'Thanks. A reviewer will look at this answer within three working days, and you will see the outcome in your notices.' })))
  await page.goto(`/ask?c=${conversationId}`)
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(QUESTION, { exact: true })).toBeVisible()

  const helpful = answer.getByRole('button', { name: 'Helpful', exact: true })
  await helpful.dblclick()
  await expect(helpful).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('status').filter({ hasText: 'Thanks for the rating.' })).toBeVisible()
  // The thumb is not disabled while it sends, so keyboard focus stays on it.
  await expect(helpful).toBeFocused()
  expect(sent.rate).toBe(1)

  await answer.getByRole('button', { name: 'Flag with a reason' }).click()
  await answer.getByLabel('Reason for the flag').fill('Checking that a double click flags once.')
  await answer.getByRole('button', { name: 'Send flag' }).dblclick()
  await expect(answer.getByText('Flagged for review')).toBeVisible()
  expect(sent.flag).toBe(1)
})

test('the flagger sees the review’s outcome and note on the answer itself, where the notice leads (FR-22, B16)', async ({ page }) => {
  const question = 'Is the recognition routine on Team F working?'
  const conversationId = await storeAnswer('jordan', question)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${conversationId}`)
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(question, { exact: true })).toBeVisible()
  await answer.getByRole('button', { name: 'Flag with a reason' }).click()
  await answer.getByLabel('Reason for the flag').fill('Is this really no meaningful change?')
  await answer.getByRole('button', { name: 'Send flag' }).click()
  await expect(answer.getByText('Flagged for review')).toBeVisible()

  // A reviewer confirms it with a note: the demo account holds the Reviewer role too (D35).
  const { turns } = await (await page.request.get(`/api/ask/history?conversationId=${conversationId}`)).json()
  const note = 'Checked against the rule-based result: no meaningful change.'
  expect((await page.request.post('/api/auth/role', { data: { role: 'reviewer' } })).status()).toBe(200)
  try {
    const { items } = await (await page.request.get('/api/review')).json()
    const item = items.find((i: { query: { id: number } }) => i.query.id === turns[0].id)
    expect(item).toMatchObject({ reason: 'Flagged', status: 'Open' })
    expect((await page.request.post(`/api/review/${item.id}`, { data: { action: 'confirm', note } })).status()).toBe(200)
  } finally {
    expect((await page.request.post('/api/auth/role', { data: { role: 'hrbp' } })).status()).toBe(200)
  }

  await page.goto(`/ask?c=${conversationId}`)
  await expect(answer.getByText('A reviewer confirmed this answer', { exact: true })).toBeVisible()
  await expect(answer.getByText(`Reviewer’s note: ${note}`)).toBeVisible()
  await expect(answer.getByText('Flagged for review')).toHaveCount(0)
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

test('Loopy’s actions pause in two taps, and the Loopy actions tab lists counts and signals with no name, team or entry (I5, I4)', async ({ page }) => {
  await signIn(page, 'morgan')
  const modes = page.locator('section').filter({ hasText: 'Corrections in effect' })
  const pause = modes.getByRole('switch', { name: 'Pause Loopy’s actions' })
  try {
    await pause.click()
    await expect(modes.getByText('Pause Loopy’s actions?', { exact: true })).toBeVisible()
    await modes.getByRole('button', { name: 'Pause for everyone' }).click()
    await expect(pause).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('status').filter({ hasText: 'Loopy’s actions are paused for everyone.' })).toBeVisible()
    expect((await (await page.request.get('/api/meta')).json()).modes.pauseActions).toBe(true)
  } finally {
    await page.request.patch('/api/reviewer-modes', { data: { pauseActions: false } })
  }
  await page.getByRole('tab', { name: /^Loopy actions/ }).click()
  await expect(page).toHaveURL(/[?&]tab=actions/)
  const panel = page.getByRole('tabpanel')
  await expect(panel.getByRole('heading', { name: 'Since the last reset or new quarter' })).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Needs a look' })).toBeVisible()
  await expect(panel).not.toContainText(/Team [A-Z]{1,2}\b|IL-\d+/)
  const { violations } = await new AxeBuilder({ page }).include('[role="tabpanel"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(violations.map((v) => v.id)).toEqual([])
})

test('a page that does not exist leads to the reader’s own home', async ({ page }) => {
  allowed.statuses.add('404 /no-such-page')
  await signIn(page, 'morgan')
  await page.goto('/no-such-page')
  await page.getByRole('link', { name: 'Go to your home screen' }).click()
  await expect(page).toHaveURL(/\/review$/)
})
