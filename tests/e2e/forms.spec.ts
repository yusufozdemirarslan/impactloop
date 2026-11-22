// Forms say what is missing (UX-06) and show it where it is (A11Y-07). A submit button is disabled only while its required
// field is empty; any other problem shows as a message under its field, which is marked invalid, reads it and takes focus,
// or as one message by the buttons (nothing to save yet). Enter submits every editor, and fields for names and addresses
// offer no earlier entries and mark no spelling (UX-19). Saves are answered by the test itself and questions are never
// sent, so nothing reaches the database or the model.
import type { Page } from '@playwright/test'
import type { MetaDto } from '../../shared/api'
import { allowed, expect, signIn, test } from './fixtures'
import { draftSummary, serveDraftSummary, storeAnswer } from './helpers'

/** A question with a stored answer (the parity fixture), so an answer shows without asking the model. */
const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'

/** The accessible name of the first button in `scope` whose name starts with "Edit ", which names its row or entry. */
async function firstEdit(page: Page, scope: string) {
  return (await page.locator(scope).getByRole('button', { name: /^Edit / }).first().getAttribute('aria-label'))!
}

/** An open answer in the review queue, as GET /api/review lists it. */
const openAnswer = (id: number, question: string) => ({
  id,
  reason: 'Flagged',
  status: 'Open',
  receivedAt: '2026-10-28T09:00:00.000Z',
  dueBy: '2026-11-02',
  reviewNote: null,
  reviewedAt: null,
  query: {
    id,
    question,
    askerRole: 'hrbp',
    answerType: 'verdict',
    checkStatus: 'passed',
    checkNotes: [],
    explanation: 'Coaching on Consumer Lending coincided with no meaningful change.',
    restatement: null,
    verdicts: [],
    flagReason: 'Checking what a short correction says.',
    model: null,
    retracted: false,
  },
})

test('fields for names and addresses offer no earlier entries, mark no spelling and get no name (UX-19)', async ({ page }) => {
  await page.goto('/login')
  const email = page.getByLabel('Email')
  await expect(email).toHaveAttribute('autocomplete', 'username')
  await expect(email).toHaveAttribute('spellcheck', 'false')
  await expect(email).toHaveAttribute('autocapitalize', 'none')
  await signIn(page, 'jordan')
  // The team search on Interventions (SearchField), and on Log the team search and the "Other" short name. No form posts
  // natively, so none of them gets a name.
  await page.goto('/interventions')
  const search = page.getByLabel('Team', { exact: true })
  await expect(search).toHaveAttribute('autocomplete', 'off')
  await expect(search).toHaveAttribute('spellcheck', 'false')
  await expect(search).not.toHaveAttribute('name')
  // Correct on an "Other" entry: its name, as the Log form's short name (K5).
  await page.goto('/interventions/IL-1068')
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  const otherName = page.getByRole('textbox', { name: 'Name', exact: true })
  await expect(otherName).toHaveAttribute('autocomplete', 'off')
  await expect(otherName).toHaveAttribute('spellcheck', 'false')
  await expect(otherName).not.toHaveAttribute('name')
  await page.goto('/log')
  await page.getByRole('radio', { name: /^Other/ }).check()
  for (const field of [page.getByRole('searchbox', { name: 'Find a team' }), page.getByRole('textbox', { name: /^Short name/ })]) {
    await expect(field).toHaveAttribute('autocomplete', 'off')
    await expect(field).toHaveAttribute('spellcheck', 'false')
    await expect(field).not.toHaveAttribute('name')
  }
})

test('Sign in marks only the field still empty, and its message goes once both are filled (D197)', async ({ page }) => {
  await page.goto('/login')
  const email = page.getByLabel('Email')
  const password = page.getByLabel('Password')
  // Required, yet marked valid at rest, so no browser reads the empty fields as errors on load.
  await expect(email).toHaveAttribute('required', '')
  await expect(email).toHaveAttribute('aria-invalid', 'false')
  await email.fill('someone@example.com')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(password).toBeFocused()
  await expect(password).toHaveAttribute('aria-invalid', 'true')
  await expect(password).toHaveAccessibleDescription('Enter your email and password.')
  await expect(email).toHaveAttribute('aria-invalid', 'false')
  await expect(email).not.toHaveAttribute('aria-describedby')
  await password.fill('anything')
  await expect(password).toHaveAttribute('aria-invalid', 'false')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('Ask explains a question of one or two characters under the box, which keeps focus (UX-06)', async ({ page }) => {
  await signIn(page, 'jordan')
  let asked = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/ask') asked++
  })
  await page.goto('/ask')
  const box = page.getByLabel('Your question')
  const ask = page.getByRole('button', { name: 'Ask', exact: true })
  // Empty, Ask stays disabled, as before.
  await expect(ask).toBeDisabled()
  await box.fill('hi')
  await expect(ask).toBeEnabled()
  await ask.click()
  await expect(box).toBeFocused()
  await expect(box).toHaveAttribute('aria-invalid', 'true')
  await expect(box).toHaveAccessibleDescription(/^Ask a question of at least 3 characters\./)
  // Enter says the same and sends nothing.
  await box.press('Enter')
  await expect(box).toHaveValue('hi')
  // Long enough, the message goes. (Nothing more is pressed: that would ask the model.)
  await box.pressSequentially('!')
  await expect(box).not.toHaveAttribute('aria-invalid')
  await expect(page.getByText('Ask a question of at least 3 characters.')).toHaveCount(0)
  expect(asked).toBe(0)
})

test('a short flag reason is explained under its box, and Enter sends the flag (UX-06)', async ({ page }) => {
  const conversationId = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  const flags: unknown[] = []
  await page.route('**/api/answers/*/flag', (route) => {
    flags.push(route.request().postDataJSON())
    return route.fulfill({ json: { flagged: true, message: 'Thanks. A reviewer will look at this answer within three working days, and you will see the outcome in your notices.' } })
  })
  await page.goto(`/ask?c=${conversationId}`)
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(QUESTION, { exact: true })).toBeVisible()
  await answer.getByRole('button', { name: 'Flag with a reason' }).click()
  const reason = answer.getByLabel('Reason for the flag')
  const send = answer.getByRole('button', { name: 'Send flag' })
  await expect(send).toBeDisabled()
  await reason.fill('no')
  await expect(send).toBeEnabled()
  await reason.press('Enter')
  await expect(reason).toBeFocused()
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  await expect(reason).toHaveAccessibleDescription('Give a reason of at least 3 characters.')
  expect(flags).toEqual([])
  await reason.fill('The comparison group looks too small.')
  await expect(reason).toHaveAttribute('aria-invalid', 'false')
  await reason.press('Enter')
  await expect(answer.getByText('Flagged for review')).toBeVisible()
  expect(flags).toEqual([{ reason: 'The comparison group looks too small.' }])
})

test('a flag form closed after a short reason opens again empty, with no message (K3)', async ({ page }) => {
  const conversationId = await storeAnswer('jordan', QUESTION)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${conversationId}`)
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(QUESTION, { exact: true })).toBeVisible()
  const flag = answer.getByRole('button', { name: 'Flag with a reason' })
  const reason = answer.getByLabel('Reason for the flag')
  await flag.click()
  await reason.fill('no')
  await reason.press('Enter')
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  // Flag with a reason closes the form, and opens it again as new.
  await flag.click()
  await expect(reason).toHaveCount(0)
  await flag.click()
  await expect(reason).toHaveValue('')
  await expect(reason).toHaveAttribute('aria-invalid', 'false')
  await expect(answer.getByRole('alert')).toHaveCount(0)
})

test('a withdrawal form cancelled after a short reason opens again empty, with no message (K3)', async ({ page }) => {
  await signIn(page, 'morgan')
  const withdraw = page.getByRole('button', { name: 'Withdraw an entry' })
  const reason = page.getByLabel('Reason', { exact: true })
  await withdraw.click()
  await reason.fill('no')
  await reason.press('Enter')
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await withdraw.click()
  await expect(reason).toHaveValue('')
  await expect(reason).toHaveAttribute('aria-invalid', 'false')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('Fill the form explains a description that is too short at its box, and sends nothing (UX-06)', async ({ page }) => {
  await signIn(page, 'sam')
  let parses = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/interventions/parse') parses++
  })
  await page.goto('/log')
  await page.getByText('Prefer to describe it?').click()
  const box = page.getByLabel('Describe it in a sentence')
  const fill = page.getByRole('button', { name: 'Fill the form' })
  // Empty, Fill the form stays disabled.
  await expect(fill).toBeDisabled()
  await box.fill('Huddles')
  await fill.click()
  await expect(box).toBeFocused()
  await expect(box).toHaveAttribute('aria-invalid', 'true')
  await expect(box).toHaveAccessibleDescription('Describe it in at least 10 characters.')
  // Long enough, the message goes. (Fill the form is not pressed again: that would ask the model.)
  await box.fill('Weekly team huddles')
  await expect(box).toHaveAttribute('aria-invalid', 'false')
  expect(parses).toBe(0)
})

test('the library editor saves on Enter, says when nothing changed, and explains a short title (UX-06)', async ({ page }) => {
  await signIn(page, 'riley')
  await page.goto('/library')
  await page.getByRole('tab', { name: 'Measures and methods' }).click()
  const name = await firstEdit(page, 'main')
  const id = name.replace(/^Edit /, '').split(', ')[0]
  const saves: unknown[] = []
  await page.route(`**/api/library/${id}`, (route) => {
    const body = route.request().postDataJSON() as { title: string; body: string }
    saves.push(body)
    return route.fulfill({ json: { id, category: 'Method', source: 'ImpactLoop', ...body } })
  })
  await page.getByRole('button', { name, exact: true }).click()
  const title = page.getByLabel('Title')
  await expect(title).toBeFocused()
  // Unchanged, Save entry is enabled and says there is nothing to save.
  await expect(page.getByRole('button', { name: 'Save entry' })).toBeEnabled()
  await title.press('Enter')
  await expect(page.getByRole('alert')).toHaveText('Nothing to save yet: change the title or text.')
  // A title too short is explained under it, and the title keeps focus.
  await title.fill('Ab')
  await title.press('Enter')
  await expect(title).toBeFocused()
  await expect(title).toHaveAttribute('aria-invalid', 'true')
  await expect(title).toHaveAccessibleDescription('Give the entry a title of at least 3 characters.')
  expect(saves).toEqual([])
  // Enter saves a real change.
  await title.fill('Edited by a test')
  await title.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: `${id} saved.` })).toBeVisible()
  expect(saves).toEqual([expect.objectContaining({ title: 'Edited by a test' })])
})

test('a short correction is explained under the text, and Enter in the note sends the review (UX-06)', async ({ page }) => {
  const question = 'Did coaching help Consumer Lending?'
  await page.route('**/api/review', (route) => route.fulfill({ json: { items: [openAnswer(9101, question)] } }))
  const reviews: unknown[] = []
  await page.route('**/api/review/*', (route) => {
    reviews.push(route.request().postDataJSON())
    return route.fulfill({ json: { status: 'Corrected' } })
  })
  await signIn(page, 'morgan')
  const item = page.getByRole('tabpanel', { name: /^Answers to review/ }).getByRole('listitem').filter({ hasText: question })
  await item.getByRole('button', { name: 'Correct', exact: true }).click()
  const text = item.getByLabel('Corrected explanation')
  const save = item.getByRole('button', { name: 'Save correction' })
  await text.fill('Too short')
  await expect(save).toBeEnabled()
  await save.click()
  await expect(text).toBeFocused()
  await expect(text).toHaveAttribute('aria-invalid', 'true')
  await expect(text).toHaveAccessibleDescription('Write the corrected explanation in at least 10 characters.')
  expect(reviews).toEqual([])
  await text.fill('Coaching on Consumer Lending coincided with a meaningful improvement.')
  await item.getByLabel(/^Note to the asker/).press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Corrected. The asker has a notice.' })).toBeVisible()
  expect(reviews).toEqual([{ action: 'correct', explanation: 'Coaching on Consumer Lending coincided with a meaningful improvement.' }])
})

test('a short withdrawal reason is explained under it, and Enter withdraws the entry (UX-06)', async ({ page }) => {
  const withdrawals: unknown[] = []
  await page.route('**/api/playbook/withdrawals', (route) => {
    const body = route.request().postDataJSON() as { type: string; function: string; reason: string }
    withdrawals.push(body)
    return route.fulfill({ status: 201, json: { id: 9201, ...body } })
  })
  await signIn(page, 'morgan')
  await page.getByRole('button', { name: 'Withdraw an entry' }).click()
  const reason = page.getByLabel('Reason', { exact: true })
  const withdraw = page.getByRole('button', { name: 'Withdraw entry' })
  // Empty, Withdraw entry stays disabled.
  await expect(withdraw).toBeDisabled()
  await reason.fill('no')
  await expect(withdraw).toBeEnabled()
  await withdraw.click()
  await expect(reason).toBeFocused()
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  await expect(reason).toHaveAccessibleDescription('Give a reason of at least 3 characters.')
  expect(withdrawals).toEqual([])
  await reason.fill('The comparison groups were too thin.')
  await reason.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: /is withdrawn from the playbook\.$/ })).toBeVisible()
  expect(withdrawals).toEqual([expect.objectContaining({ reason: 'The comparison groups were too thin.' })])
})

test('the risk editor says when nothing changed, shows a missing date at its field, and saves on Enter (UX-06)', async ({ page }) => {
  const saves: { path: string; body: unknown }[] = []
  await page.route('**/api/risks/*', (route) => {
    saves.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() })
    return route.fulfill({ json: {} })
  })
  await signIn(page, 'morgan')
  await page.getByRole('tab', { name: /^Risk register/ }).click()
  const name = await firstEdit(page, 'main table')
  const id = name.replace(/^Edit /, '').split(', ')[0]
  await page.getByRole('button', { name, exact: true }).click()
  const save = page.getByRole('button', { name: 'Save changes' })
  // Unchanged, Save changes is enabled and says there is nothing to save.
  await expect(save).toBeEnabled()
  await save.click()
  await expect(page.getByRole('alert')).toHaveText('Nothing to save yet: change at least one field.')
  const review = page.getByLabel('Review date')
  await review.fill('')
  await save.click()
  await expect(review).toBeFocused()
  await expect(review).toHaveAttribute('aria-invalid', 'true')
  await expect(review).toHaveAccessibleDescription('Choose a date.')
  expect(saves).toEqual([])
  // Two date fields: Enter in either saves through Save changes.
  await review.fill('2027-03-31')
  await review.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: `${id} updated.` })).toBeVisible()
  expect(saves).toEqual([{ path: `/api/risks/${id}`, body: { reviewDate: '2027-03-31' } }])
})

test('the risk editor shows a correction test after the current date, or a review before it, at the field (B11)', async ({ page }) => {
  const saves: unknown[] = []
  await page.route('**/api/risks/*', (route) => {
    saves.push(route.request().postDataJSON())
    return route.fulfill({ json: {} })
  })
  await signIn(page, 'morgan')
  await page.getByRole('tab', { name: /^Risk register/ }).click()
  const name = await firstEdit(page, 'main table')
  await page.getByRole('button', { name, exact: true }).click()
  const last = page.getByLabel('Last correction test')
  const review = page.getByLabel('Review date')
  const lastTest = await last.inputValue()
  // The pickers stop at the current date, and the review at the last test.
  await expect(last).toHaveAttribute('max', '2026-10-26')
  await expect(review).toHaveAttribute('min', lastTest)
  await last.fill('2027-05-01')
  await review.fill('2027-06-30')
  await review.press('Enter')
  await expect(last).toBeFocused()
  await expect(last).toHaveAttribute('aria-invalid', 'true')
  await expect(last).toHaveAccessibleDescription('The last correction test cannot be after the current date (October 26, 2026).')
  // Fixed, its message goes; a review before the last test is the review date's problem.
  await last.fill(lastTest)
  await expect(last).toHaveAttribute('aria-invalid', 'false')
  await review.fill('2026-01-01')
  await review.press('Enter')
  await expect(review).toBeFocused()
  await expect(review).toHaveAttribute('aria-invalid', 'true')
  await expect(review).toHaveAccessibleDescription('The review date cannot be before the last correction test.')
  expect(saves).toEqual([])
  await review.fill('2027-01-15')
  await review.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: /^R-\d+ updated\.$/ })).toBeVisible()
  expect(saves).toEqual([{ reviewDate: '2027-01-15' }])
})

test('the menu editor says when nothing changed and stays open, and saves a change over the option as it opened (B23, B08)', async ({ page }) => {
  await signIn(page, 'jordan')
  const saves: unknown[] = []
  await page.route(/\/api\/menu\/\d+$/, (route) => {
    saves.push(route.request().postDataJSON())
    return route.fulfill({ json: {} })
  })
  await page.goto('/menu')
  await page.getByRole('button', { name: 'Edit Coaching' }).click()
  const does = page.getByLabel('What the team does')
  const save = page.getByRole('button', { name: 'Save changes' })
  await expect(does).toBeFocused()
  // Unchanged, Save changes says there is nothing to save, and the editor stays open with focus on it.
  await save.click()
  await expect(page.getByRole('alert')).toHaveText('Nothing to save yet: change at least one field.')
  await expect(save).toBeFocused()
  expect(saves).toEqual([])
  // A change takes the message away, and is saved with the value the form opened with.
  const original = await does.inputValue()
  await does.fill(`${original} Edited by a test.`)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await save.click()
  await expect(page.getByRole('status').filter({ hasText: 'Coaching updated.' })).toBeVisible()
  expect(saves).toEqual([{ description: `${original} Edited by a test.`, from: { description: original } }])
})

test('a duplicate the server refuses on Log links to the entry it duplicates, and its message takes focus (B22)', async ({ page }) => {
  await signIn(page, 'jordan')
  allowed.statuses.add('409 /api/interventions')
  const posts: unknown[] = []
  // The server's refusal, given here, so nothing is logged.
  await page.route('**/api/interventions', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    posts.push(route.request().postDataJSON())
    return route.fulfill({ status: 409, json: { error: 'Deposit Account Services already has this intervention starting October 26, 2026 (IL-0995). Open it to correct it instead.', code: 'DUPLICATE', interventionId: 'IL-0995' } })
  })
  await page.goto('/log')
  await page.getByRole('radio', { name: /^Recognition routine/ }).check()
  await page.getByRole('searchbox', { name: 'Find a team' }).fill('Deposit Account Services')
  await page.getByRole('group', { name: /^Teams/ }).getByRole('button', { name: 'Deposit Account Services', exact: true }).click()
  await page.getByRole('button', { name: 'Save intervention' }).click()
  // Save was busy, so focus fell to the page: the message takes it, and its link to the entry is next.
  const refused = page.getByRole('alert')
  await expect(refused).toBeFocused()
  await expect(refused).toContainText('Deposit Account Services already has this intervention starting October 26, 2026 (IL-0995).')
  const open = refused.getByRole('link', { name: 'Open IL-0995' })
  await expect(open).toHaveAttribute('href', '/interventions/IL-0995')
  await page.keyboard.press('Tab')
  await expect(open).toBeFocused()
  expect(posts).toHaveLength(1)
})

test('an option retired since Log opened is named and no longer offered, and the rest of the form stays (B12)', async ({ page }) => {
  await signIn(page, 'jordan')
  allowed.statuses.add('400 /api/interventions')
  // The menu as the server has it, with Coaching retired once the save below is refused, as when another tab retires it.
  let retired = false
  await page.route('**/api/meta', async (route) => {
    const response = await route.fetch()
    const meta = (await response.json()) as MetaDto
    await route.fulfill({ response, json: retired ? { ...meta, menu: meta.menu.map((m) => (m.type === 'Coaching' ? { ...m, status: 'Retired' } : m)) } : meta })
  })
  await page.route('**/api/interventions', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    retired = true
    return route.fulfill({ status: 400, json: { error: 'Coaching was retired, so teams can no longer log it. Choose another option or Other.', code: 'OPTION_INACTIVE' } })
  })
  await page.goto('/log')
  await page.getByRole('radio', { name: /^Coaching/ }).check()
  await page.getByRole('searchbox', { name: 'Find a team' }).fill('Small Business Banking')
  const team = page.getByRole('group', { name: /^Teams/ }).getByRole('button', { name: 'Small Business Banking', exact: true })
  await team.click()
  await page.getByRole('button', { name: 'Save intervention' }).click()
  const refused = page.getByRole('alert')
  await expect(refused).toBeFocused()
  await expect(refused).toHaveText('Coaching was retired, so teams can no longer log it. Choose another option or Other.')
  // The form loads the menu again: Coaching is no longer offered, and the team chosen stays chosen.
  await expect(page.getByRole('radio', { name: /^Coaching/ })).toHaveCount(0)
  await expect(team).toHaveAttribute('aria-pressed', 'true')
  // Saved again without another choice, the intervention field has the problem.
  await page.getByRole('button', { name: 'Save intervention' }).click()
  const first = page.getByRole('radio').first()
  await expect(first).toBeFocused()
  await expect(first).toHaveAccessibleDescription('Coaching can no longer be logged. Choose another option or Other.')
})

test('Save correction says when nothing changed, a cleared start date is the date’s problem, and a refused save focuses its message (UX-06, A11Y-07)', async ({ page }) => {
  await signIn(page, 'jordan')
  const patches: unknown[] = []
  // The server's refusal, given here, so nothing changes.
  allowed.statuses.add('400 /api/interventions/IL-1042')
  await page.route('**/api/interventions/IL-1042', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    patches.push(route.request().postDataJSON())
    return route.fulfill({ status: 400, json: { error: 'The start date can be at most 90 days ahead.' } })
  })
  await page.goto('/interventions/IL-1042')
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  const save = page.getByRole('button', { name: 'Save correction' })
  await expect(save).toBeEnabled()
  await save.click()
  await expect(page.getByRole('alert')).toHaveText('Nothing to save yet: change at least one field.')
  const start = page.getByLabel('Start date')
  // The Log form's limits: a year before the day IL-1042 was logged (January 8, 2026), and 90 days ahead (B05).
  await expect(start).toHaveAttribute('min', '2025-01-08')
  await expect(start).toHaveAttribute('max', '2027-01-24')
  await start.fill('')
  await save.click()
  await expect(start).toBeFocused()
  await expect(start).toHaveAttribute('aria-invalid', 'true')
  await expect(start).toHaveAccessibleDescription('Choose a start date.')
  expect(patches).toEqual([])
  // Save is busy while it waits, so focus falls to the page: the refusal's message takes it.
  await start.fill('2026-01-09')
  await save.click()
  await expect(page.getByRole('alert').filter({ hasText: 'The start date can be at most 90 days ahead.' })).toBeFocused()
  // With the value the form opened with, so a stale tab is refused (I1).
  expect(patches).toEqual([{ startDate: '2026-01-09', from: { startDate: '2026-01-08' } }])
})

test('the Stop form points the date at its problem and focuses it (A11Y-07)', async ({ page }) => {
  await signIn(page, 'jordan')
  const stops: unknown[] = []
  // The server's refusal of a date before the start, given here, so nothing is stopped.
  allowed.statuses.add('400 /api/interventions/IL-1042/stop')
  await page.route('**/api/interventions/IL-1042/stop', (route) => {
    stops.push(route.request().postDataJSON())
    return route.fulfill({ status: 400, json: { error: 'The stop date must be between the start date and today.' } })
  })
  await page.goto('/interventions/IL-1042')
  await page.getByRole('button', { name: 'Stop intervention' }).click()
  const date = page.getByLabel('Stop date')
  const confirm = page.getByRole('button', { name: 'Confirm stop' })
  await date.fill('')
  await confirm.click()
  await expect(date).toBeFocused()
  await expect(date).toHaveAttribute('aria-invalid', 'true')
  await expect(date).toHaveAccessibleDescription('Choose a stop date.')
  expect(stops).toEqual([])
  await date.fill('2025-12-01')
  await confirm.click()
  await expect(date).toBeFocused()
  await expect(date).toHaveAccessibleDescription('The stop date must be between the start date and today.')
  expect(stops).toEqual([{ stoppedDate: '2025-12-01' }])
})

test('a wording save the check refuses focuses the first part it marked, which reads its problem (A11Y-07)', async ({ page }) => {
  await signIn(page, 'jordan')
  await serveDraftSummary(page)
  // The check's answer to wording that names a team, given here for the test's own draft.
  allowed.statuses.add('422 /api/summaries/9001')
  await page.route('**/api/summaries/9001', (route) =>
    route.request().method() === 'PATCH' ? route.fulfill({ status: 422, json: { error: 'The wording did not pass the check.', problems: ['Results: summaries never name a team.'] } }) : route.fallback(),
  )
  await page.goto('/summary')
  await page.getByRole('button', { name: 'Edit wording' }).click()
  const results = page.getByLabel('Results wording')
  await results.fill('Weekly one-on-ones on Mortgage Servicing coincided with lower turnover.')
  await page.getByRole('button', { name: 'Save wording' }).click()
  await expect(results).toBeFocused()
  await expect(results).toHaveAttribute('aria-invalid', 'true')
  await expect(results).toHaveAccessibleDescription(/^\d+ of 90 words Summaries never name a team\.$/)
  await expect(page.getByLabel('Intro wording')).toHaveAttribute('aria-invalid', 'false')
})

test('a correction saved from a stale tab is refused and says to reload (I1)', async ({ page }) => {
  await signIn(page, 'jordan')
  // The server's own refusal: the tab still shows an interval that is no longer what the entry holds, and nothing is saved.
  allowed.statuses.add('409 /api/interventions/IL-1042')
  await page.route('**/api/interventions/IL-1042', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const data = await response.json()
    data.intervention.checkInWeeks = 7
    await route.fulfill({ response, json: data })
  })
  await page.goto('/interventions/IL-1042')
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  await page.getByLabel('Check-in interval').selectOption('3')
  await page.getByRole('button', { name: 'Save correction' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'changed meanwhile' })).toHaveText('This intervention changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.')
})

test('a wording save sends the wording it opened with, and a stale tab stays refused until it reopens the editor (I1)', async ({ page }) => {
  await signIn(page, 'jordan')
  await serveDraftSummary(page)
  const STALE = 'This summary changed while it was checked. Reload it and try again.'
  allowed.statuses.add('409 /api/summaries/9001')
  const sent: { wording: Record<string, string>; from: Record<string, string> }[] = []
  await page.route('**/api/summaries/9001', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    sent.push(route.request().postDataJSON())
    return route.fulfill({ status: 409, json: { error: STALE } })
  })
  // The list reloaded by the refusal holds a colleague's newer wording.
  const draft = await draftSummary()
  const colleague = `${draft.wording.intro} A colleague's words.`
  await page.route('**/api/summaries', async (route) => {
    if (!sent.length || route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const data = await response.json()
    await route.fulfill({ response, json: { ...data, summaries: [{ ...draft, wording: { ...draft.wording, intro: colleague } }] } })
  })
  await page.goto('/summary')
  await page.getByRole('button', { name: 'Edit wording' }).click()
  const intro = page.getByLabel('Intro wording')
  const opened = await intro.inputValue()
  await intro.fill(`${opened} Edited.`)
  const reloaded = page.waitForResponse((r) => r.url().endsWith('/api/summaries') && r.request().method() === 'GET')
  await page.getByRole('button', { name: 'Save wording' }).click()
  await expect(page.getByRole('status').getByText(STALE)).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0].from.intro).toBe(opened)
  expect(sent[0].wording.intro).toBe(`${opened} Edited.`)

  // A second press, as the sentence invites: it must not take the colleague's words as what this person read.
  await reloaded
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))))
  // The second refusal loads the list again too: its route above must finish before the page closes, or its read of the
  // fetched response fails as disposed.
  const reloadedAgain = page.waitForResponse((r) => r.url().endsWith('/api/summaries') && r.request().method() === 'GET')
  await page.getByRole('button', { name: 'Save wording' }).click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1].from.intro).toBe(opened)
  expect(sent[1].from.intro).not.toBe(colleague)
  await reloadedAgain
})

test('an approval sends the wording it shows (I1)', async ({ page }) => {
  await signIn(page, 'jordan')
  await serveDraftSummary(page)
  const sent: { from: Record<string, string> }[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/summaries/9001/approve')) sent.push(r.postDataJSON())
  })
  await page.goto('/summary')
  await page.getByRole('button', { name: 'Approve for leaders' }).click()
  await page.getByRole('button', { name: 'Approve and freeze' }).click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0].from).toEqual((await draftSummary()).wording)
})
