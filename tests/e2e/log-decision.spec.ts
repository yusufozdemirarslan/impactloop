// Logging a new decision (FR-02): it saves with its earliest verdict date, appears on the team's
// timeline, and stays "too early to tell" (Below the evidence minimum) until after quarters arrive.
import { expect, signIn, test } from './fixtures'

test('a manager logs coaching for Team G; it appears on the timeline as too early to tell', async ({ page }) => {
  await signIn(page, 'sam')
  await page.goto('/log')
  // On its own page the header shortcut is secondary, so "Save intervention" is the one primary action.
  const shortcut = page.getByRole('link', { name: 'Log intervention', exact: true })
  await expect(shortcut).toHaveAttribute('aria-current', 'page')
  await expect(shortcut).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.getByRole('radio', { name: /^Coaching/ }).check()
  await page.getByRole('group', { name: 'Team' }).getByRole('button', { name: 'Team G' }).click()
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
    await expect(page.getByRole('radio', { name: /^Weekly one-on-ones/ })).toBeFocused()
    // Exact names: the "2. Team and timing" fieldset also contains "Team".
    const types = page.getByRole('group', { name: '1. Intervention', exact: true })
    const teams = page.getByRole('group', { name: 'Team', exact: true })
    await expect(types).toHaveAttribute('aria-invalid', 'true')
    await expect(types).toHaveAccessibleDescription('Choose an intervention.')
    await expect(teams).toHaveAttribute('aria-invalid', 'true')
    await expect(teams).toHaveAccessibleDescription('Choose a team.')
    await expect(page.getByLabel('Focus item')).toHaveAccessibleDescription('Choose a focus item.')
    await expect(page.getByRole('alert')).toHaveText('Check the form: Choose an intervention. Choose a team. Choose a focus item. Choose an intended outcome.')

    // Coaching fills the focus item and outcome, so only the team is left.
    await page.getByRole('radio', { name: /^Coaching/ }).check()
    await expect(types).not.toHaveAttribute('aria-invalid')
    await expect(page.getByLabel('Focus item')).not.toHaveAttribute('aria-invalid')
    await expect(page.getByRole('alert')).toHaveText('Choose a team.')
    await teams.getByRole('button', { name: 'Team G' }).click()
    await expect(teams).not.toHaveAttribute('aria-invalid')
    await expect(page.getByRole('alert')).toHaveCount(0)

    const start = page.getByLabel('Start date')
    await start.fill('2027-06-01')
    await page.getByRole('button', { name: 'Save intervention' }).click()
    await expect(start).toBeFocused()
    await expect(start).toHaveAccessibleDescription('The start date can be at most 90 days ahead.')
    await start.fill('2026-11-02')
    await expect(start).not.toHaveAttribute('aria-invalid')
    expect(posts).toBe(0)
  })

  test('the "Other" name is checked at its field with the server’s own rule', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/log')
    await page.getByRole('radio', { name: /^Other/ }).check()
    const name = page.getByRole('textbox', { name: /^Short name/ })
    await name.fill('Huddle!')
    await page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Team G' }).click()
    await page.getByLabel('Focus item').selectOption('Q10')
    await page.getByLabel('Intended outcome').selectOption('turnover')
    await page.getByRole('button', { name: 'Save intervention' }).click()
    await expect(name).toBeFocused()
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toHaveAccessibleDescription('Use letters, numbers and simple punctuation only.')
    await name.fill('Huddle')
    await expect(name).not.toHaveAttribute('aria-invalid')
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})

test.describe('problems at phone width', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

  test('a missing team is shown at the team picker, clear of the sticky header', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/log')
    await page.getByRole('radio', { name: /^Coaching/ }).check()
    await page.getByRole('button', { name: 'Save intervention' }).click()
    await expect(page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Team C' })).toBeFocused()
    await expect(page.locator('#log-error-teams')).toBeInViewport()
    const label = (await page.locator('#log-teams').boundingBox())!
    const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!
    expect(label.y, 'the team label sits under the sticky header').toBeGreaterThanOrEqual(nav.y + nav.height)
  })
})
