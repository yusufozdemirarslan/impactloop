// The AI request limits each account has (Ask, the Log form's AI fill, a summary's wording): AI_RATE_LIMIT_PER_MINUTE and
// AI_RATE_LIMIT_PER_DAY, 20 and 300 by default (server/env.ts). They are counted in the database, not in memory, because
// the deployed app runs on as many server instances as its traffic needs and each one's memory would count only its own
// share. They run after the sign-in check, so a visitor who is not signed in never reaches them, and before any model call.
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

/**
 * An account's AI limits, a minute's and a day's. Every AI route shares the same two counts, so an account's Ask
 * questions, form fills and summary requests add up together.
 * - 'refuse' (Ask, the AI fill): a request over a limit gets 429 and a message on screen, before any model call.
 * - 'fallback' (a summary's wording, which has its rule-based template whenever the AI is not used): a request over a
 *   limit goes on without a model call (aiLimited), so the summary is still made, as when the AI is paused. `skip`
 *   leaves requests uncounted while no model could be called anyway (no AI configured), or that never call one (a
 *   logging request's date pick, B1).
 */
export function aiRateLimits(db: Db, cfg: Config, mode: 'refuse' | 'fallback' = 'refuse', skip?: (req: Request) => boolean): RequestHandler[] {
  const key = (req: Request) => userKey(req.user?.id ?? 0)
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
      windowMs: 24 * 3_600_000,
      limit: cfg.aiRateLimitPerDay,
      store: new DbRateLimitStore(db, 'ai-day'),
      message: (req: Request) => {
        const hours = hoursLeft(req)
        // A code of its own (N2), so Ask can pause until the day is over instead of asking for a moment's wait.
        return { error: `This account has reached its limit of ${cfg.aiRateLimitPerDay} AI requests a day. Try again in ${hours === 1 ? 'about an hour' : `about ${hours} hours`}.`, code: 'DAY_LIMIT' }
      },
    }),
  ]
}

const userKey = (userId: number) => `user-${userId}`

/**
 * Counts one AI request on the account's two shared counts outside a route's limiters, as a Loopy card's Confirm makes
 * one (contract section A: a summary request), with aiRateLimits' own rule: true when it passes either limit, so the
 * caller goes on without a model call, as the 'fallback' mode does.
 */
export async function aiLimitPassed(db: Db, cfg: Config, userId: number) {
  const over = await Promise.all(
    ([['ai-minute', 60_000, cfg.aiRateLimitPerMinute], ['ai-day', 24 * 3_600_000, cfg.aiRateLimitPerDay]] as const).map(async ([prefix, windowMs, limit]) => {
      const store = new DbRateLimitStore(db, prefix)
      store.init({ windowMs } as Options)
      return (await store.increment(userKey(userId))).totalHits > limit
    }),
  )
  return over.some(Boolean)
}

/** Whether this account has used its AI requests for the day, read from the day's stored count without counting one (N2). */
export async function dayLimitReached(db: Db, cfg: Config, userId: number) {
  return ((await new DbRateLimitStore(db, 'ai-day').get(userKey(userId)))?.totalHits ?? 0) >= cfg.aiRateLimitPerDay
}
