// Slice S9 in the browser, with no live model: one save for several teams listed together on Interventions as one
// rollout, each entry still its own, with no figure or button for the save (G6); and a waiting "Other" entry made a menu
// option from Loopy's categorize block, on Menu's own Add an option, filled by code with what the entry says, written and
// saved by the person, with no notice to anyone (G7). Every new state passes axe over the whole page at a computer's and
// a phone's width. Each test puts back what it logged or added.
import { createHash, randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { MenuDto, MetaDto, PendingActionDto } from '../../shared/api'
import { addDays, formatShortDate } from '../../shared/dates'
import { rolloutLink } from '../../shared/links'
import { E2E_DATABASE_URL } from '../../scripts/test-databases'
import { ACCOUNT, expect, signIn, signOut, test } from './fixtures'
import { askQuestion } from './helpers'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const CATEGORIZE_STARTER = 'Categorize the waiting “Other” entries'
const COPIED = 'The name, focus item and intended outcome are copied from the “Other” entry. Write what the team does and the definition of done. Once added, every team’s Log form offers it, and its name can never change.'
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true })
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })

async function openLoopy(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await expect(widget(page)).toBeVisible()
}

/** axe over the whole page, nothing left out, at both widths; Loopy's window is opened again where a width change closed it. */
async function axeBoth(page: Page, where: string, loopy = false) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const size of SIZES) {
    await page.setViewportSize(size)
    if (loopy) await openLoopy(page)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const found = (await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations
    expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `${where} at ${size.width} px`).toEqual([])
  }
  await page.setViewportSize(SIZES[0])
}

/** Requests that would reach the model. */
function countModelCalls(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && (path === '/api/ask' || path === '/api/interventions/parse')) sent.push(path)
  })
  return sent
}

/** The end-to-end database's services, to put back what a test added. */
async function withServices<T>(fn: (s: import('../../server/services').Services) => Promise<T>) {
  const { createDb } = await import('../../server/db')
  const { Services } = await import('../../server/services')
  const { config } = await import('../../server/env')
  const { unavailableLlm } = await import('../helpers/fake-llm')
  const db = createDb(E2E_DATABASE_URL)
  try {
    return await fn(new Services(db, config(), unavailableLlm()))
  } finally {
    await db.$disconnect()
  }
}

/** Router state as a link leaves it in the browser's history, read by the page as it loads again. */
async function reloadWithState(page: Page, state: unknown) {
  await page.evaluate((usr) => window.history.replaceState({ usr, key: 'g7test', idx: window.history.state?.idx ?? 0 }, ''), state)
  await page.reload()
}

test.describe('G6: one save for several teams, listed together', () => {
  test('a save’s entries link to each other, the rollout lists exactly them behind a control that removes it, and a one-team save has none', async ({ page, browser, baseURL }) => {
    await signIn(page, 'jordan')
    const model = countModelCalls(page)
    const meta = await get<MetaDto>(page, '/api/meta')
    // Team C with two teams Sam does not manage (Sam manages C and G), and one more team saved on its own.
    const [a, b, d] = meta.teams.filter((t) => t.id !== 'C' && t.id !== 'G').sort(byName)
    const c = meta.teams.find((t) => t.id === 'C')!
    const option = meta.menu.find((m) => m.status === 'Active')!
    const plan = { type: option.type, focusItem: option.focusItem, outcome: option.outcome, startDate: addDays(meta.currentDate, 23), owner: 'Manager', checkInWeeks: 4 }
    const save = await page.request.post('/api/interventions', { data: { ...plan, teamIds: [c.id, a.id, b.id] } })
    expect(save.status(), await save.text()).toBe(201)
    const ids = ((await save.json()).created as { id: string }[]).map((x) => x.id)
    const single = await page.request.post('/api/interventions', { data: { ...plan, teamIds: [d.id] } })
    expect(single.status(), await single.text()).toBe(201)
    const lone = (await single.json()).created[0].id as string
    try {
      await page.goto('/interventions')
      const row = (id: string) => page.locator('main tbody tr').filter({ has: page.getByText(id, { exact: true }) })
      const together = 'Logged together with 2 other teams'
      for (const id of ids) await expect(row(id).getByRole('link', { name: together, exact: true })).toBeVisible()
      await expect(row(lone)).toHaveCount(1)
      await expect(row(lone).getByRole('link', { name: /^Logged together/ })).toHaveCount(0)
      await axeBoth(page, 'Interventions with a rollout')

      // The link lists that save's entries and nothing else, by team name; its control takes focus and names the save.
      await row(ids[1]).getByRole('link', { name: together, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`/interventions\\?batch=${ids[0]}$`))
      const toggle = page.getByRole('button', { name: `${option.type}, logged together ${formatShortDate(meta.currentDate)}`, exact: true })
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await expect(toggle).toBeFocused()
      const teams = page.locator('main tbody th span.font-semibold')
      await expect(teams).toHaveText([a, b, c].sort(byName).map((t) => t.name))
      // Each row keeps only its own controls: no link to the save it is in, and no button for the whole save.
      await expect(page.locator('main tbody').getByRole('link', { name: /^Logged together/ })).toHaveCount(0)
      await expect(page.locator('main tbody').getByRole('button')).toHaveCount(0)
      await axeBoth(page, 'Interventions filtered to one rollout')

      // Pressing it lists every entry again.
      await toggle.click()
      await expect(page).toHaveURL(/\/interventions$/)
      await expect(row(lone)).toHaveCount(1)

      // A save the list does not hold, and a one-team save's own id, read as all and leave the address.
      for (const unknown of ['IL-0001', lone]) {
        await page.goto(`/interventions?batch=${unknown}`)
        await expect(page).toHaveURL(/\/interventions$/)
        await expect(row(lone)).toHaveCount(1)
        await expect(page.getByRole('button', { name: /logged together/ })).toHaveCount(0)
      }
      expect(model).toEqual([])

      // Counts cover only the reader's scope: Sam sees Team C's entry alone, so it links to no other entry.
      const other = await browser.newContext({ baseURL })
      try {
        const sam = await other.newPage()
        await signIn(sam, 'sam')
        await sam.goto('/interventions')
        const mine = sam.locator('main tbody tr').filter({ has: sam.getByText(ids[0], { exact: true }) })
        await expect(mine).toHaveCount(1)
        await expect(mine.getByRole('link', { name: /^Logged together/ })).toHaveCount(0)
      } finally {
        await other.close()
      }
    } finally {
      const removed = await page.request.post('/api/interventions/remove', { data: { ids: [...ids, lone] } })
      expect(removed.status(), await removed.text()).toBe(200)
    }
  })
})

test.describe('G7: a waiting “Other” entry made a menu option', () => {
  test('Loopy’s categorize block opens Menu’s Add an option with the entry’s name, focus item and outcome; the person writes the rest and its Add option saves, with no notice', async ({ page }) => {
    await signIn(page, 'jordan')
    const model = countModelCalls(page)
    const menu = await get<MenuDto>(page, '/api/menu')
    const entry = [...menu.uncategorized].sort((x, y) => x.teamName.localeCompare(y.teamName, 'en', { numeric: true }) || x.startDate.localeCompare(y.startDate))[0]
    const name = entry.otherName!
    expect(menu.menu.some((m) => m.type.toLowerCase() === name.toLowerCase()), 'no option has the entry’s name yet').toBe(false)
    await page.goto('/app')
    await openLoopy(page)
    await widget(page).getByRole('button', { name: CATEGORIZE_STARTER, exact: true }).click()
    const group = widget(page).getByRole('group', { name: `Other entry on ${entry.teamName}`, exact: true })
    const make = group.getByRole('link', { name: 'Make this a menu option', exact: true })
    await expect(make).toBeVisible()
    await axeBoth(page, 'the categorize block', true)

    const notices = await withServices((s) => s.db.notification.count())
    try {
      await make.click()
      await expect(page).toHaveURL(/\/menu$/)
      const form = page.locator('main form')
      await expect(page.getByRole('heading', { name: 'Add an option', exact: true })).toBeVisible()
      await expect(form.getByLabel('Name', { exact: true })).toHaveValue(name)
      await expect(form.getByLabel('Suggested focus item')).toHaveValue(entry.focusItem)
      await expect(form.getByLabel('Suggested intended outcome')).toHaveValue(entry.outcome)
      // The person writes the description and the definition of done: the first of them takes focus and reads the note.
      const does = form.getByLabel('What the team does', { exact: true })
      await expect(does).toHaveValue('')
      await expect(does).toBeFocused()
      await expect(does).toHaveAccessibleDescription(COPIED)
      await expect(form.getByLabel('Definition of done', { exact: true })).toHaveValue('')
      if (await widget(page).isVisible()) await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
      await axeBoth(page, 'Menu’s Add an option from an entry')

      await does.fill('New members get a peer buddy for their first 90 days.')
      await form.getByLabel('Definition of done', { exact: true }).fill('Every new member has a buddy named in week one.')
      await form.getByRole('button', { name: 'Add option', exact: true }).click()
      await expect(page.getByText(`${name} added. Teams can log it now.`, { exact: true })).toBeVisible()
      const after = await get<MenuDto>(page, '/api/menu')
      expect(after.menu.find((m) => m.type === name)).toMatchObject({ focusItem: entry.focusItem, outcome: entry.outcome, description: 'New members get a peer buddy for their first 90 days.', definitionOfDone: 'Every new member has a buddy named in week one.', status: 'Active' })
      // The entry still waits, for its own category step, and no one was sent a notice.
      expect(after.uncategorized.some((e) => e.id === entry.id)).toBe(true)
      expect(await withServices((s) => s.db.notification.count())).toBe(notices)
      // The link's state is read once: a reload finds the menu as it is.
      await page.reload()
      await expect(page.getByRole('button', { name: 'Add option', exact: true })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Add an option', exact: true })).toHaveCount(0)
      expect(model).toEqual([])
    } finally {
      await withServices(async (s) => {
        await s.db.menuOption.deleteMany({ where: { type: name } })
        await s.data.bump()
      })
    }
  })

  test('the form keeps only what it offers, asks before leaving only once something is typed, starts empty once closed, and opens for HR business partners only', async ({ page }) => {
    await signIn(page, 'jordan')
    await page.goto('/menu')
    await expect(page.getByRole('button', { name: 'Add option', exact: true })).toBeVisible()
    await reloadWithState(page, { option: { name: '  Walking one-on-ones  ', focusItem: 'Q99', outcome: 'happiness' } })
    const form = page.locator('main form')
    await expect(form.getByLabel('Name', { exact: true })).toHaveValue('Walking one-on-ones')
    await expect(form.getByLabel('Suggested focus item')).toHaveValue('')
    await expect(form.getByLabel('Suggested intended outcome')).toHaveValue('')
    // A focus item the form does not offer was left out, so the form's own check asks for one; nothing is sent.
    await form.getByLabel('What the team does').fill('Walk and talk once a week, one teammate at a time.')
    await form.getByLabel('Definition of done').fill('Every teammate had a walking one-on-one this month.')
    await form.getByRole('button', { name: 'Add option', exact: true }).click()
    await expect(form.getByText('Choose a suggested focus item.', { exact: true })).toBeVisible()
    // Cancel; the next Add option starts empty.
    await form.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('button', { name: 'Add option', exact: true }).click()
    await expect(page.locator('main form').getByLabel('Name', { exact: true })).toHaveValue('')
    await page.locator('main form').getByRole('button', { name: 'Cancel', exact: true }).click()

    // The copied values alone are nothing to lose: the page changes without asking.
    await reloadWithState(page, { option: { name: 'Walking one-on-ones', focusItem: 'Q05', outcome: 'turnover' } })
    await expect(form.getByLabel('Suggested focus item')).toHaveValue('Q05')
    await page.getByRole('navigation').getByRole('link', { name: 'Interventions', exact: true }).first().click()
    await expect(page).toHaveURL(/\/interventions$/)

    // An administrator reads the menu but adds nothing, so no form opens.
    await signOut(page)
    await signIn(page, 'riley')
    await page.goto('/menu')
    await expect(page.getByRole('heading', { name: 'The options teams log from', exact: true })).toBeVisible()
    await reloadWithState(page, { option: { name: 'Walking one-on-ones', focusItem: 'Q05', outcome: 'turnover' } })
    await expect(page.getByRole('heading', { name: 'The options teams log from', exact: true })).toBeVisible()
    await expect(page.locator('main form')).toHaveCount(0)
  })
})

// Loopy's own way to both (S9 review): answers carrying what the server builds, served in the browser, with no model.
test.describe('G6 and G7 from a question to Loopy', () => {
  let answerId = 990_000
  /** Serves the answer to the next question as the server sends it: `extra` holds what code built for it. */
  const serve = (page: Page, question: string, explanation: string, extra: Record<string, unknown>) =>
    page.route(
      (url) => url.pathname === '/api/ask',
      (route) => route.fulfill({ json: { id: ++answerId, conversationId: randomUUID(), question, answerType: 'general', restatement: null, explanation, explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', synthetic: true, fromCache: false, latencyMs: 1, retracted: false, ...extra } }),
    )

  /** A card as a model's proposal makes it (SM), owned by this browser's session, as Jordan acting as HR business partner. */
  async function modelCard(page: Page, kind: string, payload: unknown, gate: Record<string, string>) {
    const { insertAction } = await import('../../server/agent/pending')
    const { loadAuthUser } = await import('../../server/auth')
    const cookie = decodeURIComponent((await page.context().cookies()).find((c) => c.name === 'impactloop.sid')!.value)
    const sessionHash = createHash('sha256').update(cookie.slice(2, cookie.lastIndexOf('.'))).digest('hex')
    return withServices(async (s) => {
      const user = (await loadAuthUser(s.db, (await s.db.user.findUniqueOrThrow({ where: { email: ACCOUNT.jordan.email } })).id, 'hrbp'))!
      const made = await insertAction(s, { user, sessionHash, visit: null }, kind, payload, 'model', gate)
      expect(made.status, JSON.stringify(made.body)).toBe(201)
      return (made.body as { action: PendingActionDto }).action
    })
  }
  const firstWaiting = (menu: MenuDto) => [...menu.uncategorized].sort((x, y) => x.teamName.localeCompare(y.teamName, 'en', { numeric: true }) || x.startDate.localeCompare(y.startDate))[0]

  test('a rollout asked about links to its entries on Interventions, with code’s line and count (G6)', async ({ page }) => {
    await signIn(page, 'jordan')
    const meta = await get<MetaDto>(page, '/api/meta')
    const option = meta.menu.find((m) => m.status === 'Active')!
    const [a, b] = meta.teams.filter((t) => t.id !== 'C' && t.id !== 'G').sort(byName)
    const save = await page.request.post('/api/interventions', { data: { type: option.type, focusItem: option.focusItem, outcome: option.outcome, startDate: addDays(meta.currentDate, 23), owner: 'Manager', checkInWeeks: 4, teamIds: [a.id, b.id] } })
    expect(save.status(), await save.text()).toBe(201)
    const ids = ((await save.json()).created as { id: string }[]).map((x) => x.id)
    try {
      const link = rolloutLink(ids[0], option.type, meta.currentDate, 2)
      const words = `How is the ${option.type.toLowerCase()} rollout going?`
      await serve(page, words, 'One save logged it for several of your teams. Open it to see each team’s state.', { links: [link] })
      await page.goto('/app')
      await askQuestion(page, words)
      await expect(widget(page).getByText(link.line!, { exact: true })).toBeVisible()
      await axeBoth(page, 'a rollout’s link in Loopy', true)
      await widget(page).getByRole('link', { name: 'Open on Interventions', exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`/interventions\\?batch=${ids[0]}$`))
      await expect(page.locator('main tbody th span.font-semibold')).toHaveText([a, b].sort(byName).map((t) => t.name))
    } finally {
      await page.request.post('/api/interventions/remove', { data: { ids } })
    }
  })

  test('a menu option card copies the entry’s fields; Add to menu adds it with no Undo and offers the entry’s own categorize card (G7)', async ({ page }) => {
    await signIn(page, 'jordan')
    const entry = firstWaiting(await get<MenuDto>(page, '/api/menu'))
    const name = entry.otherName!
    const does = 'Pairs meet every week for a month'
    const action = await modelCard(page, 'menu.add', { interventionId: entry.id, type: name, focusItem: entry.focusItem, outcome: entry.outcome, description: does, definitionOfDone: 'Every pair met four times' }, { intervention: 'text', team: 'text', type: 'rules', description: 'text', definitionOfDone: 'text' })
    const words = `Make ${entry.id} a menu option.`
    await serve(page, words, 'Check the card: nothing changes until you confirm it.', { proposal: { actionId: action.id, kind: action.kind, targetTeams: [entry.teamId], preview: action.preview } })
    try {
      await page.goto('/app')
      await askQuestion(page, words)
      const card = widget(page).getByRole('group', { name: 'Add this menu option?', exact: true })
      await expect(card.locator('dt:text-is("Name") + dd')).toHaveText(name)
      await expect(card.locator('dt:text-is("What the team does") + dd')).toHaveText(does)
      await expect(card.getByText('This cannot be undone.', { exact: true })).toBeVisible()
      await axeBoth(page, 'the menu option card', true)
      await card.getByRole('button', { name: `Add to menu: ${action.preview.title}`, exact: true }).click()
      await expect(card.getByText(`${name} is on the menu.`, { exact: true })).toBeVisible()
      await expect(card.getByRole('button', { name: /^Undo/ })).toHaveCount(0)
      await card.getByRole('button', { name: `Categorize ${entry.id}`, exact: true }).click()
      const file = card.getByRole('group', { name: `Categorize as ${name}?`, exact: true })
      await expect(file).toBeFocused()
      await axeBoth(page, 'the entry’s categorize card after the add', true)
      await file.getByRole('button', { name: /^Cancel/ }).click()
      await expect(file.getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
    } finally {
      await withServices(async (s) => {
        await s.db.menuOption.deleteMany({ where: { type: name } })
        await s.data.bump()
      })
    }
  })

  test('a double click on Categorize after the add makes one card for the entry (client-4)', async ({ page }) => {
    await signIn(page, 'jordan')
    const entry = firstWaiting(await get<MenuDto>(page, '/api/menu'))
    const name = entry.otherName!
    const action = await modelCard(page, 'menu.add', { interventionId: entry.id, type: name, focusItem: entry.focusItem, outcome: entry.outcome, description: 'Pairs meet every week for a month', definitionOfDone: 'Every pair met four times' }, { intervention: 'text', team: 'text', type: 'rules', description: 'text', definitionOfDone: 'text' })
    const words = `Make ${entry.id} a menu option.`
    await serve(page, words, 'Check the card: nothing changes until you confirm it.', { proposal: { actionId: action.id, kind: action.kind, targetTeams: [entry.teamId], preview: action.preview } })
    const open = () => withServices((s) => s.db.pendingAction.count({ where: { kind: 'categorize', target: `categorize:${entry.id}`, status: 'pending' } }))
    try {
      await page.goto('/app')
      await askQuestion(page, words)
      const card = widget(page).getByRole('group', { name: 'Add this menu option?', exact: true })
      await card.getByRole('button', { name: `Add to menu: ${action.preview.title}`, exact: true }).click()
      await expect(card.getByText(`${name} is on the menu.`, { exact: true })).toBeVisible()
      const made: string[] = []
      page.on('request', (r) => {
        if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/ask/actions') made.push(r.url())
      })
      await card.getByRole('button', { name: `Categorize ${entry.id}`, exact: true }).dblclick()
      const file = card.getByRole('group', { name: `Categorize as ${name}?`, exact: true })
      await expect(file).toBeFocused()
      // Long enough for a second request to have gone out.
      await page.waitForTimeout(1000)
      expect(made).toHaveLength(1)
      expect(await open()).toBe(1)
      await file.getByRole('button', { name: /^Cancel/ }).click()
      await expect(file.getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
    } finally {
      await withServices(async (s) => {
        await s.db.pendingAction.updateMany({ where: { kind: 'categorize', target: `categorize:${entry.id}`, status: 'pending' }, data: { status: 'cancelled' } })
        await s.db.menuOption.deleteMany({ where: { type: name } })
        await s.data.bump()
      })
    }
  })

  test('without the descriptions in the asker’s words, Loopy opens Menu’s Add an option with the entry’s fields (G7)', async ({ page }) => {
    await signIn(page, 'jordan')
    const { MENU_TEXT } = await import('../../server/agent/actions')
    const entry = firstWaiting(await get<MenuDto>(page, '/api/menu'))
    const words = `Make ${entry.id} a menu option.`
    await serve(page, words, MENU_TEXT.typeThem, { handoff: { interventionId: entry.id, teamId: entry.teamId, panel: 'menu', links: [{ text: MENU_TEXT.open, to: '/menu', state: { option: { name: entry.otherName, focusItem: entry.focusItem, outcome: entry.outcome } } }] } })
    await page.goto('/app')
    await askQuestion(page, words)
    await expect(widget(page).getByText(MENU_TEXT.typeThem, { exact: true })).toBeVisible()
    await axeBoth(page, 'the link to Menu’s Add an option', true)
    await widget(page).getByRole('link', { name: MENU_TEXT.open, exact: true }).click()
    await expect(page).toHaveURL(/\/menu$/)
    const form = page.locator('main form')
    await expect(form.getByLabel('Name', { exact: true })).toHaveValue(entry.otherName!)
    await expect(form.getByLabel('What the team does', { exact: true })).toHaveValue('')
  })
})
