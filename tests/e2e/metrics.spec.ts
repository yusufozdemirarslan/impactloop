// Success metrics (PRD Section 10, R-11): opening a verdict sends one event that the server records with what the
// page showed, and a reviewer reads the counts at the end of the data guide's Test reports, never as percentages, with
// HR business partner use shown apart (UX-21). The interventions list reports the view it settles on, not each step
// through the tabs, and a view picked just before leaving the list still counts.
// No exact numbers: other specs add events to the same database.
import type { Request } from '@playwright/test'
import { expect, signIn, signOut, test } from './fixtures'

test('an opened verdict is counted, and a reviewer reads the success metrics', async ({ page }) => {
  await signIn(page, 'jordan')
  const viewed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/events' && r.request().method() === 'POST' && r.request().postDataJSON()?.event === 'verdict_viewed')
  await page.goto('/interventions/IL-1042')
  const response = await viewed
  expect(response.status()).toBe(204)
  // The page sends only the id; the server looks up what it showed.
  expect(response.request().postDataJSON()).toEqual({ event: 'verdict_viewed', source: 'detail', interventionId: 'IL-1042' })
  await signOut(page)

  await signIn(page, 'morgan')
  await page.goto('/data-guide')
  await page.getByRole('tab', { name: 'Test reports' }).click()
  const metrics = page.getByRole('region', { name: 'Success metrics from use' })
  await expect(metrics.getByRole('heading', { name: 'Success metrics from use' })).toBeVisible()
  await expect(metrics.getByText('Opened a verdict in the same session', { exact: true })).toBeVisible()
  // Counted in the role each event was sent in: the HR business partner's verdict view above is one of these.
  const split = metrics.getByText('Verdicts opened (HR business partner · manager)', { exact: true })
  await expect(split).toBeVisible()
  await expect(split.locator('xpath=following-sibling::dd')).toHaveText(/^[1-9]\d*\s·\s\d+$/)
  await expect(metrics.getByText('Meaningful improvement chosen (HR business partner · manager)', { exact: true })).toBeVisible()
  await expect(metrics).not.toContainText('%')
})

test('the interventions list counts the view it settles on, and one picked just before leaving the list', async ({ page }) => {
  await signIn(page, 'jordan')
  const isListEvent = (r: Request) => new URL(r.url()).pathname === '/api/events' && r.method() === 'POST' && r.postDataJSON()?.event === 'interventions_filtered'
  // Every list event the page sends, in order.
  const views: string[] = []
  page.on('request', (r) => {
    if (isListEvent(r)) views.push(r.postDataJSON().view)
  })
  const sent = (view: string) => page.waitForRequest((r) => isListEvent(r) && r.postDataJSON().view === view, { timeout: 10_000 })
  const opened = sent('all')
  await page.goto('/interventions')
  await opened

  // Arrowing through three tabs, each shown before the next key, sends only the view the list stops on.
  const tabs = page.getByRole('tablist', { name: 'Result filter' }).getByRole('tab')
  await tabs.first().focus()
  const settled = sent('attention')
  for (const i of [1, 2, 3]) {
    await page.keyboard.press('ArrowRight')
    await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true')
  }
  await settled
  expect(views).toEqual(['all', 'attention'])

  // A view picked just before leaving the list is sent as the list closes.
  const left = sent('ended')
  await page.keyboard.press('ArrowRight')
  await expect(tabs.nth(4)).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page).toHaveURL(/\/app$/)
  await left
  expect(views).toEqual(['all', 'attention', 'ended'])
})
