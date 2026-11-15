// The quarter rhythm (S6a): a result's next step one tap away (A2) with the Stop panel's address, what closes at the next
// add (C6), a check-in typed plainly (N1), what Loopy can do and a manager's starters (N3 a), and, after an administrator
// adds a quarter in the end-to-end database, the bell's briefing (F8, C2) with the season kickoff (C5) and the summary
// request card (G5) as an HR business partner and as a manager. No live model: answers are served in the browser, typed
// requests are read by fixed rules, and the summary card's Confirm is answered in the browser. Every new state passes axe
// at a computer's and a phone's width.
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import type { AgendaDto, BriefingDto, CapabilitiesDto, CheckInRowDto, InterventionDetailDto, InterventionsDto, LogRequestDto, MetaDto, PendingActionDto, ShownIntervention } from '../../shared/api'
import { BRIEFING_TEXT, briefingNotice, capabilityText, CLOSES_TEXT, KICKOFF_TEXT, summaryMissingText } from '../../shared/briefing'
import { formatDate, formatLongDate } from '../../shared/dates'
import { nextStepLinks } from '../../shared/links'
import { ACCOUNT, allowed, BELL, expect, noticeLinks, signIn, signOut, test } from './fixtures'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const newest = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T

async function openLoopy(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await expect(widget(page)).toBeVisible()
}

/** What needs you, opened: it starts closed, its summary line saying what it holds (X15). */
async function openAgenda(page: Page) {
  const block = widget(page).getByRole('region', { name: 'What needs you', exact: true })
  const toggle = block.getByRole('button', { name: /^(Show|Hide) what needs you$/ })
  await expect(toggle).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  return block
}

/**
 * axe on `include` at a computer's and a phone's width, opening Loopy again where a width change closed it. For a page, the
 * sticky header and the closed Loopy launcher stand aside meanwhile, as in rules-loopy.spec.ts: they float over whatever the
 * scroll has put under them.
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

/** Requests that would reach the model. */
function countModelCalls(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && (path === '/api/ask' || path === '/api/interventions/parse')) sent.push(path)
  })
  return sent
}

/** An open entry in the asker's scope whose result lines name its own focus item and outcome, as its card shows them. */
async function openEntry(page: Page, active: (type: string) => boolean) {
  const list = (await get<InterventionsDto>(page, '/api/interventions')).interventions
  const iv = list.find(
    (x) =>
      x.status === 'Active' &&
      x.checkInsOpen &&
      x.type !== 'Other' &&
      active(x.type) &&
      x.assessment.lines.some((l) => l.role === 'Focus item' && l.measure === x.focusItem) &&
      x.assessment.lines.some((l) => l.role === 'Intended outcome' && l.measure === x.outcome),
  )!
  expect(iv, 'an open entry with both result lines').toBeTruthy()
  return { iv, detail: await get<InterventionDetailDto>(page, `/api/interventions/${iv.id}`) }
}

let answerId = 960_000
let served: unknown
const routed = new WeakSet<Page>()
/** Answers the next question with this entry's card, its result set to `result` as the rules would show it. */
async function serveResult(page: Page, iv: ShownIntervention, result: Partial<ShownIntervention['assessment']>) {
  const verdict = { interventionId: iv.id, teamId: iv.teamId, teamName: iv.teamName, typeLabel: iv.typeLabel, status: iv.status, assessment: { ...iv.assessment, state: 'verdict', paused: undefined, ...result }, charts: [], discussion: null }
  const answer = { id: ++answerId, conversationId: randomUUID(), question: 'How is it going?', answerType: 'verdict', verdicts: [verdict], explanation: 'Here is the result.', explanationSource: 'rule-based', restatement: null, clarifyingQuestion: null, notes: [], decline: null, checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false }
  served = answer
  if (routed.has(page)) return
  routed.add(page)
  await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { ...(served as object), question: route.request().postDataJSON().question } }))
}

async function ask(page: Page, question: string) {
  await openLoopy(page)
  await widget(page).getByLabel('Your question', { exact: true }).fill(question)
  await widget(page).getByRole('button', { name: 'Ask', exact: true }).click()
  await expect(newest(page).getByText(question, { exact: true })).toBeVisible()
}

/** Sends a sentence in logging mode, as "Log an intervention" takes it, and returns the server's reply. */
async function typed(page: Page, sentence: string) {
  await openLoopy(page)
  await widget(page).getByRole('button', { name: 'Log an intervention', exact: true }).first().click()
  await widget(page).getByLabel('Your description', { exact: true }).fill(sentence)
  const replied = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
  await widget(page).getByRole('button', { name: 'Send', exact: true }).click()
  const reply = (await (await replied).json()) as LogRequestDto & { error?: string }
  await expect(newest(page).getByText(sentence, { exact: true })).toBeVisible()
  return reply
}

test.describe('A2: the next step one tap away, and the Stop panel’s address', () => {
  test('a manager’s No meaningful change offers the playbook’s alternatives and the Stop panel, which opens with nothing stopped', async ({ page }) => {
    await signIn(page, 'sam')
    const meta = await get<MetaDto>(page, '/api/meta')
    const { iv, detail } = await openEntry(page, (t) => meta.menu.some((m) => m.type === t && m.status === 'Active'))
    await serveResult(page, iv, { label: 'No meaningful change', stateLabel: 'No meaningful change', confidence: 'Moderate', expansionQualifies: false, nextStep: 'Adjust how it is done, or discontinue' })
    const entry = { id: iv.id, type: iv.type, otherName: iv.otherName, focusItem: iv.focusItem, outcome: iv.outcome, teamFunction: detail.team.function, open: true }
    const expected = nextStepLinks({ state: 'verdict', label: 'No meaningful change', confidence: 'Moderate', expansionQualifies: false }, entry, { role: 'manager', canLog: true, teams: meta.teams.length })
    expect(expected.map((l) => l.kind)).toEqual(['playbook', 'stop'])
    await page.goto('/app')
    await ask(page, 'How is it going?')
    // The links sit in the next step's card, built from the card's own fields, as the server builds the briefing's.
    const step = newest(page).locator('div', { has: page.getByText('Recommended next step', { exact: true }) }).last()
    for (const l of expected) await expect(step.getByRole('link', { name: l.text, exact: true })).toHaveAttribute('href', l.to)
    await expect(newest(page).getByRole('link', { name: /^Log the same intervention/ })).toHaveCount(0)
    await axeAtBothSizes(page)

    await step.getByRole('link', { name: 'Open the Stop panel', exact: true }).click()
    // P1 (S7a): the page reads ?panel= once and leaves the address without it.
    await expect(page).toHaveURL(new RegExp(`/interventions/${iv.id}$`))
    await expect(page.getByRole('heading', { name: 'Stop this intervention', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop intervention' })).toHaveAttribute('aria-expanded', 'true')
    // Loopy stays open beside a page on a computer's screen: closed, it covers nothing the page's scan reads.
    if (await widget(page).isVisible()) await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
    await axeAtBothSizes(page, 'main')
    // Only Confirm stop writes; keeping it running closes the panel and hands focus back to its button.
    await page.getByRole('button', { name: 'Keep it running', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Stop this intervention', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Stop intervention' })).toBeFocused()
    expect((await get<InterventionDetailDto>(page, `/api/interventions/${iv.id}`)).intervention.status).toBe('Active')

    // Once its final verdict date has passed, its check-ins have ended, so no Stop is offered.
    await serveResult(page, iv, { label: 'No meaningful change', stateLabel: 'No meaningful change', confidence: 'Moderate', expansionQualifies: false, finalVerdictDate: '2000-01-01' })
    await ask(page, 'And once it is final?')
    await expect(newest(page).getByRole('link', { name: expected[0].text, exact: true })).toBeVisible()
    await expect(newest(page).getByRole('link', { name: 'Open the Stop panel' })).toHaveCount(0)
  })

  test('an HR business partner gets the playbook link and no Stop; an expansion offers Log for more teams with no team chosen', async ({ page }) => {
    await signIn(page, 'jordan')
    const meta = await get<MetaDto>(page, '/api/meta')
    const { iv, detail } = await openEntry(page, (t) => meta.menu.some((m) => m.type === t && m.status === 'Active'))
    const entry = { id: iv.id, type: iv.type, otherName: iv.otherName, focusItem: iv.focusItem, outcome: iv.outcome, teamFunction: detail.team.function, open: true }
    const viewer = { role: 'hrbp' as const, canLog: true, teams: meta.teams.length }
    await serveResult(page, iv, { label: 'Decline', stateLabel: 'Decline', confidence: 'High', expansionQualifies: false, nextStep: 'Discontinue, or adjust and re-check' })
    await page.goto('/app')
    await ask(page, 'How is it going?')
    const [playbook] = nextStepLinks({ state: 'verdict', label: 'Decline', confidence: 'High', expansionQualifies: false }, entry, viewer)
    await expect(newest(page).getByRole('link', { name: playbook.text, exact: true })).toHaveAttribute('href', playbook.to)
    await expect(newest(page).getByRole('link', { name: 'Open the Stop panel' })).toHaveCount(0)

    await serveResult(page, iv, { label: 'Meaningful improvement', stateLabel: 'Meaningful improvement', confidence: 'High', expansionQualifies: true, nextStep: 'Expand to similar teams, or continue' })
    await ask(page, 'And now?')
    const [log] = nextStepLinks({ state: 'verdict', label: 'Meaningful improvement', confidence: 'High', expansionQualifies: true }, entry, viewer)
    expect(log.text).toBe('Log the same intervention for more teams')
    await expect(newest(page).getByRole('link', { name: log.text, exact: true })).toHaveAttribute('href', log.to)
    expect(new URL(log.to, 'http://x').searchParams.getAll('team')).toEqual([])
    await expect(newest(page).getByRole('link', { name: /^See playbook alternatives/ })).toHaveCount(0)
    await axeAtBothSizes(page)

    // A card that does not show its outcome gives no link built from it.
    await serveResult(page, iv, { label: 'Decline', stateLabel: 'Decline', confidence: 'High', expansionQualifies: false, lines: [] })
    await ask(page, 'And the outcome?')
    await expect(newest(page).getByText('Recommended next step', { exact: true })).toBeVisible()
    await expect(newest(page).getByRole('link', { name: /^See playbook alternatives/ })).toHaveCount(0)
  })

  test('the Stop panel’s address on an entry whose check-ins have ended says so and opens nothing', async ({ page }) => {
    await signIn(page, 'jordan')
    // IL-0902 stays Active with its fourth after quarter arrived, so it can no longer be stopped (home-3).
    await page.goto('/interventions/IL-0902?panel=stop')
    await expect(page.getByText('Check-ins have ended, so this intervention can no longer be stopped.', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Stop this intervention', exact: true })).toHaveCount(0)
    await axeAtBothSizes(page, 'main')
  })
})

test.describe('C6, N1 and N3 (a): what closes, typed check-ins, and what Loopy can do', () => {
  // The fixed rules read the typed check-ins; one they no longer read whole would go to the AI fill, which the counter
  // does not see, so these run on the server whose AI key is invalid: such a call fails here, never billed (scripts-tests-1).
  test.use({ baseURL: 'http://localhost:3101' })
  test('what closes at the next add is listed in the agenda by date, each line opening its row or entry', async ({ page }) => {
    await signIn(page, 'jordan')
    const { closes } = await get<AgendaDto>(page, '/api/ask/agenda')
    expect(closes.next, 'a prepared quarter is left to add').not.toBeNull()
    expect(closes.items.length + closes.notes.length).toBeGreaterThan(0)
    await page.goto('/app')
    await openLoopy(page)
    const block = widget(page).getByRole('region', { name: 'What needs you', exact: true })
    // X15: closed, its summary line names the next quarter with the count; open, the dated heading.
    await expect(block.getByText(`Before ${closes.next!.label}: ${closes.items.length}`, { exact: true }).filter({ visible: true })).toHaveCount(closes.items.length ? 1 : 0)
    await openAgenda(page)
    const heading = CLOSES_TEXT.heading(closes.next!.label, formatLongDate(closes.next!.arrives))
    await expect(block.getByText(heading, { exact: true })).toBeVisible()
    // Five at first, as Home's lists, then the rest. Since S6b an HR business partner's kind of two or more is one count
    // with one link (to Check-ins or Interventions), so the seed's dozens of rows read as one line each.
    const part = block.locator('div', { has: page.getByText(heading, { exact: true }) }).last()
    await expect(part.getByRole('link')).toHaveCount(Math.min(5, closes.items.length))
    expect(closes.items.some((i) => i.link === '/check-ins' || i.link === '/interventions'), 'a kind of two or more as one count').toBe(true)
    if (closes.items.length > 5) await part.getByRole('button', { name: `Show ${closes.items.length - 5} more`, exact: true }).click()
    for (const item of closes.items) await expect(part.getByRole('link', { name: item.text, exact: true })).toHaveAttribute('href', item.link)
    for (const note of closes.notes) await expect(block.getByText(note, { exact: true })).toBeVisible()
    await axeAtBothSizes(page)
  })

  test('a long list of what closes shows five, then the rest, then five again', async ({ page }) => {
    // A manager keeps a row per item; seven served rows stand in for a long list (an HR business partner's has two at most since S6b).
    await signIn(page, 'sam')
    const agenda = await get<AgendaDto>(page, '/api/ask/agenda')
    expect(agenda.closes.next, 'a prepared quarter is left to add').not.toBeNull()
    const items = Array.from({ length: 7 }, (_, i) => ({ date: '2026-10-26', text: `Closing row ${i + 1}`, link: `/interventions/IL-${1050 + i}` }))
    await page.route((url) => url.pathname === '/api/ask/agenda', (route) => route.fulfill({ json: { ...agenda, closes: { ...agenda.closes, items } } satisfies AgendaDto }))
    await page.goto('/app')
    await openLoopy(page)
    await openAgenda(page)
    const heading = CLOSES_TEXT.heading(agenda.closes.next!.label, formatLongDate(agenda.closes.next!.arrives))
    const part = widget(page).getByRole('region', { name: 'What needs you', exact: true }).locator('div', { has: page.getByText(heading, { exact: true }) }).last()
    await expect(part.getByRole('link')).toHaveText(items.slice(0, 5).map((i) => i.text))
    const more = part.getByRole('button', { name: 'Show 2 more', exact: true })
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await more.click()
    await expect(part.getByRole('link')).toHaveText(items.map((i) => i.text))
    for (const item of items) await expect(part.getByRole('link', { name: item.text, exact: true })).toHaveAttribute('href', item.link)
    const fewer = part.getByRole('button', { name: 'Show fewer', exact: true })
    await expect(fewer).toHaveAttribute('aria-expanded', 'true')
    await fewer.click()
    await expect(part.getByRole('link')).toHaveText(items.slice(0, 5).map((i) => i.text))
  })

  test('a manager’s starters are read by fixed rules: one opens its check-in’s row, whose answer makes a card; "What can you do?" calls no model', async ({ page }) => {
    await signIn(page, 'sam')
    const model = countModelCalls(page)
    // Were a question to reach Ask, it would be counted, and refused here rather than sent to the model.
    allowed.statuses.add('503 /api/ask')
    await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ status: 503, json: { error: 'No model in this test.', code: 'AI_UNAVAILABLE' } }))
    const capabilities = await get<CapabilitiesDto>(page, '/api/ask/capabilities')
    expect(capabilities.starters.length).toBeGreaterThan(0)
    expect(capabilities.starters.length).toBeLessThanOrEqual(3)
    await page.goto('/app')
    await openLoopy(page)
    // Beside Log an intervention, apart from the suggested questions, which a limit takes away (N2).
    for (const s of capabilities.starters) await expect(widget(page).getByRole('button', { name: s, exact: true })).toBeVisible()
    await expect(widget(page).getByRole('region', { name: 'Suggested questions', exact: true }).getByRole('button', { name: capabilities.starters[0] })).toHaveCount(0)
    await axeAtBothSizes(page)

    const replied = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/log-request')
    await widget(page).getByRole('button', { name: capabilities.starters[0], exact: true }).click()
    const reply = (await (await replied).json()) as Extract<LogRequestDto, { kind: 'checkin' }>
    expect(reply.kind).toBe('checkin')
    expect(reply.row).not.toBeNull()
    const turn = newest(page)
    await expect(turn.getByText(capabilities.starters[0], { exact: true })).toBeVisible()
    // X5: a starter's tap described nothing, so its note says only how it was read.
    await expect(turn.getByText('Read by fixed rules, with no AI.', { exact: true })).toBeVisible()
    await expect(turn.getByText(/Your description was not stored/)).toHaveCount(0)
    const rowName = `Record the check-in due ${formatDate(reply.row!.dueDate)} for ${reply.row!.intervention.typeLabel}, ${reply.row!.intervention.teamName}`
    const answers = turn.getByRole('group', { name: rowName, exact: true })
    await expect(answers).toBeVisible()
    await expect(turn.getByText('The two review questions', { exact: true })).toBeVisible()
    await axeAtBothSizes(page)
    // The answer makes a card that only Confirm saves; Cancel brings the three answers back with nothing recorded.
    await answers.getByRole('button', { name: 'Done as planned', exact: true }).click()
    const card = turn.getByRole('group', { name: 'Record this check-in?', exact: true })
    await expect(card).toBeVisible()
    // The card is this turn's alone: the agenda's own rows for the same check-in still offer the three answers.
    const agenda = await openAgenda(page)
    await agenda.locator('summary', { hasText: 'Check-ins due' }).click()
    await expect(agenda.getByRole('group', { name: rowName, exact: true })).toBeVisible()
    await expect(agenda.getByRole('group', { name: 'Record this check-in?', exact: true })).toHaveCount(0)
    await card.getByRole('button', { name: /^Cancel: / }).click()
    await expect(answers).toBeVisible()
    expect((await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due.some((r) => r.id === reply.row!.id)).toBe(true)

    await ask(page, 'What can you do?')
    await expect(newest(page).getByText(capabilityText(capabilities.actions), { exact: true })).toBeVisible()
    await axeAtBothSizes(page)
    expect(model).toEqual([])
  })

  test('an HR business partner’s typed check-in links to its row; a team outside the scope is refused with the Check-ins page', async ({ page }) => {
    await signIn(page, 'jordan')
    const model = countModelCalls(page)
    const meta = await get<MetaDto>(page, '/api/meta')
    const due = (await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due.find((r) => meta.menu.some((m) => m.type === r.intervention.typeLabel))!
    await page.goto('/app')
    const reply = (await typed(page, `Record the check-in for ${due.intervention.typeLabel} on ${due.intervention.teamName}`)) as Extract<LogRequestDto, { kind: 'checkin' }>
    expect(reply.kind).toBe('checkin')
    expect(reply.answerInLoopy).toBe(false)
    const turn = newest(page)
    await expect(turn.getByText(`Check-in due ${formatDate(reply.row!.dueDate)} for ${reply.row!.intervention.typeLabel} on ${reply.row!.intervention.teamName}`, { exact: true })).toBeVisible()
    await expect(turn.getByRole('link', { name: 'Open its row', exact: true })).toHaveAttribute('href', `/check-ins?intervention=${reply.row!.intervention.id}`)
    await expect(turn.getByRole('button', { name: 'Done as planned' })).toHaveCount(0)
    await axeAtBothSizes(page)

    await signOut(page)
    await signIn(page, 'sam')
    const mine = new Set((await get<MetaDto>(page, '/api/meta')).teams.map((t) => t.id))
    const outside = meta.teams.find((t) => !mine.has(t.id))!
    allowed.statuses.add('403 /api/ask/log-request')
    await page.goto('/app')
    await typed(page, `Record the check-in for ${meta.menu[0].type} on ${outside.name}`)
    const refusal = newest(page).getByRole('alert')
    await expect(refusal).toContainText(`${outside.name} is outside your scope.`)
    await expect(refusal.getByRole('link', { name: 'Go to check-ins', exact: true })).toHaveAttribute('href', '/check-ins')
    await expect(refusal.getByRole('link', { name: 'Edit in the form' })).toHaveCount(0)
    await axeAtBothSizes(page)
    expect(model).toEqual([])
  })
})

test.describe.serial('F8, C2, C5 and G5: after a quarter add, the bell opens the briefing', () => {
  let admin: APIRequestContext
  let added: { quarter: string; label: string }

  test.beforeAll(async ({ playwright }, info) => {
    admin = await playwright.request.newContext({ baseURL: info.project.use.baseURL })
    const riley = ACCOUNT.riley
    expect((await admin.post('/api/auth/login', { data: { email: riley.email, password: riley.password } })).ok()).toBe(true)
    await admin.post('/api/auth/accept-notice', { data: {} })
    const res = await admin.post('/api/admin/quarters/next', { data: {} })
    expect(res.ok(), await res.text()).toBe(true)
    added = await res.json()
  })
  // The end-to-end database goes back to its original data for every later test.
  test.afterAll(async () => {
    expect((await admin.post('/api/admin/reset', { data: { confirm: 'RESET' } })).ok()).toBe(true)
    await admin.dispose()
  })

  test('an HR business partner: the notice opens the briefing, with the kickoff’s count and a summary request card that only Confirm runs', async ({ page }) => {
    await signIn(page, 'jordan')
    const model = countModelCalls(page)
    const brief = await get<BriefingDto>(page, `/api/ask/briefing?quarter=${added.quarter}`)
    expect(brief.replaced).toBe(false)
    expect(brief.summary).not.toBeNull()
    expect(brief.kickoff, 'the first add is the annual survey').not.toBeNull()
    await page.goto('/app')
    await page.getByRole('button', { name: BELL }).click()
    const notice = noticeLinks(page).filter({ hasText: briefingNotice(added.label) })
    await expect(notice).toHaveAttribute('href', `/ask?briefing=${added.quarter}`)
    await notice.click()
    // The widget opens in place, with the page underneath.
    await expect(widget(page)).toBeVisible()
    await expect(page).toHaveURL(/\/app$/)
    const section = widget(page).getByRole('region', { name: BRIEFING_TEXT.heading(added.label), exact: true })
    await expect(section).toBeInViewport()

    // C5: a count and the dashboard, never a list of teams.
    await expect(section.getByText(KICKOFF_TEXT.arrived(added.label), { exact: true })).toBeVisible()
    await expect(section.getByText(KICKOFF_TEXT.rule, { exact: true })).toBeVisible()
    await expect(section.getByText(brief.kickoff!.logged, { exact: true })).toBeVisible()
    for (const l of [...brief.kickoff!.links, ...brief.kickoff!.logLinks]) await expect(section.getByRole('link', { name: l.text, exact: true })).toHaveAttribute('href', l.to)
    await expect(section.getByRole('link', { name: /^Log intervention for / })).toHaveCount(0)
    // C2: each kind under its heading, with its next step and links, five at first as on Home, then the rest.
    const shownKinds = async (results: BriefingDto['results']) => {
      for (const why of ['final', 'reached', 'unknown'] as const) await expect(section.getByText(BRIEFING_TEXT[why], { exact: true })).toHaveCount(results.some((r) => r.why === why) ? 1 : 0)
      for (const r of results) await expect(section.getByRole('link', { name: `${r.typeLabel} on ${r.teamName} (${r.interventionId})`, exact: true })).toBeVisible()
      await expect(section.getByRole('listitem').filter({ hasText: /^.+ \(IL-\d+\)/ })).toHaveCount(results.length)
    }
    await shownKinds(brief.results.slice(0, 5))
    expect(brief.results.length, 'more results than Home shows at first').toBeGreaterThan(5)
    await section.getByRole('button', { name: `Show ${brief.results.length - 5} more`, exact: true }).click()
    await shownKinds(brief.results)
    for (const r of brief.results) for (const l of r.links) await expect(section.getByRole('link', { name: l.text, exact: true }).first()).toBeVisible()
    if (brief.due.length) await expect(section.getByRole('link', { name: 'Go to check-ins', exact: true })).toBeVisible()
    await axeAtBothSizes(page)

    // G5: Request it makes a card; nothing runs before Confirm.
    await section.getByRole('button', { name: 'Request it', exact: true }).click()
    const card = section.getByRole('group', { name: 'Request this leadership summary?', exact: true })
    await expect(card).toBeVisible()
    await expect(card).toBeFocused()
    await expect(card.locator('dt:text-is("Quarter") + dd')).toHaveText(added.label)
    await expect(card.getByText('This cannot be undone.', { exact: true })).toBeVisible()
    await expect(card.getByRole('link', { name: 'Open the draft' })).toHaveCount(0)
    await axeAtBothSizes(page)
    // Cancelled, the card ends with nothing written, and Request it comes back for a new card.
    await card.getByRole('button', { name: /^Cancel: / }).click()
    await expect(card.getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
    await expect(section.getByRole('button', { name: 'Request it', exact: true })).toBeVisible()
    await axeAtBothSizes(page)
    await section.getByRole('button', { name: 'Request it', exact: true }).click()
    await expect(card.getByRole('button', { name: /^Confirm: / })).toBeVisible()
    // Confirm is answered here, as the server would after drafting, so no model is called; the draft's page is one tap away.
    const action = (await (await page.request.get('/api/ask/actions')).json()).actions.find((a: PendingActionDto) => a.kind === 'summary.request' && a.status === 'pending') as PendingActionDto
    await page.route(`**/api/ask/actions/${action.id}/confirm`, (route) => route.fulfill({ json: { action: { ...action, status: 'done', canUndo: false }, message: null } }))
    await card.getByRole('button', { name: /^Confirm: / }).click()
    await expect(card.getByRole('link', { name: 'Open the draft', exact: true })).toHaveAttribute('href', '/summary')
    await expect(card.getByRole('button', { name: /^Undo/ })).toHaveCount(0)
    await page.request.post(`/api/ask/actions/${action.id}/cancel`, { data: {} })
    expect(model).toEqual([])
  })

  test('a manager: the kickoff links their own team’s results and Log form, and the check-ins that came due are answered here', async ({ page }) => {
    await signIn(page, 'sam')
    const brief = await get<BriefingDto>(page, `/api/ask/briefing?quarter=${added.quarter}`)
    expect(brief.summary).toBeNull()
    await page.goto('/app')
    await page.getByRole('button', { name: BELL }).click()
    await noticeLinks(page).filter({ hasText: briefingNotice(added.label) }).click()
    const section = widget(page).getByRole('region', { name: BRIEFING_TEXT.heading(added.label), exact: true })
    await expect(section).toBeInViewport()
    const teams = (await get<MetaDto>(page, '/api/meta')).teams
    for (const t of teams) {
      await expect(section.getByRole('link', { name: KICKOFF_TEXT.teamResults(t.name), exact: true })).toHaveAttribute('href', `/teams/${t.id}`)
      await expect(section.getByRole('link', { name: KICKOFF_TEXT.logFor(t.name), exact: true })).toHaveAttribute('href', `/log?team=${t.id}`)
    }
    await expect(section.getByRole('button', { name: 'Request it' })).toHaveCount(0)
    expect(brief.due.length, 'check-ins came due with the add').toBeGreaterThan(0)
    for (const r of brief.due) {
      const row = section.getByRole('group', { name: `Record the check-in due ${formatDate(r.dueDate)} for ${r.intervention.typeLabel}, ${r.intervention.teamName}`, exact: true })
      await expect(row).toBeVisible()
      await expect(section.getByText(`Due ${formatDate(r.dueDate)}: ${r.lateIfNow ? 'marked late if recorded now' : 'on time if recorded before the next quarter is added'}`).first()).toBeVisible()
    }
    await axeAtBothSizes(page)
  })

  test('an older quarter’s briefing says a newer one replaced it', async ({ page }) => {
    await signIn(page, 'jordan')
    const meta = await get<MetaDto>(page, '/api/meta')
    const older = meta.quarters[meta.quarters.findIndex((q) => q.id === added.quarter) - 1]
    await page.goto(`/ask?briefing=${older.id}`)
    const section = widget(page).getByRole('region', { name: BRIEFING_TEXT.heading(older.label), exact: true })
    await expect(section.getByText(BRIEFING_TEXT.replaced, { exact: true })).toBeVisible()
    await axeAtBothSizes(page)
  })

  // Last: it adds another quarter and resets the data, which every test above reads as it was after the first add.
  test('a newer quarter’s briefing starts from its own Request it, and one a reset unloaded leaves Loopy', async ({ page }) => {
    await signIn(page, 'jordan')
    await page.goto('/app')
    const fromBell = async (label: string) => {
      await page.getByRole('button', { name: BELL }).click()
      await noticeLinks(page).filter({ hasText: briefingNotice(label) }).click()
      return widget(page).getByRole('region', { name: BRIEFING_TEXT.heading(label), exact: true })
    }
    const card = (section: ReturnType<typeof widget>) => section.getByRole('group', { name: 'Request this leadership summary?', exact: true })
    const first = await fromBell(added.label)
    await first.getByRole('button', { name: 'Request it', exact: true }).click()
    await expect(card(first)).toBeVisible()

    // Someone else adds the next quarter while this tab stays open; a change of page brings its notice (B19).
    const res = await admin.post('/api/admin/quarters/next', { data: {} })
    expect(res.ok(), await res.text()).toBe(true)
    const newer = (await res.json()) as { quarter: string; label: string }
    await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Interventions', exact: true }).click()
    await expect(page).toHaveURL(/\/interventions$/)
    const second = await fromBell(newer.label)
    await expect(second.getByText(summaryMissingText(newer.label), { exact: true })).toBeVisible()
    await expect(second.getByRole('button', { name: 'Request it', exact: true })).toBeVisible()
    await expect(card(second)).toHaveCount(0)

    // A reset unloads that quarter and removes its notice: reopened, Loopy shows no briefing, and no error to retry.
    allowed.statuses.add('400 /api/ask/briefing')
    expect((await admin.post('/api/admin/reset', { data: { confirm: 'RESET' } })).ok()).toBe(true)
    await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
    await openLoopy(page)
    await expect(widget(page).getByRole('region', { name: BRIEFING_TEXT.heading(newer.label), exact: true })).toHaveCount(0)
    await expect(widget(page).getByText('Choose a quarter whose data has arrived.')).toHaveCount(0)
    await expect(widget(page).getByRole('region', { name: 'What needs you', exact: true })).toBeVisible()
  })
})
