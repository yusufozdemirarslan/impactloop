// Decision-ready lists (FR-13): Home's improvements link opens exactly those interventions, the result
// filter and team search live in the URL and are read out to screen readers once they settle (WCAG 4.1.3), Home's
// Needs attention and the Interventions tab of that name list the same interventions, a Needs attention notice opens
// its check-ins, marked, and the logging tile opens the team dashboard that shows which teams logged.
import type { Locator } from '@playwright/test'
import type { InterventionDetailDto, MetaDto } from '../../shared/api'
import { daysBetween } from '../../shared/dates'
import { BELL, expect, signIn, signOut, test } from './fixtures'

test('Home lists the meaningful improvements in one click, and the team search narrows them', async ({ page }) => {
  await signIn(page, 'jordan')
  const link = page.getByRole('link', { name: /^View the \d+ improvements?$/ })
  const count = Number(/\d+/.exec(await link.innerText())![0])
  expect(count).toBeGreaterThan(0)
  await link.click()
  await expect(page).toHaveURL(/\/interventions\?result=Meaningful(%20|\+)improvement$/)
  await expect(page.getByRole('combobox', { name: 'Result', exact: true })).toHaveValue('Meaningful improvement')
  const rows = page.locator('main tbody tr')
  await expect(rows).toHaveCount(count)
  // Each verdict shows its next step, so the list is ready to decide on without opening every row (F-05). From lg the
  // column's header names it, so each step's "Next step:" is for screen readers there (D193).
  await expect(page.getByRole('columnheader', { name: 'Current result · next step', exact: true })).toBeVisible()
  for (const cell of await rows.locator('td:nth-child(6)').allInnerTexts()) {
    expect(cell).toContain('Meaningful improvement')
    expect(cell).toMatch(/Next step:\s+\S/)
  }

  await page.getByLabel('Team', { exact: true }).fill('Mortgage Servicing')
  await expect(page).toHaveURL(/team=Mortgage(%20|\+)Servicing/)
  // Each row's header is its team (A11Y-05).
  const teams = new Set((await rows.locator('th[scope="row"] > span').allInnerTexts()).map((t) => t.trim()))
  expect([...teams].every((t) => t === 'Mortgage Servicing' || t === 'Retirement Accounts'), [...teams].join(', ')).toBe(true)
  expect(teams.has('Mortgage Servicing')).toBe(true)
  // The filters survive a reload, so the list can be shared as a link.
  await page.reload()
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue('Mortgage Servicing')
  await expect(page.getByRole('combobox', { name: 'Result', exact: true })).toHaveValue('Meaningful improvement')
  // The main navigation opens the whole list again: the team search follows the address.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Interventions', exact: true }).click()
  await expect(page).toHaveURL(/\/interventions$/)
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue('')
  await page.goBack()
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue('Mortgage Servicing')
})

test('a filter or search change is read out once it settles: how many interventions show, or that none match', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/interventions')
  const rows = page.locator('main tbody tr')
  await expect(rows.first()).toBeVisible()
  // The list's status line, in main: the toast's and Ask's polite live regions are not this list's.
  const status = page.locator('main div[aria-live="polite"][aria-atomic="true"]')
  await expect(status).toHaveText('')
  const search = page.getByLabel('Team', { exact: true })
  await search.fill('Mortgage Servicing')
  await expect(status).toHaveText(/^\d+ interventions? shown$/)
  await expect(rows).toHaveCount(Number(/^\d+/.exec((await status.textContent())!)![0]))
  await search.fill('Team XYZ')
  await expect(status).toHaveText('No interventions match these filters')
  await page.getByRole('button', { name: 'Show all interventions' }).click()
  await expect(status).toHaveText(/^\d+ interventions shown$/)
  await expect(rows).toHaveCount(Number(/^\d+/.exec((await status.textContent())!)![0]))
})

test('Home counts its to-do list in items, keeping "notices" for the bell', async ({ page }) => {
  await signIn(page, 'jordan')
  const n = (await (await page.request.get('/api/dashboard')).json()).notices.length
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Needs attention', exact: true }) })
  await expect(card.getByText(n === 1 ? '1 item' : `${n} items`, { exact: true })).toBeVisible()
  await expect(card.getByText(/notices?\b/i)).toHaveCount(0)
  await expect(page.getByRole('button', { name: BELL })).toBeVisible()
})

test('Home’s Needs attention items and the Interventions Needs attention tab name the same interventions (UX-13)', async ({ page }) => {
  // Each item or row links to its intervention: its check-ins, its page or its menu entry. Home may list one twice.
  const named = async (links: Locator) => [...new Set((await links.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))).flatMap((href) => /IL-\d+/.exec(href) ?? []))].sort()
  // An HR business partner, whose lists both held 13 under the two earlier rules, 4 of them different, and a manager.
  for (const account of ['jordan', 'sam']) {
    await signIn(page, account)
    const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Needs attention', exact: true }) })
    await expect(card.getByRole('listitem').first()).toBeVisible()
    const more = card.getByRole('button', { name: /^Show \d+ more$/ })
    if (await more.count()) await more.click()
    const home = await named(card.getByRole('listitem').getByRole('link'))
    await page.goto('/interventions?view=attention')
    await expect(page.getByRole('tab', { name: /^Needs attention/ })).toHaveAttribute('aria-selected', 'true')
    const rows = page.locator('main tbody tr')
    await expect(rows, account).toHaveCount(home.length)
    expect(await named(rows.getByRole('link')), account).toEqual(home)
    await signOut(page)
  }
})

test('a Needs attention row opens Check-ins at its intervention, marked and focused', async ({ page }) => {
  await signIn(page, 'sam')
  const notice = page.locator('main a[href^="/check-ins?intervention="]').first()
  const id = new URLSearchParams((await notice.getAttribute('href'))!.split('?')[1]).get('intervention')!
  await notice.click()
  await expect(page).toHaveURL(new RegExp(`/check-ins\\?intervention=${id}$`))
  const marked = page.locator('main li[data-highlight]')
  await expect(marked.first()).toBeVisible()
  await expect(marked.first()).toBeInViewport()
  for (const href of await marked.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) expect(href).toBe(`/interventions/${id}`)
  await expect(marked.first().getByRole('link')).toBeFocused()
})

test('the logging tile opens the team dashboard, which shows each team’s logging', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.getByRole('link', { name: 'See logging by team' }).click()
  await expect(page).toHaveURL(/\/app#intervention-dashboard$/)
  const dashboard = page.locator('details#intervention-dashboard')
  await expect(dashboard).toHaveAttribute('open', '')
  await expect(dashboard.locator('summary')).toBeFocused()
  await expect(dashboard.getByRole('columnheader', { name: 'Logging' })).toBeVisible()
})

test('a verdict page offers Record check-ins only while one can be recorded: overdue, or due within 14 days (D193)', async ({ page }) => {
  await signIn(page, 'jordan')
  const today = ((await (await page.request.get('/api/meta')).json()) as MetaDto).currentDate
  // IL-1049 (Account Opening, check-ins all recorded so far) and IL-1050 (overdue check-ins), each against the rule itself.
  for (const id of ['IL-1049', 'IL-1050']) {
    const d = (await (await page.request.get(`/api/interventions/${id}`)).json()) as InterventionDetailDto
    const recordable = d.intervention.checkInsOpen && d.checkIns.some((c) => !c.recordedDate && (c.overdue || daysBetween(today, c.dueDate) <= 14))
    await page.goto(`/interventions/${id}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const record = page.getByRole('link', { name: 'Record check-ins', exact: true })
    if (recordable) await expect(record.first()).toBeVisible()
    else await expect(record).toHaveCount(0)
  }
})
