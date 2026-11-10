// Success metrics (PRD Section 10, R-11): pages report a few events with no names, ids or free text, and reviewers
// read the counts in the data guide. Roles and scope are checked here, on the server.
import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { z } from 'zod'
import { ACTION_KINDS, CANCEL_REASONS } from '../../shared/actions'
import { VERDICT_LABELS } from '../../shared/domain'
import { DEVICES, FIRST_RUN_STEPS, INTERVENTION_VIEWS, METRIC_EVENTS } from '../../shared/metrics'
import { successMetrics } from '../analysis/successMetrics'
import { requireRole } from '../auth'
import type { Services } from '../services'
import { userOf } from '../services'
import { changeSession, recordMetric, verdictView } from '../services/metrics'
import { applyModes, modesOf, scopedIntervention } from './read'

const UNKNOWN = 'Send one known event with its listed fields.'

/** What a page may report: enums, booleans and an intervention id the server looks up and never stores. */
const eventSchema = z.discriminatedUnion('event', [
  z.strictObject({ event: z.literal('verdict_viewed'), source: z.literal('detail'), interventionId: z.string().regex(/^IL-\d{4,6}$/) }),
  z.strictObject({ event: z.literal('log_form_opened'), device: z.enum(DEVICES) }),
  z.strictObject({ event: z.literal('interventions_filtered'), view: z.enum(INTERVENTION_VIEWS), result: z.enum(['all', ...VERDICT_LABELS]), type: z.string().min(1).max(60), searched: z.boolean() }),
  z.strictObject({ event: z.literal('first_run_step'), step: z.enum(FIRST_RUN_STEPS) }),
  // I6: a Loopy card opened in its form instead, and why one was cancelled: fixed lists only, never the card or its words.
  z.strictObject({ event: z.literal('action_edited'), kind: z.enum(ACTION_KINDS) }),
  z.strictObject({ event: z.literal('action_cancel_reason'), kind: z.enum(ACTION_KINDS), reason: z.enum(CANCEL_REASONS) }),
])

export function metricRoutes(s: Services) {
  const r = Router()
  // A page stuck in a loop can add at most 120 events a minute per session; demo users share one account (D35), so the key is the session.
  const perSession = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: (req) => `events-${req.sessionID}`, message: { error: 'Too many events in a minute.' } })

  r.post('/events', requireRole('hrbp', 'manager'), perSession, async (req, res) => {
    const parsed = eventSchema.safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: UNKNOWN })
    const e = parsed.data
    if (e.event === 'verdict_viewed') {
      // The rules say what the page showed (reviewer modes applied, as on the page); only that is kept.
      const iv = await scopedIntervention(s, userOf(req), e.interventionId, res)
      if (!iv) return
      await recordMetric(s, req, 'verdict_viewed', verdictView(req, 'detail', applyModes((await s.data.engine()).assess(iv.id), await modesOf(s))))
    } else if (e.event === 'log_form_opened') {
      await recordMetric(s, req, 'log_form_opened', { device: e.device, source: 'form' })
      await changeSession(req, () => {
        req.session.logForm = { openedAt: Date.now(), device: e.device, aiFill: false }
      })
    } else if (e.event === 'interventions_filtered') {
      // A type is a menu option (retired ones included) or Other, never typed text.
      if (e.type !== 'all' && e.type !== 'Other' && !(await s.menuTypes()).includes(e.type)) return void res.status(400).json({ error: UNKNOWN })
      await recordMetric(s, req, 'interventions_filtered', { view: e.view, result: e.result, type: e.type, searched: e.searched })
    } else if (e.event === 'first_run_step') await recordMetric(s, req, 'first_run_step', { step: e.step })
    else if (e.event === 'action_edited') await recordMetric(s, req, 'action_edited', { kind: e.kind })
    else await recordMetric(s, req, 'action_cancel_reason', { kind: e.kind, reason: e.reason })
    res.status(204).end()
  })

  r.get('/success-metrics', requireRole('reviewer'), async (_req, res) => {
    const rows = await s.db.auditLog.findMany({ where: { action: { in: ['sign-in', ...METRIC_EVENTS] } }, orderBy: { id: 'asc' }, select: { action: true, detail: true } })
    res.json(successMetrics(rows))
  })

  return r
}
