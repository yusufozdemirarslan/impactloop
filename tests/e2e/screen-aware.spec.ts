// Slice S7a in the browser: Loopy sends the page in view with each question (P2), a clarifying question's choices are
// tapped as picks (A4), an answer's filtered views (P3), and a hand-off that opens an entry's Stop or Correct panel with
// its date, read once (P1). No live model: answers are served in the browser; the panels run against the real server and
// nothing is stopped or saved.
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { AnswerDto, InterventionDetailDto, InterventionsDto, MetaDto, PanelState } from '../../shared/api'
import { interventionsLink, listed } from '../../shared/links'
import { expect, signIn, test } from './fixtures'

const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const newest = (page: Page) => widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T
let answerId = 970_000

async function openLoopy(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await expect(widget(page)).toBeVisible()
}
async function ask(page: Page, question: string) {
  await openLoopy(page)
  await widget(page).getByLabel('Your question', { exact: true }).fill(question)
  await widget(page).getByRole('button', { name: 'Ask', exact: true }).click()
  await expect(newest(page).getByText(question, { exact: true })).toBeVisible()
}
/** Answers each question with the next of `answers`, keeping every request body sent. */
async function serve(page: Page, answers: Partial<AnswerDto>[]) {
  const sent: Record<string, unknown>[] = []
  const conversationId = randomUUID()
  await page.route(
    (url) => url.pathname === '/api/ask',
    (route) => {
      const body = route.request().postDataJSON()
      sent.push(body)
      const over = answers[Math.min(sent.length - 1, answers.length - 1)]
      route.fulfill({ json: { id: ++answerId, conversationId, question: body.question, answerType: 'general', restatement: '', explanation: 'Here it is.', explanationSource: 'rule-based', verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', model: 'rules', synthetic: true, fromCache: false, latencyMs: 1, ...over } })
    },
  )
  return { sent, conversationId }
}
/** The whole page, with no exceptions: each problem with where it is. */
const axe = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
const stopHandoff = (state?: PanelState): Partial<AnswerDto> => ({
  explanation: 'That is IL-1050. Nothing changes until you do.',
  handoff: { interventionId: 'IL-1050', teamId: 'G', panel: 'stop', links: [{ text: 'Open the Stop panel', to: '/interventions/IL-1050?panel=stop', ...(state ? { state } : {}) }] },
})
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }

test.beforeEach(async ({ page }) => {
  await signIn(page, 'sam')
})

test('a question carries the page’s path, never its search; an answer about the page says so, and Remove asks without it (P2)', async ({ page }) => {
  const { sent } = await serve(page, [{}, { page: { kind: 'intervention', id: 'IL-1042', teamId: 'C' } }, { explanation: 'About all of them.' }])
  await page.goto('/interventions?type=Coaching&team=c')
  await ask(page, 'Which of these has a result?')
  expect(sent[0]).toMatchObject({ question: 'Which of these has a result?', at: '/interventions' })
  await expect(newest(page).getByText(/^About this page/)).toHaveCount(0)
  await page.goto('/interventions/IL-1042')
  await ask(page, 'Did this make a difference?')
  expect(sent[1].at).toBe('/interventions/IL-1042')
  const chip = newest(page).getByText('About this page: IL-1042', { exact: true })
  await expect(chip).toBeVisible()
  await newest(page).getByRole('button', { name: 'Remove, and ask again without this page', exact: true }).click()
  await expect(newest(page).getByText('About all of them.', { exact: true })).toBeVisible()
  expect(sent[2]).toEqual({ question: 'Did this make a difference?', conversationId: expect.any(String) })
  // The earlier turn keeps its chip, with nothing to remove once a newer turn follows.
  await expect(chip).toHaveCount(0)
  await expect(widget(page).getByText('About this page: IL-1042', { exact: true })).toBeVisible()
  await expect(widget(page).getByRole('button', { name: 'Remove, and ask again without this page' })).toHaveCount(0)
})

test('the newest clarifying question’s choices are taps that send a pick; once answered they read as text (A4)', async ({ page }) => {
  const options = [
    { id: 'IL-1042', teamId: 'C', label: 'Weekly one-on-ones · Mortgage Servicing · started Thursday, January 8, 2026' },
    { id: 'IL-1050', teamId: 'G', label: 'Recognition routine · Deposit Account Services · started Monday, February 16, 2026' },
  ]
  const { sent, conversationId } = await serve(page, [{ answerType: 'clarify', clarifyingQuestion: 'Do you mean the one-on-ones on Mortgage Servicing or the routine on Deposit Account Services?', explanation: null, options }, { explanation: 'About IL-1042.' }])
  await page.goto('/app')
  await ask(page, 'Did our new meetings make a difference?')
  const choices = newest(page).getByRole('list', { name: 'Choices', exact: true })
  // A typed answer works too, as the question box's placeholder says (D193: no hint line above the choices).
  await expect(widget(page).getByLabel('Your question', { exact: true })).toHaveAttribute('placeholder', 'Answer the question above')
  await expect(choices.getByRole('button')).toHaveText(options.map((o) => o.label))
  expect(await axe(page)).toEqual([])
  await choices.getByRole('button', { name: options[0].label, exact: true }).click()
  await expect(newest(page).getByText('About IL-1042.', { exact: true })).toBeVisible()
  expect(sent[1]).toMatchObject({ pick: 'IL-1042', conversationId })
  // The answered question keeps its choices as text, with nothing to tap.
  const earlier = widget(page).getByRole('region', { name: 'Conversation', exact: true }).locator('article').filter({ hasText: 'One question first' })
  await expect(earlier.getByRole('button', { name: options[0].label })).toHaveCount(0)
  await expect(earlier.getByText(options[1].label, { exact: true })).toBeVisible()
})

test('an answer with more results than its cards says how many and links them (P3)', async ({ page }) => {
  const detail = await get<InterventionDetailDto>(page, '/api/interventions/IL-1042')
  const iv = detail.intervention
  const verdict = { interventionId: iv.id, teamId: iv.teamId, teamName: iv.teamName, typeLabel: iv.typeLabel, status: iv.status, assessment: iv.assessment, charts: [], discussion: null }
  await serve(page, [{ answerType: 'verdict', verdicts: [verdict, { ...verdict, interventionId: 'IL-1050', teamId: 'G', teamName: 'Deposit Account Services' }], links: [{ kind: 'interventions', text: 'Open all on Interventions (type: Weekly one-on-ones)', to: '/interventions?type=Weekly+one-on-ones', of: 14 }] }])
  await page.goto('/app')
  await ask(page, 'Show me every weekly one-on-ones intervention.')
  await expect(newest(page).getByText('Showing 2 of 14', { exact: true })).toBeVisible()
  await expect(newest(page).getByRole('link', { name: 'Open all on Interventions (type: Weekly one-on-ones)' })).toHaveAttribute('href', '/interventions?type=Weekly+one-on-ones')
})

test('an answer’s library entries open on the library’s Measures and methods tab, where they live (P3)', async ({ page }) => {
  await serve(page, [{ library: [{ id: 'method-1', title: 'How similar teams are chosen', body: 'Teams with the same function and a close baseline.', source: 'ImpactLoop method' }] }])
  await page.goto('/app')
  await ask(page, 'How are similar teams chosen?')
  await newest(page).getByRole('link', { name: 'Open the library', exact: true }).click()
  await expect(page).toHaveURL(/\/library\?tab=measures$/)
  await expect(page.getByRole('tab', { name: 'Measures and methods', exact: true })).toHaveAttribute('aria-selected', 'true')
})

test('a hand-off opens the Stop panel with Loopy’s date, read once, and nothing is stopped (P1)', async ({ page }) => {
  const date = '2026-10-23'
  await serve(page, [{ explanation: 'That is IL-1050. Nothing changes until you do.', handoff: { interventionId: 'IL-1050', teamId: 'G', panel: 'stop', links: [{ text: 'Record the check-ins first', to: '/check-ins?intervention=IL-1050' }, { text: 'Open the Stop panel', to: '/interventions/IL-1050?panel=stop', state: { date } }] } }])
  await page.goto('/app')
  await ask(page, 'We stopped the recognition routine on Deposit Account Services last Friday.')
  await expect(newest(page).getByRole('link', { name: 'Record the check-ins first' })).toHaveAttribute('href', '/check-ins?intervention=IL-1050')
  expect(await axe(page)).toEqual([])
  await newest(page).getByRole('link', { name: 'Open the Stop panel', exact: true }).click()
  await expect(page).toHaveURL(/\/interventions\/IL-1050$/)
  await expect(page.getByRole('heading', { name: 'Stop this intervention', exact: true })).toBeVisible()
  await expect(page.getByLabel('Stop date')).toHaveValue(date)
  expect((await get<InterventionDetailDto>(page, '/api/interventions/IL-1050')).intervention.status).toBe('Active')
  // Used once: the page's own buttons then open either panel with the entry's own values, never Loopy's date.
  const { intervention } = await get<InterventionDetailDto>(page, '/api/interventions/IL-1050')
  const { currentDate } = await get<MetaDto>(page, '/api/meta')
  await page.getByRole('button', { name: 'Keep it running', exact: true }).click()
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  await expect(page.getByLabel('Start date')).toHaveValue(intervention.startDate)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Stop intervention', exact: true }).click()
  await expect(page.getByLabel('Stop date')).toHaveValue(currentDate)
  await page.getByRole('button', { name: 'Keep it running', exact: true }).click()
  // Read once: a reload opens no panel and keeps no date.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Stop this intervention', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Stop intervention', exact: true }).click()
  await expect(page.getByLabel('Stop date')).not.toHaveValue(date)
  await page.getByRole('button', { name: 'Keep it running', exact: true }).click()
})

test('the Correct panel’s address opens it once, and an entry the page cannot correct opens nothing (P1)', async ({ page }) => {
  await page.goto('/interventions/IL-1042?panel=correct')
  await expect(page.getByRole('heading', { name: 'Correct this intervention', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  // IL-0995 has its final verdict: no Correct is offered there.
  await page.goto('/interventions/IL-0995?panel=correct')
  await expect(page).toHaveURL(/\/interventions\/IL-0995$/)
  await expect(page.getByRole('heading', { name: 'Correct this intervention', exact: true })).toHaveCount(0)
})

test('a panel link on the entry’s own page asks before it replaces a panel holding input, with router state or without; Back opens no panel (P1)', async ({ page }) => {
  const dialogs: string[] = []
  let next: 'accept' | 'dismiss' = 'dismiss'
  page.on('dialog', async (d) => {
    dialogs.push(d.message())
    await (next === 'accept' ? d.accept() : d.dismiss())
  })
  const date = '2026-10-23'
  // A hand-off's link carries router state; A2's next-step link, like a link kept from before, carries none.
  await serve(page, [stopHandoff({ date }), stopHandoff()])
  await page.goto('/interventions/IL-1050')
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  const weeks = page.getByLabel('Check-in interval')
  const typed = (await weeks.inputValue()) === '3' ? '4' : '3'
  await weeks.selectOption(typed)
  const correctPanel = page.getByRole('heading', { name: 'Correct this intervention', exact: true })
  await ask(page, 'We stopped the recognition routine on Deposit Account Services last Friday.')
  await ask(page, 'And again, please.')
  const links = widget(page).getByRole('link', { name: 'Open the Stop panel', exact: true })
  await expect(links).toHaveCount(2)
  for (const [i, link] of [links.first(), links.last()].entries()) {
    await link.click()
    await expect.poll(() => dialogs.length).toBe(i + 1)
    expect(dialogs[i]).toBe('Leave this page? Changes you have not saved will be lost.')
    await expect(page).toHaveURL(/\/interventions\/IL-1050$/)
    await expect(correctPanel).toBeVisible()
    await expect(weeks).toHaveValue(typed)
  }
  // OK opens the Stop panel with Loopy's date, and the address loses the panel.
  next = 'accept'
  await links.first().click()
  await expect(page.getByLabel('Stop date')).toHaveValue(date)
  await expect(correctPanel).toHaveCount(0)
  await expect(page).toHaveURL(/\/interventions\/IL-1050$/)
  expect(dialogs).toHaveLength(3)
  // Keep it running leaves nothing unsaved; another page and Back bring the entry back with no panel.
  await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Keep it running', exact: true }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Check-ins', exact: true }).click()
  await expect(page).toHaveURL(/\/check-ins$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/interventions\/IL-1050$/)
  await expect(page.getByRole('button', { name: 'Stop intervention', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Stop this intervention', exact: true })).toHaveCount(0)
  expect(dialogs).toHaveLength(3)
  expect((await get<InterventionDetailDto>(page, '/api/interventions/IL-1050')).intervention.status).toBe('Active')
})

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`choices, filtered views and a hand-off pass axe, and each link lands where it says, at ${size} size (A4, P3, P7, P1)`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const all = (await get<InterventionsDto>(page, '/api/interventions')).interventions
    const iv = all.find((r) => r.id === 'IL-1042')!
    const filters = { teamId: iv.teamId }
    const n = all.filter((r) => listed(r, filters)).length
    const more = interventionsLink(filters, false, n)
    const verdict = { interventionId: iv.id, teamId: iv.teamId, teamName: iv.teamName, typeLabel: iv.typeLabel, status: iv.status, assessment: iv.assessment, charts: [], discussion: null }
    const options = [
      { id: 'IL-1042', teamId: 'C', label: 'Weekly one-on-ones · Mortgage Servicing · started Thursday, January 8, 2026' },
      { id: 'IL-1050', teamId: 'G', label: 'Recognition routine · Deposit Account Services · started Monday, February 16, 2026' },
    ]
    await serve(page, [
      // P2's chip and its Remove, beside the choices.
      { answerType: 'clarify', clarifyingQuestion: 'Do you mean the one-on-ones on Mortgage Servicing or the routine on Deposit Account Services?', explanation: null, options, page: { kind: 'team', id: 'G', teamId: 'G' } },
      { answerType: 'verdict', verdicts: [verdict], links: [more] },
      stopHandoff({ date: '2026-10-23' }),
    ])
    await page.goto('/app')
    await ask(page, 'Did our new meetings make a difference?')
    const choices = newest(page).getByRole('list', { name: 'Choices', exact: true })
    await expect(choices.getByRole('button')).toHaveCount(2)
    await expect(newest(page).getByRole('button', { name: 'Remove, and ask again without this page', exact: true })).toBeVisible()
    expect(await axe(page), 'choices').toEqual([])
    await choices.getByRole('button', { name: options[0].label, exact: true }).click()
    await expect(newest(page).getByText(`Showing 1 of ${n}`, { exact: true })).toBeVisible()
    expect(await axe(page), 'filtered view').toEqual([])
    await ask(page, 'We stopped the recognition routine on Deposit Account Services last Friday.')
    await expect(newest(page).getByRole('link', { name: 'Open the Stop panel', exact: true })).toBeVisible()
    expect(await axe(page), 'hand-off').toEqual([])

    // P3 and P7: the list the answer counted, that team only; Loopy gives way as for any link to another page.
    await widget(page).getByRole('link', { name: more.text, exact: true }).click()
    await expect(page).toHaveURL((url) => url.pathname === '/interventions' && url.search === `?teamId=${iv.teamId}`)
    await expect(page.getByRole('button', { name: `${iv.teamName} only`, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('main tbody th')).toHaveCount(n)
    await expect(widget(page)).toBeVisible({ visible: size === 'desktop' })
    expect(await axe(page), 'Interventions').toEqual([])

    // P1: the entry's Stop panel, open with Loopy's date.
    await openLoopy(page)
    await newest(page).getByRole('link', { name: 'Open the Stop panel', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Stop this intervention', exact: true })).toBeVisible()
    await expect(page.getByLabel('Stop date')).toHaveValue('2026-10-23')
    expect(await axe(page), 'Stop panel').toEqual([])
  })
}
