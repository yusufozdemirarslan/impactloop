// Phone layout and small targets: a wide table shows where it scrolls (E2E-09), the demo's one account fits
// Administration on a 360 px phone (K14), Menu's category list and Check-ins' team names stay readable on a 320 px phone
// (E2E-12, E2E-10), a chart's "After quarters" label stays whole (E2E-11), focus clears a phone header that takes a second
// row (E2E-13), text links that stand alone are full-size targets (E2E-14), and a loading state keeps the padding its
// screen gives it (K6). Nothing in the database changes.
import type { Locator } from '@playwright/test'
import type { AdminUsersDto } from '../../shared/api'
import { ACCOUNT, expect, signIn, test } from './fixtures'

/** The edge fade a ScrollRegion draws, as its style gives it ("" for none). */
const fade = (region: Locator) => region.evaluate((el) => el.style.maskImage)

/** An element's size on screen. */
const size = (target: Locator) => target.evaluate((el) => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height }))

test('a wide table on a phone fades where its columns wait out of view, just inside a pinned column (E2E-09)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/menu')
  const options = page.getByRole('region', { name: 'Menu options', exact: true })
  // Status stays pinned at the right edge: the columns that scroll under it fade out against its hairline.
  const pinned = Math.round((await size(page.getByRole('columnheader', { name: 'Status', exact: true }))).width)
  await expect.poll(() => fade(options)).toBe(`linear-gradient(to right, black, black calc(100% - ${pinned + 40}px), transparent calc(100% - ${pinned}px), black calc(100% - ${pinned}px))`)
  // Scrolled to its end, only the start fades.
  await options.evaluate((el) => {
    el.scrollLeft = el.scrollWidth
  })
  await expect.poll(() => fade(options)).toBe('linear-gradient(to right, transparent, black 40px, black)')
  // An open option editor stays in view as the table scrolls, so nothing fades across it until it closes.
  await page.getByRole('button', { name: 'Edit Weekly one-on-ones', exact: true }).click()
  await expect(page.getByText('Edit Weekly one-on-ones', { exact: true })).toBeVisible()
  await expect.poll(() => fade(options)).toBe('')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect.poll(() => fade(options)).not.toBe('')

  // With nothing pinned, the screen's edge fades: Team results on a 320 px phone, where Company average waits.
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/teams/C')
  const items = page.getByRole('region', { name: 'Item averages', exact: true })
  await expect.poll(() => fade(items)).toBe('linear-gradient(to right, black, black calc(100% - 40px), transparent)')
  // On a computer the table fits: no region, and nothing fades.
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(items).toHaveCount(0)
  await expect.poll(() => fade(page.getByRole('columnheader', { name: 'Company average' }).locator('xpath=ancestor::table[1]/..'))).toBe('')
})

test('the demo account fits Administration on a 360 px phone, with no empty actions column to scroll to (K14)', async ({ page }) => {
  await signIn(page, 'jordan')
  // Off the home screen first, whose requests would meet the new role mid-way.
  await page.goto('about:blank')
  expect((await page.request.post('/api/auth/role', { data: { role: 'admin' } })).status()).toBe(200)
  // The demo has one account, which holds every role; the end-to-end database adds one-role accounts, left out here.
  await page.route('**/api/admin/users', async (route) => {
    const response = await route.fetch()
    const data = (await response.json()) as AdminUsersDto
    await route.fulfill({ response, json: { ...data, users: data.users.filter((u) => u.email === ACCOUNT.jordan.email) } })
  })
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/admin')
    const role = page.getByRole('cell', { name: 'Every role', exact: true })
    await expect(role).toBeVisible()
    // The table fits, so its box neither scrolls nor takes a tab stop.
    expect(await role.locator('xpath=ancestor::table[1]/..').evaluate((el) => el.scrollWidth - el.clientWidth), `${width} px`).toBeLessThanOrEqual(1)
    await expect(page.getByRole('region', { name: 'Accounts', exact: true })).toHaveCount(0)
  }
})

test('on a 320 px phone a waiting entry keeps its category list readable, with Categorize below it (E2E-12)', async ({ page }) => {
  await signIn(page, 'jordan')
  const select = page.getByRole('combobox', { name: /^Category for / }).first()
  const categorize = select.locator('xpath=..').getByRole('button', { name: 'Categorize', exact: true })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/menu')
  await expect(select).toBeVisible()
  // Too narrow for both: the list takes the row, and Categorize goes below it.
  const [list, row, button] = await Promise.all([size(select), size(select.locator('xpath=..')), categorize.boundingBox()])
  expect(list.width).toBeCloseTo(row.width, 0)
  expect(button!.y).toBeGreaterThanOrEqual((await select.boundingBox())!.y + list.height)
  // On a 390 px phone both fit side by side, as before.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await categorize.boundingBox())!.y).toBeCloseTo((await select.boundingBox())!.y, 0)
})

test('on a 320 px phone each check-in keeps its team on one line beside a name that wraps (E2E-10)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/check-ins')
  // The check-ins due: each row's first line is the intervention's name, then its team.
  const rows = page.locator('main li').filter({ has: page.getByRole('group', { name: /^Record the check-in due / }) })
  await expect(rows.first()).toBeVisible()
  const teams = await rows.evaluateAll((lis) =>
    lis.map((li) => {
      const team = li.querySelector('p')!.children[1] as HTMLElement
      return { text: team.textContent ?? '', height: team.getBoundingClientRect().height, line: parseFloat(getComputedStyle(team).lineHeight) }
    }),
  )
  expect(teams.length).toBeGreaterThan(0)
  for (const team of teams) expect(team.height, team.text).toBeLessThanOrEqual(team.line + 1)
})

test('the "After quarters" label stays whole inside the chart and clear of the Start line, however narrow its band (E2E-11)', async ({ page }) => {
  await signIn(page, 'jordan')
  const label = page.locator('foreignObject p').filter({ hasText: 'After quarters' }).first()
  // Where the label's lines fall, against the chart's edge and its Start line (the vertical reference line).
  const placement = () =>
    label.evaluate((p) => {
      const svg = p.closest('svg')!
      const start = [...svg.querySelectorAll('.recharts-reference-line line')].map((l) => l.getBoundingClientRect()).find((r) => r.width < 1 && r.height > 50)
      const range = document.createRange()
      range.selectNodeContents(p)
      const lines = [...range.getClientRects()]
      return { left: Math.min(...lines.map((r) => r.left)), right: Math.max(...lines.map((r) => r.right)), chartRight: svg.getBoundingClientRect().right, start: start?.left ?? 0 }
    })
  // IL-1055 on a 320 px phone: a band one quarter wide, two quarters after the Start line. IL-1004 on a computer: the
  // band is the last quarter alone, one quarter after the Start line, so it shades nothing.
  for (const [path, width] of [
    ['/interventions/IL-1055', 320],
    ['/interventions/IL-1004', 1440],
  ] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(path)
    await expect(label).toBeVisible()
    const at = await placement()
    expect(at.right, path).toBeLessThanOrEqual(at.chartRight)
    expect(at.left, path).toBeGreaterThan(at.start)
  }
  // IL-1068: the start's own quarter is the only one after it, so there is no band to name.
  await page.goto('/interventions/IL-1068')
  await expect(page.locator('figure svg.recharts-surface').first()).toBeVisible()
  await expect(label).toHaveCount(0)
})

test('focus brought into view clears the phone header, also where its actions take a second row (E2E-13)', async ({ page, browserName }) => {
  await signIn(page, 'jordan')
  const header = page.getByRole('navigation', { name: 'Main' }).locator('xpath=ancestor::div[contains(@class, "sticky")][1]')
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 640 })
    await page.goto('/teams')
    const teams = page.locator('main a[href^="/teams/"]')
    await expect(teams.last()).toBeVisible()
    // The page's scroll padding clears the header, which takes a second row on a 320 px phone (141 px tall, against
    // 101 px on a 390 px one).
    const [padding, height] = await Promise.all([page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)), header.evaluate((el) => el.getBoundingClientRect().height)])
    expect(padding, `${width} px`).toBeGreaterThan(height)
    // From the last team, Shift+Tab goes back up the page, and Chromium brings each team it reaches above the screen in
    // at that padding. Firefox leaves a control that still shows in part where it is, so that check runs in Chromium.
    if (browserName !== 'chromium') continue
    await teams.last().focus()
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+Tab')
      const [top, below] = await Promise.all([page.evaluate(() => document.activeElement!.getBoundingClientRect().top), header.evaluate((el) => el.getBoundingClientRect().bottom)])
      expect(top, `${width} px, Shift+Tab ${i + 1}`).toBeGreaterThanOrEqual(below)
    }
  }
})

test('text links that stand alone are targets at least 24 px wide and tall (E2E-14)', async ({ page }) => {
  await signIn(page, 'jordan')
  const ask = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Ask', exact: true })
  await page.goto('/interventions/IL-1042')
  expect((await size(ask)).width).toBeGreaterThanOrEqual(24)
  // The team under Intervention details.
  expect((await size(page.locator('dd a[href="/teams/C"]'))).height).toBeGreaterThanOrEqual(24)
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await size(ask)).width).toBeGreaterThanOrEqual(24)
  // The names of the "Other" entries waiting to be categorized.
  await page.goto('/menu')
  const names = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Waiting to be categorized' }) }).locator('li > p > a')
  await expect(names.first()).toBeVisible()
  for (const height of await names.evaluateAll((links) => links.map((a) => a.getBoundingClientRect().height))) expect(height).toBeGreaterThanOrEqual(24)
})

test('a loading state keeps the padding its screen gives it (K6)', async ({ page }) => {
  await signIn(page, 'morgan')
  // The success metrics answer only once the loading state has been measured.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/success-metrics', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/data-guide?section=reports')
  const loading = page.getByRole('status').filter({ hasText: 'Loading the success metrics' })
  await expect(loading).toBeVisible()
  // The screen gives it 32 px (py-8), not LoadingState's own 64 px.
  await expect(loading).toHaveCSS('padding-top', '32px')
  release()
  await expect(page.getByRole('heading', { name: 'Success metrics from use' })).toBeVisible()
  await expect(loading).toHaveCount(0)
})
