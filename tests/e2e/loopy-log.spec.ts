// Logging by telling Loopy (B1, F9, F15, H3, N1, I3, B2, B4, B5, N3): the "Log an intervention" starter, the card with
// every field and where each came from, Save and its receipt, Remove this log, Same for another team, a date pick,
// refusals, expiry, Edit in the form's prefill, the Log page's own Remove this log, several interventions in one message,
// a site's teams on one card, what Loopy says it can do, and cards while reviewers pause Loopy's actions. No live model: POST /api/ask/log-request is answered in the
// browser, its card made by the server's own tap path (POST /api/ask/actions) from the fields the test names, so Save,
// Undo and every rule run for real; or, for sentences fixed rules read whole, by the server with an invalid AI key.
// Every new state passes axe at a computer's and a phone's width. Each test removes what it logged.
import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page, Route } from '@playwright/test'
import { ACTIONS_PAUSED } from '../../shared/actions'
import type { FieldSource, MetaDto, PendingActionDto } from '../../shared/api'
import { addDays, formatLongDate } from '../../shared/dates'
import { measureName } from '../../shared/domain'
import { ACCOUNT, allowed, expect, signIn, test } from './fixtures'
import { teamName } from '../../server/data/org'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const NOTE = 'Check each field before saving. Your description was not stored.'
const SENTENCE = 'Deposit Account Services starts workload rebalancing from today, check-ins every four weeks.'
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
  // Every save in this spec answers with the new entries' ids, from a card or from the Log page. The body is read after
  // the page may already show the result, so the tests poll this list.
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
      for (const el of document.querySelectorAll<HTMLElement>('header.sticky.top-0.z-30, button[title="Open Loopy"]')) el.style.visibility = hidden ? 'hidden' : ''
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

/** The controls in Loopy that its docked question box covers, wholly or in part, at the place the conversation is shown. */
const underTheBox = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector('[role="dialog"] form:has(#ask-question)')!.getBoundingClientRect()
    return [...document.querySelectorAll<HTMLElement>('[role="dialog"] :is(a[href], button, summary, [tabindex="0"])')]
      .filter((el) => !el.closest('form') && el.checkVisibility())
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.height > 0 && r.bottom > box.top && r.top < box.bottom
      })
      .map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName)
  })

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
  // Logging mode with no turn yet shows the conversation's end, where the docked box covers nothing (S5b-17), whatever the
  // greeting's length, and keeps that place through a change of window size.
  await axeAtBothSizes(page)
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await openLoopy(page)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    expect(await underTheBox(page), `covered at ${size.width} px`).toEqual([])
  }
  await page.setViewportSize(SIZES[0])
  // A description too short to fill anything is said under the box, and nothing is sent.
  await widget(page).getByLabel('Your description', { exact: true }).fill('Coaching')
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
  await expect(row('Team')).toHaveText(`Deposit Account Services (${unit}, ${g.function})`)
  await expect(row('Start date')).toHaveText(formatLongDate(today))
  await expect(row('Focus item')).toHaveText(measureName('Q03'))
  await expect(row('Intended outcome')).toHaveText(measureName('turnover'))
  await expect(row('Owner')).toHaveText('Manager')
  await expect(row('Check-ins')).toHaveText('Every 4 weeks')
  await expect(row('Done means')).toHaveText(option.definitionOfDone)
  await expect(row('Earliest verdict date')).not.toBeEmpty()
  await expect(card.getByText('After 14 days, changes to the start date, focus item, or outcome no longer alter what is assessed.', { exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Save: Workload rebalancing for Deposit Account Services', exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Cancel: Workload rebalancing for Deposit Account Services', exact: true })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Edit in the form' })).toHaveAttribute('href', formOf(WORKLOAD()))
  // A card in a reply never takes focus; the box gives questions again.
  await expect(card).not.toBeFocused()
  await expect(widget(page).getByLabel('Your question', { exact: true })).toBeVisible()
  expect(logged).toEqual([])
  await axeAtBothSizes(page)

  await card.getByRole('button', { name: 'Cancel: Workload rebalancing for Deposit Account Services', exact: true }).click()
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
  await card.getByRole('button', { name: 'Save: Workload rebalancing for Deposit Account Services', exact: true }).click()
  const receipt = card.getByText('Intervention logged: Workload rebalancing for Deposit Account Services.', { exact: true })
  await expect(receipt).toBeVisible()
  await expect(receipt.locator('xpath=ancestor-or-self::p[1]')).toBeFocused()
  await expect.poll(() => logged.length).toBe(1)
  const [id] = logged
  await expect(card.getByText(/^Earliest verdict date: /)).toBeVisible()
  await expect(card.getByRole('link', { name: `Open ${id}`, exact: true })).toHaveAttribute('href', `/interventions/${id}`)
  expect((await page.request.get(`/api/interventions/${id}`)).status()).toBe(200)
  // F11: the list under Loopy loads again with the new entry.
  await expect(page.locator(`main a[href="/interventions/${id}"]`)).toHaveCount(1)
  await axeAtBothSizes(page)

  // H3: one confirmation names the entry first; Keep it and Escape each leave it logged and give focus back.
  const removeButton = card.getByRole('button', { name: 'Remove this log: Workload rebalancing for Deposit Account Services', exact: true })
  await removeButton.click()
  const confirm = card.getByRole('group', { name: `Remove ${id}, Workload rebalancing for Deposit Account Services?`, exact: true })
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
  const removed = card.getByText(`Removed: ${id} (Workload rebalancing, Deposit Account Services). It no longer counts, and a record of the removal is kept.`, { exact: true })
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
  await card.getByRole('button', { name: 'Save: Workload rebalancing for Deposit Account Services', exact: true }).click()
  await expect(card.getByText('Intervention logged: Workload rebalancing for Deposit Account Services.', { exact: true })).toBeVisible()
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
    await card.getByRole('button', { name: 'Remove this log: Workload rebalancing for Deposit Account Services', exact: true }).click()
    await card.getByRole('button', { name: `Remove ${id}`, exact: true }).click()
    // X6: a page's "Reload the page ..." goes, as the refusal's link already opens the entry as it is now.
    const refusal = card.getByRole('alert').filter({ hasText: error.replace(' Reload the page to see it as it is now.', '') })
    await expect(refusal).toBeFocused()
    await expect(refusal).not.toContainText('Reload the page')
    // Its one link opens the entry.
    await expect(refusal.getByRole('link')).toHaveCount(1)
    await expect(refusal.getByRole('link', { name: `Open ${id}`, exact: true })).toHaveAttribute('href', `/interventions/${id}`)
    // Still logged, and Remove this log is offered again.
    await expect(card.getByRole('button', { name: 'Remove this log: Workload rebalancing for Deposit Account Services', exact: true })).toBeVisible()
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
  await card.getByRole('button', { name: 'Save: Workload rebalancing for Deposit Account Services', exact: true }).click()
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
  await cardOf(page).first().getByRole('button', { name: 'Save: Workload rebalancing for Deposit Account Services', exact: true }).click()
  await expect(widget(page).getByText('Intervention logged: Workload rebalancing for Deposit Account Services.', { exact: true })).toBeVisible()
  const model = countModelCalls(page)

  await widget(page).getByRole('button', { name: 'Same for another team: Workload rebalancing for Deposit Account Services', exact: true }).click()
  const picker = widget(page).getByRole('group', { name: 'Same for another team', exact: true })
  const team = picker.getByLabel('Team')
  await expect(team).toBeFocused()
  // The manager's other team only: the card's own team is not offered.
  expect(await team.locator('option').allTextContents()).toEqual(['Mortgage Servicing'])
  await axeAtBothSizes(page)
  // Cancel gives focus back to the button that opened it.
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(widget(page).getByRole('button', { name: 'Same for another team: Workload rebalancing for Deposit Account Services', exact: true })).toBeFocused()

  await widget(page).getByRole('button', { name: 'Same for another team: Workload rebalancing for Deposit Account Services', exact: true }).click()
  const made = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/actions' && r.request().method() === 'POST')
  await widget(page).getByRole('button', { name: 'Prepare the card', exact: true }).click()
  expect((await made).status()).toBe(201)
  const second = widget(page).getByRole('group', { name: 'Log this intervention?', exact: true }).last()
  await expect(second.getByText('Workload rebalancing for Mortgage Servicing', { exact: true })).toBeVisible()
  await expect(second).toBeFocused()
  await expect(second.locator('dt:text-is("Start date") + dd')).toHaveText(formatLongDate(today))
  await second.getByRole('button', { name: 'Save: Workload rebalancing for Mortgage Servicing', exact: true }).click()
  await expect(second.getByText('Intervention logged: Workload rebalancing for Mortgage Servicing.', { exact: true })).toBeVisible()
  await expect.poll(() => logged.length).toBe(2)
  expect(sent).toEqual([SENTENCE])
  expect(model).toEqual([])
})

test('a manager’s description naming two teams gets the one-team rule and the Log form, and the box keeps logging', async ({ page }) => {
  await begin(page, 'sam')
  allowed.statuses.add('400 /api/ask/log-request')
  const two = WORKLOAD({ teamIds: ['C', 'G'] })
  await serveFill(page, () => two)
  await describe(page, 'Mortgage Servicing and Deposit Account Services start workload rebalancing today.')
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
  await describe(page, 'Deposit Account Services starts workload rebalancing on Monday.')
  const question = widget(page).getByRole('group', { name: `Today is ${formatLongDate(today)}. Which start date do you mean?`, exact: true })
  await expect(question.getByRole('button')).toHaveText([`${formatLongDate(today)} (today)`, formatLongDate(monday)])
  await expect(cardOf(page)).toHaveCount(0)
  await axeAtBothSizes(page)
  await question.getByRole('button', { name: formatLongDate(monday), exact: true }).click()
  await expect(cardOf(page)).toBeFocused()
  expect(chosen).toBe(monday)
  await expect(cardOf(page).locator('dt:text-is("Start date") + dd')).toHaveText(formatLongDate(monday))
  await expect(question).toHaveCount(0)
  await cardOf(page).getByRole('button', { name: 'Cancel: Workload rebalancing for Deposit Account Services', exact: true }).click()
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
  await describe(page, 'Deposit Account Services starts workload rebalancing on Monday.')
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
  await expect(page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Deposit Account Services', exact: true })).toHaveAttribute('aria-pressed', 'true')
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
  await page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Deposit Account Services', exact: true }).click()
  await page.getByLabel('Start date').fill(addDays(today, 3))
  await page.getByRole('button', { name: 'Save intervention' }).click()
  await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
  await expect.poll(() => logged.length).toBe(1)
  const [id] = logged

  const remove = page.getByRole('button', { name: 'Remove this log', exact: true })
  await remove.click()
  const confirm = page.getByRole('group', { name: `Remove ${id}, Coaching on Deposit Account Services?`, exact: true })
  await expect(confirm.getByRole('button', { name: `Remove ${id}`, exact: true })).toBeFocused()
  await axeAtBothSizes(page, 'main')
  await confirm.getByRole('button', { name: 'Keep it', exact: true }).click()
  await expect(remove).toBeFocused()
  expect((await page.request.get(`/api/interventions/${id}`)).status()).toBe(200)

  allowed.statuses.add(`404 /api/interventions/${id}`)
  await remove.click()
  await page.getByRole('button', { name: `Remove ${id}`, exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Log removed' })).toBeVisible()
  await expect(page.getByText(`Removed: ${id} (Coaching, Deposit Account Services). It no longer counts, and a record of the removal is kept.`, { exact: true })).toBeFocused()
  expect((await page.request.get(`/api/interventions/${id}`)).status()).toBe(404)
  await axeAtBothSizes(page, 'main')
})

/** A card's field by its label. */
const field = (card: Locator, label: string) => card.locator(`dt:text-is("${label}") + dd`)

test('a field Loopy read is tagged so and named on a Check: line, and the others say where they came from (I3)', async ({ page }) => {
  await begin(page, 'sam')
  // The fill's tags, as tests/integration/log-request.test.ts pins them: a type read from words that do not name it, a
  // team said, a start date the asker chose.
  const source: Record<string, FieldSource> = { Intervention: 'reading', Team: 'text', 'Start date': 'pick' }
  await page.route(
    (url) => url.pathname === '/api/ask/log-request',
    async (route) => {
      const { action } = (await (await page.request.post('/api/ask/actions', { data: { kind: 'log', input: WORKLOAD() } })).json()) as { action: PendingActionDto }
      action.preview.rows = action.preview.rows.map((r) => (source[r.label] ? { ...r, source: source[r.label] } : r))
      return route.fulfill({ status: 201, json: { kind: 'card', action, note: NOTE, readBy: 'fill' } })
    },
  )
  await describe(page, 'Deposit Account Services shares out the heavy cases from today.')
  const card = cardOf(page)
  await expect(card.getByText('Check: Intervention.', { exact: true })).toBeVisible()
  await expect(field(card, 'Intervention')).toContainText('Loopy’s reading')
  await expect(field(card, 'Team')).toContainText('from your words')
  await expect(field(card, 'Start date')).toContainText('your choice')
  // A default says so in its own value, and the rules' date carries no tag.
  await expect(field(card, 'Owner')).toHaveText('Manager')
  await expect(field(card, 'Done means')).toHaveText(meta.menu.find((m) => m.type === 'Workload rebalancing')!.definitionOfDone)
  // Only the rules' own reading says it was theirs.
  await expect(widget(page).getByText(NOTE, { exact: true })).toBeVisible()
  await expect(widget(page).getByText(/^Read by fixed rules/)).toHaveCount(0)
  await axeAtBothSizes(page)
  await card.getByRole('button', { name: 'Cancel: Workload rebalancing for Deposit Account Services', exact: true }).click()
})

test('a date tapped for several interventions makes each card, and the first card takes focus, or the first refusal when none was made (B2)', async ({ page }) => {
  await begin(page, 'sam')
  let picks = 0
  const refused = (title: string) => ({ kind: 'refused', title, error: 'Choose an active menu option or Other.', form: '/log', formState: {} })
  const make = async (type: string) => ((await (await page.request.post('/api/ask/actions', { data: { kind: 'log', input: WORKLOAD({ type }) } })).json()) as { action: PendingActionDto }).action
  await page.route(
    (url) => url.pathname === '/api/ask/log-request',
    async (route) => {
      const body = route.request().postDataJSON() as { text?: string }
      if (body.text) return route.fulfill({ json: { kind: 'clarify', question: 'Which start date do you mean?', choices: [{ startDate: today, label: 'Today' }], pick: 'p', note: NOTE, readBy: 'fill' } })
      if (++picks === 2) return route.fulfill({ json: { kind: 'cards', items: [refused('Coaching'), refused('Recognition routine')], note: NOTE, readBy: 'fill' } })
      const items = [refused('Coaching'), { kind: 'card', action: await make('Workload rebalancing') }, { kind: 'card', action: await make('Recognition routine') }]
      return route.fulfill({ status: 201, json: { kind: 'cards', items, note: NOTE, readBy: 'fill' } })
    },
  )
  await describe(page, 'Deposit Account Services starts three things on Monday.')
  await widget(page).getByRole('button', { name: 'Today', exact: true }).click()
  await expect(cardOf(page).filter({ hasText: 'Workload rebalancing for Deposit Account Services' })).toBeFocused()
  await expect(cardOf(page)).toHaveCount(2)
  const coaching = widget(page).getByRole('alert').filter({ hasText: 'Choose an active menu option or Other.' })
  await expect(coaching.getByText('Coaching', { exact: true })).toBeVisible()
  await axeAtBothSizes(page)

  await describe(page, 'Deposit Account Services starts two things on Monday.')
  const turn = widget(page).locator('article').last()
  await turn.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(turn.getByRole('alert').first()).toBeFocused()
  await expect(turn.getByRole('alert').last().getByText('Recognition routine', { exact: true })).toBeVisible()
  expect(logged).toEqual([])
})

// N1, B2, B4 and B5 as the server reads them: fixed rules read these sentences whole, with no model call. On the server
// with an invalid AI key, so a sentence the rules did not read could reach no working model either, and each reply must
// say the rules read it.
test.describe('requests read by fixed rules', () => {
  test.use({ baseURL: 'http://localhost:3101' })

  /** "November 16": a date as people say it, which the rules read on the app's clock. */
  const spoken = (date: string) => formatLongDate(date).replace(/^\w+, /, '').replace(/, \d{4}$/, '')

  /** Sends a description the rules must read whole, and resolves once the reply is drawn. */
  async function byRules(page: Page, text: string) {
    const reply = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
    await describe(page, text)
    expect(((await (await reply).json()) as { readBy?: string }).readBy, text).toBe('rules')
  }

  /** Logs a plan straight away, as the Log page would, so a request can meet it as a duplicate; removed after the test. */
  async function logNow(page: Page, team: string, startDate: string) {
    const saved = await page.request.post('/api/interventions', { data: { teamIds: [team], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate, owner: 'Manager', checkInWeeks: 4 } })
    expect(saved.status()).toBe(201)
    const [{ id }] = ((await saved.json()) as { created: { id: string }[] }).created
    logged.push(id)
    return id
  }

  test('a cancelled card asks once what was wrong and sends only the reason, and Tell reviewers sends it to them; a saved one appears in What I changed through Loopy (I6, I4)', async ({ page }) => {
    await begin(page, 'sam')
    const events: unknown[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/events') events.push(r.postDataJSON())
    })
    await byRules(page, 'Log weekly one-on-ones for Deposit Account Services from next Monday.')
    const card = cardOf(page)
    await card.getByRole('button', { name: 'Cancel: Weekly one-on-ones for Deposit Account Services', exact: true }).click()
    const why = card.getByRole('group', { name: 'What was wrong? (optional)', exact: true })
    await expect(why.getByRole('button')).toHaveCount(4)
    await axeAtBothSizes(page)
    await why.getByRole('button', { name: 'Team was wrong: Weekly one-on-ones for Deposit Account Services', exact: true }).click()
    await expect(why.getByRole('status')).toHaveText('Noted: Team. Reviewers see only a count.')
    await expect.poll(() => events).toContainEqual({ event: 'action_cancel_reason', kind: 'log', reason: 'team' })
    // Sending it to reviewers is its own labelled choice, which says it notifies them and shows its outcome (I6, I4).
    const tell = card.getByRole('button', { name: 'Tell reviewers: Weekly one-on-ones for Deposit Account Services', exact: true })
    await expect(tell).toHaveAccessibleDescription('Sends this card to the reviewers’ list and notifies them.')
    await tell.click()
    await expect(card.getByRole('status').filter({ hasText: 'Sent.' })).toHaveText('Sent. Reviewers will look at this card in their list.')
    await expect(tell).toHaveCount(0)
    // No saved change yet: no list to open.
    await expect(widget(page).getByRole('button', { name: 'What I changed through Loopy', exact: true })).toHaveCount(0)
    await byRules(page, 'Log weekly one-on-ones for Deposit Account Services from November 20.')
    const saved = cardOf(page).last()
    await saved.getByRole('button', { name: 'Save: Weekly one-on-ones for Deposit Account Services', exact: true }).click()
    await expect(saved.getByText('Intervention logged: Weekly one-on-ones for Deposit Account Services.', { exact: true })).toBeVisible()
    await widget(page).getByRole('button', { name: 'What I changed through Loopy', exact: true }).click()
    const open = widget(page).getByRole('link', { name: 'Open Weekly one-on-ones for Deposit Account Services', exact: true })
    await expect(open).toHaveAttribute('href', `/interventions/${logged.at(-1)}`)
    // A log's removal stays on its own card, which names every entry first (H3).
    await expect(widget(page).getByRole('button', { name: /^Undo: Weekly one-on-ones/ })).toHaveCount(0)
    await axeAtBothSizes(page)
  })

  test('while reviewers pause Loopy’s actions, a Save already sent is refused and every card still shown says so with Save off; Edit in the form still opens the form (I5, I6)', { annotation: { type: 'expect-4xx' } }, async ({ page, playwright, baseURL }) => {
    await begin(page, 'sam')
    const events: unknown[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/events') events.push(r.postDataJSON())
    })
    const reviewer = await playwright.request.newContext({ baseURL })
    expect((await reviewer.post('/api/auth/login', { data: { email: ACCOUNT.morgan.email, password: ACCOUNT.morgan.password } })).ok()).toBe(true)
    await reviewer.post('/api/auth/accept-notice', { data: {} })
    try {
      await byRules(page, `Log weekly one-on-ones for Deposit Account Services from ${spoken(addDays(today, 24))}.`)
      await byRules(page, `Log weekly one-on-ones for Deposit Account Services from ${spoken(addDays(today, 25))}.`)
      const [first, second] = [cardOf(page).first(), cardOf(page).last()]
      const save = (card: Locator) => card.getByRole('button', { name: 'Save: Weekly one-on-ones for Deposit Account Services', exact: true })
      await expect(save(second)).toBeEnabled()
      expect((await reviewer.patch('/api/reviewer-modes', { data: { pauseActions: true } })).ok()).toBe(true)
      // This browser has not heard of the pause yet: the server refuses the Save, and nothing is saved.
      await save(first).click()
      await expect(first.getByRole('alert')).toContainText(ACTIONS_PAUSED)
      // The refusal brings the pause to the card still shown: Save is off and says why; Cancel and the form stay.
      await expect(save(second)).toBeDisabled()
      await expect(save(second)).toHaveAccessibleDescription(ACTIONS_PAUSED)
      await expect(second.getByText(ACTIONS_PAUSED, { exact: true })).toBeVisible()
      await expect(second.getByRole('button', { name: 'Cancel: Weekly one-on-ones for Deposit Account Services', exact: true })).toBeEnabled()
      await axeAtBothSizes(page)
      expect(logged).toEqual([])
      await second.getByRole('link', { name: 'Edit in the form', exact: true }).click()
      await expect(page).toHaveURL(/\/log\?/)
      await expect.poll(() => events).toContainEqual({ event: 'action_edited', kind: 'log' })
    } finally {
      await reviewer.patch('/api/reviewer-modes', { data: { pauseActions: false } })
      await reviewer.dispose()
    }
  })

  test('a plain request makes the card with no AI, each field saying where it came from, and Loopy says what it can do (N1, I3, N3)', async ({ page }) => {
    await begin(page, 'sam')
    await openLoopy(page)
    // X15: what Loopy can do is one tap away, under the greeting.
    await widget(page).locator('summary', { hasText: 'What I can do' }).click()
    await expect(widget(page).getByText('For your teams I can also record check-ins and prepare log entries for you to check. Nothing changes until you confirm.', { exact: false })).toBeVisible()
    await byRules(page, 'Log weekly one-on-ones for Deposit Account Services from next Monday.')
    await expect(widget(page).getByText(`Read by fixed rules, with no AI. ${NOTE}`, { exact: true })).toBeVisible()
    const card = cardOf(page)
    await expect(field(card, 'Intervention')).toContainText('Weekly one-on-ones')
    await expect(field(card, 'Intervention')).toContainText('from your words')
    await expect(field(card, 'Team')).toContainText('from your words')
    // The words the date was read from show on this live card only.
    await expect(field(card, 'Start date')).toContainText('from your words: “next Monday”')
    await expect(field(card, 'Focus item')).toHaveText(`${measureName('Q05')} (menu default)`)
    await expect(field(card, 'Owner')).toHaveText('Manager (default)')
    // Nothing here was Loopy's reading, so there is nothing to check first.
    await expect(card.getByText(/^Check:/)).toHaveCount(0)
    await axeAtBothSizes(page)
    await card.getByRole('button', { name: 'Cancel: Weekly one-on-ones for Deposit Account Services', exact: true }).click()
    await expect(card.getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
  })

  test('a site named in words becomes one card for its teams, each with its verdict date, a privacy reason or the entry it already runs (B4, B5)', async ({ page }) => {
    await begin(page, 'jordan')
    const start = addDays(today, 10)
    const id = await logNow(page, 'G', start)
    await byRules(page, `Coaching for every team in Ashford Center from ${spoken(start)}.`)
    const card = cardOf(page)
    await expect(card.getByText('Coaching for 11 teams', { exact: true })).toBeVisible()
    // The teams code listed for the site, to check before Save; the one already running the plan is not among them.
    await expect(card.getByText('Check: Teams.', { exact: true })).toBeVisible()
    await expect(field(card, 'Teams')).toContainText('from the group you named')
    await expect(field(card, 'Teams').getByRole('listitem')).toHaveCount(11)
    await expect(field(card, 'Teams')).not.toContainText('Deposit Account Services (')
    await expect(card.getByText('Earliest verdict date by team', { exact: true })).toBeVisible()
    for (const t of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M']) await expect(field(card, teamName(t))).toHaveCount(1)
    await expect(field(card, 'Deposit Account Services')).toContainText(`(${id}). Open it to correct it instead.`)
    await expect(field(card, 'Deposit Account Services').getByRole('link', { name: `Open ${id}`, exact: true })).toHaveAttribute('href', `/interventions/${id}`)
    await expect(field(card, 'Identity Theft Response')).toHaveText(/^None: .*privacy minimum/)
    await expect(field(card, 'Retail Lending Operations')).toHaveText(/^[A-Z][a-z]+day, [A-Z][a-z]+ \d{1,2}, \d{4}$/)
    await expect(field(card, 'Retail Lending Operations').getByRole('link')).toHaveCount(0)
    await expect(card.getByRole('button', { name: 'Save: Coaching for 11 teams', exact: true })).toBeVisible()
    await axeAtBothSizes(page)
    await card.getByRole('button', { name: 'Cancel: Coaching for 11 teams', exact: true }).click()
  })

  test('several interventions in one message: a card or a refusal each, every card saved or cancelled on its own (B2)', async ({ page }) => {
    await begin(page, 'sam')
    const start = addDays(today, 14)
    const id = await logNow(page, 'C', start)
    await byRules(page, `Log coaching, a recognition routine and workload rebalancing for Mortgage Servicing from ${spoken(start)}.`)
    const refusal = widget(page).getByRole('alert').filter({ hasText: `(${id}). Open it to correct it instead.` })
    await expect(refusal.getByText('Coaching', { exact: true })).toBeVisible()
    await expect(refusal.getByRole('link', { name: `Open ${id}`, exact: true })).toHaveAttribute('href', `/interventions/${id}`)
    await expect(cardOf(page)).toHaveCount(2)
    const recognition = cardOf(page).filter({ hasText: 'Recognition routine for Mortgage Servicing' })
    const workload = cardOf(page).filter({ hasText: 'Workload rebalancing for Mortgage Servicing' })
    await expect(field(recognition, 'Start date')).toContainText(`from your words: “${spoken(start)}”`)
    await axeAtBothSizes(page)
    await recognition.getByRole('button', { name: 'Save: Recognition routine for Mortgage Servicing', exact: true }).click()
    await expect(recognition.getByText('Intervention logged: Recognition routine for Mortgage Servicing.', { exact: true })).toBeVisible()
    await expect.poll(() => logged.length).toBe(2)
    // The other card still waits for its own Save or Cancel.
    await expect(workload.getByRole('button', { name: 'Save: Workload rebalancing for Mortgage Servicing', exact: true })).toBeVisible()
    await axeAtBothSizes(page)
    await workload.getByRole('button', { name: 'Cancel: Workload rebalancing for Mortgage Servicing', exact: true }).click()
    await expect(workload.getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
    await expect.poll(() => logged.length).toBe(2)
  })
})

// B3, F10, F17: with the Log page open beside the compact window (from 1024 px), a log card's Put these in the form fills the real
// form through the page bridge, only on that tap. It asks before replacing input entered in the form, docks the window so
// it hides no field, keeps focus in Loopy and sends nothing: the page's own Save writes. Below 1024 px a link that closes
// Loopy leaves Back to Loopy on the page it opened. axe reads the whole page, with nothing set aside.
test.describe('Loopy fills the Log form beside it', () => {
  const FILLED = 'Filled the intervention, team, start date, focus item, intended outcome, owner and check-in interval in the Log form.'
  const REPLACE = 'Replace what is in the Log form with the card’s fields? Changes you have not saved will be lost.'
  const fillButton = (page: Page) => cardOf(page).last().getByRole('button', { name: 'Put these in the form: Workload rebalancing for Deposit Account Services', exact: true })
  const back = (page: Page) => page.getByRole('button', { name: 'Back to Loopy', exact: true })

  /** Requests that would save or reach the model. */
  function countWrites(page: Page) {
    const sent: string[] = []
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname
      if (r.method() !== 'GET' && (path === '/api/interventions' || path.endsWith('/confirm') || path === '/api/ask' || path === '/api/interventions/parse')) sent.push(path)
    })
    return sent
  }

  /** The Log form's parts in the window's column, which Loopy would hide wherever the page is scrolled. */
  const underLoopy = (page: Page) =>
    page.evaluate(() => {
      const w = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
      return [...document.querySelectorAll<HTMLElement>('main form :is(label, input, select, textarea, button, summary, [aria-live])')]
        .filter((el) => el.checkVisibility())
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.right > w.left && r.left < w.right
        })
        .map((el) => el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.tagName)
    })

  async function axePage(page: Page, where: string) {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const found = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), where).toEqual([])
  }

  test('Put these in the form fills the Log form beside Loopy, which docks beside it; focus stays in Loopy, nothing is sent, and the page’s Save logs it', async ({ page }) => {
    await begin(page, 'sam')
    const next = addDays(today, 7)
    await serveFill(page, () => WORKLOAD({ startDate: next, owner: 'Team member', checkInWeeks: 2 }))
    const writes = countWrites(page)
    // Away from the Log form there is nothing beside Loopy to fill.
    await describe(page)
    await expect(cardOf(page).getByRole('button', { name: /^Put these in the form/ })).toHaveCount(0)
    // From 1024 px the compact window stays open across a page change; the Log form lends its fill as it shows.
    await page.locator('a[title="Log intervention"]').click()
    await expect(page).toHaveURL(/\/log$/)
    await expect(fillButton(page)).toBeVisible()
    expect(await underLoopy(page), 'the window covers the preview before it docks').not.toEqual([])

    // By keyboard: Enter fills the form, and focus stays on the button, in Loopy; its live region says what was filled.
    await fillButton(page).focus()
    await page.keyboard.press('Enter')
    await expect(cardOf(page).getByText(FILLED, { exact: true })).toBeAttached()
    await expect(fillButton(page)).toBeFocused()
    await expect(page.getByRole('radio', { name: /^Workload rebalancing/ })).toBeChecked()
    await expect(page.getByRole('group', { name: 'Team', exact: true }).getByRole('button', { name: 'Deposit Account Services', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByLabel('Start date')).toHaveValue(next)
    await expect(page.getByRole('group', { name: 'Owner', exact: true }).getByRole('button', { name: 'Team member', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByLabel('Check-in interval')).toHaveValue('2')
    await expect(page.getByLabel('Focus item')).toHaveValue('Q03')
    await expect(page.getByLabel('Intended outcome')).toHaveValue('turnover')
    // In place: the address holds no field, and the card still waits.
    await expect(page).toHaveURL(/\/log$/)
    await expect(cardOf(page).getByRole('button', { name: 'Save: Workload rebalancing for Deposit Account Services', exact: true })).toBeVisible()
    // Docked: the page keeps clear of the window, at 1280 px and at 1024 px.
    expect(await underLoopy(page)).toEqual([])
    await axePage(page, 'docked at 1280 px')
    await page.setViewportSize({ width: 1024, height: 768 })
    expect(await underLoopy(page)).toEqual([])
    await axePage(page, 'docked at 1024 px')
    await page.setViewportSize({ width: 1280, height: 720 })
    // The bridge saved nothing and reached no model.
    expect(writes).toEqual([])
    expect(logged).toEqual([])

    // The filled form is input not saved: the page's own Save writes it, and the form's fill goes with the form.
    await page.getByRole('button', { name: 'Save intervention', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Intervention logged', exact: true })).toBeVisible()
    expect(writes).toEqual(['/api/interventions'])
    await expect.poll(() => logged.length).toBe(1)
    await expect(cardOf(page).getByRole('button', { name: /^Put these in the form/ })).toHaveCount(0)
  })

  test('a sentence typed beside the filled form changes it through the no-store fill, sent with the form’s current values only; nothing is saved', async ({ page }) => {
    await begin(page, 'sam')
    await serveFill(page, () => WORKLOAD({ checkInWeeks: 2 }))
    // The fill's reply, without the model: the form as it is, with the interval the sentence asks for.
    const parsed: { description: string; current: Record<string, unknown> }[] = []
    await page.route(
      (url) => url.pathname === '/api/interventions/parse',
      (route) => {
        const body = route.request().postDataJSON() as (typeof parsed)[number]
        parsed.push(body)
        return route.fulfill({ json: { fields: { ...body.current, check_in_weeks: 4 }, note: NOTE } })
      },
    )
    await page.goto('/log')
    await describe(page)
    await fillButton(page).click()
    await expect(page.getByLabel('Check-in interval')).toHaveValue('2')
    // Docked beside the form it filled, the box takes what to change in it.
    const box = widget(page).getByLabel('Your description', { exact: true })
    await expect(box).toHaveAttribute('placeholder', 'What to change in the Log form')
    await box.fill('Make it every 4 weeks.')
    await widget(page).getByRole('button', { name: 'Send', exact: true }).click()
    await expect(widget(page).getByText('Changed the check-in interval in the Log form.', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Check-in interval')).toHaveValue('4')
    await expect(page.getByRole('radio', { name: /^Workload rebalancing/ })).toBeChecked()
    expect(parsed).toEqual([{ description: 'Make it every 4 weeks.', current: { type: 'Workload rebalancing', other_name: null, team_ids: ['G'], start_date: today, focus_item: 'Q03', intended_outcome: 'turnover', owner: 'Manager', check_in_weeks: 2 } }])
    expect(logged).toEqual([])
    await axePage(page, 'the form changed by a sentence at 1280 px')
  })

  test('Put these in the form asks before it replaces input entered in the form, and leaves the form as it was when the reader says no', async ({ page }) => {
    await begin(page, 'sam')
    await serveFill(page, () => WORKLOAD({ checkInWeeks: 2 }))
    await page.goto('/log')
    await page.getByLabel('Check-in interval').selectOption('3')
    await describe(page)
    const asked: string[] = []
    page.once('dialog', (d) => {
      asked.push(d.message())
      void d.dismiss()
    })
    await fillButton(page).click()
    await expect.poll(() => asked).toEqual([REPLACE])
    await expect(page.getByLabel('Check-in interval')).toHaveValue('3')
    await expect(page.getByRole('radio', { name: /^Workload rebalancing/ })).not.toBeChecked()
    await expect(cardOf(page).getByText(FILLED, { exact: true })).toHaveCount(0)
    page.once('dialog', (d) => {
      asked.push(d.message())
      void d.accept()
    })
    await fillButton(page).click()
    await expect(page.getByLabel('Check-in interval')).toHaveValue('2')
    await expect(page.getByRole('radio', { name: /^Workload rebalancing/ })).toBeChecked()
    expect(asked).toEqual([REPLACE, REPLACE])
    await expect(cardOf(page).getByText(FILLED, { exact: true })).toBeAttached()
  })

  test('Put these in the form shows only where the form is beside Loopy: never over the expanded view, below 1024 px or on a phone, where Edit in the form hands off', async ({ page }) => {
    await begin(page, 'sam')
    await serveFill(page, () => WORKLOAD())
    await page.goto('/log')
    await describe(page)
    await expect(fillButton(page)).toBeVisible()
    await widget(page).getByRole('button', { name: 'Expand', exact: true }).click()
    await expect(fillButton(page)).toHaveCount(0)
    await widget(page).getByRole('button', { name: 'Collapse', exact: true }).click()
    await expect(fillButton(page)).toBeVisible()
    for (const size of [{ width: 800, height: 900 }, SIZES[1]]) {
      await page.setViewportSize(size)
      await openLoopy(page)
      await expect(cardOf(page).last()).toBeVisible()
      await expect(fillButton(page)).toHaveCount(0)
      await expect(cardOf(page).last().getByRole('link', { name: 'Edit in the form' })).toBeVisible()
      await axePage(page, `the card at ${size.width} px`)
    }
  })

  for (const size of [{ width: 800, height: 900 }, SIZES[1]])
    test(`below 1024 px, a link in Loopy leaves Back to Loopy on the page it opens, which brings Loopy back at the card (${size.width} px)`, async ({ page }) => {
      await page.setViewportSize(size)
      await begin(page, 'sam')
      await serveFill(page, () => WORKLOAD())
      await describe(page)
      await expect(back(page)).toHaveCount(0)
      await cardOf(page).getByRole('link', { name: 'Edit in the form' }).click()
      await expect(page).toHaveURL(/\/log\?/)
      await expect(widget(page)).toBeHidden()
      await expect(back(page)).toBeVisible()
      // The page change places focus as ever (A11Y-01); the chip waits in Tab order.
      await expect(page.locator('main h1')).toBeFocused()
      await axePage(page, `Back to Loopy at ${size.width} px`)
      await back(page).focus()
      await page.keyboard.press('Enter')
      await expect(widget(page)).toBeFocused()
      await expect(cardOf(page)).toBeInViewport()
      await expect(back(page)).toHaveCount(0)
      // Closed by the reader, Loopy offers no way back: the launcher opens it.
      await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
      await expect(widget(page)).toBeHidden()
      await expect(back(page)).toHaveCount(0)
    })
})
