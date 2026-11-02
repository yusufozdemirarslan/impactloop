// Keyboard focus after a page change and around the panels controls open (A11Y-01). A page change inside the app moves
// focus to the new page's title, which the browser title names (A11Y-02), Back does the same, and focus a page places
// itself (an entry it was opened at) or that the reader moved meanwhile stays where it is; a newly loaded page keeps the
// browser's own focus. A control that hides or disables itself hands focus to its panel's confirm button or first
// field, gets it back on Cancel, and after a success that removes it focus goes to the nearest control left. Saves,
// requests and approvals here are answered by the test itself, so nothing reaches the database or the model.
import type { Page } from '@playwright/test'
import { allowed, expect, signIn, test } from './fixtures'
import { serveDraftSummary } from './helpers'

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' })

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
    explanation: 'Weekly one-on-ones on Team C coincided with a meaningful improvement.',
    restatement: null,
    verdicts: [],
    flagReason: 'Checking where focus goes once the answer is reviewed.',
    model: null,
    retracted: false,
  },
})

test('a page change inside the app moves focus to the new page’s title, and Back does too', async ({ page }) => {
  await signIn(page, 'jordan')
  const home = page.getByRole('heading', { level: 1, name: 'Interventions across your units' })
  await expect(home).toBeVisible()
  await expect(page).toHaveTitle('Home · ImpactLoop')
  await expect(home).not.toBeFocused()

  // Ask shows its title at once.
  await nav(page).getByRole('link', { name: 'Ask', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Ask about your interventions' })).toBeFocused()
  await expect(page).toHaveTitle('Ask · ImpactLoop')

  // Interventions loads its list first, and focus waits for the title.
  await nav(page).getByRole('link', { name: 'Interventions', exact: true }).click()
  const list = page.getByRole('heading', { level: 1, name: 'Logged interventions' })
  await expect(list).toBeFocused()
  await expect(page).toHaveTitle('Interventions · ImpactLoop')
  // The title holds focus only until it loses it: then it is out of the tab order again.
  await page.keyboard.press('Tab')
  await expect(list).not.toBeFocused()
  await expect(list).not.toHaveAttribute('tabindex')

  // A link on the page itself goes with the old page; the detail page's title takes focus, and the browser title its id.
  const link = page.locator('main tbody a[href^="/interventions/IL-"]').first()
  const id = (await link.getAttribute('href'))!.split('/').pop()!
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/interventions/${id}$`))
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page).toHaveTitle(`${id} · Interventions · ImpactLoop`)

  await page.goBack()
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(list).toBeFocused()
  await expect(page).toHaveTitle('Interventions · ImpactLoop')
  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await expect(home).toBeFocused()
  await expect(page).toHaveTitle('Home · ImpactLoop')
})

test('an entry a Needs attention item opens Menu at keeps its focus after the page change', async ({ page }) => {
  await signIn(page, 'jordan')
  const items = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Needs attention', exact: true }) })
  await expect(items).toBeVisible()
  const entry = items.locator('a[href^="/menu?entry="]').first()
  if (!(await entry.count())) await items.getByRole('button', { name: /^Show \d+ more$/ }).click()
  const id = new URLSearchParams((await entry.getAttribute('href'))!.split('?')[1]).get('entry')!
  await entry.click()
  await expect(page).toHaveURL(new RegExp(`/menu\\?entry=${id}$`))
  await expect(page).toHaveTitle('Menu · ImpactLoop')
  const marked = page.locator('main li[aria-current="true"]').getByRole('link')
  await expect(marked).toHaveAttribute('href', `/interventions/${id}`)
  await expect(marked).toBeFocused()
  await expect(page.getByRole('heading', { level: 1 })).not.toBeFocused()
})

test('focus the reader moves while the new page loads stays where the reader put it', async ({ page }) => {
  await signIn(page, 'jordan')
  // The list is held back, so the page is still loading when the reader moves on.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/interventions', async (route) => {
    await held
    await route.continue()
  })
  await nav(page).getByRole('link', { name: 'Interventions', exact: true }).click()
  await expect(page.getByText('Loading interventions…')).toBeVisible()
  const bell = page.getByRole('button', { name: /notices$/i })
  await bell.focus()
  release()
  await expect(page.getByRole('heading', { level: 1, name: 'Logged interventions' })).toBeVisible()
  await expect(page).toHaveTitle('Interventions · ImpactLoop')
  await expect(bell).toBeFocused()
})

test('the leadership summary’s Edit wording, Approve for leaders and New summary hand focus to their panels and back', async ({ page }) => {
  await signIn(page, 'jordan')
  await serveDraftSummary(page)
  await page.goto('/summary')

  const edit = page.getByRole('button', { name: 'Edit wording' })
  await edit.click()
  await expect(page.getByLabel('Intro wording')).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(edit).toBeFocused()

  // The confirmation is a group named by its sentence, which also describes Approve and freeze.
  const approve = page.getByRole('button', { name: 'Approve for leaders' })
  await approve.click()
  const confirmation = page.getByRole('group', { name: /^Approving freezes this summary/ })
  const freeze = confirmation.getByRole('button', { name: 'Approve and freeze' })
  await expect(freeze).toBeFocused()
  await expect(freeze).toHaveAccessibleDescription(/^Approving freezes this summary/)
  await confirmation.getByRole('button', { name: 'Cancel' }).click()
  await expect(approve).toBeFocused()
  // Once approved, Approve for leaders is gone, and Download takes focus.
  await approve.click()
  await freeze.click()
  await expect(page.getByRole('status').filter({ hasText: 'Approved and frozen.' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Download' })).toBeFocused()

  const newSummary = page.getByRole('button', { name: 'New summary' })
  await newSummary.click()
  await expect(page.getByLabel('Quarter')).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(newSummary).toBeFocused()
  // A requested summary opens once the list reloads, and New summary has focus again.
  await newSummary.click()
  await page.getByRole('button', { name: 'Request summary' }).click()
  await expect(page.getByRole('status').filter({ hasText: /draft is ready to check\.$/ })).toBeVisible()
  await expect(newSummary).toBeFocused()
})

test('Administration’s confirmations focus their confirm buttons; Cancel and a change hand focus back', async ({ page }) => {
  await signIn(page, 'riley')
  let next: { id: string; label: string; arrives: string } | null = null
  let added = false
  await page.route('**/api/admin/data', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    next = data.next
    // Once the quarter below is added, none is left to add, as after the last prepared one.
    await route.fulfill({ response, json: added ? { ...data, next: null } : data })
  })
  await page.route('**/api/admin/quarters/next', (route) => {
    added = true
    return route.fulfill({ json: { ok: true, quarter: next!.id, label: next!.label, currentDate: next!.arrives, checks: [] } })
  })
  await page.route('**/api/admin/reset', (route) => route.fulfill({ json: { ok: true, message: 'The original data is back.' } }))
  await page.reload()

  const add = page.getByRole('button', { name: 'Add next quarter' })
  await add.click()
  const adding = page.getByRole('group', { name: /^Add .+\?$/ })
  const confirmAdd = adding.getByRole('button', { name: /^Add / })
  await expect(confirmAdd).toBeFocused()
  await expect(confirmAdd).toHaveAccessibleDescription(/^The current date moves to /)
  await adding.getByRole('button', { name: 'Cancel' }).click()
  await expect(add).toBeFocused()

  // Reset data follows the same rule as the other confirmations.
  const reset = page.getByRole('button', { name: 'Reset data' }).first()
  const resetting = page.getByRole('group', { name: 'Reset to the original data?' })
  await reset.click()
  await expect(resetting.getByRole('button', { name: 'Reset data' })).toBeFocused()
  await expect(resetting.getByRole('button', { name: 'Reset data' })).toHaveAccessibleDescription(/^This restores the original synthetic data/)
  await resetting.getByRole('button', { name: 'Cancel' }).click()
  await expect(reset).toBeFocused()
  await reset.click()
  await resetting.getByRole('button', { name: 'Reset data' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'The original data is back.' })).toBeVisible()
  await expect(reset).toBeFocused()

  // Adding the last prepared quarter takes Add next quarter away once the status reloads: Reset data has focus then.
  await add.click()
  await confirmAdd.click()
  await expect(page.getByText(/Every prepared quarter has been added\./)).toBeVisible()
  await expect(add).toHaveCount(0)
  await expect(reset).toBeFocused()
})

test('a library entry’s Edit focuses its title, Cancel returns focus, and a save that fails keeps it on Save entry', async ({ page }) => {
  await signIn(page, 'riley')
  await page.goto('/library')
  await page.getByRole('tab', { name: 'Measures and methods' }).click()
  const name = await firstEdit(page, 'main')
  const edit = page.getByRole('button', { name, exact: true })
  await edit.click()
  await expect(page.getByLabel('Title')).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(edit).toBeFocused()

  const id = name.replace(/^Edit /, '').split(', ')[0]
  allowed.statuses.add(`409 /api/library/${id}`)
  await page.route(`**/api/library/${id}`, async (route) => {
    // As over a network: Save entry stays busy for a moment, and focus falls to the page meanwhile.
    await new Promise((resolve) => setTimeout(resolve, 300))
    await route.fulfill({ status: 409, json: { error: 'This entry was changed in another tab. Reload the page and try again.' } })
  })
  await edit.click()
  await page.getByLabel('Title').press('End')
  await page.getByLabel('Title').pressSequentially(' (edited)')
  const save = page.getByRole('button', { name: 'Save entry' })
  await save.click()
  await expect(page.getByRole('status').filter({ hasText: 'This entry was changed in another tab.' })).toBeVisible()
  await expect(save).toBeFocused()
})

test('a menu row’s Edit and Add option focus their first field, and Cancel returns focus to the button', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/menu')
  const name = await firstEdit(page, 'main table')
  const edit = page.getByRole('button', { name, exact: true })
  await edit.click()
  await expect(page.getByLabel('What the team does')).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(edit).toBeFocused()

  const add = page.getByRole('button', { name: 'Add option' })
  await add.click()
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(add).toBeFocused()
})

test('Withdraw an entry and the risk register’s Edit focus their first field, and Cancel returns focus', async ({ page }) => {
  await signIn(page, 'morgan')
  const withdraw = page.getByRole('button', { name: 'Withdraw an entry' })
  await withdraw.click()
  await expect(page.getByLabel('Intervention type')).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(withdraw).toBeFocused()

  await page.getByRole('tab', { name: /^Risk register/ }).click()
  const name = await firstEdit(page, 'main table')
  const edit = page.getByRole('button', { name, exact: true })
  await edit.click()
  await expect(page.getByLabel('Likelihood')).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(edit).toBeFocused()
})

test('an answer that leaves the review queue hands focus to the next open answer, then to the empty state', async ({ page }) => {
  // Two open answers, served by the test, and reviews that confirm them.
  let items = [openAnswer(9001, 'Did weekly one-on-ones help Team C?'), openAnswer(9002, 'Is recognition working on Team F?')]
  await page.route('**/api/review', (route) => route.fulfill({ json: { items } }))
  await page.route('**/api/review/*', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').pop())
    items = items.filter((i) => i.id !== id)
    return route.fulfill({ json: { status: 'Confirmed' } })
  })
  await signIn(page, 'morgan')
  const queue = page.getByRole('tabpanel', { name: /^Answers to review/ })
  const answer = (question: string) => queue.getByRole('listitem').filter({ hasText: question })
  const confirm = async (question: string) => {
    await answer(question).getByRole('button', { name: 'Confirm', exact: true }).click()
    await answer(question).getByRole('button', { name: 'Confirm answer' }).click()
    await expect(answer(question)).toHaveCount(0)
  }
  await confirm('Did weekly one-on-ones help Team C?')
  await expect(answer('Is recognition working on Team F?').getByRole('button', { name: 'Confirm', exact: true })).toBeFocused()
  await confirm('Is recognition working on Team F?')
  await expect(queue.getByRole('button', { name: 'Check the risk register' })).toBeFocused()
})
