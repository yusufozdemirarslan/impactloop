// Real AI spending also goes to one local ledger (reports/ai-spend.jsonl), because each database meters only its own calls
// and most test databases are thrown away. Only the real Azure client is logged: a scripted model's token counts are not
// spending. The evaluation's calls name its own database copy and the evaluation, and the run adds its spend and calls to
// the local database's month. The meter keeps no outage for a call whose failure its caller passes over (B17). No network
// (fetch is stubbed) and no repo files: the ledger is written to a temporary folder.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AzureLlm, LlmError, type LlmClient, type LlmErrorKind } from '../../server/agent/llm'
import { addRunSpend, evaluationMeter, ledgerDatabase, MeteredLlm, spendByMonth } from '../../server/agent/metered'
import type { Db } from '../../server/db'
import { config } from '../../server/env'

const cfg = {
  ...config(),
  appEnv: 'test' as const,
  databaseUrl: 'postgresql://postgres@127.0.0.1:54329/impactloop_unit_ledger',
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
      expect(line).toMatchObject({ model: 'primary-model', database: 'postgresql://127.0.0.1:54329/impactloop_unit_ledger', env: 'test' })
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
    // The local cluster's URL names its user, never a password; the ledger keeps the address and database alone.
    expect(ledgerDatabase('postgresql://postgres@127.0.0.1:54329/impactloop')).toBe('postgresql://127.0.0.1:54329/impactloop')
    // Ledger lines from before PostgreSQL name a SQLite file by its path.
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
    const line = (date: string, usd: number, env: string) => JSON.stringify({ date, usd, model: 'gpt-5.4', database: 'postgresql://127.0.0.1:54329/impactloop', env })
    const months = spendByMonth([line('2026-10-31T23:59:00.000Z', 0.5, 'test'), line('2026-11-01T08:00:00.000Z', 0.25, 'development'), line('2026-11-02T09:30:00.000Z', 0.125, 'test'), line('2026-11-03T10:00:00.000Z', 0.0625, 'evaluation'), '', '{not json'])
    expect(months).toEqual([
      { month: '2026-11', calls: 3, usd: 0.4375, byEnv: { development: 0.25, test: 0.125, evaluation: 0.0625 } },
      { month: '2026-10', calls: 1, usd: 0.5, byEnv: { test: 0.5 } },
    ])
  })

  it('names the evaluation’s calls by its own database copy and the evaluation, and other runs’ as before', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Hello.' } }], usage: { prompt_tokens: 10_000, completion_tokens: 1_000 } }), { status: 200 })))
    // The evaluation's meter, on the run's copy of the test database on the local cluster, while .env names the local database.
    const local = { ...cfg, appEnv: 'development' as const, databaseUrl: 'postgresql://postgres@127.0.0.1:54329/impactloop' }
    await evaluationMeter(local, db, 'postgresql://postgres@127.0.0.1:54329/impactloop_eval_1793692634049', ledger).chat(hello)
    await new MeteredLlm(new AzureLlm(local), db, local, ledger).chat(hello)
    const lines = readFileSync(ledger, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(lines.map((l) => [l.database, l.env])).toEqual([
      ['postgresql://127.0.0.1:54329/impactloop_eval_1793692634049', 'evaluation'],
      ['postgresql://127.0.0.1:54329/impactloop', 'development'],
    ])
    expect(Object.keys(lines[0])).toEqual(['date', 'usd', 'model', 'database', 'env'])
  })

  it('counts the calls that cost something, as the database meter does', async () => {
    let usage: { input: number; output: number } | undefined = { input: 20_000, output: 2_000 }
    const scripted: LlmClient = { primary: 'fake-model', fallback: 'fake-fallback', available: () => true, chat: async () => ({ model: 'fake-model', content: 'Hi.', toolCalls: [], latencyMs: 1, usage }) }
    const upserts: unknown[] = []
    const upsert = async (args: { create: { usd: number } }) => {
      upserts.push(args)
      return { usd: args.create.usd, alerted: 0 }
    }
    const counting = { aiSpend: { findUnique: async () => null, upsert } } as unknown as Db
    const meter = new MeteredLlm(scripted, counting, cfg, ledger)
    await meter.chat(hello)
    await meter.chat(hello)
    usage = undefined
    await meter.chat(hello)
    expect(meter.meteredCalls).toBe(2)
    expect(upserts).toHaveLength(2)
    expect(meter.spentUsd).toBeCloseTo(0.16, 10)
  })

  it('keeps no outage for a call whose failure its caller passes over, and leaves one it keeps as it was (B17)', async () => {
    let fail: LlmErrorKind | null = 'timeout'
    const scripted: LlmClient = {
      primary: 'fake-model',
      fallback: 'fake-fallback',
      available: () => true,
      chat: async () => {
        if (fail) throw new LlmError(fail, `Scripted ${fail} failure.`)
        return { model: 'fake-model', content: 'Hi.', toolCalls: [], latencyMs: 1 }
      },
    }
    const meter = new MeteredLlm(scripted, db, cfg, ledger)
    const passedOver = { ...hello, bestEffort: true }
    await expect(meter.chat(passedOver)).rejects.toThrow(LlmError)
    expect(await meter.pause()).toEqual({ paused: false, reason: null })
    await expect(meter.chat(hello)).rejects.toThrow(LlmError)
    expect(await meter.pause()).toEqual({ paused: true, reason: 'down' })
    // A refusal, which forgets an outage when the caller reports it, leaves it as it was here.
    fail = 'filtered'
    await expect(meter.chat(passedOver)).rejects.toThrow(LlmError)
    expect(await meter.pause()).toEqual({ paused: true, reason: 'down' })
    // An answer still says the service is back.
    fail = null
    await meter.chat(passedOver)
    expect(await meter.pause()).toEqual({ paused: false, reason: null })
  })
})

describe('a run metered on its own database copy (the evaluation)', () => {
  it('is the meter scripts/eval.ts runs on, and the run’s spending and calls are added to the month with addRunSpend', () => {
    const script = readFileSync('scripts/eval.ts', 'utf8')
    expect(script).toContain('const meter = evaluationMeter(cfg, db, url)')
    expect(script).toContain('await addRunSpend(main, meter)')
    expect(script).not.toMatch(/new MeteredLlm\(|aiSpend\.upsert/)
  })

  /** Just enough of a database to see what the run adds to this month's total. */
  const fake = () => {
    const calls: { where: { month: string }; update: Record<string, unknown>; create: Record<string, unknown> }[] = []
    return { calls, db: { aiSpend: { upsert: async (args: (typeof calls)[number]) => void calls.push(args) } } as unknown as Db }
  }

  it('adds its estimated cost and its number of calls to the month’s total', async () => {
    const { calls, db: main } = fake()
    await addRunSpend(main, { spentUsd: 3.88, meteredCalls: 406 }, '2026-11')
    expect(calls).toEqual([{ where: { month: '2026-11' }, update: { usd: { increment: 3.88 }, calls: { increment: 406 } }, create: { month: '2026-11', usd: 3.88, calls: 406 } }])
  })

  it('adds nothing for a run that spent nothing', async () => {
    const { calls, db: main } = fake()
    await addRunSpend(main, { spentUsd: 0, meteredCalls: 0 })
    expect(calls).toEqual([])
  })
})
