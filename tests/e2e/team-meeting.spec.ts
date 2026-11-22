// Team reviews and planning in the browser (S10): the team review scene in Loopy from its starter or its own request
// (P6), Team results opening its discussion questions at #discussion, the review meeting that records each check-in
// through the Check-ins route and then shows the results (E2), the Log preview's evidence calendar (E3) and the notes for
// the team (E5). No live model and no AI fill: every card here is built by rules, and every new state passes axe at a
// computer's and a phone's width.
import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import type { InterventionDetailDto, PreviewDto, TeamBriefDto, TeamResultsDto } from '../../shared/api'
import { MEETING_TEXT, SCENE_TEXT } from '../../shared/briefing'
import { SYNTHETIC_NOTICE } from '../../shared/domain'
import { progressNote, teamNote } from '../../shared/teamNote'
import { ACCOUNT, allowed, expect, signIn, test } from './fixtures'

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

/** axe on `include` at both widths, as team-review.spec.ts does; for a page the sticky header and the launcher stand aside. */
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

/** Requests that would reach the model, and Loopy's change cards: none of these features makes either. */
function countModelCalls(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && (path === '/api/ask' || path === '/api/interventions/parse' || path.startsWith('/api/ask/actions') || path === '/api/ask/log-request')) sent.push(path)
  })
  return sent
}

let admin: APIRequestContext
test.beforeAll(async ({ playwright }, info) => {
  admin = await playwright.request.newContext({ baseURL: info.project.use.baseURL })
  const riley = ACCOUNT.riley
  expect((await admin.post('/api/auth/login', { data: { email: riley.email, password: riley.password } })).ok()).toBe(true)
  await admin.post('/api/auth/accept-notice', { data: {} })
})
// The meeting records a check-in and E5 logs an entry: the end-to-end database goes back to its original data after.
test.afterAll(async () => {
  expect((await admin.post('/api/admin/reset', { data: { confirm: 'RESET' } })).ok()).toBe(true)
  await admin.dispose()
})

test.describe('P6: the team review scene', () => {
  test('a manager taps the starter on a team’s page: the rules’ review set, and its link opens the discussion questions', async ({ page }) => {
    await signIn(page, 'sam')
    const model = countModelCalls(page)
    const brief = await get<TeamBriefDto>(page, '/api/ask/team-brief/G?in=loopy')
    expect(brief.completion.length, 'Deposit Account Services has an active entry').toBeGreaterThan(0)
    await page.goto('/teams/G')
    await openLoopy(page)
    await widget(page).getByRole('button', { name: SCENE_TEXT.starter('Deposit Account Services'), exact: true }).click()
    const turn = newest(page)
    await expect(turn.getByText(SCENE_TEXT.intro('Deposit Account Services'), { exact: true })).toBeVisible()
    for (const c of brief.completion) {
      await expect(turn.getByRole('link', { name: `${c.typeLabel} (${c.interventionId})`, exact: true })).toBeVisible()
      await expect(turn.getByRole('link', { name: SCENE_TEXT.checkIns(c.interventionId), exact: true })).toHaveAttribute('href', `/check-ins?intervention=${c.interventionId}`)
      const r = brief.results.find((x) => x.interventionId === c.interventionId)!
      await expect(turn.getByText(`Next step: ${r.nextStep}`, { exact: true }).first()).toBeVisible()
    }
    for (const [i, q] of brief.reviewQuestions.entries()) await expect(turn.getByText(`${i + 1}. “${q}”`, { exact: true })).toBeVisible()
    await expect(turn.getByText(brief.gallupNotice, { exact: true })).toBeVisible()
    await expect(turn.getByRole('link', { name: SCENE_TEXT.brief('Deposit Account Services'), exact: true })).toHaveAttribute('href', '/interventions?team=G&view=review')
    await expect(turn.getByRole('link', { name: SCENE_TEXT.meeting('Deposit Account Services'), exact: true })).toHaveAttribute('href', '/interventions?team=G&view=meeting')
    const discussion = turn.getByRole('link', { name: SCENE_TEXT.discussion('Deposit Account Services'), exact: true })
    await expect(discussion).toHaveAttribute('href', '/teams/G#discussion')
    await axeAtBothSizes(page)

    // The link opens Team results with the questions for the current focus item open and in view.
    await discussion.click()
    await expect(page).toHaveURL(/\/teams\/G#discussion$/)
    const section = page.locator('details#discussion')
    await expect(section).toHaveAttribute('open', '')
    await expect(section.getByText(brief.gallupNotice).first()).toBeVisible()
    if (await widget(page).isVisible()) await widget(page).getByRole('button', { name: 'Close', exact: true }).click()
    await axeAtBothSizes(page, 'main')
    expect(model).toEqual([])
  })

  test('the scene’s own request is read by rules, for a team in scope only; other wording still goes to Ask', async ({ page }) => {
    await signIn(page, 'sam')
    const model = countModelCalls(page)
    await page.goto('/app')
    await openLoopy(page)
    const box = widget(page).getByLabel('Your question', { exact: true })
    await box.fill('Prepare Mortgage Servicing’s review')
    await box.press('Enter')
    await expect(newest(page).getByText(SCENE_TEXT.intro('Mortgage Servicing'), { exact: true })).toBeVisible()
    await expect(box).toHaveValue('')
    // Team D is not Sam's: the server's own sentence, and nothing about the team. Sam's list holds no other team's name
    // (D201), so another team is read here by its id only; by its name the request goes to Ask, which declines it.
    allowed.statuses.add('403 /api/ask/team-brief/D')
    await box.fill('Get me ready for Team D’s team review')
    await box.press('Enter')
    await expect(newest(page).getByText('This team is outside your scope.', { exact: true })).toBeVisible()
    await axeAtBothSizes(page)
    expect(model).toEqual([])
  })
})

test.describe('E2: the review meeting', () => {
  test('one tap per check-in through the Check-ins route, then the results with no Undo, then the team’s actions in the Log form', async ({ page }) => {
    await signIn(page, 'sam')
    const model = countModelCalls(page)
    const teams = (await get<{ teams: { id: string; name: string }[] }>(page, '/api/meta')).teams
    let team: (typeof teams)[number] | undefined
    let brief: TeamBriefDto | undefined
    for (const t of teams) {
      brief = await get<TeamBriefDto>(page, `/api/ask/team-brief/${t.id}`)
      if (brief.completion.some((c) => c.due.length)) {
        team = t
        break
      }
    }
    expect(team, 'one of Sam’s teams has a check-in open').toBeDefined()
    const rows = brief!.completion.flatMap((c) => c.due).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)
    await page.goto(`/interventions?team=${team!.id}&view=review`)
    await page.getByRole('link', { name: SCENE_TEXT.meeting(team!.name), exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/interventions\\?team=${team!.id}&view=meeting$`))
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { level: 1, name: MEETING_TEXT.title(team!.name), exact: true })).toBeVisible()
    const [first, second] = brief!.reviewQuestions
    const step1 = main.getByRole('region', { name: `1. “${first}”`, exact: true })
    await expect(step1.getByRole('group', { name: /^Record the check-in due / })).toHaveCount(rows.length)
    // Results wait until the team moves on to the second question.
    await expect(main.getByRole('heading', { name: `2. “${second}”` })).toHaveCount(0)
    await axeAtBothSizes(page, 'main')

    const row = step1.getByRole('group', { name: /^Record the check-in due / }).first()
    const saved = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/check-ins/${rows[0].id}` && r.request().method() === 'POST')
    await row.getByRole('button', { name: 'Done as planned', exact: true }).click()
    expect((await saved).status()).toBe(200)
    await expect(step1.getByText('Recorded: Done as planned', { exact: true })).toBeVisible()
    const undo = step1.getByRole('button', { name: /^Undo the check-in due / })
    await expect(undo).toBeFocused()
    await axeAtBothSizes(page, 'main')

    await main.getByRole('button', { name: MEETING_TEXT.toResults, exact: true }).click()
    const heading = main.getByRole('heading', { level: 2, name: `2. “${second}”`, exact: true })
    await expect(heading).toBeFocused()
    await expect(undo).toHaveCount(0)
    const shown = await get<TeamBriefDto>(page, `/api/ask/team-brief/${team!.id}`)
    for (const r of shown.results) await expect(main.getByRole('heading', { name: `${r.typeLabel} (${r.interventionId})`, exact: true })).toBeVisible()
    const actions = main.getByRole('region', { name: MEETING_TEXT.actions, exact: true })
    const log = actions.getByRole('link', { name: MEETING_TEXT.log(team!.name), exact: true })
    await expect(log).toHaveAttribute('href', `/log?team=${team!.id}`)
    await actions.getByLabel('Focus item').selectOption('Q04')
    await expect(log).toHaveAttribute('href', `/log?team=${team!.id}&focus=Q04`)
    await axeAtBothSizes(page, 'main')
    await log.click()
    await expect(page.getByLabel('Focus item')).toHaveValue('Q04')
    // The team's own focus item stays as an intervention is picked; its intended outcome comes from the menu.
    const coaching = (await get<{ menu: { type: string; focusItem: string; outcome: string }[] }>(page, '/api/meta')).menu.find((m) => m.type === 'Coaching')!
    expect(coaching.focusItem, 'the menu would set another item').not.toBe('Q04')
    await page.getByRole('radio', { name: /^Coaching/ }).check()
    await expect(page.getByLabel('Focus item')).toHaveValue('Q04')
    await expect(page.getByLabel('Intended outcome')).toHaveValue(coaching.outcome)
    expect(model).toEqual([])
  })
})

test.describe('E3 and E5: the evidence calendar and the notes for the team', () => {
  test('the Log preview says the calendar behind Why this date; once saved, a plan note to copy, and the brief’s progress note', async ({ page, browserName }) => {
    await signIn(page, 'sam')
    const model = countModelCalls(page)
    if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    const { currentDate } = await get<{ currentDate: string }>(page, '/api/meta')
    const preview = (await (await page.request.post('/api/interventions/preview', { data: { startDate: currentDate, focusItem: 'Q06', outcome: 'csat', teamIds: ['G'] } })).json()) as PreviewDto
    expect(preview.calendar.length).toBeGreaterThan(0)
    await page.goto('/log')
    await page.getByRole('radio', { name: /^Coaching/ }).check()
    await page.getByRole('group', { name: 'Team' }).getByRole('button', { name: 'Deposit Account Services' }).click()
    await page.getByLabel('Focus item').selectOption('Q06')
    await page.getByLabel('Intended outcome').selectOption('csat')
    // Its own start, so no other test's Coaching for Deposit Account Services is the same plan.
    const start = new Date(Date.parse(`${currentDate}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10)
    await page.getByLabel('Start date').fill(start)
    const calendar = (await (await page.request.post('/api/interventions/preview', { data: { startDate: start, focusItem: 'Q06', outcome: 'csat', teamIds: ['G'] } })).json()) as PreviewDto
    for (const size of SIZES) {
      await page.setViewportSize(size)
      // Each layout has its own closed Why this date: by Save on a phone, in the side card on a computer (D193).
      await page.getByText('Why this date', { exact: true }).filter({ visible: true }).click()
      for (const line of calendar.calendar) await expect(page.getByText(line, { exact: true }).filter({ visible: true })).toBeVisible()
    }
    await page.setViewportSize(SIZES[0])
    await axeAtBothSizes(page, 'main')

    const saved = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/interventions' && r.request().method() === 'POST')
    await page.getByRole('button', { name: 'Save intervention' }).click()
    const { created } = await (await saved).json()
    await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
    await page.getByText('A plan note for Deposit Account Services', { exact: true }).click()
    const note = page.getByLabel('Plan note for Deposit Account Services', { exact: true })
    await expect(note).toBeVisible()
    const team = await get<TeamResultsDto>(page, '/api/teams/G')
    const focus = team.interventions.find((iv) => iv.id === created[0].id)!.focusItem
    const actions = team.interventions.filter((iv) => iv.status === 'Active' && iv.focusItem === focus)
    await expect(note).toHaveValue(teamNote('Deposit Account Services', focus, actions))
    await expect(note).toHaveValue(new RegExp(`${SYNTHETIC_NOTICE}$`))
    // Each action can be left out; the last one left keeps the note.
    for (const a of actions) await expect(page.getByRole('checkbox', { name: `${a.typeLabel} (${a.id})`, exact: true })).toBeChecked()
    if (actions.length > 1) {
      await page.getByRole('checkbox', { name: `${actions[0].typeLabel} (${actions[0].id})`, exact: true }).uncheck()
      await expect(note).toHaveValue(teamNote('Deposit Account Services', focus, actions.slice(1)))
    }
    await axeAtBothSizes(page, 'main')
    if (browserName === 'chromium') {
      await page.getByRole('button', { name: 'Copy: Plan note for Deposit Account Services', exact: true }).click()
      await expect(page.getByRole('status').getByText('Copied.', { exact: true })).toBeVisible()
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await note.inputValue())
    }

    // The brief's progress note: each active entry's latest answer and next check-in, from its own page's data.
    const brief = await get<TeamBriefDto>(page, '/api/ask/team-brief/G')
    const details = await Promise.all(brief.completion.map((c) => get<InterventionDetailDto>(page, `/api/interventions/${c.interventionId}`)))
    await page.goto('/interventions?team=G&view=review')
    await page.getByText('A progress note for Deposit Account Services', { exact: true }).click()
    const progress = page.getByLabel('Progress note for Deposit Account Services', { exact: true })
    await expect(progress).toHaveValue(
      progressNote(
        'Deposit Account Services',
        details.map(({ intervention: iv, checkIns }) => ({ typeLabel: iv.typeLabel, owner: iv.owner, startDate: iv.startDate, nextDue: iv.nextDue, recorded: checkIns.flatMap((c) => (c.recordedDate && c.response ? [{ dueDate: c.dueDate, response: c.response }] : [])) })),
      ),
    )
    await axeAtBothSizes(page, 'main')
    expect(model).toEqual([])
  })
})
