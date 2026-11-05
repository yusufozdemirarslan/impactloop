// Dates and names as the screens show them (UX-15, CNT-16): a date in text written on the server stays on one line on a
// narrow phone, and page translation leaves the app's name and the intervention and item ids whole.
import type { Locator } from '@playwright/test'
import { expect, signIn, test } from './fixtures'

const DATE = /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4}$/

/** Each date the scope shows sits in a span that keeps it on one line. */
async function datesWhole(scope: Locator, count?: number) {
  const dates = scope.locator('span.whitespace-nowrap').filter({ hasText: DATE })
  await expect(dates.first()).toBeVisible()
  if (count !== undefined) await expect(dates).toHaveCount(count)
  for (const d of await dates.all()) {
    // The first and last characters of the date share a line.
    const lines = await d.evaluate((el) => {
      const text = el.firstChild as Text
      const range = document.createRange()
      const top = (at: number) => {
        range.setStart(text, at)
        range.setEnd(text, at + 1)
        return Math.round(range.getBoundingClientRect().top)
      }
      return new Set([top(0), top(text.length - 1)]).size
    })
    expect(lines, `${await d.innerText()} stays on one line`).toBe(1)
  }
}

test.describe('narrow phone width', () => {
  test.use({ viewport: { width: 320, height: 720 } })

  test('dates in server-written notices, explanations, next steps and Show your work stay on one line', async ({ page }) => {
    await signIn(page, 'jordan')
    await page.goto('/app')
    await datesWhole(page.locator('section').filter({ has: page.getByRole('heading', { name: 'Needs attention' }) }))
    // A stopped intervention's next step, and a result whose explanation names its earliest verdict date.
    await page.goto('/interventions/IL-1055')
    await datesWhole(page.getByText(/^The team stopped this intervention on /), 1)
    await page.goto('/interventions/IL-1021')
    await datesWhole(page.getByText(/^Here is what has changed so far: no after quarter has arrived yet\. The earliest verdict date is /), 1)
    // Two interventions on one team overlap: Show your work names the other one with its start date.
    await page.goto('/interventions/IL-1045')
    await page.getByText('Data, method and rules behind this result').click()
    await datesWhole(page.locator('dd').filter({ hasText: /^Coaching \(IL-1046\) from / }), 1)
  })
})

test('page translation leaves the app’s name and the intervention and item ids whole', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/interventions')
  await expect(page.getByRole('link', { name: 'ImpactLoop home' }).locator('[translate="no"]')).toHaveText('ImpactLoop')
  await expect(page.locator('td [translate="no"]').filter({ hasText: /^IL-1042$/ })).toHaveCount(1)
  await page.goto('/interventions/IL-1042')
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('[translate="no"]')).toHaveText('IL-1042')
  await page.goto('/library')
  await expect(page.locator('[translate="no"]').filter({ hasText: /^Q05$/ }).first()).toBeVisible()
})
