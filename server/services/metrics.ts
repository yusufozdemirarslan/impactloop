// Success-metric events (PRD Section 10, R-11): first-party rows in the audit log with no names, ids or free text.
// Recording never fails a request: a lost event is one fewer count, never an error for the user.
import { randomUUID } from 'node:crypto'
import type { Request } from 'express'
import { DEVICES, type Device, type MetricEvent } from '../../shared/metrics'
import type { Assessment } from '../../shared/types'
import { userOf, type Services } from '.'

export type MetricDetail = Record<string, string | number | boolean | null>

/** Starts a measured visit at sign-in (call inside req.login's callback, after the session is regenerated). */
export function startVisit(req: Request) {
  req.session.visit = randomUUID()
  req.session.signedInAt = Date.now()
  return req.session.visit
}

/**
 * Changes the session as the store holds it now, in place of the copy this request loaded. A request saves its session
 * as it ends, so a slow one (the AI fill waits on the model) would otherwise write that copy back, undoing a sign-out or
 * role switch made meanwhile. Once the session has ended, nothing changes.
 */
export function changeSession(req: Request, change: () => void) {
  return new Promise<void>((done) =>
    req.session.reload((e: unknown) => {
      if (!e) change()
      done()
    }),
  )
}

/** The device a page reported, or null for anything else (never an error). */
export const deviceOf = (v: unknown): Device | null => ((DEVICES as readonly unknown[]).includes(v) ? (v as Device) : null)

/** What a verdict view showed (from the rules), never which intervention or team. */
export function verdictView(req: Request, source: 'detail' | 'ask', a: Pick<Assessment, 'state' | 'label' | 'tier'>): MetricDetail {
  const at = req.session?.signedInAt
  return { source, state: a.state, label: a.label ?? null, tier: a.tier, secondsSinceSignIn: typeof at === 'number' ? Math.round((Date.now() - at) / 1000) : null }
}

/** Records an event with the role it was sent in (the active role, an enum: one account holds every role, D35) and the visit key. */
export async function recordMetric(s: Services, req: Request, event: MetricEvent, detail: MetricDetail) {
  try {
    await s.audit(userOf(req).id, event, undefined, { ...detail, role: userOf(req).role, visit: req.session?.visit ?? null })
  } catch (e) {
    console.error(`[${new Date().toISOString()}] metric ${event} not recorded: ${(e as Error).message}`)
  }
}
