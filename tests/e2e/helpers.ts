// Page helpers shared by the end-to-end specs.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Locator, Page, Response } from '@playwright/test'
import type { SummariesDto, SummaryDto } from '../../shared/api'
import { E2E_DATABASE_URL } from '../../scripts/test-databases'
import { ACCOUNT, expect } from './fixtures'

/**
 * Keeps the reply to the next POST /api/ask, called before the question goes, and returns how to read its last line: a
 * real answer streams and ends with its done or error line; a routed answer, or a refusal, is one JSON body. Read in the
 * page, since Chromium cannot give Playwright the body of a fetch that is read as a stream.
 */
export async function keepAskReply(page: Page) {
  await page.evaluate(() => {
    const real = window.fetch
    ;(window as unknown as { askReply: Promise<string> }).askReply = new Promise((resolve) => {
      window.fetch = async (input, init) => {
        const res = await real(input, init)
        if (input !== '/api/ask') return res
        window.fetch = real
        resolve(res.clone().text())
        return res
      }
    })
  })
  return async (): Promise<Record<string, any>> => JSON.parse((await page.evaluate(() => (window as unknown as { askReply: Promise<string> }).askReply)).trim().split('\n').at(-1)!)
}

/**
 * Asks a question in the Ask widget (D165), opening it from its launcher when it is closed, and returns the newest answer
 * and the server's JSON. The widget asks in whichever view it is in: compact, expanded or full screen.
 */
export async function askQuestion(page: Page, question: string): Promise<{ answer: Locator; json: Record<string, any>; response: Response }> {
  const widget = page.getByRole('dialog', { name: 'Loopy', exact: true })
  if (!(await widget.isVisible())) await page.getByRole('button', { name: /^Open Loopy/ }).click()
  await widget.getByLabel('Your question').fill(question)
  const answered = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ask' && r.request().method() === 'POST', { timeout: 150_000 })
  const lastLine = await keepAskReply(page)
  await widget.getByRole('button', { name: 'Ask', exact: true }).click()
  const response = await answered
  const last = await lastLine()
  const json = last.type === 'done' ? last.answer : last
  // The conversation reads in chat order (oldest first, question box at the bottom), so the newest answer is last.
  const answer = widget.getByRole('region', { name: 'Conversation', exact: true }).locator('article').last()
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
  const db = createDb(E2E_DATABASE_URL)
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

/**
 * A draft leadership summary of the demo account's units for the latest loaded quarter, as GET /api/summaries lists one.
 * The end-to-end database seeds no summary (APP_ENV=test), so this builds one with the server's own rules, reading that
 * database only, for a test to serve.
 */
export async function draftSummary(): Promise<SummaryDto> {
  const { createDb } = await import('../../server/db')
  const { DataService } = await import('../../server/services/data')
  const { summaryFacts } = await import('../../server/analysis/reports')
  const db = createDb(E2E_DATABASE_URL)
  try {
    const demo = await db.user.findUniqueOrThrow({ where: { email: ACCOUNT.jordan.email }, include: { units: true } })
    const st = await db.appState.findUniqueOrThrow({ where: { id: 1 } })
    const types = (await db.menuOption.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { type: true } })).map((m) => m.type)
    const facts = summaryFacts(await new DataService(db).engine(), new Set(demo.units.map((u) => u.unitId)), st.loadedThrough, types)
    const at = `${st.currentDate}T12:00:00.000Z`
    const wording = {
      intro: `This summary covers interventions started by the end of ${facts.quarterLabel}.`,
      results: 'The table below gives the verdicts for each intervention type.',
      caveats: 'These results describe what coincided with each intervention.',
      closing: 'Teams and managers decide what to do next.',
    }
    return { id: 9001, quarterId: st.loadedThrough, quarterLabel: facts.quarterLabel, units: facts.units, status: 'Draft', facts, wording, approvedAt: null, approvedBy: null, createdAt: at, updatedAt: at }
  } finally {
    await db.$disconnect()
  }
}

/**
 * The approved leadership summary a fresh local install shows leaders (seedExampleSummary, server/services/seed.ts): the
 * demo account's units for the latest loaded quarter, figures from the rules over the committed data files, the
 * rule-based wording, approved by the demo account on the synthetic current date. Built from the data files rather than
 * the end-to-end database, so what other tests record there never changes it.
 */
export async function exampleSummary(): Promise<SummaryDto> {
  const { Engine } = await import('../../server/analysis/engine')
  const { summaryFacts } = await import('../../server/analysis/reports')
  const { rawFromCsv } = await import('../../server/data/load')
  const { BASE_QUARTERS, CURRENT_DATE } = await import('../../server/data/generator')
  const { templateWording } = await import('../../server/routes/summaries')
  const quarterId = BASE_QUARTERS[BASE_QUARTERS.length - 1]
  const facts = summaryFacts(new Engine(rawFromCsv()), new Set(ACCOUNT.jordan.unitIds), quarterId)
  const at = `${CURRENT_DATE}T12:00:00.000Z`
  return { id: 9002, quarterId, quarterLabel: facts.quarterLabel, units: facts.units, status: 'Approved', facts, wording: templateWording(facts), approvedAt: at, approvedBy: ACCOUNT.jordan.name, createdAt: at, updatedAt: at }
}

/**
 * Serves a draft leadership summary on the summary screen and answers a new summary's request and an approval itself, so
 * a test can open every panel and confirm them: nothing reaches the database or the model.
 */
export async function serveDraftSummary(page: Page) {
  const draft = await draftSummary()
  let requested: SummaryDto | null = null
  await page.route('**/api/summaries', async (route) => {
    if (route.request().method() === 'POST') {
      requested = { ...draft, id: draft.id + 1 }
      return route.fulfill({ status: 201, json: requested })
    }
    const response = await route.fetch()
    const data = (await response.json()) as SummariesDto
    await route.fulfill({ response, json: { ...data, summaries: [...(requested ? [requested] : []), draft] } })
  })
  await page.route('**/api/summaries/*/approve', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[3])
    const summary = requested?.id === id ? requested : draft
    return route.fulfill({ json: { ...summary, status: 'Approved', approvedAt: new Date().toISOString(), approvedBy: ACCOUNT.jordan.name } })
  })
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
