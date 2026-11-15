// "Other" entries (FR-01, R-15): categorizing asks for confirmation first, the row then stays with Undo, and Undo
// puts the entry back in the waiting list, with focus following each step. Each run undoes what it categorizes.
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures'

async function categorizeAndUndo(page: Page) {
  await signIn(page, 'jordan')
  await page.goto('/menu')
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Waiting to be categorized' }) })
  const row = card.getByRole('listitem').first()
  const name = (await row.getByRole('link').innerText()).trim()
  // The labels also name the team (the row's second line starts with it): one entry logged for several teams is listed once per team.
  const team = (await row.locator('p').nth(1).innerText()).split(' · ')[0].trim()
  const select = row.getByLabel(`Category for ${name}, ${team}`, { exact: true })
  const posts: { path: string; body: unknown }[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/categorize')) posts.push({ path: new URL(r.url()).pathname, body: r.postDataJSON() })
  })
  await select.selectOption('Coaching')
  await row.getByRole('button', { name: 'Categorize', exact: true }).click()
  // Nothing is saved until the category is confirmed.
  await expect(row.getByText('Categorize as Coaching?')).toBeVisible()
  await expect(row.getByRole('button', { name: 'Confirm category' })).toBeFocused()
  // The confirmation fits the screen: only the options table scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  await row.getByRole('button', { name: 'Cancel' }).click()
  await expect(select).toBeFocused()
  expect(posts).toEqual([])

  await row.getByRole('button', { name: 'Categorize', exact: true }).click()
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/categorize'))
  await row.getByRole('button', { name: 'Confirm category' }).click()
  const { changeId } = await (await saved).json()
  await expect(row.getByText('Categorized as')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: `${name} is now categorized as Coaching.` })).toBeVisible()
  const undo = row.getByRole('button', { name: `Undo the category for ${name}, ${team}`, exact: true })
  await expect(undo).toBeFocused()

  await undo.click()
  await expect(page.getByRole('status').filter({ hasText: `Undone: ${name} on ${team} is no longer categorized as Coaching.` })).toBeVisible()
  await expect(select).toHaveValue('')
  await expect(select).toBeFocused()
  // The category is saved over the one the row showed (none, while the entry waits), and Undo names the change it takes
  // back, so neither can act on a change made elsewhere (UX-11).
  expect(posts.map((p) => [p.path.split('/').pop(), p.body])).toEqual([
    ['categorize', { category: 'Coaching', from: null }],
    ['undo', { changeId }],
  ])
}

test('an HR business partner confirms a category for an "Other" entry, then undoes it', async ({ page }) => categorizeAndUndo(page))

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('an HR business partner confirms and undoes a category on a phone', async ({ page }) => categorizeAndUndo(page))
})

test('a category chosen in a stale tab is refused, and that tab then shows the entry as it is now (UX-11)', async ({ page }) => {
  await signIn(page, 'jordan')
  const stale = await page.context().newPage()
  await page.goto('/menu')
  await stale.goto('/menu')
  const card = (p: Page) => p.locator('section').filter({ has: p.getByRole('heading', { name: 'Waiting to be categorized' }) })
  const row = card(page).getByRole('listitem').first()
  const name = (await row.getByRole('link').innerText()).trim()
  const team = (await row.locator('p').nth(1).innerText()).split(' · ')[0].trim()
  const label = `Category for ${name}, ${team}`
  // This tab categorizes the entry, while the other, opened before, still shows it waiting.
  await row.getByLabel(label, { exact: true }).selectOption('Coaching')
  await row.getByRole('button', { name: 'Categorize', exact: true }).click()
  await row.getByRole('button', { name: 'Confirm category' }).click()
  await expect(row.getByText('Categorized as')).toBeVisible()
  const staleRow = card(stale)
    .getByRole('listitem')
    .filter({ has: stale.getByRole('link', { name, exact: true }) })
    .filter({ hasText: `${team} · ` })
  await staleRow.getByLabel(label, { exact: true }).selectOption('Recognition routine')
  await staleRow.getByRole('button', { name: 'Categorize', exact: true }).click()
  await staleRow.getByRole('button', { name: 'Confirm category' }).click()
  await expect(stale.getByRole('status').filter({ hasText: 'The category of this entry changed meanwhile.' })).toBeVisible()
  // The stale tab reloads its list: the entry is categorized, so it no longer waits there.
  await expect(card(stale).getByLabel(label, { exact: true })).toHaveCount(0)
  await stale.close()
  // This tab's Undo still takes back its own category.
  await row.getByRole('button', { name: `Undo the category for ${name}, ${team}`, exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: `Undone: ${name} on ${team} is no longer categorized as Coaching.` })).toBeVisible()
})

test('an option edit saved in a stale tab is refused, and that tab keeps what was typed and says why (B08)', async ({ page }) => {
  await signIn(page, 'jordan')
  const stale = await page.context().newPage()
  await page.goto('/menu')
  await stale.goto('/menu')
  // The other tab opens the editor first, while Coaching is as it was.
  await stale.getByRole('button', { name: 'Edit Coaching' }).click()
  const original = await stale.getByLabel('What the team does').inputValue()
  const row = (p: Page) => p.getByRole('row').filter({ has: p.getByText('Coaching', { exact: true }) })
  try {
    // This tab saves a change meanwhile.
    await page.getByRole('button', { name: 'Edit Coaching' }).click()
    await page.getByLabel('What the team does').fill(`${original} Saved in this tab.`)
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Coaching updated.' })).toBeVisible()
    // The stale tab's save is refused: its text stays in the editor, with the reason.
    await stale.getByLabel('What the team does').fill(`${original} Saved in the stale tab.`)
    await stale.getByRole('button', { name: 'Save changes' }).click()
    await expect(stale.getByRole('alert')).toHaveText('Coaching changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.')
    await expect(stale.getByLabel('What the team does')).toHaveValue(`${original} Saved in the stale tab.`)
    // Its list loads again, so Cancel shows Coaching as it is now: the change saved first stands.
    await stale.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(row(stale)).toContainText(`${original} Saved in this tab.`)
    await page.reload()
    await expect(row(page)).toContainText(`${original} Saved in this tab.`)
  } finally {
    await stale.close()
    // Coaching as it was, for the tests that follow.
    const { menu } = (await (await page.request.get('/api/menu')).json()) as { menu: { id: number; type: string }[] }
    const coaching = menu.find((m) => m.type === 'Coaching')!
    expect((await page.request.patch(`/api/menu/${coaching.id}`, { data: { description: original } })).status()).toBe(200)
  }
})

test('Add option shows one problem at a time, under its field, which takes focus and reads it (A11Y-07)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/menu')
  let posts = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/menu') posts++
  })
  await page.getByRole('button', { name: 'Add option' }).click()
  const name = page.getByLabel('Name', { exact: true })
  const does = page.getByLabel('What the team does')
  await expect(name).toBeFocused()
  // The form's own Add option, now the only one: an empty form's first problem is the name.
  await page.getByRole('button', { name: 'Add option' }).click()
  await expect(name).toBeFocused()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await expect(name).toHaveAccessibleDescription('Give the option a name of 3 to 60 characters.')
  // One message at a time: the other empty fields wait for the next save.
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(does).toHaveAttribute('aria-invalid', 'false')
  // The message goes as soon as its field is fixed, and Enter saves again: the next problem takes focus.
  await name.fill('Peer feedback circles')
  await expect(name).toHaveAttribute('aria-invalid', 'false')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await name.press('Enter')
  await expect(does).toBeFocused()
  await expect(does).toHaveAttribute('aria-invalid', 'true')
  await expect(does).toHaveAccessibleDescription('Describe what the team does in 5 to 300 characters.')
  await expect(page.getByRole('alert')).toHaveCount(1)
  expect(posts).toBe(0)
})

test('a Needs attention item opens Menu at its entry, marked, with focus on it', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/menu?entry=IL-1016')
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Waiting to be categorized' }) })
  const marked = card.locator('li[aria-current="true"]')
  await expect(marked).toHaveCount(1)
  await expect(marked.getByRole('link')).toHaveAttribute('href', '/interventions/IL-1016')
  await expect(marked.getByRole('link')).toBeFocused()
})
