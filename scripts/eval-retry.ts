// FR-25's retry policy (SM-L1), the one the full check gives live end-to-end tests: a question the AI service failed is
// asked once more; an answer, right or wrong, is final, as is any other refusal. The report says what each failure was.
import { AskError } from '../server/agent/agent'
import type { Db } from '../server/db'

export interface ServiceFailure {
  status: number
  code: string
  /** The 'ask failed' audit row's kind (down, timeout, auth...), or null where none says, as for the spending limit. */
  kind: string | null
}

/** An AI service failure: Ask paused for the service (AI_UNAVAILABLE) or a 5xx reply. Never a wrong answer or a 4xx. */
export const serviceFailure = (e: unknown): e is AskError => e instanceof AskError && (e.code === 'AI_UNAVAILABLE' || e.status >= 500)

/** The kind ask() audited for this account's latest failure since `since`. */
export const auditedKind = (db: Db, userId: number) => async (since: Date) => {
  // shortcut: the newest row for the account, so two of its questions failing at once can swap kinds; tag the row with a request id if that ever matters.
  const row = await db.auditLog.findFirst({ where: { userId, action: 'ask failed', createdAt: { gte: since } }, orderBy: { id: 'desc' } })
  return row?.detail ? ((JSON.parse(row.detail) as { kind?: string }).kind ?? null) : null
}

/** Asks once, and once more only after an AI service failure; every failure is returned with its kind. */
export async function askWithRetry<T>(attempt: () => Promise<T>, kindOf: (since: Date) => Promise<string | null>): Promise<{ result: T | { error: string }; failures: ServiceFailure[] }> {
  const failures: ServiceFailure[] = []
  for (;;) {
    const since = new Date()
    try {
      return { result: await attempt(), failures }
    } catch (e) {
      if (!serviceFailure(e)) return { result: { error: (e as Error).message }, failures }
      failures.push({ status: e.status, code: e.code, kind: await kindOf(since) })
      if (failures.length > 1) return { result: { error: e.message }, failures }
    }
  }
}
