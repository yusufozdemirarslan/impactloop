// Page helpers shared by the end-to-end specs.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Locator, Page, Response } from '@playwright/test'
import { ACCOUNT, expect } from './fixtures'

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

/** An Ask answer as the parity fixture stores it (SQLite booleans as 0 or 1). */
interface StoredTurn {
  question: string
  answerType: string
  answer: string
  model: string | null
  toolsCalled: string
  latencyMs: number
  fromCache: number
  checkStatus: string
  checkNotes: string | null
}

/**
 * Gives an account a conversation holding the answer the live model gave this question in an end-to-end run (the parity
 * suite's stored answers), written straight to the end-to-end database, so a test can open it without asking the model.
 * Returns the conversation's id, for /ask?c=<id>.
 */
export async function storeAnswer(key: keyof typeof ACCOUNT | string, question: string) {
  const turns = JSON.parse(readFileSync(new URL('../parity/fixtures/ask-conversations.json', import.meta.url), 'utf8')) as StoredTurn[]
  const turn = turns.find((t) => t.question === question && !t.fromCache)
  if (!turn) throw new Error(`No stored answer to "${question}" in tests/parity/fixtures/ask-conversations.json.`)
  // The database both end-to-end servers use (playwright.config.ts), reset by scripts/e2e-prep.ts.
  const { createDb } = await import('../../server/db')
  const db = createDb('file:./db/e2e.db')
  try {
    const user = await db.user.findUniqueOrThrow({ where: { email: ACCOUNT[key].email } })
    const conversationId = randomUUID()
    const { answerType, answer, model, toolsCalled, latencyMs, checkStatus, checkNotes } = turn
    // A cache key of its own, so no later question is ever answered from this copy (FR-19).
    await db.agentQuery.create({ data: { userId: user.id, conversationId, question, answerType, answer, model, toolsCalled, latencyMs, cacheKey: `e2e-stored-${conversationId}`, checkStatus, checkNotes } })
    return conversationId
  } finally {
    await db.$disconnect()
  }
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
