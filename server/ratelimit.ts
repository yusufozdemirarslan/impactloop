// The AI request limits each signed-in session has (Ask, the Log form's AI fill, a summary's wording): AI_RATE_LIMIT_PER_MINUTE
// and AI_RATE_LIMIT_PER_DAY, 20 and 300 by default (server/env.ts). Per session, not per account (Q11b; D70, ENG-26 option
// B): every demo visitor shares one account (D35), so one visitor's questions never use up another's. They are counted in
// the database, not in memory, because the deployed app runs on as many server instances as its traffic needs and each
// one's memory would count only its own share. They run after the sign-in check, so a visitor who is not signed in never
// reaches them, and before any model call. A sign-in starts a new session and so new counts, so each account also has a
// day's ceiling of ACCOUNT_DAY_SESSIONS sessions' worth; no monthly spending limit backs them unless AI_MONTHLY_LIMIT_USD sets one (D195).
import { createHash } from 'node:crypto'
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import rateLimit, { type ClientRateLimitInfo, type Options, type Store } from 'express-rate-limit'
import type { Db } from './db'
import type { Config } from './env'

/** An express-rate-limit store on the RateLimit table: one atomic statement per counted request, shared by every instance. */
export class DbRateLimitStore implements Store {
  readonly localKeys = false
  private windowMs = 60_000
  private lastSweep = 0

  constructor(
    private db: Db,
    readonly prefix: string,
  ) {}

  init(options: Options) {
    this.windowMs = options.windowMs
  }

  /** The row's key: the limiter's prefix and a hash, so no account id, email or address is stored as such. */
  private rowKey(key: string) {
    return `${this.prefix}:${createHash('sha256').update(key).digest('hex').slice(0, 40)}`
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const row = await this.db.rateLimit.findUnique({ where: { key: this.rowKey(key) } })
    return row && row.resetAt > new Date() ? { totalHits: row.hits, resetTime: row.resetAt } : undefined
  }

  /** Counts one request: a new window starts when the last one has ended. */
  async increment(key: string): Promise<ClientRateLimitInfo> {
    const now = new Date()
    const reset = new Date(now.getTime() + this.windowMs)
    const rows = await this.db.$queryRaw<{ hits: number; resetAt: Date }[]>`
      INSERT INTO "RateLimit" ("key", "hits", "resetAt") VALUES (${this.rowKey(key)}, 1, ${reset})
      ON CONFLICT ("key") DO UPDATE SET
        "hits" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN 1 ELSE "RateLimit"."hits" + 1 END,
        "resetAt" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN ${reset} ELSE "RateLimit"."resetAt" END
      RETURNING "hits", "resetAt"`
    // Housekeeping: a failed sweep never fails the request it counted (audit 16).
    await this.sweep(now).catch(() => undefined)
    return { totalHits: Number(rows[0].hits), resetTime: new Date(rows[0].resetAt) }
  }

  async decrement(key: string) {
    await this.db.rateLimit.updateMany({ where: { key: this.rowKey(key), hits: { gt: 0 }, resetAt: { gt: new Date() } }, data: { hits: { decrement: 1 } } })
  }

  async resetKey(key: string) {
    await this.db.rateLimit.deleteMany({ where: { key: this.rowKey(key) } })
  }

  /** Ended windows are removed now and then (at most every 10 minutes per instance), as the session store sweeps. */
  private async sweep(now: Date) {
    if (now.getTime() - this.lastSweep < 10 * 60_000) return
    this.lastSweep = now.getTime()
    await this.db.rateLimit.deleteMany({ where: { resetAt: { lt: now } } })
  }
}

/** Ask and the Log form's AI fill keep the message they had over the minute's limit (FR-04). */
const MINUTE_MESSAGE = 'Too many questions in a minute. Wait a moment and ask again.'

const hoursLeft = (req: Request) => {
  const reset = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime
  return Math.max(1, Math.ceil(((reset?.getTime() ?? Date.now()) - Date.now()) / 3_600_000))
}

/** Whether an AI limit stopped this request's model call (the 'fallback' mode of aiRateLimits). */
export const aiLimited = (res: Response) => res.locals.aiLimited === true

/** The hash of the session id, which keys a session's counts and Loopy's cards (server/agent/pending.ts); never the id itself. */
export const sessionHashOf = (req: Request) => createHash('sha256').update(req.sessionID).digest('hex')
const sessionKey = (sessionHash: string) => `session-${sessionHash}`
const accountKey = (userId: number) => `user-${userId}`
const DAY_MS = 24 * 3_600_000
/** An account's day of AI requests is at most this many sessions' days, so signing in again and again cannot run past it. */
const ACCOUNT_DAY_SESSIONS = 3
const accountDayLimit = (cfg: Config) => cfg.aiRateLimitPerDay * ACCOUNT_DAY_SESSIONS
const hoursText = (hours: number) => (hours === 1 ? 'about an hour' : `about ${hours} hours`)

/**
 * A session's AI limits, a minute's and a day's. Every AI route shares the same two counts, so a session's Ask
 * questions, form fills and summary requests add up together.
 * - 'refuse' (Ask, the AI fill): a request over a limit gets 429 and a message on screen, before any model call.
 * - 'fallback' (a summary's wording, which has its rule-based template whenever the AI is not used): a request over a
 *   limit goes on without a model call (aiLimited), so the summary is still made, as when the AI is paused. `skip`
 *   leaves requests uncounted while no model could be called anyway (no AI configured), or that never call one (a
 *   logging request's date pick, B1).
 */
export function aiRateLimits(db: Db, cfg: Config, mode: 'refuse' | 'fallback' = 'refuse', skip?: (req: Request) => boolean): RequestHandler[] {
  const key = (req: Request) => sessionKey(sessionHashOf(req))
  const common = {
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: key,
    ...(skip ? { skip } : {}),
    ...(mode === 'fallback'
      ? {
          handler: (_req: Request, res: Response, next: NextFunction) => {
            res.locals.aiLimited = true
            next()
          },
        }
      : {}),
  } as const
  return [
    rateLimit({ ...common, windowMs: 60_000, limit: cfg.aiRateLimitPerMinute, store: new DbRateLimitStore(db, 'ai-minute'), message: { error: MINUTE_MESSAGE, code: 'RATE_LIMITED' } }),
    rateLimit({
      ...common,
      windowMs: DAY_MS,
      limit: cfg.aiRateLimitPerDay,
      store: new DbRateLimitStore(db, 'ai-day'),
      // A code of its own (N2), so Ask can pause until the day is over instead of asking for a moment's wait.
      message: (req: Request) => ({ error: `This session has reached its limit of ${cfg.aiRateLimitPerDay} AI requests a day. Try again in ${hoursText(hoursLeft(req))}.`, code: 'DAY_LIMIT' }),
    }),
    rateLimit({
      ...common,
      keyGenerator: (req: Request) => accountKey(req.user?.id ?? 0),
      windowMs: DAY_MS,
      limit: accountDayLimit(cfg),
      store: new DbRateLimitStore(db, 'ai-account-day'),
      message: (req: Request) => ({ error: `This account has reached its limit of ${accountDayLimit(cfg)} AI requests a day. Try again in ${hoursText(hoursLeft(req))}.`, code: 'DAY_LIMIT' }),
    }),
  ]
}

/**
 * Counts one AI request on the session's two shared counts outside a route's limiters, as a Loopy card's Confirm makes
 * one (contract section A: a summary request), with aiRateLimits' own rule: true when it passes either limit, so the
 * caller goes on without a model call, as the 'fallback' mode does.
 */
export async function aiLimitPassed(db: Db, cfg: Config, sessionHash: string, userId: number) {
  const counts = [
    ['ai-minute', 60_000, cfg.aiRateLimitPerMinute, sessionKey(sessionHash)],
    ['ai-day', DAY_MS, cfg.aiRateLimitPerDay, sessionKey(sessionHash)],
    ['ai-account-day', DAY_MS, accountDayLimit(cfg), accountKey(userId)],
  ] as const
  const over = await Promise.all(
    counts.map(async ([prefix, windowMs, limit, key]) => {
      const store = new DbRateLimitStore(db, prefix)
      store.init({ windowMs } as Options)
      return (await store.increment(key)).totalHits > limit
    }),
  )
  return over.some(Boolean)
}

/** Whether this session has used its AI requests for the day, read from the day's stored count without counting one (N2). */
export async function dayLimitReached(db: Db, cfg: Config, sessionHash: string) {
  return ((await new DbRateLimitStore(db, 'ai-day').get(sessionKey(sessionHash)))?.totalHits ?? 0) >= cfg.aiRateLimitPerDay
}
