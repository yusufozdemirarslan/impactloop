// Logging by telling Loopy (B1, F9, F15, H3): the "Log an intervention" starter, the card with every field, Save and its
// receipt, Remove this log, Same for another team, a date pick, refusals, expiry, Edit in the form's prefill, and the Log
// page's own Remove this log. No live model: POST /api/ask/log-request is answered in the browser, its card made by the
// server's own tap path (POST /api/ask/actions) from the fields the test names, so Save, Undo and every rule run for real.
// Every new state passes axe at a computer's and a phone's width. Each test removes what it logged.
import AxeBuilder from '@axe-core/playwright'
import type { Page, Route } from '@playwright/test'
import type { MetaDto, PendingActionDto } from '../../shared/api'
import { addDays, formatLongDate } from '../../shared/dates'
import { measureName } from '../../shared/domain'
import { allowed, expect, signIn, test } from './fixtures'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const NOTE = 'Check each field before saving. Your description was not stored.'
const SENTENCE = 'Team G starts workload rebalancing from today, check-ins every four weeks.'
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const cardOf = (page: Page) => widget(page).getByRole('group', { name: 'Log this intervention?', exact: true })
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T

interface Input {
  teamIds: string[]
  type: string
  focusItem: string
  outcome: string
  startDate: string
  owner: string
  checkInWeeks: number
  otherName?: string
}
/** The Log link the server builds for a request's fields (F9, D48). */
const formOf = (i: Input) => `/log?${new URLSearchParams([...i.teamIds.map((t) => ['team', t]), ['type', i.type], ['focus', i.focusItem], ['outcome', i.outcome]])}`

let today: string
let meta: MetaDto
/** Entries this test logged, removed after it whatever happened. */
let logged: string[] = []

test.beforeEach(async ({ page }) => {
  logged = []
  // Every save in this spec answers with the new entries' ids, from a card or from the Log page.
  page.on('response', async (r) => {
    const path = new URL(r.url()).pathname
    if (r.request().method() !== 'POST' || r.status() >= 300 || !(path.endsWith('/confirm') || path === '/api/interventions')) return
    const body = (await r.json().catch(() => ({}))) as { created?: { id: string }[] }
    for (const c of body.created ?? []) logged.push(c.id)
  })
})
test.afterEach(async ({ page }) => {
  for (const id of logged) await page.request.post('/api/interventions/remove', { data: { ids: [id] } }).catch(() => undefined)
})

async function begin(page: Page, account: string) {
  await signIn(page, account)
  meta = await get<MetaDto>(page, '/api/meta')
  today = meta.currentDate
}

const WORKLOAD = (over: Partial<Input> = {}): Input => ({ teamIds: ['G'], type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', startDate: today, owner: 'Manager', checkInWeeks: 4, ...over })

/**
 * Answers each description as POST /api/ask/log-request would, without the model: the card the server makes for `input`,
 * or the server's refusal of it with the Log form's link. Returns the descriptions sent.
 */
async function serveFill(page: Page, input: () => Input) {
  const sent: string[] = []
  await page.route(
    (url) => url.pathname === '/api/ask/log-request',
    async (route: Route) => {
      const body = route.request().postDataJSON() as { text?: string }
      if (body.text) sent.push(body.text)
      const i = input()
      const made = await page.request.post('/api/ask/actions', { data: { kind: 'log', input: i } })
      const json = await made.json()
      if (!made.ok()) return route.fulfill({ status: made.status(), json: { ...json, form: formOf(i), formState: { startDate: i.startDate, owner: i.owner, checkInWeeks: i.checkInWeeks }, note: NOTE } })
      return route.fulfill({ status: 201, json: { kind: 'card', action: json.action, note: NOTE } })
    },
  )
  return sent
}

async function openLoopy(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await expect(widget(page)).toBeVisible()
}

/** Starts logging in Loopy and sends a description; resolves once the reply is drawn. */
async function describe(page: Page, text = SENTENCE) {
  await openLoopy(page)
  await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
  const box = widget(page).getByLabel('Your description', { exact: true })
  await expect(box).toBeFocused()
  await box.fill(text)
  const replied = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
  await widget(page).getByRole('button', { name: 'Send', exact: true }).click()
  await replied
  await expect(widget(page).getByText(text, { exact: true })).toBeVisible()
}

/** Counts requests that would reach the model. */
function countModelCalls(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && (path === '/api/ask' || path === '/api/interventions/parse')) sent.push(path)
  })
  return sent
}

/**
 * axe on `include` at a computer's and a phone's width, opening Loopy again where a width change closed it. For a page, the
 * sticky header and the closed Loopy launcher stand aside meanwhile, as in rules-loopy.spec.ts: they float over whatever the
 * scroll has put under them. Colors are read at rest: transitions take no time (base.css under reduced motion), so a
 * button a width change has just put under the pointer is never read halfway through its hover.
 */
async function axeAtBothSizes(page: Page, include = '[role="dialog"]') {
  const dialog = include === '[role="dialog"]'
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const aside = (hidden: boolean) =>
    page.evaluate((hidden) => {
      for (const el of document.querySelectorAll<HTMLElement>('div.sticky.top-0.z-30, button[title="Open Loopy"]')) el.style.visibility = hidden ? 'hidden' : ''
    }, hidden)
  for (const size of SIZES) {
    await page.setViewportSize(size)
    if (dialog) await openLoopy(page)
    else await aside(true)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const found = (await new AxeBuilder({ page }).include(include).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    if (!dialog) await aside(false)
    expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `${include} at ${size.width} px`).toEqual([])
  }
  await page.setViewportSize(SIZES[0])
}

// The labels "(default)" and "(menu default)" come from the server's gate with the row's text, which the card shows as it
// is: tests/integration/log-request.test.ts pins them, since a card made here comes from a tap, which labels nothing.
test('Log an intervention takes descriptions; one becomes a card with every field, and nothing is saved before Save', async ({ page }) => {
  await begin(page, 'sam')
  const model = countModelCalls(page)
  const sent = await serveFill(page, () => WORKLOAD())
  await openLoopy(page)
  await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
  await expect(widget(page).getByText('Logging an intervention.', { exact: false })).toBeVisible()
  await expect(widget(page).getByLabel('Your description', { exact: true })).toHaveAttribute('placeholder', 'The team, the intervention and its start')
  await axeAtBothSizes(page)
  // A description too short to fill anything is said under the box, and nothing is sent.
  await widget(page).getByLabel('Your description', { exact: true }).fill('Team G')
  await widget(page).getByRole('button', { name: 'Send', exact: true }).click()
  await expect(widget(page).getByText('Describe the intervention in a sentence or two.', { exact: true })).toBeVisible()
  expect(sent).toEqual([])

  await describe(page)
  expect(sent).toEqual([SENTENCE])
  await expect(widget(page).getByText(NOTE, { exact: true })).toBeVisible()
  const card = cardOf(page)
  await expect(card).toBeVisible()
  const g = meta.teams.find((t) => t.id === 'G')!
  const unit = meta.units.find((u) => u.id === g.unitId)!.name
  const option = meta.menu.find((m) => m.type === 'Workload rebalancing')!
  const row = (name: string) => card.locator(`dt:text-is("${name}") + dd`)
  await expect(row('Intervention')).toHaveText('Workload rebalancing')
  await expect(row('Team')).toHaveText(`Team G (${unit}, ${g.function})`)
  await expect(row('Start date')).toHaveText(formatLongDate(today))
  await expect(row('Focus item')).toHaveText(measureName('Q03'))
  await expect(row('Intended outcome')).toHaveText(measureName('turnover'))
  await expect(row('Owner')).toHaveText('Manager')
  await expect(row('Check-ins')).toHaveText('Every 4 weeks')
  await expect(row('Done means')).toHaveText(option.definitionOfDone)
  await expect(row('Earliest verdict date')).not.toBeEmpty()
  await expect(card.getByText('After 14 days, changes to the start date, focus item, or outcome no longer alter what is assessed.', { exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Save: Workload rebalancing for Team G', exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Cancel: Workload rebalancing for Team G', exact: true })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Edit in the form' })).toHaveAttribute('href', formOf(WORKLOAD()))
  // A card in a reply never takes focus; the box gives questions again.
  await expect(card).not.toBeFocused()
  await expect(widget(page).getByLabel('Your question', { exact: true })).toBeVisible()
  expect(logged).toEqual([])
  await axeAtBothSizes(page)

  await card.getByRole('button', { name: 'Cancel: Workload rebalancing for Team G', exact: true }).click()
  await expect(card.getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
  expect(logged).toEqual([])
  expect(model).toEqual([])
})

test('Save logs it; the receipt opens the entry, Remove this log takes it back, and the page beside Loopy follows both', async ({ page }) => {
  await begin(page, 'sam')
  await serveFill(page, () => WORKLOAD())
  await page.goto('/interventions')
  await describe(page)
  const card = cardOf(page)
  await card.getByRole('button', { name: 'Save: Workload rebalancing for Team G', exact: true }).click()
  const receipt = card.getByText('Intervention logged: Workload rebalancing for Team G.', { exact: true })
  await expect(receipt).toBeVisible()
  await expect(receipt.locator('xpath=ancestor-or-self::p[1]')).toBeFocused()
  expect(logged).toHaveLength(1)
  const [id] = logged
  await expect(card.getByText(/^Earliest verdict date: /)).toBeVisible()
  await expect(card.getByRole('link', { name: `Open ${id}`, exact: true })).toHaveAttribute('href', `/interventions/${id}`)
  expect((await page.request.get(`/api/interventions/${id}`)).status()).toBe(200)
  // F11: the list under Loopy loads again with the new entry.
  await expect(page.locator(`main a[href="/interventions/${id}"]`)).toHaveCount(1)
  await axeAtBothSizes(page)

  // H3: one confirmation names the entry first; Keep it and Escape each leave it logged and give focus back.
  const removeButton = card.getByRole('button', { name: 'Remove this log: Workload rebalancing for Team G', exact: true })
  await removeButton.click()
  const confirm = card.getByRole('group', { name: `Remove ${id}, Workload rebalancing for Team G?`, exact: true })
  await expect(confirm.getByRole('button', { name: `Remove ${id}`, exact: true })).toBeFocused()
  await expect(confirm.getByText('It leaves every list and result, and a record of the removal is kept. Removal is open until the next quarter is added.', { exact: true })).toBeVisible()
  await axeAtBothSizes(page)
  await confirm.getByRole('button', { name: 'Keep it', exact: true }).click()
  await expect(removeButton).toBeFocused()
  await removeButton.click()
  await page.keyboard.press('Escape')
  await expect(removeButton).toBeFocused()
  await expect(widget(page)).toBeVisible()
  expect((await page.request.get(`/api/interventions/${id}`)).status()).toBe(200)

  allowed.statuses.add(`404 /api/interventions/${id}`)
  await removeButton.click()
  await confirm.getByRole('button', { name: `Remove ${id}`, exact: true }).click()
  const removed = card.getByText(`Removed: ${id} (Workload rebalancing, Team G). It no longer counts, and a record of the removal is kept.`, { exact: true })
  await expect(removed).toBeVisible()
  await expect(removed.locator('xpath=ancestor-or-self::p[1]')).toBeFocused()
  expect((await page.request.get(`/api/interventions/${id}`)).status()).toBe(404)
  await expect(page.locator(`main a[href="/interventions/${id}"]`)).toHaveCount(0)
  await axeAtBothSizes(page)
})

test('a removal the rules refuse says why and opens the entry, never the Log form', async ({ page }) => {
  await begin(page, 'sam')
  await serveFill(page, () => WORKLOAD())
  await describe(page)
  const card = cardOf(page)
  const confirmed = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/confirm'))
  await card.getByRole('button', { name: 'Save: Workload rebalancing for Team G', exact: true }).click()
  await expect(card.getByText('Intervention logged: Workload rebalancing for Team G.', { exact: true })).toBeVisible()
  const [id] = logged
  // The server's refusal of the removal, as a recorded check-in gets it (tests/integration/log-request.test.ts), answered
  // here so the entry stays removable by the cleanup after this test.
  const undo = new URL((await confirmed).url()).pathname.replace(/\/confirm$/, '/undo')
  // The first refusal names the entry; the second, as one landing during the write does, names none, and the card's own
  // saved entry is then the one to open.
  const refusals = [
    { error: 'This entry has a recorded check-in, so it can no longer be removed.', interventionId: id },
    { error: 'This entry changed meanwhile. Reload the page to see it as it is now.' },
  ]
  let n = 0
  await page.route(
    (url) => url.pathname === undo,
    (route) => route.fulfill({ status: 409, json: { ...refusals[n++], code: 'ACTION_CHANGED', nextStep: 'Open the entry to see it as it is now.' } }),
  )
  allowed.statuses.add(`409 ${undo}`)
  for (const { error } of refusals) {
    await card.getByRole('button', { name: 'Remove this log: Workload rebalancing for Team G', exact: true }).click()
    await card.getByRole('button', { name: `Remove ${id}`, exact: true }).click()
    const refusal = card.getByRole('alert').filter({ hasText: error })
    await expect(refusal).toBeFocused()
    // Its one link opens the entry.
    await expect(refusal.getByRole('link')).toHaveCount(1)
    await expect(refusal.getByRole('link', { name: `Open ${id}`, exact: true })).toHaveAttribute('href', `/interventions/${id}`)
    // Still logged, and Remove this log is offered again.
    await expect(card.getByRole('button', { name: 'Remove this log: Workload rebalancing for Team G', exact: true })).toBeVisible()
    if (n === 1) await axeAtBothSizes(page)
  }
})

test('a card whose plan was saved meanwhile is refused at Save, and opens that entry, never the Log form', { annotation: { type: 'expect-4xx' } }, async ({ page }) => {
  await begin(page, 'sam')
  await serveFill(page, () => WORKLOAD())
  await describe(page)
  // The same plan saved on the Log page in another tab while the card waits.
  const saved = await page.request.post('/api/interventions', { data: WORKLOAD() })
  expect(saved.status()).toBe(201)
  const [{ id }] = ((await saved.json()) as { created: { id: string }[] }).created
  logged.push(id)
  const card = cardOf(page)
  await card.getByRole('button', { name: 'Save: Workload rebalancing for Team G', exact: true }).click()
  const refusal = card.getByRole('alert').filter({ hasText: `(${id}). Open it to correct it instead.` })
  await expect(refusal).toBeFocused()
  await expect(refusal.getByRole('link')).toHaveCount(1)
  await expect(refusal.getByRole('link', { name: `Open ${id}`, exact: true })).toHaveAttribute('href', `/interventions/${id}`)
  await expect(card.getByRole('button', { name: /^Save: / })).toHaveCount(0)
  await axeAtBothSizes(page)
})

test('Same for another team makes a card for a team chosen from a list built by code, with no model call', async ({ page }) => {
  await begin(page, 'sam')
  const sent = await serveFill(page, () => WORKLOAD())
  await describe(page)
  await cardOf(page).first().getByRole('button', { name: 'Save: Workload rebalancing for Team G', exact: true }).click()
  await expect(widget(page).getByText('Intervention logged: Workload rebalancing for Team G.', { exact: true })).toBeVisible()
  const model = countModelCalls(page)

  await widget(page).getByRole('button', { name: 'Same for another team: Workload rebalancing for Team G', exact: true }).click()
  const picker = widget(page).getByRole('group', { name: 'Same for another team', exact: true })
  const team = picker.getByLabel('Team')
  await expect(team).toBeFocused()
  // The manager's other team only: the card's own team is not offered.
  expect(await team.locator('option').allTextContents()).toEqual(['Team C'])
  await axeAtBothSizes(page)
  // Cancel gives focus back to the button that opened it.
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(widget(page).getByRole('button', { name: 'Same for another team: Workload rebalancing for Team G', exact: true })).toBeFocused()

  await widget(page).getByRole('button', { name: 'Same for another team: Workload rebalancing for Team G', exact: true }).click()
  const made = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/actions' && r.request().method() === 'POST')
  await widget(page).getByRole('button', { name: 'Prepare the card', exact: true }).click()
  expect((await made).status()).toBe(201)
  const second = widget(page).getByRole('group', { name: 'Log this intervention?', exact: true }).last()
  await expect(second.getByText('Workload rebalancing for Team C', { exact: true })).toBeVisible()
  await expect(second).toBeFocused()
  await expect(second.locator('dt:text-is("Start date") + dd')).toHaveText(formatLongDate(today))
  await second.getByRole('button', { name: 'Save: Workload rebalancing for Team C', exact: true }).click()
  await expect(second.getByText('Intervention logged: Workload rebalancing for Team C.', { exact: true })).toBeVisible()
  expect(logged).toHaveLength(2)
  expect(sent).toEqual([SENTENCE])
  expect(model).toEqual([])
})

test('a manager’s description naming two teams gets the one-team rule and the Log form, and the box keeps logging', async ({ page }) => {
  await begin(page, 'sam')
  allowed.statuses.add('400 /api/ask/log-request')
  const two = WORKLOAD({ teamIds: ['C', 'G'] })
  await serveFill(page, () => two)
  await describe(page, 'Teams C and G start workload rebalancing today.')
  const refusal = widget(page).getByRole('alert').filter({ hasText: 'Log one team at a time.' })
  await expect(refusal).toBeVisible()
  await expect(refusal.getByRole('link', { name: 'Edit in the form' })).toHaveAttribute('href', formOf(two))
  await expect(widget(page).getByText(NOTE, { exact: true })).toBeVisible()
  await expect(cardOf(page)).toHaveCount(0)
  // Still logging, so the description can be put another way.
  await expect(widget(page).getByLabel('Your description', { exact: true })).toBeVisible()
  await axeAtBothSizes(page)
  await widget(page).getByRole('button', { name: 'Back to questions', exact: true }).click()
  await expect(widget(page).getByLabel('Your question', { exact: true })).toBeFocused()
})

test('a manager of one team is offered no other team', async ({ page }) => {
  await begin(page, 'dana')
  const [only] = meta.teams
  expect(meta.teams).toHaveLength(1)
  await serveFill(page, () => WORKLOAD({ teamIds: [only.id] }))
  await describe(page, `${only.name} starts workload rebalancing today.`)
  await cardOf(page).getByRole('button', { name: `Save: Workload rebalancing for ${only.name}`, exact: true }).click()
  await expect(cardOf(page).getByText(`Intervention logged: Workload rebalancing for ${only.name}.`, { exact: true })).toBeVisible()
  await expect(widget(page).getByRole('button', { name: /^Same for another team/ })).toHaveCount(0)
})

test('an unclear start date gets a button for each reading; the one tapped makes the card, which takes focus', async ({ page }) => {
  await begin(page, 'sam')
  const monday = addDays(today, 7)
  let chosen: string | null = null
  await page.route(
    (url) => url.pathname === '/api/ask/log-request',
    async (route) => {
      const body = route.request().postDataJSON() as { text?: string; pick?: string; startDate?: string }
      if (body.text)
        return route.fulfill({
          json: { kind: 'clarify', question: `Today is ${formatLongDate(today)}. Which start date do you mean?`, choices: [{ startDate: today, label: `${formatLongDate(today)} (today)` }, { startDate: monday, label: formatLongDate(monday) }], pick: 'pick-1', note: NOTE },
        })
      chosen = body.startDate!
      const made = await page.request.post('/api/ask/actions', { data: { kind: 'log', input: WORKLOAD({ startDate: chosen }) } })
      return route.fulfill({ status: 201, json: { kind: 'card', action: (await made.json()).action, note: NOTE } })
    },
  )
  await describe(page, 'Team G starts workload rebalancing on Monday.')
  const question = widget(page).getByRole('group', { name: `Today is ${formatLongDate(today)}. Which start date do you mean?`, exact: true })
  await expect(question.getByRole('button')).toHaveText([`${formatLongDate(today)} (today)`, formatLongDate(monday)])
  await expect(cardOf(page)).toHaveCount(0)
  await axeAtBothSizes(page)
  await question.getByRole('button', { name: formatLongDate(monday), exact: true }).click()
  await expect(cardOf(page)).toBeFocused()
  expect(chosen).toBe(monday)
  await expect(cardOf(page).locator('dt:text-is("Start date") + dd')).toHaveText(formatLongDate(monday))
  await expect(question).toHaveCount(0)
  await cardOf(page).getByRole('button', { name: 'Cancel: Workload rebalancing for Team G', exact: true }).click()
})

test('a date pick or a card past its time says so and saves nothing', async ({ page }) => {
  await begin(page, 'sam')
  allowed.statuses.add('410 /api/ask/log-request')
  // The first description gets a date question whose pick goes to the server, which holds no such pick for this session
  // (410); the second a card whose time runs out a moment after it shows.
  let descriptions = 0
  await page.route(
    (url) => url.pathname === '/api/ask/log-request',
    async (route) => {
      const body = route.request().postDataJSON() as { text?: string }
      if (!body.text) return route.continue()
      if (++descriptions === 1)
        return route.fulfill({ json: { kind: 'clarify', question: 'Which start date do you mean?', choices: [{ startDate: today, label: 'Today' }, { startDate: addDays(today, 7), label: 'Next week' }], pick: 'gone', note: NOTE } })
      const { action } = (await (await page.request.post('/api/ask/actions', { data: { kind: 'log', input: WORKLOAD() } })).json()) as { action: PendingActionDto }
      return route.fulfill({ status: 201, json: { kind: 'card', action: { ...action, expiresAt: new Date(Date.parse(action.createdAt) + 1500).toISOString() }, note: NOTE } })
    },
  )
  await describe(page, 'Team G starts workload rebalancing on Monday.')
  await widget(page).getByRole('button', { name: 'Today', exact: true }).click()
  const expired = widget(page).getByRole('alert').filter({ hasText: 'This card expired.' })
  await expect(expired).toBeVisible()
  await expect(expired).toBeFocused()
  await expect(cardOf(page)).toHaveCount(0)

  // A card whose time runs out on screen turns inert, offering nothing to save.
  await describe(page)
  const card = cardOf(page).last()
  // The card's line, after its polite announcement of the same words.
  await expect(card.getByText('This card expired.', { exact: true }).last()).toBeVisible()
  await expect(card.getByRole('button', { name: /^Save: / })).toHaveCount(0)
  expect(logged).toEqual([])
})

test('Edit in the form fills every field through router state, never the address, and only once', async ({ page }) => {
  await begin(page, 'sam')
  const next = addDays(today, 7)
  await serveFill(page, () => WORKLOAD({ startDate: next, owner: 'Team member', checkInWeeks: 2 }))
  await describe(page)
  await cardOf(page).getByRole('link', { name: 'Edit in the form' }).click()
  await expect(page).toHaveURL(/\/log\?team=G&type=Workload\+rebalancing&focus=Q03&outcome=turnover$/)
  await expect(page.getByRole('radio', { name: /^Workload rebalancing/ })).toBeChecked()
  await expect(page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Team G', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Start date')).toHaveValue(next)
  await expect(page.getByRole('group', { name: 'Owner', exact: true }).getByRole('button', { name: 'Team member', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Check-in interval')).toHaveValue('2')
  await expect(page.getByLabel('Focus item')).toHaveValue('Q03')
  // Read once: a reload keeps the address's fields and the form's defaults for the rest.
  await page.reload()
  await expect(page.getByRole('radio', { name: /^Workload rebalancing/ })).toBeChecked()
  await expect(page.getByLabel('Start date')).toHaveValue(today)
  await expect(page.getByLabel('Check-in interval')).toHaveValue('4')

  // On the Log page already, with input not saved: the browser asks first, then the form opens afresh with the card's fields.
  await page.getByLabel('Check-in interval').selectOption('3')
  const asked: string[] = []
  page.on('dialog', (d) => {
    asked.push(d.message())
    void d.accept()
  })
  await describe(page)
  await cardOf(page).last().getByRole('link', { name: 'Edit in the form' }).click()
  await expect(page.getByLabel('Check-in interval')).toHaveValue('2')
  await expect(page.getByLabel('Start date')).toHaveValue(next)
  expect(asked).toEqual(['Leave this page? Changes you have not saved will be lost.'])
})

test('the Log page offers Remove this log after a save, with its own confirmation', async ({ page }) => {
  await begin(page, 'sam')
  await page.goto('/log')
  await page.getByRole('radio', { name: /^Coaching/ }).check()
  await page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Team G', exact: true }).click()
  await page.getByLabel('Start date').fill(addDays(today, 3))
  await page.getByRole('button', { name: 'Save intervention' }).click()
  await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
  expect(logged).toHaveLength(1)
  const [id] = logged

  const remove = page.getByRole('button', { name: 'Remove this log', exact: true })
  await remove.click()
  const confirm = page.getByRole('group', { name: `Remove ${id}, Coaching on Team G?`, exact: true })
  await expect(confirm.getByRole('button', { name: `Remove ${id}`, exact: true })).toBeFocused()
  await axeAtBothSizes(page, 'main')
  await confirm.getByRole('button', { name: 'Keep it', exact: true }).click()
  await expect(remove).toBeFocused()
  expect((await page.request.get(`/api/interventions/${id}`)).status()).toBe(200)

  allowed.statuses.add(`404 /api/interventions/${id}`)
  await remove.click()
  await page.getByRole('button', { name: `Remove ${id}`, exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Log removed' })).toBeVisible()
  await expect(page.getByText(`Removed: ${id} (Coaching, Team G). It no longer counts, and a record of the removal is kept.`, { exact: true })).toBeFocused()
  expect((await page.request.get(`/api/interventions/${id}`)).status()).toBe(404)
  await axeAtBothSizes(page, 'main')
})
