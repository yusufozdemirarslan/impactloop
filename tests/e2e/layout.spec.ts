// Phone layout and small targets: a wide table shows where it scrolls (E2E-09) and keeps its whole focus ring, also a
// pixel too narrow for a tab stop (OBS-1), a focused link or tab keeps its whole ring in a row that fades (E1), the demo's
// one account fits Administration and Team results' item table fits a 320 px phone, apart from a team whose latest
// survey is not reportable (K14), Menu's category list and Check-ins' team names stay readable on a 320 px phone
// (E2E-12, E2E-10), a chart's "After quarters" label stays whole (E2E-11), focus clears a phone header that takes a
// second row (E2E-13), text links that stand alone are full-size targets (E2E-14), and a loading state keeps the padding
// its screen gives it (K6). Nothing in the database changes.
import type { Locator, Page } from '@playwright/test'
import type { AdminUsersDto } from '../../shared/api'
import { ACCOUNT, expect, signIn, test } from './fixtures'
import { serveDraftSummary } from './helpers'

/** The edge fade a ScrollRegion draws, as its style gives it ("" for none). */
const fade = (region: Locator) => region.evaluate((el) => el.style.maskImage)

/** An element's size on screen. */
const size = (target: Locator) => target.evaluate((el) => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height }))

/** The focus ring's color, the brand package's focus blue (--il-focus, #0868B2), as a screenshot's pixels read. */
const FOCUS = '8,104,178'

/**
 * The colors ("r,g,b") of a region's 2 px at its left and right edges, a quarter, half and three quarters of the way down
 * the part of it on screen, read from a screenshot by the browser's own image decoder.
 */
async function edgeColors(page: Page, region: Locator) {
  const box = (await region.boundingBox())!
  const view = page.viewportSize()!
  const top = Math.max(box.y, 0)
  const clip = { x: box.x, y: top, width: box.width, height: Math.min(box.y + box.height, view.height) - top }
  const ys = [0.25, 0.5, 0.75].map((f) => Math.round(clip.height * f))
  const xs = [0, 1, Math.round(clip.width) - 2, Math.round(clip.width) - 1]
  const png = await page.screenshot({ clip })
  return page.evaluate(
    async ({ data, points }) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(image.width, image.height)
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      return points.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)].join(','))
    },
    { data: png.toString('base64'), points: xs.flatMap((x) => ys.map((y) => ({ x, y }))) },
  )
}

/** Administration lists only the demo's one account, which holds every role, so its row has no buttons. */
const demoAccountOnly = (page: Page) =>
  page.route('**/api/admin/users', async (route) => {
    const response = await route.fetch()
    const data = (await response.json()) as AdminUsersDto
    await route.fulfill({ response, json: { ...data, users: data.users.filter((u) => u.email === ACCOUNT.jordan.email) } })
  })

/**
 * What keeps the focused control's focus ring from showing whole in its row, the main navigation or a tab row, or the
 * row itself, which Firefox's Tab also stops on: "" when nothing does. The ring's outer edge must stay inside the row (to
 * the nearest pixel) and 40 px from each edge the row fades at, as its style gives it, once the fade has followed the
 * row's scroll; a negative outline offset draws the ring inside the control.
 */
const ringProblem = (page: Page) =>
  page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    const item = document.activeElement as HTMLElement
    const row = item.closest<HTMLElement>('nav[aria-label="Main"], [role="tablist"]')
    if (!row) return `focus is on ${item.tagName.toLowerCase()} "${(item.textContent ?? '').trim().slice(0, 40)}", outside the row`
    const [at, edges, style] = [item.getBoundingClientRect(), row.getBoundingClientRect(), getComputedStyle(item)]
    const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth)
    const mask = getComputedStyle(row).maskImage === 'none' ? '' : row.style.maskImage
    const [start, end] = [mask.startsWith('linear-gradient(to right, transparent'), mask.endsWith('transparent)')]
    const [left, right] = [at.left - reach - edges.left, edges.right - at.right - reach]
    const problems: string[] = []
    if (!item.matches(':focus-visible') || style.outlineStyle === 'none') problems.push('no ring')
    if (left < (start ? 40 : -0.5)) problems.push(`its ring ${left.toFixed(1)} px from the left edge${start ? ', which fades' : ''}`)
    if (right < (end ? 40 : -0.5)) problems.push(`its ring ${right.toFixed(1)} px from the right edge${end ? ', which fades' : ''}`)
    return problems.length ? `${item === row ? 'the row' : `"${(item.textContent ?? '').trim()}"`}: ${problems.join('; ')}` : ''
  })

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

  // With nothing pinned, the box's edge fades: the Playbook's table of all cells on a 320 px phone, where its last
  // function waits.
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/playbook')
  const cells = page.getByRole('region', { name: 'Meaningful improvement by type and function', exact: true })
  await expect.poll(() => fade(cells)).toBe('linear-gradient(to right, black, black calc(100% - 40px), transparent)')
  // On a computer the table fits: no region, and nothing fades.
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(cells).toHaveCount(0)
  await expect.poll(() => fade(page.getByRole('columnheader', { name: 'Type', exact: true }).locator('xpath=ancestor::table[1]/..'))).toBe('')
})

test('a wide table focused from the keyboard keeps its whole focus ring, over its faded edges and its pinned column (OBS-1)', async ({ page }) => {
  // The end-to-end database holds no leadership summary, so a draft is served.
  await serveDraftSummary(page)
  await signIn(page, 'jordan')
  await page.setViewportSize({ width: 390, height: 844 })
  // The Menu pins Status inside the card; the summary pins Recommendation at the screen's edge, where its table runs.
  for (const [path, name, inside] of [
    ['/menu', 'Menu options', 'Edit Weekly one-on-ones'],
    ['/summary', 'Results by intervention type', null],
  ] as const) {
    await page.goto(path)
    const region = page.getByRole('region', { name, exact: true })
    await expect(region, path).toHaveAttribute('tabindex', '0')
    for (let i = 0; i < 60 && !(await region.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(region, path).toBeFocused()
    // Scrolled to the middle, the table fades at both edges, just inside its pinned column at the right.
    await region.evaluate((el) => {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
    })
    await expect.poll(() => fade(region), path).toMatch(/^linear-gradient\(to right, transparent, black 40px, .*transparent calc\(100% - \d+px\), black calc\(100% - \d+px\)\)$/)
    // The ring is the global focus ring's focus blue at both side edges: the fade leaves it whole, and the pinned column
    // stays under it.
    expect(new Set(await edgeColors(page, region)), path).toEqual(new Set([FOCUS]))
    // A control in the table that takes focus draws its own ring, and the table's leaves.
    if (inside) {
      await page.keyboard.press('Tab')
      await expect(page.getByRole('button', { name: inside, exact: true }), path).toBeFocused()
      expect(await edgeColors(page, region), path).not.toContain(FOCUS)
    }
  }
})

test('a link in Home’s table that takes keyboard focus clears the pinned Team column, never scrolling under it (H1, the 2026-11-07 UI pass)', async ({ page }) => {
  // The manager's table opens on its own (six teams or fewer). At 320 px only about 80 px are left beside the 144 px pin.
  await signIn(page, 'sam')
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto('/app')
  const table = page.locator('details').filter({ hasText: 'Intervention dashboard' }).locator('table')
  const team = table.getByRole('rowheader').first()
  await team.getByRole('link').focus()
  // The next stop is the row's first intervention, a link wider than the room beside the pin.
  await page.keyboard.press('Tab')
  const link = table.locator('tbody tr').first().locator('td').first().getByRole('link').first()
  await expect(link).toBeFocused()
  await page.evaluate(() => new Promise(requestAnimationFrame))
  const [pin, at] = await Promise.all([team.evaluate((el) => el.getBoundingClientRect().right), link.evaluate((el) => el.getBoundingClientRect().left)])
  expect(at - 4, 'the focused link, ring included, starts clear of the pinned column').toBeGreaterThanOrEqual(pin - 0.5)
  await expect(link).toBeInViewport()
})

test('a table box a pixel too narrow for a tab stop, which Tab still reaches, shows the same focus ring (OBS-1)', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('about:blank')
  expect((await page.request.post('/api/auth/role', { data: { role: 'admin' } })).status()).toBe(200)
  // The demo's one account: nothing in the accounts table takes focus.
  await demoAccountOnly(page)
  await page.goto('/admin')
  const role = page.getByRole('cell', { name: 'Every role', exact: true })
  await expect(role).toBeVisible()
  // The table made a pixel wider than its box: the box scrolls that pixel, too little for a region or a tab stop (D114).
  const box = role.locator('xpath=ancestor::table[1]/..')
  await box.evaluate((el) => {
    ;(el.firstElementChild as HTMLElement).style.width = `${el.clientWidth + 1}px`
  })
  await expect.poll(() => box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(1)
  await expect(box).not.toHaveAttribute('tabindex')
  await expect(page.getByRole('region', { name: 'Accounts', exact: true })).toHaveCount(0)
  // Chromium and Firefox still let Tab reach a box that scrolls with nothing in it to focus; its ring shows whole.
  await page.getByRole('link', { name: 'ImpactLoop home', exact: true }).focus()
  for (let i = 0; i < 60 && !(await box.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(box).toBeFocused()
  expect(new Set(await edgeColors(page, box))).toEqual(new Set([FOCUS]))
})

test('a link or tab that takes keyboard focus shows its whole ring, clear of its row’s edge fade (E1)', async ({ page }) => {
  await signIn(page, 'jordan')
  const nav = page.getByRole('navigation', { name: 'Main' })
  const whole = (where: string) => expect.poll(() => ringProblem(page), { message: where, timeout: 2_000 }).toBe('')
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 })
    // The main navigation, from the logo to its last link with Tab (Firefox stops on the nav itself first), then back
    // from the control after it with Shift+Tab, the nav scrolled back to its start meanwhile.
    await page.goto('/app')
    const [first, last] = [nav.getByRole('link').first(), nav.getByRole('link').last()]
    await expect(last).toBeAttached()
    await page.getByRole('link', { name: 'ImpactLoop home', exact: true }).focus()
    for (let i = 1; i <= 10 && !(await last.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press('Tab')
      await whole(`${width} px, the main navigation, Tab ${i}`)
    }
    await expect(last).toBeFocused()
    await page.keyboard.press('Tab')
    await nav.evaluate((el) => {
      el.scrollLeft = 0
    })
    for (let i = 1; i <= 10 && !(await first.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press('Shift+Tab')
      await whole(`${width} px, the main navigation, Shift+Tab ${i}`)
    }
    await expect(first).toBeFocused()

    // A tab row entered with Tab from the control before it and with Shift+Tab from the one after it, each time
    // scrolled to its end, away from its chosen tab; then along it with the arrow keys. On a 320 px phone the second of
    // IL-1042's headline measures is wider than the space between the fades.
    await page.goto('/interventions/IL-1042')
    const list = page.getByRole('tablist', { name: 'Headline measure' })
    const chosen = list.getByRole('tab', { selected: true })
    await expect(chosen).toBeVisible()
    for (const [away, back] of [
      ['Shift+Tab', 'Tab'],
      ['Tab', 'Shift+Tab'],
    ] as const) {
      await chosen.focus()
      await page.keyboard.press(away)
      await list.evaluate((el) => {
        el.scrollLeft = el.scrollWidth
      })
      // Firefox's Shift+Tab from the chosen tab stops on the row itself.
      if (await list.evaluate((el) => el === document.activeElement)) await whole(`${width} px, ${away} from the chosen headline measure`)
      for (let i = 1; i <= 3 && !(await chosen.evaluate((el) => el === document.activeElement)); i++) {
        await page.keyboard.press(back)
        await whole(`${width} px, ${back} into the headline measures`)
      }
      await expect(chosen).toBeFocused()
    }
    for (const key of ['ArrowRight', 'ArrowLeft', 'End', 'Home']) {
      await page.keyboard.press(key)
      await whole(`${width} px, ${key} in the headline measures`)
    }
    // The last one chosen and drawn, left with Tab and entered again with Shift+Tab: a tab too wide to clear both fades
    // comes just inside the row, not past its edge.
    const [firstTab, lastTab] = [list.getByRole('tab').first(), list.getByRole('tab').last()]
    await page.keyboard.press('End')
    await expect(lastTab).toHaveAttribute('tabindex', '0')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(lastTab).toBeFocused()
    await whole(`${width} px, Shift+Tab back to the last headline measure`)
    // A tab kept in the address is drawn as chosen a moment after its key, so a quick Tab and Shift+Tab can put focus on
    // the tab chosen before while the list centers the new one: here the last is chosen while the first keeps keyboard
    // focus, and the first keeps its whole ring.
    await page.keyboard.press('Home')
    await expect(firstTab).toHaveAttribute('tabindex', '0')
    await lastTab.evaluate((el) => (el as HTMLButtonElement).click())
    await expect(lastTab).toHaveAttribute('aria-selected', 'true')
    await expect(firstTab).toBeFocused()
    await whole(`${width} px, the last headline measure chosen while the first has focus`)
  }
})

test('the demo account fits Administration down to a 320 px phone, with no empty actions column to scroll to (K14)', async ({ page }) => {
  await signIn(page, 'jordan')
  // Off the home screen first, whose requests would meet the new role mid-way.
  await page.goto('about:blank')
  expect((await page.request.post('/api/auth/role', { data: { role: 'admin' } })).status()).toBe(200)
  // The demo has one account, which holds every role; the end-to-end database adds one-role accounts, left out here.
  await demoAccountOnly(page)
  // On a 320 px phone the role takes two lines ("Every" above "role") beside the e-mail address.
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/admin')
    const role = page.getByRole('cell', { name: 'Every role', exact: true })
    await expect(role).toBeVisible()
    // The table fits, so its box neither scrolls nor takes a tab stop.
    expect(await role.locator('xpath=ancestor::table[1]/..').evaluate((el) => el.scrollWidth - el.clientWidth), `${width} px`).toBeLessThanOrEqual(1)
    await expect(page.getByRole('region', { name: 'Accounts', exact: true })).toHaveCount(0)
  }
})

test('Team results’ item table fits down to a 320 px phone with all four columns, its words and its type size (K14)', async ({ page }) => {
  await signIn(page, 'jordan')
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/teams/C')
    const company = page.getByRole('columnheader', { name: 'Company average', exact: true })
    await expect(company).toBeVisible()
    // The table fits, so its box neither scrolls nor takes a tab stop, and its last column ends inside the screen.
    const box = company.locator('xpath=ancestor::table[1]/..')
    expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth), `${width} px`).toBeLessThanOrEqual(1)
    await expect(page.getByRole('region', { name: 'Item averages', exact: true })).toHaveCount(0)
    expect((await company.boundingBox())!.x + (await company.boundingBox())!.width, `${width} px`).toBeLessThanOrEqual(width)
    // Items keep the table's 14 px and headers its 12 px.
    await expect(page.getByRole('rowheader', { name: /^Q06 / }).locator('span').first(), `${width} px`).toHaveCSS('font-size', '14px')
    await expect(company, `${width} px`).toHaveCSS('font-size', '12px')
  }
})

test('Team results’ items for a team whose latest survey is not reportable fit a 360 px phone and scroll as a region on a 320 px one (K14)', async ({ page }) => {
  await signIn(page, 'jordan')
  // Team LL's survey is below the privacy minimum in every quarter, so each item's team average is the 12 px note
  // "Not reportable", whose "reportable" is wider than the column's own words.
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/teams/LL')
    const table = page.getByRole('columnheader', { name: 'Company average', exact: true }).locator('xpath=ancestor::table[1]')
    const notes = table.getByRole('cell', { name: 'Not reportable', exact: true })
    await expect(notes, `${width} px`).toHaveCount(12)
    await expect(notes.first().locator('span'), `${width} px`).toHaveCSS('font-size', '12px')
    const box = table.locator('xpath=..')
    const region = page.getByRole('region', { name: 'Item averages', exact: true })
    if (width === 320) {
      // Too wide for the card by a few pixels, so the box is the named region with a tab stop, fading where Company
      // average waits (D137, D114).
      await expect(region).toHaveAttribute('tabindex', '0')
      await expect.poll(() => fade(region)).toBe('linear-gradient(to right, black, black calc(100% - 40px), transparent)')
    } else {
      expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth), `${width} px`).toBeLessThanOrEqual(1)
      await expect(region, `${width} px`).toHaveCount(0)
    }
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
  // The shortest name in the main navigation (Ask, shorter still, is the Ask widget now, D165).
  const home = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true })
  await page.goto('/interventions/IL-1042')
  expect((await size(home)).width).toBeGreaterThanOrEqual(24)
  // The team under Intervention details.
  expect((await size(page.locator('dd a[href="/teams/C"]'))).height).toBeGreaterThanOrEqual(24)
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await size(home)).width).toBeGreaterThanOrEqual(24)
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
