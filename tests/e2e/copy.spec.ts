// Copy and consistency: a not-reportable intervention states its privacy reason once, as Ask does (FR-17), the
// data guide names who runs the evaluation instead of a command, the page description is current, each screen keeps
// one primary action, and no two summaries in the Summary list read alike (B10).
import { formatShortDate } from '../../shared/dates'
import { allowed, expect, signIn, test } from './fixtures'
import { exampleSummary } from './helpers'

test('a not-reportable intervention states its privacy reason once and shows no numbers', async ({ page }) => {
  await signIn(page, 'jordan')
  // Team K: fewer than 4 members.
  await page.goto('/interventions/IL-1051')
  await expect(page.getByRole('heading', { level: 2, name: 'Not reportable', exact: true })).toBeVisible()
  await expect(page.getByText(/has fewer than 4 members/)).toHaveCount(1)
  await expect(page.getByText('What is missing', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('figure')).toHaveCount(0)
  // Team L: too few baseline quarters met the privacy minimum; the panel keeps the server's reason.
  await page.goto('/interventions/IL-1048')
  await expect(page.getByRole('heading', { level: 2, name: 'Not reportable', exact: true })).toBeVisible()
  await expect(page.getByText(/baseline quarters meet the privacy minimum/)).toHaveCount(1)
  await expect(page.getByText('What is missing', { exact: true })).toHaveCount(0)
})

test('the data guide says who runs the evaluation, with no command', async ({ page }) => {
  await signIn(page, 'morgan')
  await page.goto('/data-guide')
  await page.getByRole('tab', { name: 'Test reports' }).click()
  // The end-to-end database starts with no evaluation report.
  await expect(page.getByText('An administrator can run the evaluation to create one.', { exact: true })).toBeVisible()
  await expect(page.getByText(/npm run/)).toHaveCount(0)
})

test('the page description is current', async ({ page }) => {
  await page.goto('/login')
  const description = page.locator('meta[name="description"]')
  await expect(description).toHaveAttribute('content', /synthetic/)
  await expect(description).not.toHaveAttribute('content', /prototype/i)
})

test('the header Log shortcut is primary only where the page has no primary action of its own', async ({ page }) => {
  allowed.statuses.add('404 /no-such-page')
  allowed.statuses.add('403 /review')
  await signIn(page, 'jordan')
  // The header's shortcut (Home's Start here card has a Log intervention link too).
  const shortcut = page.locator('a[title="Log intervention"]')
  for (const path of ['/', '/interventions', '/check-ins', '/teams', '/playbook']) {
    await page.goto(path)
    await expect(shortcut, path).toHaveCSS('background-color', 'rgb(0, 157, 78)')
  }
  // Log, Ask, Menu and the leadership summary have their own primary action; the not-found and not-available pages lead home.
  for (const path of ['/log', '/ask', '/menu', '/summary', '/no-such-page', '/review']) {
    await page.goto(path)
    await expect(shortcut, path).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  }
})

test('the playbook says why a type reads "Too few teams" with an outcome chosen', async ({ page }) => {
  await signIn(page, 'jordan')
  // Customer service coaching aimed at customer satisfaction has verdicts from 5 teams, hidden so that subtracting it
  // from coaching's unfiltered count cannot reveal the smaller group aimed elsewhere (B20). Its label stays the PRD's.
  await page.goto('/playbook?outcome=csat')
  const coaching = page.locator('ol > li').filter({ has: page.getByRole('heading', { level: 3, name: 'Coaching', exact: true }) })
  await expect(coaching.getByText('Too few teams', { exact: true })).toBeVisible()
  await expect(page.getByText('Too few teams: verdicts from fewer than 4 teams, or hidden with them so that subtraction cannot reveal them. Counts are hidden, and no total reveals them.', { exact: true })).toBeVisible()
})

test('summaries for one quarter approved on the same day read as numbered versions in the Summary list (B10)', async ({ page }) => {
  const example = await exampleSummary()
  // Two approved versions of one quarter's summary for the same units, the later one requested second, as leaders list them.
  const later = { ...example, id: example.id + 1 }
  await signIn(page, 'avery')
  await page.route(
    (url) => url.pathname === '/api/summaries',
    async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), summaries: [later, example] } })
    },
  )
  await page.goto('/summary')
  const day = `${example.quarterLabel} · approved ${formatShortDate(example.approvedAt!.slice(0, 10))}`
  const list = page.getByRole('combobox', { name: /^Summary/ })
  await expect(list.locator('option')).toHaveText([`${day} · version 2 of 2`, `${day} · version 1 of 2`])
  // The newest is the one shown first.
  await expect(list).toHaveValue(String(later.id))
})
