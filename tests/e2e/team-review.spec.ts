// Team reviews and the HR business partner's scale in the browser (S6b): one team's printable review brief from Team
// results and from Loopy (E1), the decision view grouped by next step (G1), the waiting "Other" entries categorized one
// at a time (G3), and, after an administrator adds a quarter in the end-to-end database, what moved in the briefing and
// the entry's earlier results (E4). No live model: answers are served in the browser and every card here is built by
// rules. Every new state passes axe at a computer's and a phone's width.
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import type { AgendaDto, BriefingDto, InterventionDetailDto, InterventionsDto, MenuDto, MetaDto, PortfolioDto, ShownIntervention, TeamBriefDto } from '../../shared/api'
import { BRIEF_TEXT, BRIEFING_TEXT, categorizeText, MOVED_TEXT, PORTFOLIO_TEXT } from '../../shared/briefing'
import { formatDate } from '../../shared/dates'
import { ACCOUNT, allowed, expect, signIn, test } from './fixtures'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const newest = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T
const resultLine = (r: { label: string | null; tier: number; confidence: string | null; stateLabel: string }) =>
  r.label ? [r.label, `Tier ${r.tier}`, r.confidence && `${r.confidence} confidence`].filter(Boolean).join(' · ') : r.stateLabel
const PORTFOLIO_STARTER = 'Results by next step: expand or discontinue'
const CATEGORIZE_STARTER = 'Categorize the waiting “Other” entries'

async function openLoopy(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await expect(widget(page)).toBeVisible()
}

/** axe on `include` at both widths, as quarter-rhythm.spec.ts does; for a page the sticky header and the launcher stand aside. */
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

let answerId = 970_000
let served: unknown
const routed = new WeakSet<Page>()
/** Answers the next question with these entries' cards, as the rules show them. */
async function serveVerdicts(page: Page, ivs: ShownIntervention[], answerType: 'verdict' | 'completion' = 'verdict') {
  const verdicts = ivs.map((iv) => ({ interventionId: iv.id, teamId: iv.teamId, teamName: iv.teamName, typeLabel: iv.typeLabel, status: iv.status, assessment: iv.assessment, charts: [], discussion: null }))
  served = { id: ++answerId, conversationId: randomUUID(), answerType, verdicts, explanation: 'Here are the results.', explanationSource: 'rule-based', restatement: null, clarifyingQuestion: null, notes: [], decline: null, checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false }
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

let admin: APIRequestContext
test.beforeAll(async ({ playwright }, info) => {
  admin = await playwright.request.newContext({ baseURL: info.project.use.baseURL })
  const riley = ACCOUNT.riley
  expect((await admin.post('/api/auth/login', { data: { email: riley.email, password: riley.password } })).ok()).toBe(true)
  await admin.post('/api/auth/accept-notice', { data: {} })
})
// G3 categorizes and undoes, and E4 adds a quarter: the end-to-end database goes back to its original data for every later test.
test.afterAll(async () => {
  expect((await admin.post('/api/admin/reset', { data: { confirm: 'RESET' } })).ok()).toBe(true)
  await admin.dispose()
})

test.describe('E1: one team’s review brief', () => {
  test('a manager opens it from Team results: completion first, then each result, its next step and Gallup’s questions; Print is the page’s', async ({ page }) => {
    await signIn(page, 'sam')
    const team = (await get<MetaDto>(page, '/api/meta')).teams[0]
    const brief = await get<TeamBriefDto>(page, `/api/ask/team-brief/${team.id}`)
    expect(brief.results.length, 'the team has results').toBeGreaterThan(0)
    await page.goto(`/teams/${team.id}`)
    await page.getByRole('link', { name: `Open ${team.name}’s review brief`, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/interventions\\?team=${team.id}&view=review$`))
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { level: 1, name: `${team.name} review brief`, exact: true })).toBeVisible()
    // The two review questions, in the meeting's order.
    const [first, second] = brief.reviewQuestions
    const completion = main.getByRole('region', { name: `1. “${first}”`, exact: true })
    const results = main.getByRole('region', { name: `2. “${second}”`, exact: true })
    for (const c of brief.completion) {
      await expect(completion.getByRole('link', { name: `${c.typeLabel} (${c.interventionId})`, exact: true })).toBeVisible()
      if (c.nextDue) await expect(completion.getByText(BRIEF_TEXT.nextDue(formatDate(c.nextDue)), { exact: true })).toBeVisible()
      if (c.due.length) await expect(completion.getByRole('link', { name: 'Record check-ins' }).first()).toBeVisible()
    }
    for (const r of brief.results) {
      const item = results.getByRole('listitem').filter({ has: page.getByRole('heading', { name: `${r.typeLabel} (${r.interventionId})`, exact: true }) })
      await expect(item.getByText(resultLine(r), { exact: true })).toBeVisible()
      await expect(item.getByText(r.nextStep, { exact: true })).toBeVisible()
      for (const l of r.links) await expect(item.getByRole('link', { name: l.text, exact: true })).toHaveAttribute('href', l.to)
      if (r.discussion) await expect(item.getByText(r.discussion.paragraphs[0], { exact: true })).toBeVisible()
    }
    if (brief.results.some((r) => r.discussion)) await expect(results.getByText(brief.gallupNotice).first()).toBeVisible()
    await expect(main.getByRole('button', { name: 'Print', exact: true })).toBeVisible()
    await axeAtBothSizes(page, 'main')

    // A team outside the scope is Not available, as Team results says.
    const mine = new Set((await get<MetaDto>(page, '/api/meta')).teams.map((t) => t.id))
    const outside = ['A', 'B', 'D'].find((t) => !mine.has(t))!
    allowed.statuses.add(`403 /api/ask/team-brief/${outside}`)
    await page.goto(`/interventions?team=${outside}&view=review`)
    await expect(page.getByText(/^This team is outside your scope\./)).toBeVisible()
    await expect(page.getByRole('heading', { name: /review brief$/ })).toHaveCount(0)
  })

  test('below the privacy minimum it shows states and dates only; Loopy links the brief when every card is one team’s', async ({ page }) => {
    await signIn(page, 'jordan')
    const k = await get<TeamBriefDto>(page, '/api/ask/team-brief/K')
    expect(k.team.suppressed).toBe(true)
    await page.goto('/interventions?team=K&view=review')
    const main = page.getByRole('main')
    await expect(main.getByText(BRIEF_TEXT.privacy('Identity Theft Response'), { exact: true })).toBeVisible()
    for (const r of k.results) await expect(main.getByText(resultLine(r), { exact: true }).first()).toBeVisible()
    await expect(main.getByText(/Tier \d/)).toHaveCount(0)
    await axeAtBothSizes(page, 'main')

    // One team's cards: the brief is one link away, once. Two teams' cards: no brief link.
    const list = (await get<InterventionsDto>(page, '/api/interventions')).interventions
    const team = list.find((iv) => list.filter((x) => x.teamId === iv.teamId).length > 1)!
    const two = list.filter((iv) => iv.teamId === team.teamId).slice(0, 2)
    await serveVerdicts(page, two)
    await page.goto('/app')
    await ask(page, `How is ${team.teamName} doing?`)
    await expect(newest(page).getByRole('link', { name: `Open ${team.teamName}’s review brief`, exact: true })).toHaveAttribute('href', `/interventions?team=${team.teamId}&view=review`)
    await expect(newest(page).getByRole('link', { name: /review brief$/ })).toHaveCount(1)
    await axeAtBothSizes(page)
    const other = list.find((iv) => iv.teamId !== team.teamId)!
    await serveVerdicts(page, [two[0], other])
    await ask(page, 'And another team?')
    await expect(newest(page).getByRole('link', { name: /review brief$/ })).toHaveCount(0)
  })

  test('a typed team review, routed to completion with that team’s cards, links the brief once (SM)', async ({ page }) => {
    await signIn(page, 'sam')
    const list = (await get<InterventionsDto>(page, '/api/interventions')).interventions
    const team = list[0]
    // The answer E1's prompt line gives "Prepare my Mortgage Servicing review": completion, from compute_impact on that team.
    await serveVerdicts(page, list.filter((iv) => iv.teamId === team.teamId), 'completion')
    await page.goto('/app')
    await ask(page, `Prepare my ${team.teamName} review`)
    await expect(newest(page).getByRole('link', { name: `Open ${team.teamName}’s review brief`, exact: true })).toHaveAttribute('href', `/interventions?team=${team.teamId}&view=review`)
    await expect(newest(page).getByRole('link', { name: /review brief$/ })).toHaveCount(1)
    await axeAtBothSizes(page)
  })
})

test.describe('G1: expand or discontinue, grouped by next step', () => {
  test('an HR business partner taps the starter: types as summaries put them, then results by next step in the rules’ order, with no model call', async ({ page }) => {
    await signIn(page, 'jordan')
    const model = countModelCalls(page)
    const p = await get<PortfolioDto>(page, '/api/ask/portfolio')
    expect(p.paused).toBe(false)
    expect(p.groups.length).toBeGreaterThan(1)
    await page.goto('/app')
    await openLoopy(page)
    await widget(page).getByRole('button', { name: PORTFOLIO_STARTER, exact: true }).click()
    const turn = newest(page)
    await expect(turn.getByText(PORTFOLIO_STARTER, { exact: true })).toBeVisible()
    for (const t of p.types) {
      await expect(turn.getByText(`${t.type}: ${t.recommendation}`, { exact: true })).toBeVisible()
      await expect(turn.getByText(t.reason, { exact: true }).first()).toBeVisible()
    }
    // The groups in Section 7's order, folded, each with its count; never ranked.
    await expect(turn.locator('summary')).toHaveText(p.groups.map((g) => `${g.nextStep} ${g.results.length}`))
    await axeAtBothSizes(page)
    const g = p.groups[0]
    await turn.locator('summary').first().click()
    for (const r of g.results) {
      const row = turn.getByRole('listitem').filter({ has: page.getByRole('link', { name: `${r.teamName} · ${r.typeLabel} (${r.interventionId})`, exact: true }) })
      await expect(row.getByText(resultLine(r), { exact: true })).toBeVisible()
      await expect(row.getByRole('link', { name: `${r.teamName}’s review brief`, exact: true })).toHaveAttribute('href', `/interventions?team=${r.teamId}&view=review`)
    }
    // Teams by name inside the group.
    const names = g.results.map((r) => r.teamName)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))
    await expect(turn.getByRole('link', { name: 'Open the Stop panel' })).toHaveCount(0)
    await axeAtBothSizes(page)

    // While a reviewer mode is on, nothing is grouped and the card says why.
    await page.route('**/api/ask/portfolio', (route) => route.fulfill({ json: { paused: true, note: PORTFOLIO_TEXT.paused, types: [], groups: [] } satisfies PortfolioDto }))
    await widget(page).getByRole('button', { name: PORTFOLIO_STARTER, exact: true }).click()
    await expect(newest(page).getByText(PORTFOLIO_TEXT.paused, { exact: true })).toBeVisible()
    await expect(newest(page).locator('summary')).toHaveCount(0)
    await axeAtBothSizes(page)
    expect(model).toEqual([])
  })

  test('a typed “What should we expand?” shows the same decision view under the answer, read live (SM)', async ({ page }) => {
    await signIn(page, 'jordan')
    const p = await get<PortfolioDto>(page, '/api/ask/portfolio')
    const question = 'What should we expand?'
    // The answer the server gives an HR business partner's question routed to G1 (tests/integration/model-proposals.test.ts).
    await page.route((url) => url.pathname === '/api/ask', (route) => route.fulfill({ json: { id: 990_001, conversationId: randomUUID(), question, answerType: 'general', restatement: '', explanation: 'The rules group your results by next step below.', explanationSource: 'ai', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', model: 'fake-model', synthetic: true, fromCache: false, latencyMs: 1, retracted: false, portfolio: true } }))
    await page.goto('/app')
    await openLoopy(page)
    const box = widget(page).getByLabel('Your question')
    await box.fill(question)
    await box.press('Enter')
    const turn = newest(page)
    await expect(turn.getByText('Built by the rules. The manager and team decide each one.', { exact: true })).toBeVisible()
    await expect(turn.locator('summary')).toHaveText(p.groups.map((g) => `${g.nextStep} ${g.results.length}`))
    await axeAtBothSizes(page)
  })

  test('a manager is offered neither the decision view nor the “Other” entries', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/app')
    await openLoopy(page)
    await expect(widget(page).getByRole('button', { name: 'Log an intervention', exact: true })).toBeVisible()
    await expect(widget(page).getByRole('button', { name: PORTFOLIO_STARTER })).toHaveCount(0)
    await expect(widget(page).getByRole('button', { name: CATEGORIZE_STARTER })).toHaveCount(0)
  })
})

test.describe('G3: the waiting “Other” entries from one card', () => {
  test('one at a time beside every option: Leave waiting, then a card that only Confirm saves, and Undo', async ({ page }) => {
    await signIn(page, 'jordan')
    const model = countModelCalls(page)
    const menu = await get<MenuDto>(page, '/api/menu')
    const entries = [...menu.uncategorized].sort((a, b) => a.teamName.localeCompare(b.teamName, 'en', { numeric: true }) || a.startDate.localeCompare(b.startDate))
    expect(entries.length, 'two or more entries wait in the seed').toBeGreaterThan(1)
    const [first, second] = entries
    const option = menu.menu[0]
    await page.goto('/app')
    await openLoopy(page)
    await widget(page).getByRole('button', { name: CATEGORIZE_STARTER, exact: true }).click()
    const turn = newest(page)
    const entryGroup = (e: (typeof entries)[number]) => turn.getByRole('group', { name: `Other entry on ${e.teamName}`, exact: true })
    const one = entryGroup(first)
    await expect(one).toBeVisible()
    await expect(one.locator('dt:text-is("Name") + dd')).toHaveText(first.otherName ?? 'Unnamed entry')
    // Every option's own words, with no mark or guess, and Leave waiting beside them.
    for (const m of menu.menu) {
      await expect(one.getByText(m.description, { exact: true })).toBeVisible()
      await expect(one.getByText(`Done means: ${m.definitionOfDone}`, { exact: true })).toBeVisible()
      await expect(one.getByRole('button', { name: `Categorize as ${m.type}`, exact: true })).toBeVisible()
    }
    await expect(turn.getByRole('group', { name: /^Other entry on / })).toHaveCount(1)
    await axeAtBothSizes(page)

    // Leave waiting moves to the next entry, which takes focus.
    await one.getByRole('button', { name: 'Leave waiting', exact: true }).click()
    const two = entryGroup(second)
    await expect(two).toBeFocused()
    await expect(one).toHaveCount(0)

    // Choosing makes a card in Menu's words; Cancel brings the entry back with nothing saved.
    await two.getByRole('button', { name: `Categorize as ${option.type}`, exact: true }).click()
    const card = turn.getByRole('group', { name: `Categorize as ${option.type}?`, exact: true }).last()
    await expect(card).toBeFocused()
    // X8: the entry keeps its own name, so the card shows it alone, never as "Not set -> name".
    await expect(card.locator('dt:text-is("Name") + dd')).toHaveText(second.otherName ?? 'Unnamed entry')
    await expect(card.getByText(categorizeText(second.otherName ?? 'Unnamed entry', option.type, second.loggedDuringUse), { exact: true })).toBeVisible()
    // One at a time: no entry shows while the card waits for its Confirm.
    await expect(turn.getByRole('group', { name: /^Other entry on / })).toHaveCount(0)
    await axeAtBothSizes(page)
    await card.getByRole('button', { name: `Cancel: Other entry on ${second.teamName}`, exact: true }).click()
    await expect(card.getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
    await expect(two).toBeVisible()
    expect((await get<MenuDto>(page, '/api/menu')).uncategorized.some((e) => e.id === second.id)).toBe(true)

    // Confirm saves it, the card says so with Undo, and Undo puts it back to waiting.
    await two.getByRole('button', { name: `Categorize as ${option.type}`, exact: true }).click()
    const saved = turn.getByRole('group', { name: `Categorize as ${option.type}?`, exact: true }).last()
    await saved.getByRole('button', { name: `Confirm: Other entry on ${second.teamName}`, exact: true }).click()
    await expect(saved.getByText(`Categorized as ${option.type}.`, { exact: true })).toBeVisible()
    expect((await get<MenuDto>(page, '/api/menu')).uncategorized.some((e) => e.id === second.id)).toBe(false)
    await axeAtBothSizes(page)
    await saved.getByRole('button', { name: `Undo: Other entry on ${second.teamName}`, exact: true }).click()
    await expect(saved.getByRole('button', { name: /^Undo/ })).toHaveCount(0)
    await expect(two).toBeVisible()
    expect((await get<MenuDto>(page, '/api/menu')).uncategorized.some((e) => e.id === second.id)).toBe(true)
    await axeAtBothSizes(page)
    expect(model).toEqual([])
  })

  test('an HR business partner with no entry waiting is not offered them', async ({ page }) => {
    await signIn(page, 'jordan')
    const agenda = await get<AgendaDto>(page, '/api/ask/agenda')
    expect(agenda.attention.some((n) => n.kind === 'uncategorized'), 'entries wait in the seed').toBe(true)
    await page.route((url) => url.pathname === '/api/ask/agenda', (route) => route.fulfill({ json: { ...agenda, attention: agenda.attention.filter((n) => n.kind !== 'uncategorized') } satisfies AgendaDto }))
    await page.goto('/app')
    await openLoopy(page)
    // The agenda has arrived (its logging line shows, once opened: it starts closed, X15), and the decision view is still offered.
    await widget(page).getByRole('button', { name: 'Show what needs you', exact: true }).click()
    await expect(widget(page).getByRole('region', { name: 'What needs you', exact: true }).getByRole('link', { name: agenda.logging!.text, exact: true })).toBeVisible()
    await expect(widget(page).getByRole('button', { name: PORTFOLIO_STARTER, exact: true })).toBeVisible()
    await expect(widget(page).getByRole('button', { name: CATEGORIZE_STARTER })).toHaveCount(0)
  })
})

test.describe.serial('E4: after a quarter add, what moved and the entry’s earlier results', () => {
  let added: { quarter: string; label: string }
  test.beforeAll(async () => {
    const res = await admin.post('/api/admin/quarters/next', { data: {} })
    expect(res.ok(), await res.text()).toBe(true)
    added = await res.json()
  })

  test('the briefing lists what moved by team name; a line opens the entry at its earlier results', async ({ page }) => {
    await signIn(page, 'jordan')
    const brief = await get<BriefingDto>(page, `/api/ask/briefing?quarter=${added.quarter}`)
    expect(brief.moved.length, 'results moved with the add').toBeGreaterThan(0)
    const names = brief.moved.map((m) => m.teamName)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))
    await page.goto(`/ask?briefing=${added.quarter}`)
    const section = widget(page).getByRole('region', { name: BRIEFING_TEXT.heading(added.label), exact: true })
    const moved = section.locator('summary', { hasText: MOVED_TEXT.heading(added.label) })
    // No counts (E4's guardrail): the heading alone.
    await expect(moved).toHaveText(MOVED_TEXT.heading(added.label))
    await axeAtBothSizes(page)
    await moved.click()
    for (const m of brief.moved) {
      const line = section.getByRole('link', { name: `${m.typeLabel} on ${m.teamName} (${m.interventionId})`, exact: true }).last()
      await expect(line).toHaveAttribute('href', `/interventions/${m.interventionId}#earlier-results`)
    }
    await expect(section.getByText(brief.moved[0].changes.join('; '), { exact: true }).first()).toBeVisible()
    await axeAtBothSizes(page)

    const m = brief.moved[0]
    const detail = await get<InterventionDetailDto>(page, `/api/interventions/${m.interventionId}`)
    expect(detail.earlierResults.length).toBeGreaterThan(0)
    await section.getByRole('link', { name: `${m.typeLabel} on ${m.teamName} (${m.interventionId})`, exact: true }).last().click()
    await expect(page).toHaveURL(new RegExp(`/interventions/${m.interventionId}#earlier-results$`))
    const earlier = page.locator('details#earlier-results')
    await expect(earlier).toHaveAttribute('open', '')
    for (const e of detail.earlierResults) {
      await expect(earlier.getByText(resultLine(e), { exact: true })).toBeVisible()
      await expect(earlier.getByText(MOVED_TEXT.stood(formatDate(e.until), e.quarterLabel), { exact: true })).toBeVisible()
    }
    if (await widget(page).isVisible()) await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
    await axeAtBothSizes(page, 'main')
  })
})
