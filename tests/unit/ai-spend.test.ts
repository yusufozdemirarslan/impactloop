// Real AI spending also goes to one local ledger (reports/ai-spend.jsonl), because each database meters only its own calls
// and most test databases are thrown away. Only the real Azure client is logged: a scripted model's token counts are not
// spending. No network (fetch is stubbed) and no repo files: the ledger is written to a temporary folder.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AzureLlm, type LlmClient } from '../../server/agent/llm'
import { ledgerDatabase, MeteredLlm, spendByMonth } from '../../server/agent/metered'
import type { Db } from '../../server/db'
import { config } from '../../server/env'

const cfg = {
  ...config(),
  appEnv: 'test' as const,
  databaseUrl: 'file:./db/unit-ledger.db',
  azureEndpoint: 'https://ai.example.invalid',
  azureKey: 'test-key-not-real',
  model: 'primary-model',
  fallbackModel: 'fallback-model',
  aiMonthlyLimitUsd: 100,
  aiPriceInputPerMTok: 2.5,
  aiPriceOutputPerMTok: 15,
}
/** Just enough of a database for the meter: this month starts at zero and stays far below the first alert. */
const db = { aiSpend: { findUnique: async () => null, upsert: async ({ create }: { create: { usd: number } }) => ({ usd: create.usd, alerted: 0 }) } } as unknown as Db
const hello = { messages: [{ role: 'user' as const, content: 'Hi' }] }

let dir: string
let ledger: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'impactloop-ledger-'))
  ledger = join(dir, 'reports', 'ai-spend.jsonl')
})
afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

describe('AI spending ledger', () => {
  it('logs each call of the real Azure client: date, estimated cost, model, database and environment', async () => {
    // 10,000 input and 1,000 output tokens: US$0.04 at the default prices.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Hello.' } }], usage: { prompt_tokens: 10_000, completion_tokens: 1_000 } }), { status: 200 })))
    const meter = new MeteredLlm(new AzureLlm(cfg), db, cfg, ledger)
    await meter.chat(hello)
    await meter.chat(hello)
    const lines = readFileSync(ledger, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      expect(line).toMatchObject({ model: 'primary-model', database: './db/unit-ledger.db', env: 'test' })
      expect(line.usd).toBeCloseTo(0.04, 10)
      expect(new Date(line.date).toISOString()).toBe(line.date)
    }
    expect(meter.spentUsd).toBeCloseTo(0.08, 10)
  })

  it('names a server database by its address alone, never with the password or options in its URL (CLAUDE.md rule 1)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Hello.' } }], usage: { prompt_tokens: 10_000, completion_tokens: 1_000 } }), { status: 200 })))
    const server = { ...cfg, databaseUrl: 'postgresql://impactloop:not-a-real-password@db.example.invalid:5432/impactloop?sslmode=require' }
    await new MeteredLlm(new AzureLlm(server), db, server, ledger).chat(hello)
    const text = readFileSync(ledger, 'utf8')
    expect(JSON.parse(text).database).toBe('postgresql://db.example.invalid:5432/impactloop')
    expect(text).not.toMatch(/not-a-real-password|sslmode/)
    // SQL Server's semicolon form is not a URL the parser reads, so nothing of it is kept.
    expect(ledgerDatabase('sqlserver://localhost:1433;database=impactloop;user=sa;password=not-a-real-password')).toBe('unknown')
    expect(ledgerDatabase('file:./db/impactloop.db')).toBe('./db/impactloop.db')
  })

  it('logs nothing for a scripted model, whatever token counts it reports', async () => {
    const scripted: LlmClient = { primary: 'fake-model', fallback: 'fake-fallback', available: () => true, chat: async () => ({ model: 'fake-model', content: 'Hi.', toolCalls: [], latencyMs: 1, usage: { input: 20_000, output: 2_000 } }) }
    const meter = new MeteredLlm(scripted, db, cfg, ledger)
    await meter.chat(hello)
    // The database meter still counts it (the spending-limit tests rely on that); the ledger of real spending does not.
    expect(meter.spentUsd).toBeCloseTo(0.08, 10)
    expect(existsSync(ledger)).toBe(false)
  })

  it('totals the ledger by month, newest first, with each environment’s share', () => {
    const line = (date: string, usd: number, env: string) => JSON.stringify({ date, usd, model: 'gpt-5.4', database: './db/impactloop.db', env })
    const months = spendByMonth([line('2026-10-31T23:59:00.000Z', 0.5, 'test'), line('2026-11-01T08:00:00.000Z', 0.25, 'development'), line('2026-11-02T09:30:00.000Z', 0.125, 'test'), '', '{not json'])
    expect(months).toEqual([
      { month: '2026-11', calls: 2, usd: 0.375, byEnv: { development: 0.25, test: 0.125 } },
      { month: '2026-10', calls: 1, usd: 0.5, byEnv: { test: 0.5 } },
    ])
  })
})
