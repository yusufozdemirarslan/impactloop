// Success metrics (PRD Section 10, R-11): opening a verdict sends one event that the server records with what the
// page showed, and a reviewer reads the counts at the end of the data guide's Test reports, never as percentages.
// No exact numbers: other specs add events to the same database.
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
  await expect(metrics).not.toContainText('%')
})
