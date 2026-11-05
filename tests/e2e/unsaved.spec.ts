// Unsaved changes (UX-03): leaving a page while an editor holds input that is not saved asks first, in the browser's own
// confirm dialog. Cancel keeps the page and its input; OK leaves. A link, Back (also to a page where Skip to content was
// used), a role switch and Sign out each ask once (the full page load after a role switch or Sign out does not ask
// again), reload and closing the tab ask through the browser's own question, and a form left as it opened, or changed
// back, leaves without asking. Every dialog is answered by the test (Playwright would otherwise cancel a confirm
// itself), and nothing is saved.
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures'
import { serveDraftSummary, storeAnswer } from './helpers'

const LEAVE = 'Leave this page? Changes you have not saved will be lost.'
/** A question with a stored answer (the parity fixture), so an answer shows without asking the model. */
const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Team C?'

interface Dialogs {
  /** How the next dialog is answered. */
  next: 'accept' | 'dismiss'
  /** Every dialog so far: a confirm by its message, any other by its type ("beforeunload"). */
  seen: string[]
}

/** Answers every dialog the page opens as `next` says, and lists it, so a second dialog after the first shows too. */
function answerDialogs(page: Page): Dialogs {
  const dialogs: Dialogs = { next: 'dismiss', seen: [] }
  page.on('dialog', async (dialog) => {
    dialogs.seen.push(dialog.type() === 'confirm' ? dialog.message() : dialog.type())
    await (dialogs.next === 'accept' ? dialog.accept() : dialog.dismiss())
  })
  return dialogs
}

const mainLink = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true })

/**
 * Chooses Coaching on Log and waits for the verdict-date preview it asks for, 250 ms later. A role switch or Sign out made
 * sooner would leave that request to reach the server after the role or the session changed (403 or 401).
 */
async function chooseCoaching(page: Page) {
  const preview = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions/preview')
  const coaching = page.getByRole('radio', { name: /^Coaching/ })
  await coaching.check()
  expect((await preview).status()).toBe(200)
  return coaching
}

/** A main-menu link away from unsaved input asks once, and Cancel keeps the page where it was. */
async function cancelLeaving(page: Page, dialogs: Dialogs, link: string) {
  const here = page.url()
  const asked = dialogs.seen.length
  dialogs.next = 'dismiss'
  await mainLink(page, link).click()
  await expect.poll(() => dialogs.seen.length).toBe(asked + 1)
  expect(dialogs.seen.at(-1)).toBe(LEAVE)
  expect(page.url()).toBe(here)
}

/** A main-menu link leaves without asking. */
async function leaveFreely(page: Page, dialogs: Dialogs, link: string, to: RegExp) {
  const asked = dialogs.seen.length
  await mainLink(page, link).click()
  await expect(page).toHaveURL(to)
  expect(dialogs.seen).toHaveLength(asked)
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
    explanation: 'Coaching on Team S coincided with no meaningful change.',
    restatement: null,
    verdicts: [],
    flagReason: 'Checking that an unsaved review asks before leaving.',
    model: null,
    retracted: false,
  },
})

test('a link away from a changed form asks first: Cancel keeps the page and its input, OK leaves', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/log')
  const dialogs = answerDialogs(page)
  await page.getByRole('radio', { name: /^Other/ }).check()
  const name = page.getByRole('textbox', { name: /^Short name/ })
  await name.fill('Peer buddy program')
  await cancelLeaving(page, dialogs, 'Home')
  await expect(page).toHaveURL(/\/log$/)
  await expect(name).toHaveValue('Peer buddy program')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Log what your team committed to')

  dialogs.next = 'accept'
  await mainLink(page, 'Home').click()
  await expect(page).toHaveURL(/\/app$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  expect(dialogs.seen).toEqual([LEAVE, LEAVE])
})

test('Back from a changed form asks first: Cancel stays, OK goes back', async ({ page }) => {
  await signIn(page, 'sam')
  await expect(page).toHaveURL(/\/app$/)
  // The header's Log intervention (Home's Start here card has a link of that name too).
  await page.getByTitle('Log intervention').click()
  await expect(page).toHaveURL(/\/log$/)
  const dialogs = answerDialogs(page)
  const coaching = page.getByRole('radio', { name: /^Coaching/ })
  await coaching.check()

  await page.goBack()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE])
  await expect(page).toHaveURL(/\/log$/)
  await expect(coaching).toBeChecked()

  dialogs.next = 'accept'
  await page.goBack()
  await expect(page).toHaveURL(/\/app$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Your teams’ interventions' })).toBeVisible()
  expect(dialogs.seen).toEqual([LEAVE, LEAVE])
})

test('Back to a page where Skip to content was used asks too: the skip moves focus into the page and adds no history entry', async ({ page }) => {
  await signIn(page, 'sam')
  await expect(page.getByRole('heading', { level: 1, name: 'Your teams’ interventions' })).toBeVisible()
  // A "#main" entry would carry none of the router's history state, so Back into it could not be held.
  await page.getByRole('link', { name: 'Skip to content' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
  expect(new URL(page.url()).hash).toBe('')
  await page.keyboard.press('Tab')
  await expect(page.locator('main :focus')).toHaveCount(1)

  await page.getByTitle('Log intervention').click()
  await expect(page).toHaveURL(/\/log$/)
  const dialogs = answerDialogs(page)
  const coaching = page.getByRole('radio', { name: /^Coaching/ })
  await coaching.check()
  await page.goBack()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE])
  await expect(page).toHaveURL(/\/log$/)
  await expect(coaching).toBeChecked()
})

test('a role switch from a changed form asks once: Cancel keeps the role and the input, OK switches with no second question', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/log')
  const switches: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/auth/role') switches.push(r.method())
  })
  const dialogs = answerDialogs(page)
  const coaching = await chooseCoaching(page)
  await page.getByLabel('Demo role').selectOption({ label: 'Reviewer' })
  const apply = page.getByRole('button', { name: 'Switch', exact: true })

  // Cancel asks the server nothing: the role, the chosen role and the form stay as they were.
  await apply.click()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE])
  await expect(page).toHaveURL(/\/log$/)
  await expect(coaching).toBeChecked()
  await expect(page.getByLabel('Demo role')).toHaveValue('reviewer')
  await expect(apply).toBeEnabled()
  expect(switches).toEqual([])

  // OK switches, and the reload that follows does not ask again (the browser's own question is off for it).
  dialogs.next = 'accept'
  const loaded = page.waitForEvent('load')
  await apply.click()
  await loaded
  await expect(page).toHaveURL(/\/review$/)
  await expect(page.getByLabel('Demo role')).toHaveValue('reviewer')
  expect(switches).toEqual(['POST'])
  expect(dialogs.seen).toEqual([LEAVE, LEAVE])
})

test('Sign out from a changed form asks once: Cancel stays signed in with the input, OK signs out with no second question', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/log')
  const signOuts: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/auth/logout') signOuts.push(r.method())
  })
  const dialogs = answerDialogs(page)
  const coaching = await chooseCoaching(page)
  await page.getByRole('button', { name: /,\s/ }).first().click()
  const signOut = page.getByRole('button', { name: 'Sign out' })

  await signOut.click()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE])
  await expect(page).toHaveURL(/\/log$/)
  await expect(coaching).toBeChecked()
  expect(signOuts).toEqual([])

  dialogs.next = 'accept'
  await signOut.click()
  await page.waitForURL(/\/login/)
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  expect(signOuts).toEqual(['POST'])
  expect(dialogs.seen).toEqual([LEAVE, LEAVE])
})

test('a page the back-forward cache brings back after a confirmed role switch loads again, with no second question (K8)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/log')
  const dialogs = answerDialogs(page)
  const coaching = page.getByRole('radio', { name: /^Coaching/ })
  await coaching.check()
  // The switch is held on its way to the server, so the page that left stays here to be brought back, as the back-forward
  // cache brings a page back. The browsers under test keep no such copy (Playwright turns the cache off), so the event the
  // cache sends is sent here.
  await page.route('**/api/auth/role', () => undefined)
  await page.getByLabel('Demo role').selectOption({ label: 'Reviewer' })
  dialogs.next = 'accept'
  await page.getByRole('button', { name: 'Switch', exact: true }).click()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE])
  const loaded = page.waitForEvent('load')
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await loaded
  // Loaded afresh: the reader gave up that input when confirming the switch, so nothing asks again, and the form is new.
  await expect(page).toHaveURL(/\/log$/)
  await expect(coaching).not.toBeChecked()
  expect(dialogs.seen).toEqual([LEAVE])
})

test('reload and closing the tab ask through the browser while a form holds unsaved input', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/log')
  const dialogs = answerDialogs(page)
  const coaching = page.getByRole('radio', { name: /^Coaching/ })
  await coaching.check()

  // Cancel keeps the page and the input, on a reload and on closing the tab alike. (The page reloads itself here: a reload
  // Playwright starts and the browser then cancels leaves Playwright waiting for a page that never comes.)
  await page.evaluate(() => window.location.reload())
  await expect.poll(() => dialogs.seen).toEqual(['beforeunload'])
  await expect(coaching).toBeChecked()
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => dialogs.seen).toEqual(['beforeunload', 'beforeunload'])
  await expect(coaching).toBeChecked()

  // OK reloads, and the form opens again as new; with nothing unsaved, the next reload asks nothing.
  dialogs.next = 'accept'
  await page.reload()
  await expect(coaching).not.toBeChecked()
  expect(dialogs.seen).toEqual(['beforeunload', 'beforeunload', 'beforeunload'])
  await page.reload()
  await expect(coaching).toBeVisible()
  expect(dialogs.seen).toHaveLength(3)
})

test('only unsaved input asks: a form left as it opened, or changed back, leaves without asking, and so do a role switch and Sign out', async ({ page }) => {
  await signIn(page, 'jordan')
  const dialogs = answerDialogs(page)
  // An open form left as it opened.
  await page.goto('/interventions/IL-1042')
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  await expect(page.getByLabel('Owner')).toHaveValue('Manager')
  await leaveFreely(page, dialogs, 'Interventions', /\/interventions$/)

  // A change asks; the same field changed back does not.
  await page.goBack()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  const owner = page.getByLabel('Owner')
  await owner.selectOption('Team member')
  await cancelLeaving(page, dialogs, 'Interventions')
  await owner.selectOption('Manager')
  await leaveFreely(page, dialogs, 'Interventions', /\/interventions$/)

  // The Log form: a check-in interval changed and changed back.
  await page.getByTitle('Log intervention').click()
  await expect(page).toHaveURL(/\/log$/)
  const interval = page.getByLabel('Check-in interval')
  await interval.selectOption('6')
  await cancelLeaving(page, dialogs, 'Home')
  await interval.selectOption('4')
  await leaveFreely(page, dialogs, 'Home', /\/app$/)

  // A role switch and Sign out with nothing unsaved ask nothing either.
  await page.getByLabel('Demo role').selectOption({ label: 'Leader' })
  const loaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Switch', exact: true }).click()
  await loaded
  await expect(page.getByLabel('Demo role')).toHaveValue('leader')
  await page.getByRole('button', { name: /,\s/ }).first().click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL(/\/login/)
  expect(dialogs.seen).toEqual([LEAVE, LEAVE])
})

test.describe('every editor with unsaved input asks before the page changes, and stops asking once cancelled', () => {
  test('HR business partner: a correction, a stop date, summary wording, a menu option and a flag reason', async ({ page }) => {
    const conversationId = await storeAnswer('jordan', QUESTION)
    await signIn(page, 'jordan')
    await serveDraftSummary(page)
    const dialogs = answerDialogs(page)

    await page.goto('/interventions/IL-1042')
    await page.getByRole('button', { name: 'Correct', exact: true }).click()
    await page.getByLabel('Owner').selectOption('Team member')
    await cancelLeaving(page, dialogs, 'Home')
    await expect(page.getByLabel('Owner')).toHaveValue('Team member')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()

    await page.getByRole('button', { name: 'Stop intervention' }).click()
    await page.getByLabel('Stop date').fill('2026-10-01')
    await cancelLeaving(page, dialogs, 'Home')
    await expect(page.getByLabel('Stop date')).toHaveValue('2026-10-01')
    await page.getByRole('button', { name: 'Keep it running' }).click()
    await leaveFreely(page, dialogs, 'Leadership summary', /\/summary$/)

    await page.getByRole('button', { name: 'Edit wording' }).click()
    await page.getByLabel('Intro wording').fill('Each figure covers at least 4 teams.')
    await cancelLeaving(page, dialogs, 'Home')
    await expect(page.getByLabel('Intro wording')).toHaveValue('Each figure covers at least 4 teams.')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await leaveFreely(page, dialogs, 'Home', /\/app$/)

    await page.goto('/menu')
    await page.getByRole('button', { name: 'Add option' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Peer feedback circles')
    await cancelLeaving(page, dialogs, 'Home')
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Peer feedback circles')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()

    await page.goto(`/ask?c=${conversationId}`)
    const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
    await expect(answer.getByText(QUESTION, { exact: true })).toBeVisible()
    const flag = answer.getByRole('button', { name: 'Flag with a reason' })
    await flag.click()
    await answer.getByLabel('Reason for the flag').fill('The comparison group looks too small.')
    await cancelLeaving(page, dialogs, 'Home')
    await expect(answer.getByLabel('Reason for the flag')).toHaveValue('The comparison group looks too small.')
    // Flag with a reason closes the form again.
    await flag.click()
    await leaveFreely(page, dialogs, 'Home', /\/app$/)
    expect(dialogs.seen).toEqual(Array(5).fill(LEAVE))
  })

  test('reviewer: a review, a risk and a withdrawal', async ({ page }) => {
    const question = 'Did coaching help Team S?'
    // The queue keeps listing the answer, as before a reload after its review; the review is answered here.
    await page.route('**/api/review', (route) => route.fulfill({ json: { items: [openAnswer(9301, question)] } }))
    await page.route('**/api/review/*', (route) => route.fulfill({ json: { status: 'Confirmed' } }))
    // A withdrawal is answered here, so nothing leaves the playbook.
    await page.route('**/api/playbook/withdrawals', (route) => route.fulfill({ status: 201, json: { id: 9302, ...route.request().postDataJSON() } }))
    await signIn(page, 'morgan')
    const dialogs = answerDialogs(page)

    const item = page.getByRole('tabpanel', { name: /^Answers to review/ }).getByRole('listitem').filter({ hasText: question })
    await item.getByRole('button', { name: 'Correct', exact: true }).click()
    await item.getByLabel('Corrected explanation').fill('Coaching on Team S coincided with a meaningful improvement.')
    await cancelLeaving(page, dialogs, 'Playbook')
    await expect(item.getByLabel('Corrected explanation')).toHaveValue('Coaching on Team S coincided with a meaningful improvement.')
    await item.getByRole('button', { name: 'Cancel', exact: true }).click()
    await item.getByRole('button', { name: 'Confirm', exact: true }).click()
    await item.getByLabel(/^Note to the asker/).fill('Checked against the data guide.')
    await cancelLeaving(page, dialogs, 'Playbook')
    await expect(item.getByLabel(/^Note to the asker/)).toHaveValue('Checked against the data guide.')
    // Once sent, the review holds nothing unsaved, while its answer is still listed too.
    await item.getByRole('button', { name: 'Confirm answer' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Confirmed. The asker has a notice.' })).toBeVisible()
    await leaveFreely(page, dialogs, 'Playbook', /\/playbook$/)
    await mainLink(page, 'Review queue').click()
    await expect(page).toHaveURL(/\/review$/)

    await page.getByRole('tab', { name: /^Risk register/ }).click()
    const edit = page.locator('main table').getByRole('button', { name: /^Edit / }).first()
    await edit.click()
    const likelihood = page.getByLabel('Likelihood')
    const changed = (await likelihood.inputValue()) === 'High' ? 'Low' : 'High'
    await likelihood.selectOption(changed)
    await cancelLeaving(page, dialogs, 'Playbook')
    await expect(likelihood).toHaveValue(changed)
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('tab', { name: /^Answers to review/ }).click()

    // Another type asks, and so does a reason. Once the entry is withdrawn, the form opens again with the type chosen last,
    // which is no change.
    await page.getByRole('button', { name: 'Withdraw an entry' }).click()
    const type = page.getByLabel('Intervention type')
    const second = (await type.locator('option').nth(1).getAttribute('value'))!
    await type.selectOption(second)
    await cancelLeaving(page, dialogs, 'Playbook')
    const reason = page.getByLabel('Reason', { exact: true })
    await reason.fill('The comparison groups were too thin.')
    await cancelLeaving(page, dialogs, 'Playbook')
    await expect(reason).toHaveValue('The comparison groups were too thin.')
    await reason.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: /is withdrawn from the playbook\.$/ })).toBeVisible()
    await page.getByRole('button', { name: 'Withdraw an entry' }).click()
    await expect(type).toHaveValue(second)
    await leaveFreely(page, dialogs, 'Playbook', /\/playbook$/)
    expect(dialogs.seen).toEqual(Array(5).fill(LEAVE))
  })

  test('administrator: a library entry and an account’s teams', async ({ page }) => {
    await signIn(page, 'riley')
    const dialogs = answerDialogs(page)

    await page.goto('/library')
    await page.getByRole('tab', { name: 'Measures and methods' }).click()
    await page.locator('main').getByRole('button', { name: /^Edit / }).first().click()
    await page.getByLabel('Title').fill('Edited by a test')
    await cancelLeaving(page, dialogs, 'Administration')
    await expect(page.getByLabel('Title')).toHaveValue('Edited by a test')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await leaveFreely(page, dialogs, 'Administration', /\/admin$/)

    const sam = page.getByRole('row').filter({ hasText: 'sam.whitlock@example.com' })
    await sam.getByRole('button', { name: 'Edit teams' }).click()
    const teamD = page.getByRole('checkbox', { name: 'Team D', exact: true })
    await teamD.click()
    await cancelLeaving(page, dialogs, 'Library')
    await expect(teamD).toBeChecked()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await leaveFreely(page, dialogs, 'Library', /\/library$/)
    expect(dialogs.seen).toEqual([LEAVE, LEAVE])
  })
})

test('on Ask, another conversation, New conversation and Back between conversations ask first while a flag’s reason holds input (UX-07)', async ({ page }) => {
  const declined = 'Tell me a joke about bankers.'
  const first = await storeAnswer('jordan', QUESTION)
  const second = await storeAnswer('jordan', declined)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${first}`)
  const dialogs = answerDialogs(page)
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(QUESTION, { exact: true })).toBeVisible()
  await answer.getByRole('button', { name: 'Flag with a reason' }).click()
  const reason = answer.getByLabel('Reason for the flag')
  await reason.fill('The comparison group looks too small.')
  const other = page.getByRole('region', { name: 'Your conversations' }).getByRole('link', { name: `${declined} 1 question`, exact: true }).first()

  // Another conversation's link and New conversation each ask; Cancel keeps the conversation and the reason.
  await other.click()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE])
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${first}$`))
  await expect(reason).toHaveValue('The comparison group looks too small.')
  await page.getByRole('button', { name: 'New conversation' }).click()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE, LEAVE])
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${first}$`))
  await expect(reason).toHaveValue('The comparison group looks too small.')
  // The main navigation's Ask keeps the open conversation, so it asks nothing.
  await mainLink(page, 'Ask').click()
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${first}$`))
  await expect(reason).toHaveValue('The comparison group looks too small.')
  expect(dialogs.seen).toHaveLength(2)

  // OK opens the other conversation.
  dialogs.next = 'accept'
  await other.click()
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${second}$`))
  await expect(answer.getByText(declined, { exact: true })).toBeVisible()
  expect(dialogs.seen).toEqual([LEAVE, LEAVE, LEAVE])

  // Back to the conversation before asks too, while this one's flag holds a reason.
  await answer.getByRole('button', { name: 'Flag with a reason' }).click()
  await answer.getByLabel('Reason for the flag').fill('This should have been answered.')
  dialogs.next = 'dismiss'
  await page.goBack()
  await expect.poll(() => dialogs.seen).toEqual([LEAVE, LEAVE, LEAVE, LEAVE])
  await expect(page).toHaveURL(new RegExp(`/ask\\?c=${second}$`))
  await expect(answer.getByLabel('Reason for the flag')).toHaveValue('This should have been answered.')
})
