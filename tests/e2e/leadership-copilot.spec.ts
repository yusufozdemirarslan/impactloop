// Slice S9 in the browser, with no live model: a draft leadership summary's new wording on a card, its parts before and
// after, beside the last frozen summary for the same units, saved only on Save wording and put back by Undo (G4); and the
// app's reminders about overdue check-ins sent again from a card with no Undo, which a manager's bell opens at the rows
// (G2). Cards are made as a model's proposal makes them (the kind's own checks and preview, owned by this browser's
// session, through the one insert every card ends in), and the answer carrying them is served in the browser. Every new
// state passes axe at a computer's and a phone's width. The end-to-end database goes back to its original data afterwards.
import { createHash, randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import type { PendingActionDto, SummaryDto } from '../../shared/api'
import { formatDate } from '../../shared/dates'
import { COMPARE_TEXT } from '../../shared/summaries'
import { E2E_DATABASE_URL } from '../../scripts/test-databases'
import { ACCOUNT, BELL, expect, noticeLinks, signIn, signOut, test } from './fixtures'
import { askQuestion } from './helpers'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const MADE = 'Check the card: nothing changes until you confirm it.'
const NEW_INTRO = 'This summary covers interventions started by the end of Q3 2026 in these units.'
const APPROVED_ON = '2026-07-15'
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })

/** Loopy's window at both widths, opened again where a width change closed it. */
async function axeLoopy(page: Page, state: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const size of SIZES) {
    await page.setViewportSize(size)
    if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const found = (await new AxeBuilder({ page }).include('[role="dialog"]').withTags(WCAG).analyze()).violations
    expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `${state} at ${size.width} px`).toEqual([])
  }
  await page.setViewportSize(SIZES[0])
}

/** The end-to-end database's services, for what a test sets up as the app itself would. */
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

/** A card as a model's proposal makes it (SM), owned by this browser's session, as Jordan acting as HR business partner. */
async function modelCard(page: Page, kind: string, payload: unknown, gate: Record<string, string>) {
  const { insertAction } = await import('../../server/agent/pending')
  const { loadAuthUser } = await import('../../server/auth')
  // express-session's cookie is "s:<id>.<signature>"; a card's owner is the hash of the id (contract section A).
  const cookie = decodeURIComponent((await page.context().cookies()).find((c) => c.name === 'impactloop.sid')!.value)
  const sessionHash = createHash('sha256').update(cookie.slice(2, cookie.lastIndexOf('.'))).digest('hex')
  return withServices(async (s) => {
    const user = (await loadAuthUser(s.db, (await s.db.user.findUniqueOrThrow({ where: { email: ACCOUNT.jordan.email } })).id, 'hrbp'))!
    const made = await insertAction(s, { user, sessionHash, visit: null }, kind, payload, 'model', gate)
    expect(made.status, JSON.stringify(made.body)).toBe(201)
    return (made.body as { action: PendingActionDto }).action
  })
}

let answerId = 980_000
/** Serves the answer that carries the card for the next question, as the server sends an action turn's reply. */
async function serveCard(page: Page, words: string, action: PendingActionDto, teams: string[]) {
  const answer = { id: ++answerId, conversationId: randomUUID(), question: words, answerType: 'general', restatement: null, explanation: MADE, explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', synthetic: true, fromCache: false, latencyMs: 1, retracted: false, proposal: { actionId: action.id, kind: action.kind, targetTeams: teams, preview: action.preview } }
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
}

test.describe.serial('S9: a leadership summary co-pilot and the app’s reminders, sent again', () => {
  let admin: APIRequestContext
  let draft: SummaryDto['id']

  test.beforeAll(async ({ playwright }, info) => {
    admin = await playwright.request.newContext({ baseURL: info.project.use.baseURL })
    const riley = ACCOUNT.riley
    expect((await admin.post('/api/auth/login', { data: { email: riley.email, password: riley.password } })).ok()).toBe(true)
    await admin.post('/api/auth/accept-notice', { data: {} })
    // Jordan's Q2 2026 summary, frozen, and a Q3 2026 draft for the same units, both with the rules' facts and wording.
    draft = await withServices(async (s) => {
      const { storeSummaryFacts, summaryFacts } = await import('../../server/analysis/reports')
      const { templateWording } = await import('../../server/routes/summaries')
      const jordan = await s.db.user.findUniqueOrThrow({ where: { email: ACCOUNT.jordan.email }, include: { units: true } })
      const types = await s.menuTypes()
      const make = async (quarterId: string, approved: boolean) => {
        const facts = summaryFacts(await s.data.engineAsOf(quarterId), new Set(jordan.units.map((u) => u.unitId)), quarterId, types)
        const at = new Date(`${APPROVED_ON}T12:00:00.000Z`)
        return s.db.leadershipSummary.create({ data: { quarterId, unitIds: JSON.stringify(facts.units), status: approved ? 'Approved' : 'Draft', facts: storeSummaryFacts(facts), wording: JSON.stringify(templateWording(facts)), requestedById: jordan.id, createdAt: at, ...(approved ? { approvedById: jordan.id, approvedAt: at } : {}) } })
      }
      await make('2026Q2', true)
      return (await make('2026Q3', false)).id
    })
  })
  // The end-to-end database goes back to its original data for every later spec.
  test.afterAll(async () => {
    expect((await admin.post('/api/admin/reset', { data: { confirm: 'RESET' } })).ok()).toBe(true)
    await admin.dispose()
  })

  test('new wording shows each part before and after beside the last frozen summary, saves only on Save wording, and Undo puts it back (G4)', async ({ page }) => {
    await signIn(page, 'jordan')
    const { WORDING_TEXT } = await import('../../server/routes/summaries')
    const summary = async () => (await (await page.request.get(`/api/summaries/${draft}`)).json()) as SummaryDto
    const before = (await summary()).wording
    const words = 'Make the intro of my summary draft one sentence.'
    const action = await modelCard(page, 'summary.wording', { summaryId: draft, wording: { ...before, intro: NEW_INTRO }, from: before, template: false, kept: false }, { summary: 'reading', wording: 'model' })
    await serveCard(page, words, action, [])
    await askQuestion(page, words)

    const title = WORDING_TEXT.title('Q3 2026')
    const card = widget(page).getByRole('group', { name: 'Save this wording?', exact: true })
    await expect(card.getByText(title, { exact: true })).toBeVisible()
    const intro = card.locator('dt:text-is("Intro") + dd').first()
    await expect(intro).toContainText(before.intro)
    await expect(intro).toContainText(`changes to ${NEW_INTRO}`)
    for (const note of [WORDING_TEXT.checked, WORDING_TEXT.approve]) await expect(card.getByText(note, { exact: true })).toBeVisible()
    await expect(card.getByRole('link', { name: 'Edit in the form', exact: true })).toHaveAttribute('href', '/summary')

    // The draft beside the frozen Q2 2026 summary for the same units, each part as it gives it.
    const beside = card.getByRole('group', { name: COMPARE_TEXT.heading, exact: true })
    const draftSide = beside.getByRole('group', { name: 'Q3 2026 · Draft', exact: true })
    const frozenSide = beside.getByRole('group', { name: `Q2 2026 · Approved ${formatDate(APPROVED_ON)}`, exact: true })
    await expect(draftSide.locator('dt:text-is("Intro") + dd')).toHaveText(before.intro)
    await expect(frozenSide.locator('dt:text-is("Closing") + dd')).toBeVisible()
    for (const side of [draftSide, frozenSide]) await expect(side.locator('dt')).toHaveText(['Intro', 'Results', 'Caveats', 'Closing'])
    expect((await summary()).wording, 'nothing saved before Save wording').toEqual(before)
    await axeLoopy(page, 'wording card')

    await card.getByRole('button', { name: `Save wording: ${title}`, exact: true }).click()
    await expect(card.getByText('Done.', { exact: true })).toBeVisible()
    expect((await summary()).wording).toEqual({ ...before, intro: NEW_INTRO })
    expect((await summary()).status, 'approval stays on the page').toBe('Draft')
    await expect(beside.getByRole('group', { name: 'Q3 2026 · Draft', exact: true }).locator('dt:text-is("Intro") + dd')).toHaveText(NEW_INTRO)
    await axeLoopy(page, 'wording saved')
    await card.getByRole('button', { name: `Undo: ${title}`, exact: true }).click()
    await expect(card.getByText('Undone.', { exact: true })).toBeVisible()
    expect((await summary()).wording).toEqual(before)
  })

  test('a request for a quarter whose draft exists links to that draft, which the Leadership summary page opens, not the newest (G4)', async ({ page }) => {
    await signIn(page, 'jordan')
    const { WORDING_TEXT } = await import('../../server/routes/summaries')
    // A newer draft, so the page's own choice (the newest) is not the one linked.
    const newer = await page.request.post('/api/summaries', { data: { quarterId: '2026Q1' } })
    expect(newer.status()).toBe(201)
    const words = 'Request the Q3 2026 leadership summary.'
    const answer = { id: ++answerId, conversationId: randomUUID(), question: words, answerType: 'general', restatement: null, explanation: WORDING_TEXT.draftExists('Q3 2026'), explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', synthetic: true, fromCache: false, latencyMs: 1, retracted: false, handoff: { panel: 'summary', links: [{ text: WORDING_TEXT.openDraft('Q3 2026'), to: '/summary', state: { summary: draft } }] } }
    await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
    await askQuestion(page, words)
    const link = widget(page).getByRole('link', { name: WORDING_TEXT.openDraft('Q3 2026'), exact: true })
    await expect(widget(page).getByText(WORDING_TEXT.draftExists('Q3 2026'), { exact: true })).toBeVisible()
    await axeLoopy(page, 'the link to the draft')
    await link.click()
    await expect(page).toHaveURL(/\/summary$/)
    if (await widget(page).isVisible()) await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.getByRole('combobox', { name: /^Summary/ })).toHaveValue(String(draft))
    // Opened from the menu, the page shows the newest, as ever.
    await page.goto('/summary')
    await expect(page.getByRole('combobox', { name: /^Summary/ })).toHaveValue(String((await newer.json()).id))
  })

  test('the same link followed while the Leadership summary page is already open, Loopy beside it, opens that draft too (client-2)', async ({ page }) => {
    await signIn(page, 'jordan')
    const { WORDING_TEXT } = await import('../../server/routes/summaries')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/summary')
    const select = page.getByRole('combobox', { name: /^Summary/ })
    await expect(select).not.toHaveValue(String(draft))
    const words = 'Request the Q3 2026 leadership summary.'
    const answer = { id: ++answerId, conversationId: randomUUID(), question: words, answerType: 'general', restatement: null, explanation: WORDING_TEXT.draftExists('Q3 2026'), explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', synthetic: true, fromCache: false, latencyMs: 1, retracted: false, handoff: { panel: 'summary', links: [{ text: WORDING_TEXT.openDraft('Q3 2026'), to: '/summary', state: { summary: draft } }] } }
    await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: answer }))
    await askQuestion(page, words)
    await widget(page).getByRole('link', { name: WORDING_TEXT.openDraft('Q3 2026'), exact: true }).click()
    await expect(page).toHaveURL(/\/summary$/)
    if (await widget(page).isVisible()) await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
    await expect(select).toHaveValue(String(draft))
  })

  test('a confirmed request card’s Open the draft opens the draft it made, not the newest (client-3)', async ({ page }) => {
    await signIn(page, 'jordan')
    const words = 'Request the Q3 2026 leadership summary.'
    const made = await page.request.post('/api/ask/actions', { data: { kind: 'summary.request', input: { quarterId: '2026Q3' } } })
    expect(made.status(), await made.text()).toBe(201)
    const action = (await made.json()).action as PendingActionDto
    try {
      await serveCard(page, words, action, [])
      // Confirm is answered here, as the server would once it had drafted `draft`, so no model is called.
      await page.route(`**/api/ask/actions/${action.id}/confirm`, (route) => route.fulfill({ json: { action: { ...action, status: 'done', canUndo: false }, message: null, summary: draft } }))
      await askQuestion(page, words)
      const card = widget(page).getByRole('group', { name: 'Request this leadership summary?', exact: true })
      await card.getByRole('button', { name: /^Confirm: / }).click()
      await card.getByRole('link', { name: 'Open the draft', exact: true }).click()
      await expect(page).toHaveURL(/\/summary$/)
      if (await widget(page).isVisible()) await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
      await expect(page.getByRole('combobox', { name: /^Summary/ })).toHaveValue(String(draft))
    } finally {
      await page.request.post(`/api/ask/actions/${action.id}/cancel`, { data: {} })
    }
  })

  test.describe('two tabs', () => {
    // A real Confirm drafts the wording with the AI: on the server whose AI key is invalid, the call fails and the rules'
    // wording stands in, so no model is billed.
    test.use({ baseURL: 'http://localhost:3101' })

    test('two cards for one quarter, from two tabs, confirmed one after the other: one draft, and the second says the draft is there (gap-5)', async ({ page, context }, info) => {
      info.annotations.push({ type: 'expect-4xx' })
      await signIn(page, 'jordan')
      const drafts = () => withServices((s) => s.db.leadershipSummary.count({ where: { quarterId: '2026Q2', status: 'Draft' } }))
      expect(await drafts()).toBe(0)
      const words = 'Request the Q2 2026 leadership summary.'
      const other = await context.newPage()
      const cards = []
      for (const tab of [page, other]) {
        const made = await page.request.post('/api/ask/actions', { data: { kind: 'summary.request', input: { quarterId: '2026Q2' } } })
        expect(made.status(), await made.text()).toBe(201)
        const action = (await made.json()).action as PendingActionDto
        await serveCard(tab, words, action, [])
        if (tab === other) await other.goto('/app')
        await askQuestion(tab, words)
        cards.push(widget(tab).getByRole('group', { name: 'Request this leadership summary?', exact: true }))
      }
      await cards[0].getByRole('button', { name: /^Confirm: / }).click()
      await expect(cards[0].getByRole('link', { name: 'Open the draft', exact: true })).toBeVisible()
      await cards[1].getByRole('button', { name: /^Confirm: / }).click()
      await expect(cards[1].getByRole('alert')).toContainText('You already have a Q2 2026 draft for these units.')
      await expect(cards[1].getByRole('link', { name: 'Open the draft', exact: true })).toHaveCount(0)
      expect(await drafts()).toBe(1)
      await other.close()
    })
  })

  test('a manager’s briefing lists the app’s reminders, each with its own page (G2, C2)', async ({ page }) => {
    const { REMINDER_TEXT } = await import('../../server/services/reminders')
    await signIn(page, 'sam')
    const reminders = [
      { text: REMINDER_TEXT.notice('Recognition routine', 'Deposit Account Services'), link: { text: REMINDER_TEXT.open, to: '/check-ins?intervention=IL-1050' } },
      { text: REMINDER_TEXT.logging('Mortgage Servicing', 'Q4 2026'), link: { text: 'Log intervention for Mortgage Servicing', to: '/log?team=C' } },
    ]
    await page.route(
      (url) => url.pathname === '/api/ask/briefing',
      (route) => route.fulfill({ json: { quarterId: '2026Q3', label: 'Q3 2026', replaced: false, results: [], due: [], reviewQuestions: [], answerInLoopy: true, summary: null, kickoff: null, moved: [], reminders } }),
    )
    await page.goto('/ask?briefing=2026Q3')
    const list = widget(page).getByRole('listitem').filter({ hasText: REMINDER_TEXT.notice('Recognition routine', 'Deposit Account Services') })
    await expect(widget(page).getByText('Reminders', { exact: true }).filter({ visible: true })).toBeVisible()
    await expect(list.getByRole('link', { name: REMINDER_TEXT.open, exact: true })).toHaveAttribute('href', '/check-ins?intervention=IL-1050')
    await expect(widget(page).getByRole('link', { name: 'Log intervention for Mortgage Servicing', exact: true })).toHaveAttribute('href', '/log?team=C')
    await axeLoopy(page, 'the briefing’s reminders')
  })

  test('the reminders sent again from a card, with no Undo, and a manager’s bell opens the rows (G2)', async ({ page }) => {
    const { REMINDER_TEXT } = await import('../../server/services/reminders')
    await signIn(page, 'jordan')
    const words = 'Remind the managers about the overdue check-ins on Deposit Account Services.'
    const action = await modelCard(page, 'reminder.resend', { interventionIds: ['IL-1050'], noManager: false, capped: false, more: false }, { teams: 'text' })
    await serveCard(page, words, action, ['G'])
    await askQuestion(page, words)

    const card = widget(page).getByRole('group', { name: 'Send these reminders again?', exact: true })
    await expect(card.locator('dt:text-is("Deposit Account Services, IL-1050") + dd')).toHaveText('Recognition routine')
    for (const note of [REMINDER_TEXT.same, 'This cannot be undone.']) await expect(card.getByText(note, { exact: true })).toBeVisible()
    // No page sends reminders, so there is no form to edit in.
    await expect(card.getByRole('link', { name: 'Edit in the form' })).toHaveCount(0)
    await axeLoopy(page, 'reminder card')
    await card.getByRole('button', { name: `Confirm: ${REMINDER_TEXT.title}`, exact: true }).click()
    await expect(card.getByText(REMINDER_TEXT.sent, { exact: true })).toBeVisible()
    await expect(card.getByRole('button', { name: /^Undo/ })).toHaveCount(0)
    await axeLoopy(page, 'reminders sent')

    // The manager's bell: the app's words, no sender, opening Check-ins at the intervention's rows.
    await signOut(page)
    await signIn(page, 'sam')
    await page.getByRole('button', { name: BELL }).click()
    const notice = noticeLinks(page).filter({ hasText: REMINDER_TEXT.notice('Recognition routine', 'Deposit Account Services') })
    await expect(notice.first()).toHaveAttribute('href', '/check-ins?intervention=IL-1050')
    await notice.first().click()
    await expect(page).toHaveURL(/\/check-ins\?intervention=IL-1050$/)
  })
})
