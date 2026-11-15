// The printed leadership summary (FR-12, UX-05): the approved summary leaders read prints on two Letter or two A4 pages,
// from the screen's Print and from its downloaded copy, and no section splits across them. One sheet would need type too
// small to read (EXECUTION_PLAN.md, D74). Only Chromium prints to PDF, so that check runs there. Its charts stay drawn
// when the window changes under print media (B18), and its key figures' band is one solid color, which every PDF viewer
// draws as it is (K9).
import type { Page } from '@playwright/test'
import type { SummaryDto } from '../../shared/api'
import { expect, signIn, test } from './fixtures'
import { exampleSummary } from './helpers'

const FORMATS = ['Letter', 'A4'] as const

/** The pages of a PDF Chromium printed: one "/Type /Page" object each (the page tree's own objects are "/Pages"). */
const pageCount = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0

/** Opens the example summary as the leader reads it once a fresh install approves it: the end-to-end database seeds no summary (APP_ENV=test). */
async function readAsLeader(page: Page, summary: SummaryDto) {
  await signIn(page, 'avery')
  await page.route(
    (url) => url.pathname === '/api/summaries',
    async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), summaries: [summary] } })
    },
  )
  await page.goto('/summary')
}

/** How each of the selected parts breaks across pages in print: "avoid" keeps it whole. */
async function breaksInside(page: Page, selector: string) {
  await page.emulateMedia({ media: 'print' })
  const breaks = await page.locator(selector).evaluateAll((parts) => parts.map((p) => getComputedStyle(p).breakInside))
  await page.emulateMedia({ media: null })
  return breaks
}

test('the approved leadership summary prints on two Letter or A4 pages, from the screen and its download, each section whole (UX-05)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium prints to PDF.')
  const summary = await exampleSummary()
  await readAsLeader(page, summary)
  await expect(page.getByRole('heading', { level: 1, name: 'Engagement interventions: what was tried and what followed' })).toBeVisible()
  // Both charts drawn and the theme's fonts in place, as when a reader presses Print.
  await expect(page.locator('svg.recharts-surface')).toHaveCount(2)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  for (const format of FORMATS) expect(pageCount(await page.pdf({ format })), `the screen's Print on ${format}`).toBeLessThanOrEqual(2)
  expect(await breaksInside(page, 'article.print-page > section')).toEqual(Array(7).fill('avoid'))
  // The sheet's own "Synthetic data" tag shows only in print (CNT-04), where it is the summary's one synthetic-data label:
  // the utility bar and the footer stay off the printed page. On screen the utility bar's label marks the data (FR-26).
  const tag = page.locator('article.print-page').getByText('Synthetic data', { exact: true })
  await expect(tag).toBeHidden()
  await page.emulateMedia({ media: 'print' })
  await expect(tag).toBeVisible()
  await page.emulateMedia({ media: null })

  // The downloaded copy, as GET /api/summaries/:id/download sends it: one file, its fonts embedded.
  const { renderSummaryHtml } = await import('../../server/routes/summaries')
  // The downloaded file opens with none of the app's headers; setContent's document.write would meet the app page's Trusted Types.
  await page.goto('about:blank')
  await page.setContent(renderSummaryHtml(summary))
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  for (const format of FORMATS) expect(pageCount(await page.pdf({ format })), `the download on ${format}`).toBeLessThanOrEqual(2)
  expect(await breaksInside(page, 'body > section')).toEqual(Array(7).fill('avoid'))
})

test('the summary keeps both charts drawn when the window changes under print media, and its key figures sit on a solid band (B18, K9)', async ({ page }) => {
  const warnings: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text())
  })
  await readAsLeader(page, await exampleSummary())
  const charts = page.locator('svg.recharts-surface')
  await expect(charts).toHaveCount(2)
  // The pale teal band under each key figure: one color sized to the figure's lower part, with nothing transparent in
  // it, which MuPDF-based viewers drew as a dark gradient once printed (K9).
  const bands = await page.locator('.highlight').evaluateAll((all) => all.map((el) => ({ image: getComputedStyle(el).backgroundImage, size: getComputedStyle(el).backgroundSize })))
  expect(bands.length).toBeGreaterThan(0)
  for (const band of bands) {
    expect(band.image).not.toMatch(/transparent|rgba\(0, 0, 0, 0\)/)
    expect(band.size).toBe('100% 45%')
  }
  // Print media, then the window changes, as a full-page screenshot or a resize does: both charts are still drawn (B18).
  await page.emulateMedia({ media: 'print' })
  for (const viewport of [
    { width: 1200, height: 900 },
    { width: 1280, height: 2400 },
  ]) {
    await page.setViewportSize(viewport)
    // Two frames, so the charts have answered the change before they are measured.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    await expect(charts).toHaveCount(2)
    for (const height of await charts.evaluateAll((all) => all.map((svg) => svg.getBoundingClientRect().height))) expect(height).toBeGreaterThan(0)
  }
  await page.emulateMedia({ media: null })
  expect(warnings.filter((w) => w.includes('of chart should be greater than 0'))).toEqual([])
})
