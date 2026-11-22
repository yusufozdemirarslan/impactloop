// Rules-only Loopy (S4): exact-row links (P7), the result-changed note (A5), suggestions for the page in view (P5), Loopy
// while Ask is paused (N2), what needs the asker (C1) and what Loopy changed (I4), rule warnings before Save (H1) and the
// Log form's group buttons (B4). No live model: every question is answered in the browser or refused there, and each new state passes axe at a
// computer's and a phone's width.
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { ASK_PAUSED } from '../../shared/ai'
import type { AgendaDto, AiStatusDto, CheckInRowDto, InterventionsDto, MetaDto, PreviewDto } from '../../shared/api'
import { RESULT_CHANGED_NOTE } from '../../shared/briefing'
import { START_TOO_EARLY } from '../../shared/corrections'
import { addDays, formatDate } from '../../shared/dates'
import { allowed, expect, signIn, test } from './fixtures'
import { teamName } from '../../server/data/org'

const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]
const widget = (page: Page) => page.getByRole('dialog', { name: 'Loopy', exact: true })
const agendaOf = (page: Page) => widget(page).getByRole('region', { name: 'What needs you', exact: true })
const suggestionsOf = (page: Page) => widget(page).getByRole('region', { name: 'Suggested questions', exact: true })
const askPause = (page: Page) => widget(page).getByRole('status').filter({ hasText: /^Ask is paused/ })
const get = async <T,>(page: Page, path: string) => (await (await page.request.get(path)).json()) as T

async function openLoopy(page: Page) {
  if (!(await widget(page).isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await expect(widget(page)).toBeVisible()
}

/** What needs you, opened: it starts closed, its summary line saying what it holds (X15). */
async function openAgenda(page: Page) {
  const block = agendaOf(page)
  const toggle = block.getByRole('button', { name: /^(Show|Hide) what needs you$/ })
  await expect(toggle).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  return block
}

/**
 * axe on `include` at a computer's and a phone's width, opening Loopy again where a width change closed it. For a page,
 * the sticky header and the closed Loopy launcher stand aside meanwhile: they float over whatever the scroll has put under
 * them, which axe's target size rule counts against that control, whatever the state under test (the parity records
 * read each page at its top). In Loopy, the docked question box does the same to whatever the scroll has put under it,
 * for target size and colour contrast, so it sits in the flow at the conversation's end meanwhile, still checked.
 */
async function axeAtBothSizes(page: Page, include: string) {
  const dialog = include === '[role="dialog"]'
  const aside = (hidden: boolean) =>
    page.evaluate((hidden) => {
      for (const el of document.querySelectorAll<HTMLElement>('header.sticky.top-0.z-30, button[title="Open Loopy"]')) el.style.visibility = hidden ? 'hidden' : ''
    }, hidden)
  const docked = (on: boolean) =>
    page.evaluate((on) => {
      for (const el of document.querySelectorAll<HTMLElement>('[role="dialog"] form:has(#ask-question)')) el.style.position = on ? '' : 'static'
    }, on)
  for (const size of SIZES) {
    await page.setViewportSize(size)
    if (dialog) await openLoopy(page)
    else await aside(true)
    if (dialog) await docked(false)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const found = (await new AxeBuilder({ page }).include(include).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    if (!dialog) await aside(false)
    else await docked(true)
    expect(found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `${include} at ${size.width} px`).toEqual([])
  }
  await page.setViewportSize(SIZES[0])
}

/** Counts Ask's questions, so a test can show none reached the model. */
function countAsks(page: Page) {
  const sent: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && (path === '/api/ask' || path === '/api/interventions/parse')) sent.push(path)
  })
  return sent
}

test.describe('P7: links land on the exact row', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, 'jordan')
  })

  test('Interventions: ?teamId=C lists Mortgage Servicing only, never Retirement Accounts, behind a control that removes it', async ({ page }) => {
    const all = (await get<InterventionsDto>(page, '/api/interventions')).interventions
    const teamC = all.filter((iv) => iv.teamId === 'C')
    expect(teamC.length).toBeGreaterThan(0)
    expect(all.some((iv) => iv.teamId === 'CC'), 'Retirement Accounts is in scope, so a prefix search would list it').toBe(true)
    await page.goto('/interventions?teamId=C')
    const only = page.getByRole('button', { name: 'Mortgage Servicing only', exact: true })
    await expect(only).toHaveAttribute('aria-pressed', 'true')
    const teams = page.locator('main tbody th')
    await expect(teams).toHaveCount(teamC.length)
    for (const name of await teams.locator('span.font-semibold').allInnerTexts()) expect(name).toBe('Mortgage Servicing')
    // Pressing it lists every team again, and the address no longer names the team.
    await only.click()
    await expect(page).toHaveURL(/\/interventions$/)
    await expect(teams).toHaveCount(all.length)

    // Show all interventions clears it with the other filters.
    const absent = [...new Set(all.map((iv) => iv.type))].find((t) => !teamC.some((iv) => iv.type === t || iv.playbookCategory === t))!
    await page.goto(`/interventions?teamId=C&type=${encodeURIComponent(absent)}`)
    await page.getByRole('button', { name: 'Show all interventions' }).click()
    await expect(page).toHaveURL(/\/interventions$/)
    await expect(only).toHaveCount(0)
  })

  test('Interventions: ?intervention= marks its row and focuses its link; an unknown id or team leaves the address', async ({ page }) => {
    const all = (await get<InterventionsDto>(page, '/api/interventions')).interventions
    const target = all.find((iv) => iv.teamId === 'C')!
    await page.goto(`/interventions?teamId=C&intervention=${target.id}`)
    const marked = page.locator('main tr[aria-current="true"]')
    await expect(marked).toHaveCount(1)
    await expect(marked.getByRole('link', { name: target.typeLabel, exact: true })).toBeFocused()
    await expect(marked).toContainText(target.id)
    await axeAtBothSizes(page, 'main')

    await page.goto('/interventions?intervention=IL-999999&teamId=QQQ')
    await expect(page).toHaveURL(/\/interventions$/)
    await expect(marked).toHaveCount(0)
    await expect(page.getByRole('button', { name: /only$/ })).toHaveCount(0)
  })

  test('Home: #team-C opens the dashboard with Mortgage Servicing’s row marked and its link focused; an unknown team leaves the address', async ({ page }) => {
    await page.goto('/app#team-C')
    const marked = page.locator('#intervention-dashboard tr[aria-current="true"]')
    await expect(marked).toHaveCount(1)
    await expect(page.locator('#intervention-dashboard')).toHaveAttribute('open', '')
    await expect(marked.getByRole('link', { name: 'Mortgage Servicing', exact: true })).toBeFocused()
    await axeAtBothSizes(page, 'main')

    await page.goto('/app#team-I')
    await expect(page).toHaveURL(/\/app$/)
    await expect(marked).toHaveCount(0)
  })
})

test.describe('B4 and H1: the Log form', () => {
  test('group buttons tick a unit’s teams in one function, in one tap and with no AI, and tick them off again', async ({ page }) => {
    await signIn(page, 'jordan')
    const sent = countAsks(page)
    await page.goto('/log')
    const groups = page.getByRole('group', { name: 'Groups', exact: true })
    const teams = page.getByRole('group', { name: /^Teams/ })
    const ashford = groups.getByRole('button', { name: 'Ashford Center · Customer service · 10 teams', exact: true })
    await ashford.click()
    await expect(ashford).toHaveAttribute('aria-pressed', 'true')
    await expect(teams.getByRole('button', { pressed: true })).toHaveText(['A', 'B', 'C', 'E', 'F', 'G', 'H', 'J', 'L', 'M'].map(teamName).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))
    await expect(page.getByText('10 selected', { exact: true })).toBeVisible()
    await groups.getByRole('button', { name: /^Ashford Center · Card disputes and fraud/ }).click()
    await expect(page.getByText('12 selected', { exact: true })).toBeVisible()
    await axeAtBothSizes(page, 'main')
    await ashford.click()
    await expect(ashford).toHaveAttribute('aria-pressed', 'false')
    await expect(teams.getByRole('button', { pressed: true })).toHaveText(['Card Fraud Detection', 'Identity Theft Response'])
    expect(sent).toEqual([])
  })

  test('a people manager logs one team, so the form has no group buttons', async ({ page }) => {
    await signIn(page, 'sam')
    await page.goto('/log')
    await expect(page.getByRole('radio').first()).toBeVisible()
    await expect(page.getByRole('group', { name: 'Groups', exact: true })).toHaveCount(0)
  })

  test('the rules’ warnings show before Save, in the preview’s own sentences, team by team where they differ, and never block it', async ({ page }) => {
    await signIn(page, 'jordan')
    const meta = await get<MetaDto>(page, '/api/meta')
    const option = meta.menu.find((m) => m.status === 'Active')!
    const start = addDays(meta.currentDate, -14)
    await page.goto('/log')
    await page.getByRole('radio', { name: new RegExp(`^${option.type}`) }).check()
    const teams = page.getByRole('group', { name: /^Teams/ })
    // More than eight teams wait behind the search or Show all (D193).
    await teams.getByRole('button', { name: /^Show all \d+ teams$/ }).click()
    await teams.getByRole('button', { name: 'Mortgage Servicing', exact: true }).click()
    await teams.getByRole('button', { name: 'Card Fraud Detection', exact: true }).click()
    // Identity Theft Response is below the privacy minimum, so it gets only the privacy reason, and the other two share no line with it.
    await teams.getByRole('button', { name: 'Identity Theft Response', exact: true }).click()
    await page.getByLabel('Start date').fill(start)
    await page.getByLabel('Focus item').selectOption('Q12')
    const preview = (await (await page.request.post('/api/interventions/preview', { data: { startDate: start, focusItem: 'Q12', outcome: option.outcome, teamIds: ['C', 'D', 'K'], type: option.type } })).json()) as PreviewDto
    const teamsOf = new Map<string, string[]>()
    for (const t of preview.teams) for (const w of [...(t.reason && t.reason !== preview.reason ? [t.reason] : []), ...t.warnings]) teamsOf.set(w, [...(teamsOf.get(w) ?? []), t.teamName])
    const names = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
    const expected = [...preview.warnings, ...[...teamsOf].map(([w, teams]) => `${names(teams)}: ${w}`)]
    // A line two teams share is said once, after both names.
    expect(expected.some((w) => /^Card Fraud Detection and Mortgage Servicing: Q12 needs four reportable after quarters/.test(w))).toBe(true)
    expect(expected.some((w) => w.startsWith('Identity Theft Response: '))).toBe(true)
    const checks = page.locator('main div').filter({ has: page.getByText('Rule checks', { exact: true }) }).last().getByRole('listitem')
    await expect(checks).toHaveText(expected)
    // The rules state what follows; they never suggest a date. Logging 14 days after the start is said after Save (H1).
    for (const line of expected) expect(line).not.toMatch(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b|\d{4}-\d{2}-\d{2}|Logged/)
    await expect(page.getByRole('button', { name: 'Save 3 interventions' })).toBeEnabled()
    await axeAtBothSizes(page, 'main')
  })

  test('the same plan as a running entry is named before Save, in the save’s own words (H1)', async ({ page }) => {
    await signIn(page, 'sam')
    const meta = await get<MetaDto>(page, '/api/meta')
    const active = new Set(meta.menu.filter((m) => m.status === 'Active').map((m) => m.type))
    const same = (await get<InterventionsDto>(page, '/api/interventions')).interventions.find((iv) => iv.status !== 'Stopped' && active.has(iv.type) && iv.startDate >= addDays(meta.currentDate, -365))!
    await page.goto('/log')
    await page.getByRole('radio', { name: new RegExp(`^${same.type}`) }).check()
    await page.getByRole('group', { name: /^Team/ }).getByRole('button', { name: same.teamName, exact: true }).click()
    await page.getByLabel('Start date').fill(same.startDate)
    await page.getByLabel('Focus item').selectOption(same.focusItem)
    await page.getByLabel('Intended outcome').selectOption(same.outcome)
    const checks = page.locator('main div').filter({ has: page.getByText('Rule checks', { exact: true }) }).last().getByRole('listitem')
    await expect(checks.first()).toHaveText(`${same.teamName} already has this intervention starting ${formatDate(same.startDate)} (${same.id}). Open it to correct it instead.`)
    await expect(page.getByRole('button', { name: 'Save intervention' })).toBeEnabled()
  })

  test('after Save, an entry logged more than a week after its start says what that does to a verdict (H1)', async ({ page }) => {
    await signIn(page, 'sam')
    const meta = await get<MetaDto>(page, '/api/meta')
    const option = meta.menu.find((m) => m.status === 'Active')!
    // The save is played, so nothing is written.
    await page.route(
      (url) => url.pathname === '/api/interventions',
      (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 201, json: { created: [{ id: 'IL-9999', teamId: 'C', earliestVerdictDate: addDays(meta.currentDate, 200) }], reason: null } }) : route.fallback()),
    )
    await page.goto('/log')
    await page.getByRole('radio', { name: new RegExp(`^${option.type}`) }).check()
    await page.getByRole('group', { name: /^Team/ }).getByRole('button', { name: 'Mortgage Servicing', exact: true }).click()
    await page.getByLabel('Start date').fill(addDays(meta.currentDate, -14))
    await page.getByRole('button', { name: 'Save intervention' }).click()
    await expect(page.getByRole('heading', { name: 'Intervention logged' })).toBeVisible()
    await expect(page.locator('main').getByText('Logged 14 days after the start: if a verdict comes, its confidence is one level lower.', { exact: true })).toBeVisible()
    await axeAtBothSizes(page, 'main')
  })

  test('the Correct panel says before Save when a new start leaves the result descriptive for good (H1)', async ({ page }) => {
    await signIn(page, 'sam')
    const meta = await get<MetaDto>(page, '/api/meta')
    const iv = (await get<InterventionsDto>(page, '/api/interventions')).interventions.find((x) => x.status !== 'Stopped' && x.teamId === 'C')!
    // As if logged today, so a new start still changes what is assessed.
    await page.route(
      (url) => url.pathname === `/api/interventions/${iv.id}`,
      async (route) => {
        const res = await route.fetch()
        const body = await res.json()
        await route.fulfill({ response: res, json: { ...body, intervention: { ...body.intervention, loggedDate: meta.currentDate } } })
      },
    )
    await page.goto(`/interventions/${iv.id}`)
    await page.getByRole('button', { name: 'Correct', exact: true }).click()
    const line = page.getByText(START_TOO_EARLY, { exact: true })
    await page.getByLabel('Start date').fill(addDays(meta.currentDate, -20))
    await expect(line).toHaveCount(0)
    await page.getByLabel('Start date').fill(addDays(meta.currentDate, -45))
    await expect(line).toBeVisible()
    await axeAtBothSizes(page, 'main')
  })
})

test.describe('C1: what needs the asker, as Loopy opens', () => {
  test('a manager sees Home’s items in Home’s words, and answers a due check-in on a card that only Confirm saves', async ({ page }) => {
    await signIn(page, 'sam')
    const sent = countAsks(page)
    const agenda = await get<AgendaDto>(page, '/api/ask/agenda')
    expect(agenda.answerInLoopy).toBe(true)
    expect(agenda.attention.length + agenda.due.length).toBeGreaterThan(0)
    await page.goto('/app')
    await openLoopy(page)
    const block = agendaOf(page)
    await expect(block).toBeVisible()
    // It never takes focus.
    expect(await block.evaluate((el) => el.contains(document.activeElement))).toBe(false)
    expect(agenda.attention.length).toBeGreaterThan(0)
    const items = block.getByRole('list').first().getByRole('listitem')
    // X15: closed as Loopy opens, its summary line counting its parts in their own words.
    const show = block.getByRole('button', { name: 'Show what needs you', exact: true })
    await expect(show).toHaveAttribute('aria-expanded', 'false')
    await expect(items).toHaveCount(0)
    await expect(block.getByText(`Needs attention: ${agenda.attention.length}`, { exact: true }).filter({ visible: true })).toHaveCount(1)
    await expect(block.getByText(`Check-ins due: ${agenda.due.length}`, { exact: true }).filter({ visible: true })).toHaveCount(1)
    // A Tab to the button hears the counts too (A7).
    await expect(show).toHaveAccessibleDescription(new RegExp(`^Needs attention: ${agenda.attention.length}\\s*,\\s*Check-ins due: ${agenda.due.length}\\b`))
    await show.click()
    await expect(block.getByRole('button', { name: 'Hide what needs you', exact: true })).toHaveAttribute('aria-expanded', 'true')
    await expect(items).toHaveCount(Math.min(agenda.attention.length, 5))
    for (const [i, n] of agenda.attention.slice(0, 5).entries()) await expect(items.nth(i)).toContainText(n.title)
    // The window's one label, under the question box, labels it (FR-26).
    await expect(widget(page).locator('form').getByText('Synthetic data', { exact: true })).toBeVisible()

    // The due check-ins wait in a closed section, so an answer's own rows never show twice.
    const answers = block.getByRole('group', { name: /^Record the check-in due / })
    await expect(answers).toHaveCount(0)
    expect(agenda.due.length).toBeGreaterThan(0)
    await block.locator('summary', { hasText: 'Check-ins due' }).click()
    await expect(answers.first()).toBeVisible()
    await expect(block.getByText('The two review questions')).toBeVisible()
    await axeAtBothSizes(page, '[role="dialog"]')
    const open = async () => (await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due.length
    const before = await open()
    await answers.first().getByRole('button', { name: 'Done as planned', exact: true }).click()
    const card = block.getByRole('group', { name: 'Record this check-in?', exact: true })
    await expect(card).toBeVisible()
    await axeAtBothSizes(page, '[role="dialog"]')
    // Cancel takes the card away and brings the answers back, with nothing recorded, and the row says so (X9).
    await card.getByRole('button', { name: /^Cancel: / }).click()
    await expect(card).toHaveCount(0)
    await expect(answers.first()).toBeVisible()
    await expect(block.getByRole('listitem').getByText('Cancelled. Nothing changed.', { exact: true })).toBeVisible()
    expect(await open()).toBe(before)

    // It can be hidden again, and comes back.
    await block.getByRole('button', { name: 'Hide what needs you', exact: true }).click()
    await expect(show).toHaveAttribute('aria-expanded', 'false')
    await expect(items).toHaveCount(0)
    await show.click()
    await expect(items.first()).toBeVisible()
    expect(sent).toEqual([])
  })

  test('lists the due check-ins in the agenda’s order: overdue first, then by team name and due date', async ({ page }) => {
    await signIn(page, 'sam')
    // The seed's due rows read the same either way, so the live list marks only its latest row overdue (S4-2's order, spelled out).
    const real = (await get<AgendaDto>(page, '/api/ask/agenda')).due
    const latest = [...real].sort((a, b) => b.dueDate.localeCompare(a.dueDate))[0].id
    const marked = (rows: CheckInRowDto[]) => rows.map((r) => ({ ...r, overdue: r.id === latest }))
    await page.route(
      (url) => url.pathname === '/api/check-ins',
      async (route) => {
        const res = await route.fetch()
        const body = await res.json()
        await route.fulfill({ response: res, json: { ...body, due: marked(body.due) } })
      },
    )
    const due = marked(real).sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.intervention.teamName.localeCompare(b.intervention.teamName, 'en', { numeric: true }) || a.dueDate.localeCompare(b.dueDate))
    const byDate = [...due].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)
    expect(due.map((r) => r.id), 'the data tells the two orders apart').not.toEqual(byDate.map((r) => r.id))
    await page.goto('/app')
    await openLoopy(page)
    const block = await openAgenda(page)
    await block.locator('summary', { hasText: 'Check-ins due' }).click()
    const rows = block.getByRole('group', { name: /^Record the check-in due / })
    await expect(rows).toHaveCount(due.length)
    expect(await rows.evaluateAll((gs) => gs.map((g) => g.getAttribute('aria-label')))).toEqual(due.map((r) => `Record the check-in due ${formatDate(r.dueDate)} for ${r.intervention.typeLabel}, ${r.intervention.teamName}`))
  })

  test('recording the last due check-in keeps its receipt and Undo in place, and Undo brings the row back', async ({ page }) => {
    await signIn(page, 'sam')
    const row = (await get<AgendaDto>(page, '/api/ask/agenda')).due.find((r) => r.intervention.status !== 'Stopped')!
    const isOpen = async () => (await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due.some((r) => r.id === row.id)
    // Only this row is due, as for a manager with one check-in left: both lists drop it once it is recorded.
    await page.route(
      (url) => url.pathname === '/api/ask/agenda' || url.pathname === '/api/check-ins',
      async (route) => {
        const res = await route.fetch()
        const body = await res.json()
        await route.fulfill({ response: res, json: { ...body, due: body.due.filter((r: CheckInRowDto) => r.id === row.id) } })
      },
    )
    try {
      await page.goto('/app')
      await openLoopy(page)
      const block = await openAgenda(page)
      await block.locator('summary', { hasText: 'Check-ins due' }).click()
      const answers = block.getByRole('group', { name: /^Record the check-in due / })
      await expect(answers).toHaveCount(1)
      await answers.getByRole('button', { name: 'Done as planned', exact: true }).click()
      const card = block.getByRole('group', { name: 'Record this check-in?', exact: true })
      const reloaded = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask/agenda')
      await card.getByRole('button', { name: /^Confirm: / }).click()
      const undo = card.getByRole('button', { name: /^Undo: / })
      await expect(undo).toBeVisible()
      // The agenda loads again with nothing due (F11), and the receipt stays where it was, with focus in it.
      await reloaded
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      await expect(undo).toBeVisible()
      expect(await card.evaluate((el) => el.contains(document.activeElement))).toBe(true)
      expect(await isOpen()).toBe(false)
      // The Undo loads both lists again through the route above: they must arrive before the page closes, or the route
      // reads a fetched response after it is disposed.
      const lists = Promise.all(['/api/ask/agenda', '/api/check-ins'].map((path) => page.waitForResponse((r) => new URL(r.url()).pathname === path)))
      await undo.click()
      await expect(answers.getByRole('button', { name: 'Done as planned', exact: true })).toBeVisible()
      await expect.poll(isOpen).toBe(true)
      await lists
    } finally {
      if (!(await isOpen())) await page.request.post(`/api/check-ins/${row.id}/undo`, { data: {} })
    }
  })

  test('a check-in recorded elsewhere while Loopy was closed is gone from the agenda when it opens again', async ({ page }) => {
    await signIn(page, 'sam')
    const row = (await get<AgendaDto>(page, '/api/ask/agenda')).due.find((r) => r.intervention.status !== 'Stopped')!
    const isOpen = async () => (await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due.some((r) => r.id === row.id)
    // Its last due check-in, and the live list arriving after the agenda, as on a slow connection.
    await page.route(
      (url) => url.pathname === '/api/ask/agenda' || url.pathname === '/api/check-ins',
      async (route) => {
        const res = await route.fetch()
        const body = await res.json()
        if (new URL(route.request().url()).pathname === '/api/check-ins') await new Promise((done) => setTimeout(done, 500))
        await route.fulfill({ response: res, json: { ...body, due: body.due.filter((r: CheckInRowDto) => r.id === row.id) } })
      },
    )
    try {
      await page.goto('/app')
      await openLoopy(page)
      const block = await openAgenda(page)
      await block.locator('summary', { hasText: 'Check-ins due' }).click()
      const answers = block.getByRole('group', { name: /^Record the check-in due / })
      await expect(answers).toHaveCount(1)
      await widget(page).getByRole('button', { name: 'Close', exact: true }).first().click()
      expect((await page.request.post(`/api/check-ins/${row.id}`, { data: { response: 'Done as planned' } })).status()).toBe(200)
      const rows = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/check-ins')
      await openLoopy(page)
      await rows
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      // Whatever the section shows is in view, so a row left behind would be found.
      const summary = block.locator('summary', { hasText: 'Check-ins due' })
      if ((await summary.count()) && !(await summary.evaluate((s) => (s.parentElement as HTMLDetailsElement).open))) await summary.click()
      await expect(answers).toHaveCount(0)
    } finally {
      if (!(await isOpen())) await page.request.post(`/api/check-ins/${row.id}/undo`, { data: {} })
    }
  })

  test('a check-in confirmed in the small window shows its receipt once Loopy is expanded, never a second Confirm', async ({ page }) => {
    await signIn(page, 'sam')
    const row = (await get<AgendaDto>(page, '/api/ask/agenda')).due.find((r) => r.intervention.status !== 'Stopped')!
    const isOpen = async () => (await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due.some((r) => r.id === row.id)
    const name = `Record the check-in due ${formatDate(row.dueDate)} for ${row.intervention.typeLabel}, ${row.intervention.teamName}`
    try {
      await page.goto('/app')
      await openLoopy(page)
      const block = await openAgenda(page)
      await block.locator('summary', { hasText: 'Check-ins due' }).click()
      await block.getByRole('group', { name, exact: true }).getByRole('button', { name: 'Done as planned', exact: true }).click()
      const card = block.getByRole('group', { name: 'Record this check-in?', exact: true })
      await card.getByRole('button', { name: /^Confirm: / }).click()
      await expect(card.getByRole('button', { name: /^Undo: / })).toBeVisible()
      // Only one copy of the card exists, wherever the agenda is drawn.
      const copies = widget(page).getByRole('group', { name: 'Record this check-in?', exact: true, includeHidden: true })
      await expect(copies).toHaveCount(1)
      await widget(page).getByRole('button', { name: 'Expand', exact: true }).click()
      await block.locator('summary', { hasText: 'Check-ins due' }).click()
      await expect(card.getByRole('button', { name: /^Undo: / })).toBeVisible()
      await expect(card.getByRole('button', { name: /^Confirm: / })).toHaveCount(0)
      await expect(copies).toHaveCount(1)
    } finally {
      if (!(await isOpen())) await page.request.post(`/api/check-ins/${row.id}/undo`, { data: {} })
    }
  })

  test('a card drawn again once Loopy is expanded keeps its receipt and its own time: it expires on time, never a fresh one later (client-5)', async ({ page }) => {
    await signIn(page, 'sam')
    const rows = (await get<AgendaDto>(page, '/api/ask/agenda')).due.filter((r) => r.intervention.status !== 'Stopped')
    const nameOf = (r: CheckInRowDto) => `Record the check-in due ${formatDate(r.dueDate)} for ${r.intervention.typeLabel}, ${r.intervention.teamName}`
    const isOpen = async (id: number) => (await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due.some((r) => r.id === id)
    const block = agendaOf(page)
    const card = block.getByRole('group', { name: 'Record this check-in?', exact: true })
    const section = async () => {
      await openAgenda(page)
      const summary = block.locator('summary', { hasText: 'Check-ins due' })
      if (!(await summary.evaluate((s) => (s.parentElement as HTMLDetailsElement).open))) await summary.click()
    }
    try {
      // A confirmed card: the server's own sentence stays, never the generic one.
      await page.goto('/app')
      await openLoopy(page)
      await section()
      await block.getByRole('group', { name: nameOf(rows[0]), exact: true }).getByRole('button', { name: 'Done as planned', exact: true }).click()
      await card.getByRole('button', { name: /^Confirm: / }).click()
      const receipt = card.getByText(/^Recorded( on time)?: /)
      await expect(receipt).toBeVisible()
      const said = await receipt.textContent()
      await widget(page).getByRole('button', { name: 'Expand', exact: true }).click()
      await section()
      await expect(card.getByText(said!, { exact: true })).toBeVisible()
      await widget(page).getByRole('button', { name: 'Collapse', exact: true }).click()

      // A pending card with eight seconds to live, drawn again after five: it ends three seconds later, not eight.
      await page.route(
        (url) => url.pathname === '/api/ask/actions',
        async (route) => {
          if (route.request().method() !== 'POST') return route.continue()
          const response = await route.fetch()
          const json = await response.json()
          json.action.expiresAt = new Date(Date.parse(json.action.createdAt) + 8000).toISOString()
          await route.fulfill({ response, json })
        },
      )
      await section()
      const pending = block.getByRole('group', { name: nameOf(rows[1]), exact: true })
      await pending.getByRole('button', { name: 'Not done', exact: true }).click()
      const open = card.filter({ has: page.getByRole('button', { name: /^Confirm: / }) })
      await expect(open).toBeVisible()
      await page.waitForTimeout(5000)
      await widget(page).getByRole('button', { name: 'Expand', exact: true }).click()
      await section()
      await expect(open).toBeVisible()
      await expect(card.locator('p', { hasText: 'This card expired.' }).last()).toBeVisible({ timeout: 5000 })
      expect(await isOpen(rows[1].id)).toBe(true)
    } finally {
      if (!(await isOpen(rows[0].id))) await page.request.post(`/api/check-ins/${rows[0].id}/undo`, { data: {} })
    }
  })

  test('a check-in confirmed in Loopy is listed in What I changed through Loopy, whose Undo takes it back and says so (I4)', async ({ page }) => {
    await signIn(page, 'sam')
    const row = (await get<AgendaDto>(page, '/api/ask/agenda')).due.find((r) => r.intervention.status !== 'Stopped')!
    const isOpen = async () => (await get<{ due: CheckInRowDto[] }>(page, '/api/check-ins')).due.some((r) => r.id === row.id)
    const name = `Record the check-in due ${formatDate(row.dueDate)} for ${row.intervention.typeLabel}, ${row.intervention.teamName}`
    const starter = widget(page).getByRole('button', { name: 'What I changed through Loopy', exact: true })
    try {
      await page.goto('/app')
      await openLoopy(page)
      const block = await openAgenda(page)
      await block.locator('summary', { hasText: 'Check-ins due' }).click()
      // Nothing changed through Loopy in this session yet, so there is no list to open.
      await expect(block.getByRole('group', { name, exact: true })).toBeVisible()
      await expect(starter).toHaveCount(0)
      await block.getByRole('group', { name, exact: true }).getByRole('button', { name: 'Done as planned', exact: true }).click()
      const card = block.getByRole('group', { name: 'Record this check-in?', exact: true })
      await card.getByRole('button', { name: /^Confirm: / }).click()
      const title = (await card.getByRole('button', { name: /^Undo: / }).getAttribute('aria-label'))!.slice('Undo: '.length)
      await starter.click()
      const list = widget(page).locator('div:has(> p:text-is("Changed through Loopy in this session, newest first"))')
      const item = list.getByRole('listitem').filter({ hasText: title })
      await expect(item.getByText('Saved', { exact: true })).toBeVisible()
      await expect(item.getByRole('link', { name: `Open ${title}`, exact: true })).toBeVisible()
      await axeAtBothSizes(page, '[role="dialog"]')
      await item.getByRole('button', { name: `Undo: ${title}`, exact: true }).click()
      // The button goes with the change; focus goes to what the server said.
      await expect(item.getByRole('status')).toBeFocused()
      await expect(item.getByText('Undone', { exact: true })).toBeVisible()
      await expect(item.getByRole('button')).toHaveCount(0)
      await expect.poll(isOpen).toBe(true)
      await axeAtBothSizes(page, '[role="dialog"]')
    } finally {
      if (!(await isOpen())) await page.request.post(`/api/check-ins/${row.id}/undo`, { data: {} })
    }
  })

  test('an HR business partner gets links, the logging count and no answer buttons (Q15b)', async ({ page }) => {
    await signIn(page, 'jordan')
    const agenda = await get<AgendaDto>(page, '/api/ask/agenda')
    expect(agenda.answerInLoopy).toBe(false)
    await page.goto('/app')
    await openLoopy(page)
    const block = await openAgenda(page)
    await expect(block.getByRole('link', { name: agenda.logging!.text })).toHaveAttribute('href', '/app#intervention-dashboard')
    if (agenda.due.length) await expect(block.getByRole('link', { name: 'Go to check-ins' })).toHaveAttribute('href', '/check-ins')
    if (agenda.summary) await expect(block.getByRole('link', { name: agenda.summary.text })).toHaveAttribute('href', agenda.summary.link)
    await expect(widget(page).getByRole('group', { name: /^Record the check-in due / })).toHaveCount(0)
    const items = block.getByRole('list').first().getByRole('listitem')
    await expect(items).toHaveCount(Math.min(agenda.attention.length, 5))
    if (agenda.attention.length > 5) {
      await block.getByRole('button', { name: `Show ${agenda.attention.length - 5} more` }).click()
      await expect(items).toHaveCount(agenda.attention.length)
      for (const [i, n] of agenda.attention.entries()) await expect(items.nth(i)).toContainText(n.title)
    }
    await axeAtBothSizes(page, '[role="dialog"]')
    // The logging count opens Home's dashboard.
    await page.setViewportSize(SIZES[0])
    await openLoopy(page)
    await block.getByRole('link', { name: agenda.logging!.text }).click()
    await expect(page.locator('#intervention-dashboard')).toHaveAttribute('open', '')
  })
})

test.describe('N2: paused, but still useful', () => {
  const reportStatus = (page: Page, status: AiStatusDto) => page.route((url) => url.pathname === '/api/ai/status', (route) => route.fulfill({ json: status }))

  test('at the month’s limit the paused panel links to Log and Check-ins with Home’s overdue count, suggestions say they are unavailable, and the agenda stays', async ({ page }) => {
    await signIn(page, 'sam')
    const sent = countAsks(page)
    await reportStatus(page, { paused: true, reason: 'limit' })
    const overdue = (await get<AgendaDto>(page, '/api/ask/agenda')).due.filter((r) => r.overdue).length
    await page.goto('/app')
    await openLoopy(page)
    await expect(askPause(page)).toBeVisible()
    const conversation = widget(page).getByRole('region', { name: 'Conversation', exact: true })
    await expect(conversation.getByRole('link', { name: 'Log intervention' })).toHaveAttribute('href', '/log')
    await expect(conversation.getByRole('link', { name: overdue ? `Check-ins: ${overdue} overdue` : 'Go to check-ins' })).toHaveAttribute('href', '/check-ins')
    // Outside the status, so the count arriving with the agenda never reads the pause out again.
    await expect(askPause(page).getByRole('link', { name: /^(Log intervention|Check-ins|Go to check-ins)/ })).toHaveCount(0)
    await expect(askPause(page)).not.toContainText('overdue')
    await expect(suggestionsOf(page)).toContainText('Suggested questions are unavailable until Ask resumes.')
    await expect(suggestionsOf(page).getByRole('button')).toHaveCount(0)
    await expect(agendaOf(page)).toBeVisible()
    await axeAtBothSizes(page, '[role="dialog"]')
    expect(sent).toEqual([])
  })

  test('under an outage stored answers still return, so the suggestions stay', async ({ page }) => {
    await signIn(page, 'sam')
    await reportStatus(page, { paused: true, reason: 'down' })
    await page.goto('/app')
    await openLoopy(page)
    await expect(askPause(page)).toBeVisible()
    await expect(suggestionsOf(page).getByRole('button').first()).toBeVisible()
    await expect(suggestionsOf(page)).not.toContainText('unavailable')
  })

  test('the day’s limit pauses Ask in the paused panel, not an error, and takes the suggestions away', async ({ page }) => {
    allowed.statuses.add('429 /api/ask')
    await signIn(page, 'sam')
    await reportStatus(page, { paused: false, reason: null })
    await page.route(
      (url) => url.pathname === '/api/ask',
      (route) => route.fulfill({ status: 429, json: { error: 'This session has reached its limit of 300 AI requests a day. Try again in about 5 hours.', code: 'DAY_LIMIT' } }),
    )
    await page.goto('/app')
    await openLoopy(page)
    await widget(page).getByLabel('Your question').fill('Did weekly one-on-ones on Mortgage Servicing lower turnover?')
    await widget(page).getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(askPause(page)).toContainText(ASK_PAUSED.day.replace(/^Ask is paused:\s*/, ''), { ignoreCase: true })
    await expect(widget(page).getByText('The question could not be answered')).toHaveCount(0)
    await expect(suggestionsOf(page).getByRole('button')).toHaveCount(0)
    await axeAtBothSizes(page, '[role="dialog"]')
  })
})

test('P5: the suggestions follow the page in view, never change under a pointer, and call no model', async ({ page }) => {
  await signIn(page, 'sam')
  const sent = countAsks(page)
  const all = (await get<InterventionsDto>(page, '/api/interventions')).interventions
  const iv = all.find((x) => x.type !== 'Other')!
  const forPage = (await get<{ suggestions: string[] }>(page, `/api/ask/suggestions?at=${encodeURIComponent(`/interventions/${iv.id}`)}`)).suggestions
  const forHome = (await get<{ suggestions: string[] }>(page, '/api/ask/suggestions?at=%2Fapp')).suggestions
  // X15: Loopy shows the first three, in the server's order.
  expect(forPage.slice(0, 3)).not.toEqual(forHome.slice(0, 3))
  const buttons = suggestionsOf(page).getByRole('button')

  await page.goto(`/interventions/${iv.id}`)
  await openLoopy(page)
  await expect(buttons).toHaveText(forPage.slice(0, 3))
  // A page change while Loopy shows brings that page's list.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page).toHaveURL(/\/app$/)
  await expect(buttons).toHaveText(forHome.slice(0, 3))
  // With the pointer on the list, Back leaves it as it is, until Loopy next opens.
  await buttons.first().hover()
  const reads: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/ask/suggestions') reads.push(r.url())
  })
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/interventions/${iv.id}$`))
  await expect(page.locator('main h1')).toBeVisible()
  await expect(buttons).toHaveText(forHome.slice(0, 3))
  expect(reads).toEqual([])
  await widget(page).getByRole('button', { name: 'Close', exact: true }).first().click()
  await openLoopy(page)
  await expect(buttons).toHaveText(forPage.slice(0, 3))
  expect(sent).toEqual([])
})

for (const [user, role] of [
  ['jordan', 'an HR business partner'],
  ['sam', 'a manager'],
] as const) {
  test(`X15: Loopy offers at most three suggested questions, in the server’s order, to ${role}`, async ({ page }) => {
    await signIn(page, user)
    const served = (await get<{ suggestions: string[] }>(page, '/api/ask/suggestions?at=%2Fapp')).suggestions
    // The server still serves four for an HR business partner at Home, so the cap is the client's.
    if (user === 'jordan') expect(served).toHaveLength(4)
    await page.goto('/app')
    await openLoopy(page)
    const buttons = suggestionsOf(page).getByRole('button')
    await expect(buttons).toHaveText(served.slice(0, 3))
    expect(await buttons.count()).toBeLessThanOrEqual(3)
  })
}

test('A5: a reopened card whose result has changed says so, and Ask again asks the question again', async ({ page }) => {
  await signIn(page, 'sam')
  const iv = (await get<InterventionsDto>(page, '/api/interventions')).interventions[0]
  const { intervention } = await get<{ intervention: { assessment: unknown } }>(page, `/api/interventions/${iv.id}`)
  const conversationId = randomUUID()
  const question = `How is ${iv.typeLabel} on ${iv.teamName} doing?`
  const verdict = { interventionId: iv.id, teamId: iv.teamId, teamName: iv.teamName, typeLabel: iv.typeLabel, status: iv.status, assessment: intervention.assessment, charts: [], discussion: null }
  const turn = { id: 910_001, conversationId, question, answerType: 'verdict', verdicts: [verdict], explanation: 'The rules give this result.', explanationSource: 'rules', restatement: null, clarifyingQuestion: null, notes: [], decline: null, checkStatus: 'passed', fromCache: false, latencyMs: 1, retracted: false }
  await page.route((url) => url.pathname === '/api/ask/history', (route) => route.fulfill({ json: { conversationId, turns: [{ ...turn, resultChanged: [iv.id] }], hidden: 0 } }))
  const asked: string[] = []
  await page.route(
    (url) => url.pathname === '/api/ask',
    (route) => {
      asked.push(route.request().postDataJSON().question)
      return route.fulfill({ json: { ...turn, id: 910_002 } })
    },
  )
  await page.goto(`/ask?c=${conversationId}`)
  const card = widget(page).getByRole('region', { name: `${iv.typeLabel} on ${iv.teamName}`, exact: true }).first()
  await expect(card.getByText(RESULT_CHANGED_NOTE)).toBeVisible()
  await axeAtBothSizes(page, '[role="dialog"]')
  await card.getByRole('button', { name: 'Ask again', exact: true }).click()
  await expect.poll(() => asked).toEqual([question])
  // The fresh answer carries no note.
  await expect(widget(page).getByText(RESULT_CHANGED_NOTE)).toHaveCount(1)
})

// gap-13: each block Loopy reads from the rules says while it loads, says when it could not, and Try again loads it.
test.describe('a Loopy block while it loads and when it could not', () => {
  /** GET requests to a path, held, failed or passed as the test sets. */
  async function gate(page: Page, path: (pathname: string) => boolean) {
    let mode: 'hold' | 'fail' | 'pass' = 'pass'
    const held: (() => void)[] = []
    await page.route(
      (url) => path(url.pathname),
      async (route) => {
        if (route.request().method() !== 'GET') return route.fallback()
        if (mode === 'hold') await new Promise<void>((done) => held.push(done))
        if (mode === 'fail') return route.fulfill({ status: 500, json: { error: 'Something went wrong. Try again.' } })
        return route.fallback()
      },
    )
    return {
      set: (m: typeof mode) => void (mode = m),
      release: () => held.splice(0).forEach((done) => done()),
    }
  }

  /** Opens the block with its read held: the loading line; failed: the error and Try again; let through: the block. */
  async function loadsFailsAndRetries(page: Page, g: Awaited<ReturnType<typeof gate>>, label: string, open: () => Promise<unknown>, include = '[role="dialog"]') {
    const where = include === 'main' ? page.locator('main') : widget(page)
    g.set('hold')
    await open()
    const loading = where.getByRole('status').filter({ hasText: label })
    await expect(loading).toBeVisible()
    await axeAtBothSizes(page, include)
    g.set('fail')
    g.release()
    const alert = where.getByRole('alert').filter({ hasText: 'This could not be loaded' })
    await expect(alert).toBeVisible()
    await axeAtBothSizes(page, include)
    g.set('pass')
    await alert.getByRole('button', { name: 'Try again', exact: true }).click()
    await expect(alert).toHaveCount(0)
    await expect(loading).toHaveCount(0)
  }

  // An HR business partner's blocks, each opened from a fresh Loopy.
  for (const [name, path, label, open] of [
    ['the decision view', '/api/ask/portfolio', 'Loading the decision view', (page: Page) => widget(page).getByRole('button', { name: 'Results by next step: expand or discontinue', exact: true }).first().click()],
    ['the waiting entries', '/api/menu', 'Loading the waiting entries', (page: Page) => widget(page).getByRole('button', { name: 'Categorize the waiting “Other” entries', exact: true }).first().click()],
    [
      'the review set',
      '/api/ask/team-brief/C',
      'Loading the review set',
      async (page: Page) => {
        const box = widget(page).getByLabel('Your question', { exact: true })
        await box.fill('Get ready for Mortgage Servicing’s review')
        await box.press('Enter')
      },
    ],
    ['the briefing', '/api/ask/briefing', 'Loading the briefing', (page: Page) => page.goto('/ask?briefing=2026Q3')],
  ] as const)
    test(`an HR business partner’s ${name}`, async ({ page }) => {
      allowed.statuses.add(`500 ${path}`)
      await signIn(page, 'jordan')
      const g = await gate(page, (p) => p === path)
      await page.goto('/app')
      await openLoopy(page)
      await loadsFailsAndRetries(page, g, label, () => open(page))
    })

  test('a manager’s What I changed through Loopy', async ({ page }) => {
    allowed.statuses.add('500 /api/ask/actions')
    await signIn(page, 'sam')
    // A change confirmed through Loopy in this session, so the starter is offered.
    const row = (await get<AgendaDto>(page, '/api/ask/agenda')).due.find((r) => r.intervention.status !== 'Stopped')!
    const made = (await (await page.request.post('/api/ask/actions', { data: { kind: 'check-in.record', input: { checkInId: row.id, response: 'Done as planned' } } })).json()).action as { id: string }
    expect((await page.request.post(`/api/ask/actions/${made.id}/confirm`, { data: {} })).status()).toBe(200)
    try {
      const actions = await gate(page, (p) => p === '/api/ask/actions')
      await page.goto('/app')
      await openLoopy(page)
      const starter = widget(page).getByRole('button', { name: 'What I changed through Loopy', exact: true }).first()
      await expect(starter).toBeVisible()
      await loadsFailsAndRetries(page, actions, 'Loading what Loopy changed', () => starter.click())
    } finally {
      await page.request.post(`/api/check-ins/${row.id}/undo`, { data: {} })
    }
  })

  test('the review brief’s progress note', async ({ page }) => {
    await signIn(page, 'jordan')
    const brief = await get<{ completion: { interventionId: string }[] }>(page, '/api/ask/team-brief/G')
    expect(brief.completion.length).toBeGreaterThan(0)
    for (const c of brief.completion) allowed.statuses.add(`500 /api/interventions/${c.interventionId}`)
    const details = await gate(page, (p) => brief.completion.some((c) => p === `/api/interventions/${c.interventionId}`))
    await page.goto('/interventions?team=G&view=review')
    await loadsFailsAndRetries(page, details, 'Building the progress note', () => page.getByText('A progress note for Deposit Account Services', { exact: true }).click(), 'main')
    await expect(page.getByLabel('Progress note for Deposit Account Services', { exact: true })).toBeVisible()
  })
})
