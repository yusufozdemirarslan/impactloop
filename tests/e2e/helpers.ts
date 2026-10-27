// Page helpers shared by the end-to-end specs.
import type { Locator, Page, Response } from '@playwright/test'
import { expect } from './fixtures'

/** Asks a question on the Ask screen and returns the newest answer and the server's JSON. */
export async function askQuestion(page: Page, question: string): Promise<{ answer: Locator; json: Record<string, any>; response: Response }> {
  if (!new URL(page.url()).pathname.startsWith('/ask')) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Ask', exact: true }).click()
    await expect(page).toHaveURL(/\/ask$/)
  }
  await page.getByLabel('Your question').fill(question)
  const answered = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask' && r.request().method() === 'POST', { timeout: 150_000 })
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  const response = await answered
  const json = await response.json()
  // The conversation reads in chat order (oldest first, question box at the bottom), so the newest answer is last.
  const answer = page.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
  await expect(answer.getByText(question, { exact: true })).toBeVisible()
  return { answer, json, response }
}

/** Team names in the Home table, which lists exactly the teams in the account's scope. */
export async function homeTeams(page: Page) {
  // Large scopes start with the dashboard table collapsed (Show / Hide).
  const dashboard = page.locator('details').filter({ hasText: 'Intervention dashboard' })
  await expect(dashboard).toBeVisible()
  if ((await dashboard.getAttribute('open')) === null) await dashboard.locator('summary').click()
  const rows = page.getByRole('rowheader')
  await expect(rows.first()).toBeVisible()
  return (await rows.allInnerTexts()).map((t) => t.trim().split('\n')[0].trim())
}
