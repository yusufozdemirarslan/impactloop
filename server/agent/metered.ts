// AI spending limit (PRD Section 11). Every call's estimated cost, from its token counts, is added to
// this calendar month's total. Administrators get an in-app alert at 50% and 80% of the limit; at the
// limit AI calls stop, so Ask pauses and every other screen shows rule-based results only. The meter
// also keeps the last call's outage for a while, so Ask and the Log form can say the AI is paused as
// they open (B17).
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AiStatusDto } from '../../shared/api'
import type { Db } from '../db'
import type { Config } from '../env'
import type { NoticeKind } from '../services'
import { appNow } from '../services/clock'
import { AzureLlm, LlmError, type LlmClient, type LlmErrorKind, type LlmRequest, type LlmResponse } from './llm'

/** Spending is real money, so it follows the real calendar month, not the synthetic organization's date. */
export const spendMonth = (d = new Date()) => d.toISOString().slice(0, 7)

const ALERTS = [50, 80, 100] as const

/**
 * How long the last call's outage keeps Ask and the Log form saying the AI is paused as they open (B17): long enough to
 * tell whoever opens them next, short enough that a service back by then is not called down for long. A call that gets
 * an answer forgets it at once.
 */
export const FAILURE_MEMORY_MS = 2 * 60_000

/**
 * The failures Ask and the AI fill call an outage, by what they say of the service: it rejected our credentials, or it
 * was unavailable, after the client's retries and fallback model. A request its safety filter refuses is no outage (D85),
 * and no key or this month's limit is known without a call.
 */
const OUTAGE: Partial<Record<LlmErrorKind, 'auth' | 'down'>> = { auth: 'auth', rate: 'down', timeout: 'down', server: 'down', network: 'down', bad_request: 'down', empty: 'down' }

/**
 * Each database meters only its own calls, and most test databases are thrown away, so real calls are also logged to one
 * local ledger (gitignored), whichever database metered them: npm run ai:spend totals it by month.
 */
export const SPEND_LEDGER = 'reports/ai-spend.jsonl'

/** One real call in the ledger: estimated cost, model and the database and environment that metered it. */
export interface SpendEntry {
  /** When the call finished, on the real clock. */
  date: string
  usd: number
  model: string
  database: string
  /** End-to-end and live tests run as 'test' and use the real model too; the FR-25 evaluation's calls are its own. */
  env: Config['appEnv'] | 'evaluation'
}

/**
 * The database a ledger entry names: a SQLite file's path, or a database server's address and database name alone, since
 * a server's URL can carry its password and options (CLAUDE.md rule 1). A URL the parser cannot read is 'unknown', and so
 * is one whose path still holds an "@" (a password with an unencoded "/" splits it, so the path could hold the password).
 */
export function ledgerDatabase(url: string) {
  if (url.startsWith('file:')) return url.slice('file:'.length)
  try {
    const u = new URL(url)
    if (decodeURIComponent(u.pathname).includes('@')) return 'unknown'
    return `${u.protocol}//${u.host}${u.pathname}`
  } catch {
    return 'unknown'
  }
}

/**
 * Adds one call to the ledger. A failed write never fails the call: the database meter still enforces the limit. On
 * Vercel the files are read-only, so the line goes to the function's log instead; the month's total stays in the
 * deployed database's AiSpend table, which Administration shows (DEPLOYMENT.md).
 */
export function appendSpend(entry: SpendEntry, file = SPEND_LEDGER) {
  if (process.env.VERCEL) return void console.log(`[ai-spend] ${JSON.stringify(entry)}`)
  try {
    mkdirSync(dirname(file), { recursive: true })
    appendFileSync(file, `${JSON.stringify(entry)}\n`)
  } catch {
    // A locked or read-only folder: the ledger misses this call, and the database meter keeps it.
  }
}

export interface MonthSpend {
  month: string
  calls: number
  usd: number
  /** Spending by environment (development, test, production). */
  byEnv: Record<string, number>
}

/** Ledger lines totaled by calendar month, newest first. Blank or unreadable lines are skipped. */
export function spendByMonth(lines: string[]): MonthSpend[] {
  const months = new Map<string, MonthSpend>()
  for (const line of lines) {
    let e: Partial<SpendEntry>
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof e?.date !== 'string' || typeof e.usd !== 'number') continue
    const month = e.date.slice(0, 7)
    const m = months.get(month) ?? { month, calls: 0, usd: 0, byEnv: {} }
    m.calls += 1
    m.usd += e.usd
    m.byEnv[e.env ?? 'unknown'] = (m.byEnv[e.env ?? 'unknown'] ?? 0) + e.usd
    months.set(month, m)
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month))
}

/**
 * The meter the FR-25 evaluation runs on (scripts/eval.ts): the Azure client metered on the run's own copy of the test
 * database, whose URL is `url`, so its ledger lines name that copy and the evaluation, not the database and environment
 * .env names (D135). addRunSpend then adds the run to the local database's month.
 */
export function evaluationMeter(cfg: Config, db: Db, url: string, ledger = SPEND_LEDGER) {
  return new MeteredLlm(new AzureLlm(cfg), db, cfg, ledger, { database: ledgerDatabase(url), env: 'evaluation' })
}

/**
 * Adds a run that metered its own copy of a database, as the evaluation does, to this month's total in another: its
 * estimated cost and its calls, as the meter counts them. A run that spent nothing adds nothing.
 */
export async function addRunSpend(db: Db, run: { spentUsd: number; meteredCalls: number }, month = spendMonth()) {
  if (run.spentUsd <= 0) return
  await db.aiSpend.upsert({ where: { month }, update: { usd: { increment: run.spentUsd }, calls: { increment: run.meteredCalls } }, create: { month, usd: run.spentUsd, calls: run.meteredCalls } })
}

export class MeteredLlm implements LlmClient {
  /** Estimated cost of the calls made through this client, for capped test runs. */
  spentUsd = 0
  /** How many of those calls cost something: the calls the database meter counts. */
  meteredCalls = 0
  /** Where real calls are also logged: only the real Azure client spends money, so a scripted model is never logged. */
  private readonly ledger: string | null
  /**
   * The last call's outage and when that call failed, on the real clock; a call that gets an answer, or fails another way,
   * clears it, and one whose failure its caller passes over (bestEffort) fails without touching it.
   */
  private failure: { reason: 'auth' | 'down'; at: number } | null = null

  constructor(
    private readonly inner: LlmClient,
    private readonly db: Db,
    private readonly cfg: Config,
    ledger = SPEND_LEDGER,
    /** What the ledger names as the calls' database and environment: the configured ones, unless a run says otherwise. */
    private readonly source: Pick<SpendEntry, 'database' | 'env'> = { database: ledgerDatabase(cfg.databaseUrl), env: cfg.appEnv },
  ) {
    this.ledger = inner instanceof AzureLlm ? ledger : null
  }

  get primary() {
    return this.inner.primary
  }

  get fallback() {
    return this.inner.fallback
  }

  available() {
    return this.inner.available()
  }

  costOf(usage: LlmResponse['usage']) {
    return usage ? (usage.input * this.cfg.aiPriceInputPerMTok + usage.output * this.cfg.aiPriceOutputPerMTok) / 1_000_000 : 0
  }

  async status() {
    const month = spendMonth()
    const row = await this.db.aiSpend.findUnique({ where: { month } })
    const spentUsd = row?.usd ?? 0
    return { month, spentUsd, calls: row?.calls ?? 0, limitUsd: Number.isFinite(this.cfg.aiMonthlyLimitUsd) ? this.cfg.aiMonthlyLimitUsd : null, paused: spentUsd >= this.cfg.aiMonthlyLimitUsd }
  }

  /** This month's limit reached; with no limit set (D195's default) there is no row to read before each call. */
  async limitReached() {
    return Number.isFinite(this.cfg.aiMonthlyLimitUsd) && (await this.status()).paused
  }

  /**
   * Whether AI calls are paused, and why, as far as the meter knows without calling the model (B17), in the order Ask
   * meets them: this month's spending limit, no key or endpoint, or the last call's outage within FAILURE_MEMORY_MS.
   * Nothing else: no spending figure and no message.
   */
  async pause(): Promise<AiStatusDto> {
    const outage = this.failure && Date.now() - this.failure.at < FAILURE_MEMORY_MS ? this.failure.reason : null
    const reason = (await this.limitReached()) ? 'limit' : !this.available() ? 'config' : outage
    return { paused: reason !== null, reason }
  }

  async chat(req: LlmRequest): Promise<LlmResponse> {
    if (await this.limitReached()) throw new LlmError('limit', 'This month’s AI spending limit is reached.')
    // The last call's outcome stands for the service's state: an outage is kept for a while, and any other end forgets it.
    // A call whose failure its caller passes over (bestEffort) leaves it as it was when it fails.
    const res = await this.inner.chat(req).catch((e: unknown) => {
      const reason = e instanceof LlmError ? OUTAGE[e.kind] : undefined
      if (!req.bestEffort) this.failure = reason ? { reason, at: Date.now() } : null
      throw e
    })
    this.failure = null
    const cost = this.costOf(res.usage)
    this.spentUsd += cost
    if (cost > 0) {
      this.meteredCalls += 1
      await this.record(cost, res.model)
    }
    return res
  }

  private async record(cost: number, model: string) {
    if (this.ledger) appendSpend({ date: new Date().toISOString(), usd: cost, model, ...this.source }, this.ledger)
    const month = spendMonth()
    const row = await this.db.aiSpend.upsert({ where: { month }, update: { usd: { increment: cost }, calls: { increment: 1 } }, create: { month, usd: cost, calls: 1 } })
    const share = (row.usd / this.cfg.aiMonthlyLimitUsd) * 100
    const level = ALERTS.filter((a) => share >= a).pop()
    if (!level || level <= row.alerted) return
    // Claim the level first, so each alert goes out once even when calls finish together.
    const claimed = await this.db.aiSpend.updateMany({ where: { month, alerted: { lt: level } }, data: { alerted: level } })
    if (!claimed.count) return
    const limit = `US$${this.cfg.aiMonthlyLimitUsd}`
    const text =
      level === 100
        ? `AI spending reached this month's ${limit} limit. Ask is paused until next month; every other screen still shows rule-based results.`
        : `AI spending reached ${level}% of this month's ${limit} limit.`
    // Every account holding the administrator role, the all-roles demo account too (D35). The month is the real one, but
    // the notice is dated on the app's clock, like every notice in the bell (UX-04).
    const admins = await this.db.user.findMany({ where: { active: true, OR: [{ role: 'admin' }, { allRoles: true }] }, select: { id: true } })
    if (admins.length) {
      const createdAt = await appNow(this.db)
      await this.db.notification.createMany({ data: admins.map((a) => ({ userId: a.id, kind: 'ai-spend' satisfies NoticeKind, text, link: '/admin', createdAt })) })
    }
    await this.db.auditLog.create({ data: { userId: null, action: 'ai spending alert', target: month, detail: JSON.stringify({ level, usd: Math.round(row.usd * 100) / 100 }) } })
  }
}
