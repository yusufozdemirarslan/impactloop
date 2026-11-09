// Success-metric events (PRD Section 10, R-11): first-party, kept in the audit log with no names, ids or free text,
// only these names, enums, numbers, the role the event was sent in and a random per-visit key.
import type { Role, VerdictLabel } from './domain'

/** Event names, as written to the audit log's action column. */
export const METRIC_EVENTS = ['verdict_viewed', 'log_form_opened', 'log_saved', 'log_removed', 'checkin_recorded', 'checkin_undone', 'interventions_filtered', 'first_run_step'] as const
export type MetricEvent = (typeof METRIC_EVENTS)[number]

/** Where a measured change came from (F12): the form, the form after an AI fill, or a confirmed Loopy action. */
export const METRIC_SOURCES = ['form', 'ai-fill', 'loopy'] as const
export type MetricSource = (typeof METRIC_SOURCES)[number]

/** The roles that open verdicts and narrow the interventions list, whose use the success metrics show apart (UX-21). */
export const WORK_ROLES = ['hrbp', 'manager'] as const satisfies readonly Role[]
export type WorkRole = (typeof WORK_ROLES)[number]

/** A phone is a screen below the 640 px layout breakpoint; anything wider is a desktop. */
export const DEVICES = ['phone', 'desktop'] as const
export type Device = (typeof DEVICES)[number]

/** The Interventions list's views (src/pages/InterventionsPage.tsx). */
export const INTERVENTION_VIEWS = ['all', 'verdicts', 'waiting', 'attention', 'ended'] as const
export type InterventionView = (typeof INTERVENTION_VIEWS)[number]

/** Steps on Home's first-run Start here card (R-08): shown, each of its three links, and dismissed. */
export const FIRST_RUN_STEPS = ['shown', 'verdict', 'ask', 'log', 'dismissed'] as const
export type FirstRunStep = (typeof FIRST_RUN_STEPS)[number]

/** What a page reports (POST /api/events); the server records saves, check-ins and Ask views itself. */
export type ClientMetricEvent =
  | { event: 'verdict_viewed'; source: 'detail'; interventionId: string }
  | { event: 'log_form_opened'; device: Device }
  | { event: 'interventions_filtered'; view: InterventionView; result: VerdictLabel | 'all'; type: string; searched: boolean }
  | { event: 'first_run_step'; step: FirstRunStep }
