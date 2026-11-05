// Keyboard focus after a page change and around the panels controls open (A11Y-01). A page change inside the app moves
// focus to the new page's title, which the browser title names (A11Y-02), Back does the same, and focus a page places
// itself (an entry it was opened at) or that the reader moved meanwhile stays where it is; a newly loaded page keeps the
// browser's own focus. A control that hides or disables itself hands focus to its panel's confirm button or first
// field, gets it back on Cancel, and after a success that removes it focus goes to the nearest control left, or to the
// heading or message that takes its place. Saves, requests and approvals here are answered by the test itself, so
// nothing reaches the database or the model.
import type { Page } from '@playwright/test'
import { allowed, BELL, expect, signIn, test } from './fixtures'
import { draftSummary, exampleSummary, serveDraftSummary, storeAnswer } from './helpers'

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
  await expect(page).toHaveURL(/\/app$/)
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
  const bell = page.getByRole('button', { name: BELL })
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

/** As over a network: a busy button stays disabled for a moment, and focus falls to the page meanwhile. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 300))

test('Correct and Stop intervention get focus back when their panels close, and a stop hands it to the result (E2E-05)', async ({ page }) => {
  // The correction and the stop are answered here; once stopped, the intervention reloads as the server would send it.
  let stopped = false
  await page.route('**/api/interventions/IL-1042', async (route) => {
    if (route.request().method() === 'PATCH') {
      await pause()
      return route.fulfill({ json: { changed: 1 } })
    }
    const response = await route.fetch()
    const data = await response.json()
    if (stopped) {
      data.intervention.status = 'Stopped'
      data.intervention.assessment = { ...data.intervention.assessment, state: 'stopped', stateLabel: 'Stopped' }
    }
    return route.fulfill({ response, json: data })
  })
  await page.route('**/api/interventions/IL-1042/stop', async (route) => {
    await pause()
    stopped = true
    return route.fulfill({ json: { stoppedDate: '2026-10-26', message: 'IL-1042 stopped as of October 26, 2026.' } })
  })
  await signIn(page, 'jordan')
  await page.goto('/interventions/IL-1042')
  const correct = page.getByRole('button', { name: 'Correct', exact: true })
  const stop = page.getByRole('button', { name: 'Stop intervention', exact: true })
  const press = async (name: string) => {
    await page.getByRole('button', { name, exact: true }).focus()
    await page.keyboard.press('Enter')
  }

  // With the keyboard, as the reader would: each panel's way out hands focus back to the button that opened it.
  await press('Correct')
  await press('Cancel')
  await expect(correct).toBeFocused()
  await press('Stop intervention')
  await press('Keep it running')
  await expect(stop).toBeFocused()
  await press('Correct')
  await page.getByLabel('Owner').selectOption('Team member')
  await press('Save correction')
  await expect(page.getByRole('status').filter({ hasText: 'Correction saved.' })).toBeVisible()
  await expect(correct).toBeFocused()

  // A stop takes both buttons away: the result's title, which now reads Stopped, takes focus, and Tab moves on from it.
  await press('Stop intervention')
  await press('Confirm stop')
  const result = page.getByRole('heading', { level: 2, name: 'Stopped', exact: true })
  await expect(result).toBeFocused()
  await expect(stop).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(result).not.toBeFocused()
  await expect(result).not.toHaveAttribute('tabindex')
})

test('a saved log hands focus to what was logged, and Log another intervention to the form (E2E-06, B15)', async ({ page }) => {
  await signIn(page, 'jordan')
  // The save is answered here, so nothing is logged.
  await page.route('**/api/interventions', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await pause()
    return route.fulfill({ status: 201, json: { created: [{ id: 'IL-9001', teamId: 'G', earliestVerdictDate: '2027-07-01' }], reason: null } })
  })
  await page.goto('/log')
  await page.getByRole('radio', { name: /^Recognition routine/ }).focus()
  await page.keyboard.press('Space')
  await page.getByRole('searchbox', { name: 'Find a team' }).fill('Team G')
  await page.getByRole('group', { name: /^Teams/ }).getByRole('button', { name: 'Team G', exact: true }).focus()
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Save intervention' }).focus()
  await page.keyboard.press('Enter')
  const logged = page.getByRole('heading', { level: 2, name: 'Intervention logged' })
  await expect(logged).toBeFocused()
  // The title holds focus only while it has it: Tab moves on to the entry, and the title leaves the Tab order.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: /^Team G · Recognition routine/ })).toBeFocused()
  await expect(logged).not.toHaveAttribute('tabindex')
  await page.getByRole('button', { name: 'Log another intervention' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('main form summary').filter({ hasText: 'Prefer to describe it?' })).toBeFocused()
})

test('Fill the form hands focus to what it filled, to why the AI fill is paused, or back to itself after an error (E2E-06)', async ({ page }) => {
  allowed.statuses.add('503 /api/interventions/parse')
  allowed.statuses.add('500 /api/interventions/parse')
  // Each fill is answered here, so no description reaches the model.
  const answers = [
    { json: { fields: { type: 'Recognition routine', other_name: null, team_ids: ['G'], start_date: null, focus_item: null, intended_outcome: null, owner: null, check_in_weeks: null }, note: 'Check each field before saving.' } },
    { status: 503, json: { error: 'The AI fill is unavailable right now; fill in the form instead.', code: 'AI_UNAVAILABLE' } },
    { status: 500, json: { error: 'The form could not be filled. Fill it in below instead.' } },
  ]
  await page.route('**/api/interventions/parse', async (route) => {
    await pause()
    return route.fulfill(answers.shift()!)
  })
  await signIn(page, 'jordan')
  await page.goto('/log')
  await page.getByText('Prefer to describe it?').click()
  const fill = page.getByRole('button', { name: 'Fill the form' })
  const describe = async () => {
    await page.getByLabel('Describe it in a sentence').fill('Starting a recognition routine on Team G next week')
    await fill.focus()
    await page.keyboard.press('Enter')
  }
  // A fill empties the description, so Fill the form stays disabled: what it filled takes focus.
  await describe()
  const filled = page.getByRole('status').filter({ hasText: /^Filled the intervention and team\./ })
  await expect(filled).toBeFocused()
  await expect(fill).toBeDisabled()
  // Tab goes on from it to the fields it filled, never back up to the description: the note is the last thing in the open
  // "Prefer to describe it?" section, where Chromium sent Tab from an element outside the Tab order back to the section's
  // first control (D125).
  const chosen = page.getByRole('radio', { name: /^Recognition routine/ })
  await page.keyboard.press('Tab')
  await expect(chosen).toBeFocused()
  await expect(filled).not.toHaveAttribute('tabindex')
  // A paused AI fill says why, beside the description, and that takes focus; Tab goes on to the form from it too.
  await describe()
  const paused = page.getByRole('status').filter({ hasText: 'The AI fill is unavailable right now; fill in the form instead.' })
  await expect(paused).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(chosen).toBeFocused()
  await expect(paused).not.toHaveAttribute('tabindex')
  // Any other failure keeps the description, and Fill the form has focus again.
  await describe()
  await expect(page.getByRole('status').filter({ hasText: 'The form could not be filled.' })).toBeVisible()
  await expect(fill).toBeFocused()
})

test('Retire and Restore keep focus on the option’s button, which then offers the other change (B15)', async ({ page }) => {
  // Each change is answered here, and the menu reloads with it, so no option is retired.
  const changed = new Map<number, string>()
  await page.route(/\/api\/menu\/\d+$/, async (route) => {
    await pause()
    changed.set(Number(new URL(route.request().url()).pathname.split('/').pop()), (route.request().postDataJSON() as { status: string }).status)
    return route.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/menu', async (route) => {
    const response = await route.fetch()
    const data = (await response.json()) as { menu: { id: number; status: string }[] }
    for (const m of data.menu) m.status = changed.get(m.id) ?? m.status
    return route.fulfill({ response, json: data })
  })
  await signIn(page, 'jordan')
  await page.goto('/menu')
  const first = (await page.locator('main table').getByRole('button', { name: /^(Retire|Restore) / }).first().getAttribute('aria-label'))!
  const option = first.replace(/^(Retire|Restore) /, '')
  const [now, then] = first.startsWith('Retire') ? ['Retire', 'Restore'] : ['Restore', 'Retire']
  await page.getByRole('button', { name: `${now} ${option}`, exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: `${then} ${option}`, exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: `${now} ${option}`, exact: true })).toBeFocused()
})

test('a category refused as changed meanwhile hands focus to the entry now in its place (B15)', async ({ page }) => {
  // Another tab has categorized the first entry: the refusal is answered here, and the list reloads without the entry.
  let gone: string | null = null
  await page.route('**/api/menu', async (route) => {
    const response = await route.fetch()
    const data = (await response.json()) as { uncategorized: { id: string }[] }
    return route.fulfill({ response, json: { ...data, uncategorized: data.uncategorized.filter((e) => e.id !== gone) } })
  })
  await page.route('**/api/interventions/*/categorize', async (route) => {
    await pause()
    gone = new URL(route.request().url()).pathname.split('/')[3]
    return route.fulfill({ status: 409, json: { error: 'The category of this entry changed meanwhile. Reload the page to see it as it is now.' } })
  })
  await signIn(page, 'jordan')
  await page.goto('/menu')
  const entries = page.locator('main li').filter({ has: page.getByRole('combobox', { name: /^Category for / }) })
  await expect(entries.nth(1)).toBeVisible()
  const id = (await entries.first().getByRole('link').getAttribute('href'))!.split('/').pop()!
  allowed.statuses.add(`409 /api/interventions/${id}/categorize`)
  const next = (await entries.nth(1).getByRole('combobox').getAttribute('aria-label'))!
  await entries.first().getByRole('combobox').selectOption({ index: 1 })
  await entries.first().getByRole('button', { name: 'Categorize' }).click()
  await expect(page.getByRole('button', { name: 'Confirm category' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'changed meanwhile' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: next, exact: true })).toBeFocused()
})

test('Show all interventions, Show all teams and Show all intended outcomes hand focus to what they bring back (K2, B15)', async ({ page }) => {
  await signIn(page, 'jordan')
  const showAll = async (name: string) => {
    await page.getByRole('button', { name }).focus()
    await page.keyboard.press('Enter')
  }
  await page.goto('/interventions')
  await page.getByLabel('Team', { exact: true }).fill('Team XYZ')
  await showAll('Show all interventions')
  await expect(page.locator('main tbody a').first()).toBeFocused()

  await page.goto('/teams')
  await page.getByLabel('Team', { exact: true }).fill('Team XYZ')
  await showAll('Show all teams')
  await expect(page.locator('main a[href^="/teams/"]').first()).toBeFocused()

  // No type aimed at customer satisfaction has verdicts from 4 customer service teams; across every outcome, some do.
  await page.goto('/playbook?outcome=csat')
  await showAll('Show all intended outcomes')
  await expect(page).toHaveURL(/\/playbook$/)
  await expect(page.getByRole('tabpanel').getByRole('heading', { level: 3 }).first()).toBeFocused()
})

test('choosing another summary keeps focus on the Summary select, also while the request form is open (K2, D131)', async ({ page }) => {
  const summaries = [await draftSummary(), await exampleSummary()]
  await page.route('**/api/summaries', async (route) => {
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...(await response.json()), summaries } })
  })
  await signIn(page, 'jordan')
  await page.goto('/summary')
  const select = page.getByRole('combobox', { name: /^Summary/ })
  await select.focus()
  // Each summary draws its own page, the select with it.
  await select.selectOption(String(summaries[1].id))
  await expect(select).toHaveValue(String(summaries[1].id))
  await expect(select).toBeFocused()
  await select.selectOption(String(summaries[0].id))
  await expect(select).toHaveValue(String(summaries[0].id))
  await expect(select).toBeFocused()

  // With the request form open, the form is drawn afresh with the chosen summary but keeps its Quarter from taking focus
  // back (D131); Cancel still hands focus to New summary.
  const newSummary = page.getByRole('button', { name: 'New summary' })
  await newSummary.click()
  const quarter = page.getByRole('combobox', { name: 'Quarter' })
  await expect(quarter).toBeFocused()
  await select.focus()
  await select.selectOption(String(summaries[1].id))
  await expect(select).toHaveValue(String(summaries[1].id))
  await expect(quarter).toBeVisible()
  await expect(select).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(newSummary).toBeFocused()
})

test('Cancel in a review form hands focus back to the action that opened it (K2)', async ({ page }) => {
  await page.route('**/api/review', (route) => route.fulfill({ json: { items: [openAnswer(9003, 'Did weekly one-on-ones help Team C?')] } }))
  await signIn(page, 'morgan')
  const answer = page.getByRole('tabpanel', { name: /^Answers to review/ }).getByRole('listitem').filter({ hasText: 'Did weekly one-on-ones help Team C?' })
  for (const action of ['Confirm', 'Correct', 'Retract']) {
    const button = answer.getByRole('button', { name: action, exact: true })
    await button.focus()
    await page.keyboard.press('Enter')
    await answer.getByRole('button', { name: 'Cancel', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(button, action).toBeFocused()
  }
})

test('a sent flag hands focus to “Flagged for review”, which replaces the flag’s button and form (E2E-07)', async ({ page }) => {
  const question = 'Did adding weekly one-on-ones reduce turnover on Team C?'
  const conversationId = await storeAnswer('jordan', question)
  await page.route('**/api/answers/*/flag', async (route) => {
    await pause()
    return route.fulfill({ json: { flagged: true, message: 'Thanks. A reviewer will look at this answer within three working days, and you will see the outcome in your notices.' } })
  })
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${conversationId}`)
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(question, { exact: true })).toBeVisible()
  await answer.getByRole('button', { name: 'Flag with a reason' }).focus()
  await page.keyboard.press('Enter')
  await answer.getByLabel('Reason for the flag').fill('The turnover direction reads wrong.')
  await page.keyboard.press('Enter')
  await expect(answer.getByText('Flagged for review')).toBeFocused()
  await expect(answer.getByRole('button', { name: 'Flag with a reason' })).toHaveCount(0)
})
