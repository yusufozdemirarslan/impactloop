// Logging a new decision (FR-02): it saves with its earliest verdict date, appears on the team's
// timeline, and stays "too early to tell" (Below the evidence minimum) until after quarters arrive.
import { expect, signIn, test } from './fixtures'

test('a manager logs coaching for Deposit Account Services; it appears on the timeline as too early to tell', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/log')
  // On its own page the header shortcut is the current page, and keeps its solid teal as on every screen (D166).
  const shortcut = page.getByRole('link', { name: 'Log intervention', exact: true })
  await expect(shortcut).toHaveAttribute('aria-current', 'page')
  await expect(shortcut).toHaveCSS('background-color', 'rgb(0, 127, 115)')
  await page.getByRole('radio', { name: /^Coaching/ }).check()
  await page.getByRole('group', { name: 'Team' }).getByRole('button', { name: 'Deposit Account Services' }).click()
  await page.getByLabel('Focus item').selectOption('Q06')
  await page.getByLabel('Intended outcome').selectOption('csat')
  // Each browser project logs its own entry: an identical second entry is refused (one per team, type and start).
  if (test.info().project.name !== 'chromium') await page.getByLabel('Start date').fill('2026-10-23')
  // The live preview promises a date before saving: Q06 needs two after quarters (Q4 2026 opens too soon).
  await expect(page.getByText('July 1, 2027').filter({ visible: true }).first()).toBeVisible()

  const saved = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Save intervention' }).click()
  const res = await saved
  expect(res.status()).toBe(201)
  const { created } = await res.json()
  expect(created).toEqual([expect.objectContaining({ teamId: 'G', earliestVerdictDate: '2027-07-01' })])
  await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Log another intervention', exact: true })).toBeVisible()
  await expect(page.getByText('July 1, 2027').filter({ visible: true }).first()).toBeVisible()

  // The team's timeline lists the new entry first, too early to tell.
  await page.goto('/teams/G')
  await expect(page.getByRole('heading', { name: 'Interventions on this team' })).toBeVisible()
  // The entry this test logged (each browser project logs its own, so pick it by id), in the team's list:
  // the items table's current focus item links to the newest active intervention too.
  const list = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Interventions on this team' }) })
  const logged = list.locator(`a[href="/interventions/${created[0].id}"]`)
  await expect(logged).toContainText('Coaching')
  await expect(logged).toContainText('Below the evidence minimum')
  await logged.click()
  await expect(page).toHaveURL(new RegExp(`/interventions/${created[0].id}$`))
  await expect(page.getByRole('heading', { level: 2, name: 'Below the evidence minimum' })).toBeVisible()
  await expect(page.getByText('Earliest verdict date', { exact: false }).first()).toBeVisible()
})

// Problems show at their own fields (R-05): Save moves focus to the first one, each message sits under its
// field, and a message clears as soon as its field is fixed. Nothing is saved while a problem remains.
test.describe('problems show at their fields', () => {
  test.use({ reducedMotion: 'reduce' })

  test('Save takes the manager to each problem, and each message clears once its field is fixed', async ({ page }) => {
    let posts = 0
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/interventions') posts++
    })
    await signIn(page, 'sam')
    await page.goto('/log')
    await page.getByRole('button', { name: 'Save intervention' }).click()
    // The focused option reads the problem too, not only its group.
    await expect(page.getByRole('radio', { name: /^Weekly one-on-ones/ })).toBeFocused()
    await expect(page.getByRole('radio', { name: /^Weekly one-on-ones/ })).toHaveAccessibleDescription('Choose an intervention.')
    // Exact names: the "2. Team and timing" fieldset also contains "Team".
    const types = page.getByRole('group', { name: '1. Intervention', exact: true })
    const teams = page.getByRole('group', { name: 'Team', exact: true })
    await expect(types).toHaveAttribute('aria-invalid', 'true')
    await expect(types).toHaveAccessibleDescription('Choose an intervention.')
    await expect(teams).toHaveAttribute('aria-invalid', 'true')
    await expect(teams).toHaveAccessibleDescription('Choose a team.')
    await expect(teams.getByRole('button', { name: 'Deposit Account Services' })).toHaveAccessibleDescription('Choose a team.')
    // Until an intervention is chosen, its problem stands for the focus item's and the outcome's (D193).
    await expect(page.getByLabel('Focus item')).toHaveAttribute('aria-invalid', 'false')
    await expect(page.getByRole('alert')).toHaveText('Check the form: Choose an intervention. Choose a team.')

    // "Other" fills neither, so once it is chosen each reads its own problem.
    await page.getByRole('radio', { name: /^Other/ }).check()
    await expect(page.getByLabel('Focus item')).toHaveAccessibleDescription('Choose a focus item.')
    await expect(page.getByLabel('Intended outcome')).toHaveAccessibleDescription('Choose an intended outcome.')

    // Coaching fills the focus item and outcome, so only the team is left.
    await page.getByRole('radio', { name: /^Coaching/ }).check()
    await expect(types).toHaveAttribute('aria-invalid', 'false')
    await expect(page.getByLabel('Focus item')).toHaveAttribute('aria-invalid', 'false')
    await expect(page.getByRole('alert')).toHaveText('Choose a team.')
    await teams.getByRole('button', { name: 'Deposit Account Services' }).click()
    await expect(teams).toHaveAttribute('aria-invalid', 'false')
    await expect(page.getByRole('alert')).toHaveCount(0)

    const start = page.getByLabel('Start date')
    await start.fill('2027-06-01')
    await page.getByRole('button', { name: 'Save intervention' }).click()
    await expect(start).toBeFocused()
    await expect(start).toHaveAccessibleDescription('The start date can be at most 90 days ahead.')
    await start.fill('2026-11-02')
    await expect(start).toHaveAttribute('aria-invalid', 'false')
    expect(posts).toBe(0)
  })

  test('with more than eight teams, Save goes to the team search, which reads the problem', async ({ page }) => {
    await signIn(page, 'jordan')
    await page.goto('/log')
    // Coaching fills the focus item and outcome, so the teams are the first problem.
    await page.getByRole('radio', { name: /^Coaching/ }).check()
    await page.getByRole('button', { name: 'Save intervention' }).click()
    const search = page.getByRole('searchbox', { name: 'Find a team' })
    await expect(search).toBeFocused()
    await expect(search).toHaveAccessibleDescription('Choose at least one team.')
  })

  test('the "Other" name is checked at its field with the server’s own rule', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/log')
    await page.getByRole('radio', { name: /^Other/ }).check()
    const name = page.getByRole('textbox', { name: /^Short name/ })
    await name.fill('Huddle!')
    await page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Deposit Account Services' }).click()
    await page.getByLabel('Focus item').selectOption('Q10')
    await page.getByLabel('Intended outcome').selectOption('turnover')
    await page.getByRole('button', { name: 'Save intervention' }).click()
    await expect(name).toBeFocused()
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toHaveAccessibleDescription('Use letters, numbers and simple punctuation only.')
    await name.fill('Huddle')
    await expect(name).toHaveAttribute('aria-invalid', 'false')
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})

// Links into Log carry their context (R-12): Team results opens it with that team chosen, a verdict whose next step is
// "Expand to similar teams, or continue" with the same intervention and no team, and a playbook type with that type.
// Values the user could not log are dropped without a message. Nothing presses Save, so no intervention is added.
test.describe('links into Log carry their context', () => {
  test('Team results opens Log with the team chosen, and linked values the user cannot log are ignored', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/teams/C')
    // By address: the header's "Log intervention" shortcut opens the blank form.
    await page.locator('a[href="/log?team=C"]').first().click()
    await expect(page).toHaveURL(/\/log\?team=C$/)
    const teams = page.getByRole('group', { name: 'Team', exact: true })
    await expect(teams.getByRole('button', { name: 'Mortgage Servicing' })).toHaveAttribute('aria-pressed', 'true')
    await expect(teams.getByRole('button', { name: 'Deposit Account Services' })).toHaveAttribute('aria-pressed', 'false')

    // Card Fraud Detection is outside Sam's scope, "Nope" is not on the menu, Q00 and engagement cannot be logged, and a name needs "Other".
    await page.goto('/log?team=D&type=Nope&focus=Q00&outcome=engagement&name=Huddle')
    await expect(teams.getByRole('button', { name: 'Mortgage Servicing' })).toHaveAttribute('aria-pressed', 'false')
    await expect(teams.locator('button[aria-pressed="true"]')).toHaveCount(0)
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
    await expect(page.getByLabel('Focus item')).toHaveValue('')
    await expect(page.getByLabel('Intended outcome')).toHaveValue('')
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('a verdict that qualifies for expansion offers to log the same intervention, with no team chosen', async ({ page }) => {
    await signIn(page, 'jordan')
    const offer = page.getByRole('link', { name: 'Log the same intervention for more teams', exact: true })
    // No meaningful change: nothing to expand.
    await page.goto('/interventions/IL-1043')
    await expect(page.getByText('Recommended next step', { exact: true })).toBeVisible()
    await expect(offer).toHaveCount(0)

    await page.goto('/interventions/IL-1042')
    await expect(page.getByText('Expand to similar teams, or continue', { exact: true })).toBeVisible()
    await offer.click()
    await expect(page).toHaveURL(/\/log\?type=Weekly\+one-on-ones&focus=Q05&outcome=turnover$/)
    await expect(page.getByRole('radio', { name: /^Weekly one-on-ones/ })).toBeChecked()
    await expect(page.getByLabel('Focus item')).toHaveValue('Q05')
    await expect(page.getByLabel('Intended outcome')).toHaveValue('turnover')
    // Similar teams stay unnamed (FR-06), so the HR business partner chooses the teams, listed behind Show all (D193).
    const teams = page.getByRole('group', { name: 'Teams', exact: true })
    await teams.getByRole('button', { name: /^Show all \d+ teams$/ }).click()
    await expect(teams.getByRole('button', { name: 'Mortgage Servicing', exact: true })).toBeVisible()
    await expect(teams.locator('button[aria-pressed="true"]')).toHaveCount(0)
  })

  test('an "Other" entry’s short name travels to Log in router state, never in the address', async ({ page }) => {
    await signIn(page, 'jordan')
    // No "Other" entry in the seeded data qualifies for expansion, so IL-1042 is shown as one.
    await page.route('**/api/interventions/IL-1042', async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      json.intervention = { ...json.intervention, type: 'Other', otherName: 'Peer buddy program', typeLabel: 'Other: Peer buddy program' }
      await route.fulfill({ response, json })
    })
    await page.goto('/interventions/IL-1042')
    await page.getByRole('link', { name: 'Log the same intervention for more teams', exact: true }).click()
    await expect(page).toHaveURL(/\/log\?type=Other&focus=Q05&outcome=turnover$/)
    await expect(page.getByRole('radio', { name: /^Other/ })).toBeChecked()
    await expect(page.getByRole('textbox', { name: /^Short name/ })).toHaveValue('Peer buddy program')
  })

  test('a manager with two teams is offered the same intervention for the other team', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/interventions/IL-1042')
    await expect(page.getByText('Expand to similar teams, or continue', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Log the same intervention for more teams', exact: true })).toHaveCount(0)
    await page.getByRole('link', { name: 'Log the same intervention for another team', exact: true }).click()
    await expect(page).toHaveURL(/\/log\?type=Weekly\+one-on-ones&focus=Q05&outcome=turnover$/)
    await expect(page.getByRole('radio', { name: /^Weekly one-on-ones/ })).toBeChecked()
    await expect(page.getByRole('group', { name: 'Team', exact: true }).locator('button[aria-pressed="true"]')).toHaveCount(0)
  })

  test('a playbook type opens Log with that type and its menu focus item and outcome', async ({ page }) => {
    await signIn(page, 'jordan')
    await page.goto('/playbook')
    await page.getByRole('link', { name: 'Log this intervention: Coaching', exact: true }).click()
    await expect(page).toHaveURL(/\/log\?type=Coaching$/)
    await expect(page.getByRole('radio', { name: /^Coaching/ })).toBeChecked()
    await expect(page.getByLabel('Focus item')).toHaveValue('Q06')
    await expect(page.getByLabel('Intended outcome')).toHaveValue('csat')
  })

  test('a playbook type opens Interventions filtered to that type', async ({ page }) => {
    await signIn(page, 'jordan')
    await page.goto('/playbook')
    await page.getByRole('link', { name: 'View interventions: Coaching', exact: true }).click()
    await expect(page).toHaveURL(/\/interventions\?type=Coaching$/)
    await expect(page.getByLabel('Intervention type')).toHaveValue('Coaching')
    // "Other" entries categorized as Coaching are listed too, as the playbook counts them.
    for (const cell of await page.locator('main tbody tr td:nth-child(2)').allInnerTexts()) expect(cell).toContain('Coaching')
    await expect(page.getByText('In the playbook as Coaching').first()).toBeVisible()
  })

  test('reviewers, who cannot log or open interventions, get no Log or list links on the playbook', async ({ page }) => {
    await signIn(page, 'morgan')
    await page.goto('/playbook')
    await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /^Log this intervention/ })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /^View interventions/ })).toHaveCount(0)
  })
})

// A link that chose a type opens Log with that option in view (UX-23): on a phone the options stack, so a later one
// starts below the fold; where it is already in view, the page stays at its top.
test.describe('a linked type is in view', () => {
  test.use({ reducedMotion: 'reduce' })

  test('on a phone, an option below the fold is brought into view', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signIn(page, 'sam')
    await page.goto('/log?type=Other')
    const other = page.getByRole('radio', { name: /^Other/ })
    await expect(other).toBeChecked()
    await expect(other).toBeInViewport()
  })

  test('on a computer, an option already in view leaves the page at its top', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, 'sam')
    await page.goto('/log?type=Weekly+one-on-ones')
    await expect(page.getByRole('radio', { name: /^Weekly one-on-ones/ })).toBeChecked()
    // The check runs a frame after the form opens; wait two.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  })
})

test.describe('problems at phone width', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

  test('a missing team is shown at the team picker, clear of the sticky header', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/log')
    await page.getByRole('radio', { name: /^Coaching/ }).check()
    await page.getByRole('button', { name: 'Save intervention' }).click()
    await expect(page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Deposit Account Services' })).toBeFocused()
    await expect(page.locator('#log-error-teams')).toBeInViewport()
    const label = (await page.locator('#log-teams').boundingBox())!
    const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!
    expect(label.y, 'the team label sits under the sticky header').toBeGreaterThanOrEqual(nav.y + nav.height)
  })
})
