// Slice S7b in the browser, with no live model: a correction by sentence (H2) shows its values before and after with the
// rules' lock line, saves only on Save correction and comes back with Change it back; a stop saved today (H4) is undone
// from the entry's lasting Undo the stop, which asks first and is never in the toast (WCAG 2.2.1), or from Loopy's card;
// after a quarter add the page refuses it. Loopy's cards are made as a model's proposal makes them (the kind's own checks
// and preview, owned by this browser's session, through the one insert every card ends in), and the answer carrying them is
// served in the browser. Every new state passes axe at a computer's and a phone's width. The end-to-end database goes back
// to its original data afterwards.
import { createHash, randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import type { InterventionDetailDto, InterventionsDto, MetaDto, PendingActionDto } from '../../shared/api'
import { lockNote } from '../../shared/corrections'
import { addDays, formatDate, formatLongDate } from '../../shared/dates'
import { E2E_DATABASE_URL } from '../../scripts/test-databases'
import { ACCOUNT, expect, signIn, test } from './fixtures'
import { askQuestion } from './helpers'

type Entry = InterventionsDto['interventions'][number]
const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
/** The code's words on an action turn (SM). */
const MADE = 'Check the card: nothing changes until you confirm it.'
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T
const detail = (page: Page, id: string) => get<InterventionDetailDto>(page, `/api/interventions/${id}`)
const undoButton = (page: Page, e: Entry) => page.getByRole('button', { name: `Undo the stop: ${e.typeLabel} on ${e.teamName}`, exact: true })
const asking = (page: Page, e: Entry) => page.getByRole('group', { name: `Undo the stop on ${e.id}, ${e.typeLabel} on ${e.teamName}?`, exact: true })

/** Sam's running entries from the original data, not "Other"; each test leaves them running, so the next can use them. */
async function entries(page: Page) {
  const list = (await get<InterventionsDto>(page, '/api/interventions')).interventions.filter((x) => x.status === 'Active' && x.checkInsOpen && !x.loggedDuringUse && x.type !== 'Other')
  expect(list.length, 'two running entries').toBeGreaterThanOrEqual(2)
  return list
}

/**
 * axe on `include`; on a page the sticky header and the closed Loopy launcher stand aside meanwhile, as in
 * quarter-rhythm.spec.ts: they float over whatever the scroll has put under them.
 */
async function axe(page: Page, include: string, label: string) {
  const onPage = include !== '[role="dialog"]'
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const aside = (hidden: boolean) =>
    page.evaluate((hidden) => {
      for (const el of document.querySelectorAll<HTMLElement>('header.sticky.top-0.z-30, button[title="Open Loopy"]')) el.style.visibility = hidden ? 'hidden' : ''
    }, hidden)
  if (onPage) await aside(true)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const found = (await new AxeBuilder({ page }).include(include).withTags(WCAG).analyze()).violations
  if (onPage) await aside(false)
  expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), label).toEqual([])
}

/** Loopy's window at both widths, opened again where a width change closed it; the card keeps its state meanwhile. */
async function axeLoopy(page: Page, state: string) {
  for (const size of SIZES) {
    await page.setViewportSize(size)
    if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
    await axe(page, '[role="dialog"]', `${state} at ${size.width} px`)
  }
  await page.setViewportSize(SIZES[0])
}

/** A card as a model's proposal makes it (SM), owned by this browser's session, as Sam. */
async function modelCard(page: Page, kind: string, payload: unknown, gate: Record<string, string>) {
  const { createDb } = await import('../../server/db')
  const { Services } = await import('../../server/services')
  const { insertAction } = await import('../../server/agent/pending')
  const { loadAuthUser } = await import('../../server/auth')
  const { config } = await import('../../server/env')
  const { unavailableLlm } = await import('../helpers/fake-llm')
  // express-session's cookie is "s:<id>.<signature>"; a card's owner is the hash of the id (contract section A).
  const cookie = decodeURIComponent((await page.context().cookies()).find((c) => c.name === 'impactloop.sid')!.value)
  const sessionHash = createHash('sha256').update(cookie.slice(2, cookie.lastIndexOf('.'))).digest('hex')
  const db = createDb(E2E_DATABASE_URL)
  try {
    const user = (await loadAuthUser(db, (await db.user.findUniqueOrThrow({ where: { email: ACCOUNT.sam.email } })).id))!
    const made = await insertAction(new Services(db, config(), unavailableLlm()), { user, sessionHash, visit: null }, kind, payload, 'model', gate)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return (made.body as { action: PendingActionDto }).action
  } finally {
    await db.$disconnect()
  }
}

let answerId = 970_000
/** Serves the answer that carries the card for the next question, as the server sends an action turn's reply. */
async function serveCard(page: Page, words: string, action: PendingActionDto, teamId: string) {
  const answer = { id: ++answerId, conversationId: randomUUID(), question: words, answerType: 'general', restatement: null, explanation: MADE, explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', synthetic: true, fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: action.id, kind: action.kind, targetTeams: [teamId], preview: action.preview } }
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
}

test.describe.serial('S7b: correct by sentence with Change it back, and undo a stop until the next quarter', () => {
  let admin: APIRequestContext

  test.beforeAll(async ({ playwright }, info) => {
    admin = await playwright.request.newContext({ baseURL: info.project.use.baseURL })
    const riley = ACCOUNT.riley
    expect((await admin.post('/api/auth/login', { data: { email: riley.email, password: riley.password } })).ok()).toBe(true)
    await admin.post('/api/auth/accept-notice', { data: {} })
  })
  // The end-to-end database goes back to its original data for every later spec.
  test.afterAll(async () => {
    expect((await admin.post('/api/admin/reset', { data: { confirm: 'RESET' } })).ok()).toBe(true)
    await admin.dispose()
  })
  test.beforeEach(async ({ page }) => {
    await signIn(page, 'sam')
  })

  test('a correction by sentence shows before and after with the lock line, saves only on Save correction, and Change it back puts it back (H2)', async ({ page }) => {
    const iv = (await entries(page))[0]
    const start = addDays(iv.startDate, -7)
    const owner = iv.owner === 'Manager' ? 'Team member' : 'Manager'
    const action = await modelCard(page, 'correct', { interventionIds: [iv.id], changes: { startDate: start, owner }, from: { startDate: iv.startDate, owner: iv.owner } }, { intervention: 'text', team: 'text', startDate: 'text', owner: 'text' })
    const words = `Fix ${iv.id}: it really started ${formatLongDate(start)}, owned by ${owner === 'Manager' ? 'the manager' : 'a team member'}.`
    await serveCard(page, words, action, iv.teamId)
    await askQuestion(page, words)

    const title = `${iv.id}, ${iv.type} on ${iv.teamName}`
    const card = widget(page).getByRole('group', { name: 'Save this correction?', exact: true })
    await expect(card.getByText(title, { exact: true })).toBeVisible()
    await expect(card.locator('dt:text-is("Start date") + dd')).toHaveText(`${formatLongDate(iv.startDate)} → changes to ${formatLongDate(start)}`)
    await expect(card.locator('dt:text-is("Owner") + dd')).toHaveText(`${iv.owner} → changes to ${owner}`)
    // Logged long ago, so the rules' lock line says what the assessment keeps.
    const lock = lockNote(['start date'], false)
    await expect(card.getByText(lock, { exact: true })).toBeVisible()
    await expect(card.getByRole('link', { name: 'Edit in the form', exact: true })).toHaveAttribute('href', `/interventions/${iv.id}?panel=correct`)
    await expect(card.getByRole('button', { name: `Cancel: ${title}`, exact: true })).toBeVisible()
    expect((await detail(page, iv.id)).intervention.startDate, 'nothing saved before Save correction').toBe(iv.startDate)
    await axeLoopy(page, 'correction card')

    await card.getByRole('button', { name: `Save correction: ${title}`, exact: true }).click()
    await expect(card.locator('p', { hasText: `Correction saved. The change history keeps the earlier values. ${lock}` })).toBeFocused()
    expect((await detail(page, iv.id)).intervention).toMatchObject({ startDate: start, owner })
    const changeBack = card.getByRole('button', { name: `Change it back: ${title}`, exact: true })
    await axeLoopy(page, 'correction receipt')

    await changeBack.click()
    await expect(card.locator('p', { hasText: `Changed back: ${iv.id} has its earlier values again. The change history keeps both steps.` })).toBeFocused()
    await expect(changeBack).toHaveCount(0)
    const after = await detail(page, iv.id)
    expect(after.intervention).toMatchObject({ startDate: iv.startDate, owner: iv.owner })
    // The history keeps both steps, each a correction: the change, then the change back.
    const steps = after.history.slice(-4).map((h) => [h.kind, h.field, h.from, h.to].join(' '))
    expect(steps.slice(0, 2).sort()).toEqual([`correct owner ${iv.owner} ${owner}`, `correct startDate ${iv.startDate} ${start}`])
    expect(steps.slice(2).sort()).toEqual([`correct owner ${owner} ${iv.owner}`, `correct startDate ${start} ${iv.startDate}`])
    await axeLoopy(page, 'changed back')
  })

  test('a double click on Change it back sends one request and puts the values back once (gap-11)', async ({ page }) => {
    const iv = (await entries(page))[1]
    const owner = iv.owner === 'Manager' ? 'Team member' : 'Manager'
    const action = await modelCard(page, 'correct', { interventionIds: [iv.id], changes: { owner }, from: { owner: iv.owner } }, { intervention: 'text', team: 'text', owner: 'text' })
    const words = `Fix ${iv.id}: it is owned by ${owner === 'Manager' ? 'the manager' : 'a team member'}.`
    await serveCard(page, words, action, iv.teamId)
    await askQuestion(page, words)
    const title = `${iv.id}, ${iv.type} on ${iv.teamName}`
    const card = widget(page).getByRole('group', { name: 'Save this correction?', exact: true })
    await card.getByRole('button', { name: `Save correction: ${title}`, exact: true }).click()
    const changeBack = card.getByRole('button', { name: `Change it back: ${title}`, exact: true })
    await expect(changeBack).toBeVisible()
    const sent: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/undo')) sent.push(r.url())
    })
    await changeBack.dblclick()
    await expect(card.locator('p', { hasText: `Changed back: ${iv.id} has its earlier values again.` })).toBeVisible()
    expect(sent).toHaveLength(1)
    const after = await detail(page, iv.id)
    expect(after.intervention.owner).toBe(iv.owner)
    // One change, one change back.
    expect(after.history.filter((h) => h.field === 'owner').map((h) => [h.from, h.to])).toEqual([
      [iv.owner, owner],
      [owner, iv.owner],
    ])
  })

  test('a stop saved on the page is undone from its lasting Undo the stop, which asks first and is never in the toast (H4)', async ({ page }) => {
    const iv = (await entries(page))[1]
    await page.goto(`/interventions/${iv.id}`)
    await expect(undoButton(page, iv)).toHaveCount(0)
    await page.getByRole('button', { name: 'Stop intervention', exact: true }).click()
    await expect(page.getByText('A stop can be undone only until the next quarter is added.', { exact: false })).toBeVisible()
    await page.getByRole('button', { name: 'Confirm stop', exact: true }).click()

    // The toast says it stopped and holds nothing but Dismiss; Undo the stop stays on the result after it goes.
    const toast = page.getByRole('status').filter({ hasText: /^Stopped on / })
    await expect(toast).toBeVisible()
    await expect(toast.getByRole('button')).toHaveCount(1)
    await expect(toast.getByRole('button', { name: 'Dismiss', exact: true })).toBeVisible()
    await expect(undoButton(page, iv)).toBeVisible()
    await expect(toast).toHaveCount(0, { timeout: 10_000 })
    await expect(undoButton(page, iv)).toBeVisible()
    const { stopUndo } = await detail(page, iv.id)
    expect(stopUndo).toMatch(/^(Its later check-ins come back|No check-ins come back)/)

    // At each width: the button, then its question, which Escape or Keep it stopped leaves for the button again.
    for (const size of SIZES) {
      await page.setViewportSize(size)
      await expect(undoButton(page, iv)).toBeVisible()
      await axe(page, 'main', `Undo the stop at ${size.width} px`)
      await undoButton(page, iv).click()
      await expect(asking(page, iv).getByRole('button', { name: 'Undo the stop', exact: true })).toBeFocused()
      await expect(asking(page, iv).getByText(stopUndo!, { exact: true })).toBeVisible()
      await axe(page, 'main', `asking at ${size.width} px`)
      await page.keyboard.press('Escape')
      await expect(undoButton(page, iv)).toBeFocused()
    }
    await page.setViewportSize(SIZES[0])
    await undoButton(page, iv).click()
    await asking(page, iv).getByRole('button', { name: 'Keep it stopped', exact: true }).click()
    await expect(undoButton(page, iv)).toBeFocused()
    expect((await detail(page, iv.id)).intervention.status, 'nothing undone before Undo the stop').toBe('Stopped')

    await undoButton(page, iv).click()
    await asking(page, iv).getByRole('button', { name: 'Undo the stop', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: `Stop undone: ${iv.typeLabel} on ${iv.teamName} (${iv.id}) runs again; its history shows both steps.` })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop intervention', exact: true })).toBeVisible()
    await expect(undoButton(page, iv)).toHaveCount(0)
    // The button went, so focus is on the result's title, which no longer reads Stopped.
    await expect(page.locator('h2:focus')).toHaveCount(1)
    const after = await detail(page, iv.id)
    expect(after.intervention.status).toBe('Active')
    expect(after.history.slice(-2).map((h) => h.kind)).toEqual(['stop', 'unstop'])
    await page.locator('summary', { hasText: 'Change history' }).click()
    await expect(page.getByText(/^Stop undone · /)).toBeVisible()
    await axe(page, 'main', 'stop undone')
  })

  test('Loopy’s card undoes a stop saved today, with no Undo of its own (H4)', async ({ page }) => {
    const iv = (await entries(page))[0]
    const stopped = await page.request.post(`/api/interventions/${iv.id}/stop`, { data: {} })
    expect(stopped.ok()).toBe(true)
    const { stoppedDate } = (await stopped.json()) as { stoppedDate: string }
    const { stopUndo } = await detail(page, iv.id)
    const action = await modelCard(page, 'stop.undo', { interventionId: iv.id }, { intervention: 'text', team: 'text' })
    const words = `Undo the stop on ${iv.id}.`
    await serveCard(page, words, action, iv.teamId)
    await askQuestion(page, words)

    const title = `${iv.id}, ${iv.type} on ${iv.teamName}`
    const card = widget(page).getByRole('group', { name: 'Undo the stop?', exact: true })
    await expect(card.getByText(title, { exact: true })).toBeVisible()
    await expect(card.locator('dt:text-is("Stop date") + dd')).toHaveText(`${formatLongDate(stoppedDate)} → changes to None: it runs again`)
    await expect(card.getByText(stopUndo!, { exact: true })).toBeVisible()
    await expect(card.getByText('This cannot be undone.', { exact: true })).toBeVisible()
    expect((await detail(page, iv.id)).intervention.status, 'nothing undone before Undo the stop').toBe('Stopped')
    await axeLoopy(page, 'stop undo card')

    await card.getByRole('button', { name: `Undo the stop: ${title}`, exact: true }).click()
    await expect(card.locator('p', { hasText: `Stop undone: ${iv.typeLabel} on ${iv.teamName} (${iv.id}) runs again; its history shows both steps.` })).toBeFocused()
    await expect(card.getByRole('button')).toHaveCount(0)
    expect((await detail(page, iv.id)).intervention.status).toBe('Active')
    await axeLoopy(page, 'stop undone')
  })

  test('once a quarter is added, Undo the stop is refused with the rule, and the page offers it no more (H4)', async ({ page }, info) => {
    info.annotations.push({ type: 'expect-4xx' })
    const iv = (await entries(page))[1]
    expect((await page.request.post(`/api/interventions/${iv.id}/stop`, { data: {} })).ok()).toBe(true)
    await page.goto(`/interventions/${iv.id}`)
    await expect(undoButton(page, iv)).toBeVisible()
    // An administrator adds the next quarter while this page stays open.
    const added = await admin.post('/api/admin/quarters/next', { data: {} })
    expect(added.ok(), await added.text()).toBe(true)
    const today = (await get<MetaDto>(page, '/api/meta')).currentDate
    const refusal = `Only stops saved on the current date (${formatDate(today)}) can be undone.`
    for (const size of SIZES) {
      await page.setViewportSize(size)
      await undoButton(page, iv).click()
      await asking(page, iv).getByRole('button', { name: 'Undo the stop', exact: true }).click()
      await expect(asking(page, iv).getByRole('alert')).toHaveText(refusal)
      await expect(asking(page, iv).getByRole('alert')).toBeFocused()
      await axe(page, 'main', `refused at ${size.width} px`)
    }
    await page.setViewportSize(SIZES[0])
    expect((await detail(page, iv.id)).intervention.status).toBe('Stopped')
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(undoButton(page, iv)).toHaveCount(0)
    expect((await detail(page, iv.id)).stopUndo).toBeNull()
  })
})
