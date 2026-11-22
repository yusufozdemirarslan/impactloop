// Charts and tab lists for keyboard and screen-reader users (R-17): a chart's numbers come as a table named like the
// chart, holding no more than the chart shows, and a tab list moves with the arrow keys, Home and End. Wide tables that
// scroll sideways on a phone take a tab stop of their own (A11Y-04, and the data guide's and playbook's, K11), on a phone
// the intervention and team pages are read in the order they are shown (A11Y-08), and titles that look like headings are
// headings (A11Y-05).
import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import type { AskHistoryDto } from '../../shared/api'
import { expect, signIn, signOut, test } from './fixtures'
import { serveDraftSummary, storeAnswer } from './helpers'

test('a tab list is one tab stop and moves with the arrow keys, Home and End', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/library')
  const list = page.getByRole('tablist', { name: 'Library sections' })
  const tab = (name: string) => list.getByRole('tab', { name, exact: true })
  await expect(tab('Q12 items')).toHaveAttribute('tabindex', '0')
  await expect(tab('Measures and methods')).toHaveAttribute('tabindex', '-1')
  await tab('Q12 items').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab('Measures and methods')).toBeFocused()
  await expect(tab('Measures and methods')).toHaveAttribute('aria-selected', 'true')
  await expect(tab('Measures and methods')).toHaveAttribute('tabindex', '0')
  await expect(page.getByRole('tabpanel', { name: 'Measures and methods' })).toBeVisible()
  await page.keyboard.press('End')
  await expect(tab('Menu descriptions')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(tab('Q12 items')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(tab('Menu descriptions')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(tab('Q12 items')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: 'Q12 items' })).toBeVisible()
})

test('a tab kept in the address follows the arrow keys, even when they come faster than the page redraws (UX-07)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/library')
  const list = page.getByRole('tablist', { name: 'Library sections' })
  const items = list.getByRole('tab', { name: 'Q12 items', exact: true })
  await expect(items).toHaveAttribute('aria-selected', 'true')
  await items.focus()
  // Right, then Left back to Q12 items, in one turn of the browser: the second key comes before the page has redrawn the
  // tab the first one chose, as fast typing can.
  await list.evaluate(() => {
    for (const key of ['ArrowRight', 'ArrowLeft']) document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  await expect(items).toBeFocused()
  await expect(page).toHaveURL(/\/library$/)
  await expect(items).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: 'Q12 items' })).toBeVisible()
})

test('the interventions view tabs move with the arrow keys, keeping the view in the address without adding history', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/interventions')
  const tabs = page.getByRole('tablist', { name: 'Result filter' }).getByRole('tab')
  await expect(tabs).toHaveCount(5)
  // Each count follows its tab's name after a space screen readers hear: "With a verdict 53", not "With a verdict53" (A11Y-11).
  for (const [i, name] of ['All', 'With a verdict', 'No verdict yet', 'Needs attention', 'Stopped or final'].entries()) await expect(tabs.nth(i)).toHaveAccessibleName(new RegExp(`^${name} \\d+$`))
  const entries = await page.evaluate(() => window.history.length)
  await tabs.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(/\/interventions\?view=verdicts$/)
  await expect(tabs.nth(1)).toBeFocused()
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
  // The panel takes the chosen tab's name, count included, and no tab stop of its own.
  const panel = page.getByRole('tabpanel', { name: /^With a verdict \d+$/ })
  await expect(panel).toBeVisible()
  await expect(panel).not.toHaveAttribute('tabindex')
  await page.keyboard.press('End')
  await expect(page).toHaveURL(/\/interventions\?view=ended$/)
  await page.keyboard.press('Home')
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(tabs.first()).toBeFocused()
  expect(await page.evaluate(() => window.history.length)).toBe(entries)
})

test('an intervention chart is a named figure with its numbers as a table, and nothing in it takes focus', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/interventions/IL-1042')
  const figure = page.getByRole('figure', { name: 'Voluntary turnover by quarter' })
  const table = figure.getByRole('table')
  await expect(table).toHaveAccessibleName(/^Voluntary turnover by quarter, Mortgage Servicing and similar teams/)
  await expect(table.getByRole('columnheader')).toHaveText(['Quarter', 'Period', 'Mortgage Servicing', 'Similar teams'])
  // Four baseline and three after quarters (FR-09 test in tests/integration/interventions.test.ts), plus the header.
  await expect(table.getByRole('row')).toHaveCount(8)
  // The drawing loads on its own (D197): wait for it, so the next line checks a drawn chart.
  await expect(figure.locator('svg.recharts-surface')).toBeVisible()
  await expect(figure.locator('svg[tabindex], [role="application"]')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Voluntary turnover', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tabpanel', { name: 'Q05 Someone Cares About Me' })).toBeVisible()
  await expect(page.getByRole('figure', { name: 'Q05 Someone Cares About Me by quarter' }).getByRole('table')).toHaveCount(1)
})

test('below the privacy minimum there is no chart or table, a gap reads "Not reportable", and the playbook table lists only the types it shows', async ({ page }) => {
  await signIn(page, 'jordan')
  // Identity Theft Response has fewer than 4 members.
  await page.goto('/interventions/IL-1051')
  await expect(page.getByRole('heading', { level: 2, name: 'Not reportable', exact: true })).toBeVisible()
  await expect(page.getByRole('figure')).toHaveCount(0)
  await expect(page.getByRole('table')).toHaveCount(0)
  await page.goto('/teams/K')
  await expect(page.getByRole('heading', { level: 1, name: 'Identity Theft Response', exact: true })).toBeVisible()
  await expect(page.getByRole('figure')).toHaveCount(0)
  await expect(page.getByRole('table')).toHaveCount(0)

  // Scam Recovery: one quarter of voluntary turnover is below the privacy minimum, a gap in the drawing.
  await page.goto('/teams/LL')
  const turnover = page.getByRole('figure', { name: 'Voluntary turnover', exact: true })
  await expect(turnover.getByRole('cell', { name: 'Not reportable', exact: true })).toHaveCount(1)

  // The playbook table has one row per type the chart draws. Customer service shows every type; in Card disputes and
  // fraud most types have too few teams, and they stay out of the table as they stay out of the chart.
  await page.goto('/playbook')
  const types = page.locator('ol > li')
  // A shown type's row gives its teams by tier; a hidden one says why instead (R2, D193).
  const shown = types.filter({ hasText: 'at Tier 3,' })
  const service = page.getByRole('table', { name: 'Verdict counts by type · Customer service' })
  await expect(service).toBeAttached()
  await expect(service.getByRole('row')).toHaveCount((await shown.count()) + 1)
  await page.getByRole('tab', { name: 'Customer service', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  // Function names hold spaces; the tab ids do not, so the panel is still named by the chosen tab.
  await expect(page.getByRole('tabpanel', { name: 'Card disputes and fraud' })).toBeVisible()
  const disputes = page.getByRole('table', { name: 'Verdict counts by type · Card disputes and fraud' })
  await expect(disputes).toBeAttached()
  const hidden = await types.filter({ hasText: 'Too few teams' }).locator('h3').allInnerTexts()
  expect(hidden.length, 'some types have too few teams').toBeGreaterThan(0)
  for (const type of hidden) await expect(disputes.getByRole('rowheader', { name: type, exact: true })).toHaveCount(0)
  await expect(disputes.getByRole('row')).toHaveCount((await shown.count()) + 1)
})

/** Presses Tab, from where a page load leaves focus, until `target` has it; fails if it never does. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error('Tab never reached the table')
}

test('a table that scrolls sideways on a phone is a named region that Tab reaches and the arrow keys scroll; where it fits, it takes no tab stop (A11Y-04)', async ({ page }) => {
  // The end-to-end database holds no leadership summary, so a draft is served.
  await serveDraftSummary(page)
  // Each table, and a column header that finds it once it is no region.
  const tables = [
    { account: 'riley', path: '/admin', name: 'Accounts', column: 'Role' },
    { account: 'jordan', path: '/summary', name: 'Results by intervention type', column: 'Recommendation' },
  ]
  for (const [i, { account, path, name, column }] of tables.entries()) {
    if (tables[i - 1]?.account !== account) {
      if (i > 0) await signOut(page)
      await signIn(page, account)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(path)
    const region = page.getByRole('region', { name, exact: true })
    await expect(region, path).toHaveAttribute('tabindex', '0')
    await tabTo(page, region)
    const start = await region.evaluate((el) => el.scrollLeft)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => region.evaluate((el) => el.scrollLeft), path).toBeGreaterThan(start)
    // On a computer the table fits: the same box is then no region and takes no tab stop.
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(region, path).toHaveCount(0)
    const box = page.getByRole('columnheader', { name: column, exact: true }).locator('xpath=ancestor::table[1]/..')
    await expect(box, path).toBeVisible()
    await expect(box, path).not.toHaveAttribute('tabindex')
  }
  // The Menu's table fits a phone too, its middle columns shown under each option (LMA-09): no region and no tab stop.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/menu')
  const options = page.getByRole('columnheader', { name: 'Status', exact: true }).locator('xpath=ancestor::table[1]/..')
  await expect(options).toBeVisible()
  expect(await options.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(page.getByRole('region', { name: 'Menu options', exact: true })).toHaveCount(0)
  await expect(options).not.toHaveAttribute('tabindex')
})

test('every table that scrolls sideways on the data guide and the playbook is a named region with a tab stop (K11, E2E-08)', async ({ page }) => {
  // Each box in the page's content that scrolls sideways (tab rows aside), and how a keyboard reaches it.
  const scrolling = () =>
    page.locator('main').evaluate((main) =>
      [...main.querySelectorAll<HTMLElement>('*')]
        .filter((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1 && el.getAttribute('role') !== 'tablist')
        .map((el) => ({ role: el.getAttribute('role'), name: el.getAttribute('aria-label'), tabindex: el.getAttribute('tabindex') })),
    )
  const unreachable = async () => (await scrolling()).filter((box) => box.role !== 'region' || !box.name || box.tabindex !== '0')
  const axeFinds = async () => (await new AxeBuilder({ page }).withRules(['scrollable-region-focusable']).analyze()).violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))
  await signIn(page, 'morgan')
  await page.setViewportSize({ width: 390, height: 844 })
  // The planted stories, the results after each added quarter, the data contract's files and the false-start test.
  for (const [section, region] of [
    ['stories', 'Sizes for Mortgage Servicing · Weekly one-on-ones'],
    ['contract', /^Columns of /],
    ['reports', 'False-start test by team size'],
  ] as const) {
    await page.goto(`/data-guide?section=${section}`)
    await expect(page.getByRole('tabpanel')).toBeVisible()
    await page.locator('main details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)))
    await expect(page.getByRole('region', { name: region, exact: typeof region === 'string' }).first()).toHaveAttribute('tabindex', '0')
    expect((await scrolling()).length, section).toBeGreaterThan(0)
    await expect.poll(unreachable, section).toEqual([])
    expect(await axeFinds(), section).toEqual([])
  }
  // The playbook's table of all cells scrolls on a 320 px phone.
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/playbook')
  await expect(page.getByRole('region', { name: 'Meaningful improvement by type and function', exact: true })).toHaveAttribute('tabindex', '0')
  await expect.poll(unreachable).toEqual([])
  expect(await axeFinds()).toEqual([])
})

test('on a phone, Tab and screen readers meet the intervention and team pages in the order they are shown (A11Y-08)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.setViewportSize({ width: 390, height: 844 })
  // IL-1042 shows its verdict, then the next step with its link, the chart and the details, and the collapsed sections last.
  await page.goto('/interventions/IL-1042')
  const log = page.getByRole('link', { name: 'Log the same intervention for more teams', exact: true })
  const work = page.locator('summary').filter({ hasText: 'Show your work' })
  await expect(log).toBeVisible()
  const reached: string[] = []
  for (let i = 0; i < 80 && reached.length < 2; i++) {
    await page.keyboard.press('Tab')
    if (await log.evaluate((el) => el === document.activeElement)) reached.push('the next step’s link')
    else if (await work.evaluate((el) => el === document.activeElement)) reached.push('Show your work')
  }
  expect(reached).toEqual(['the next step’s link', 'Show your work'])
  // Mortgage Servicing shows its key numbers first, then the item table: the page holds them in that order too.
  await page.goto('/teams/C')
  await expect(page.getByRole('heading', { level: 2, name: 'Item averages' })).toBeVisible()
  const order = await page.locator('main').evaluate((main) => {
    const find = (selector: string, text: string) => [...main.querySelectorAll(selector)].find((el) => el.textContent?.startsWith(text))!
    const outcomes = find('p', 'Engagement and outcomes')
    const items = find('h2', 'Item averages')
    return outcomes.compareDocumentPosition(items) & Node.DOCUMENT_POSITION_FOLLOWING ? 'outcomes, then items' : 'items, then outcomes'
  })
  expect(order).toBe('outcomes, then items')
})

test('section titles are headings, the menu options table is named, each intervention row is headed by its team, and Help marks the Library as the current page (A11Y-05)', async ({ page }) => {
  const h2 = (name: string | RegExp) => page.getByRole('heading', { level: 2, name, exact: typeof name === 'string' })
  await signIn(page, 'jordan')
  // A collapsed section's short label is a heading for screen readers, outside its summary.
  await expect(h2('Intervention dashboard')).toHaveCount(1)
  await page.goto('/ask')
  await expect(h2('Suggested questions')).toBeVisible()
  await page.goto('/interventions/IL-1042')
  for (const name of ['Intervention details', 'Show your work', 'Change history', 'Completion check-ins', 'Caveats', 'Discussion questions']) await expect(h2(name), name).toHaveCount(1)
  await page.getByRole('button', { name: 'Correct', exact: true }).click()
  await expect(h2('Correct this intervention')).toBeVisible()
  await page.getByRole('button', { name: 'Stop intervention', exact: true }).click()
  await expect(h2('Stop this intervention')).toBeVisible()
  await page.goto('/teams/C')
  for (const name of ['Trends', 'Discussion questions']) await expect(h2(name), name).toHaveCount(1)

  await page.goto('/interventions')
  const rows = page.locator('main tbody tr')
  await expect(rows.first()).toBeVisible()
  await expect(page.getByRole('rowheader')).toHaveCount(await rows.count())
  await expect(page.getByRole('rowheader').first()).toHaveAccessibleName(/^\S.* \w+ Center$/)
  await page.goto('/menu')
  await expect(page.getByRole('table', { name: 'Menu options', exact: true })).toBeVisible()
  await page.goto('/library')
  await expect(page.getByRole('link', { name: 'Help', exact: true })).toHaveAttribute('aria-current', 'page')
  await page.goto('/app')
  await expect(page.getByRole('link', { name: 'Help', exact: true })).not.toHaveAttribute('aria-current')

  // An answer about several teams titles each team's result with a heading, as a single answer's verdict is one: the
  // stored Mortgage Servicing answer, served with the stored Card Fraud Detection verdict beside its own.
  const teamC = await storeAnswer('jordan', 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?')
  const teamD = await storeAnswer('jordan', 'Did workload rebalancing on Card Fraud Detection work?')
  await page.route(
    (url) => url.pathname === '/api/ask/history' && url.searchParams.get('conversationId') === teamC,
    async (route) => {
      const response = await route.fetch()
      const data = (await response.json()) as AskHistoryDto
      const other = (await (await page.request.get(`/api/ask/history?conversationId=${teamD}`)).json()) as AskHistoryDto
      data.turns[0].verdicts = [...data.turns[0].verdicts, ...other.turns[0].verdicts]
      await route.fulfill({ response, json: data })
    },
  )
  await page.goto(`/ask?c=${teamC}`)
  const conversation = page.getByRole('region', { name: 'Conversation', exact: true })
  await expect(conversation.getByRole('heading', { level: 2, name: 'Mortgage Servicing · Weekly one-on-ones', exact: true })).toBeVisible()
  await expect(conversation.getByRole('heading', { level: 2, name: 'Card Fraud Detection · Workload rebalancing', exact: true })).toBeVisible()

  // Administration's current date and the review queue's open answers, in those roles. (Ask's expanded view covers the
  // header, so it collapses first, D165.)
  await page.getByRole('button', { name: 'Collapse', exact: true }).click()
  await signOut(page)
  await signIn(page, 'riley')
  await page.goto('/admin')
  await expect(h2(/^Current date: /)).toBeVisible()
  await signOut(page)
  await signIn(page, 'morgan')
  await page.goto('/review')
  await expect(h2('Open answers')).toHaveCount(1)
})
