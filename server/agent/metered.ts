// AI spending limit (PRD Section 11). Every call's estimated cost, from its token counts, is added to
// this calendar month's total. Administrators get an in-app alert at 50% and 80% of the limit; at the
// limit AI calls stop, so Ask pauses and every other screen shows rule-based results only.
import type { Db } from '../db'
import type { Config } from '../env'
import { LlmError, type LlmClient, type LlmRequest, type LlmResponse } from './llm'

/** Spending is real money, so it follows the real calendar month, not the synthetic organization's date. */
export const spendMonth = (d = new Date()) => d.toISOString().slice(0, 7)

const ALERTS = [50, 80, 100] as const

export class MeteredLlm implements LlmClient {
  /** Estimated cost of the calls made through this client, for capped test runs. */
  spentUsd = 0

  constructor(
    private readonly inner: LlmClient,
    private readonly db: Db,
    private readonly cfg: Config,
  ) {}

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
    return { month, spentUsd, calls: row?.calls ?? 0, limitUsd: this.cfg.aiMonthlyLimitUsd, paused: spentUsd >= this.cfg.aiMonthlyLimitUsd }
  }

  async chat(req: LlmRequest): Promise<LlmResponse> {
    if ((await this.status()).paused) throw new LlmError('limit', 'This month’s AI spending limit is reached.')
    const res = await this.inner.chat(req)
    const cost = this.costOf(res.usage)
    this.spentUsd += cost
    if (cost > 0) await this.record(cost)
    return res
  }

  private async record(cost: number) {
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
    // Every account holding the administrator role, the all-roles demo account too (D35).
    const admins = await this.db.user.findMany({ where: { active: true, OR: [{ role: 'admin' }, { allRoles: true }] }, select: { id: true } })
    if (admins.length) await this.db.notification.createMany({ data: admins.map((a) => ({ userId: a.id, kind: 'ai-spend', text, link: '/admin' })) })
    await this.db.auditLog.create({ data: { userId: null, action: 'ai spending alert', target: month, detail: JSON.stringify({ level, usd: Math.round(row.usd * 100) / 100 }) } })
  }
}
