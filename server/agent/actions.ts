// The changes Loopy can offer (F4, contract section A), keyed by kind. An entry only calls services: every check and
// write stays in the service the page's own route uses. How a card is stored and confirmed is in pending.ts.
import { z } from 'zod'
import { CHECK_IN_RESPONSES, type Role } from '../../shared/domain'
import type { ActionPreview } from '../../shared/api'
import type { AuthUser } from '../auth'
import type { Services } from '../services'
import type { MetricDetail } from '../services/metrics'
import type { MetricEvent } from '../../shared/metrics'
import type { Planned, Refused } from '../routes/read'
import { recordCheckIn, undoCheckIn } from '../routes/write'

type Committed = (undo: unknown) => Promise<void>
type Done = { ok: true; status: number; body: { message?: string } & Record<string, unknown>; undo?: unknown }
/** What a service returns. */
export type ServiceResult = Refused | Planned | Done
type Metric = [MetricEvent, MetricDetail]

export interface ActionKind {
  roles: readonly Role[]
  /** F4's tier: 'confirm' is shown on a card and runs only on Confirm. */
  tier: 'confirm'
  /** F4: what each reviewer mode does to this kind. */
  whenModes: 'unchanged'
  /** May be created by a rules-built tap (POST /api/ask/actions); never from model text. */
  fromTap: boolean
  input: z.ZodType
  /** The service in dryRun: every check it makes, and the plan, with no write. `payload` passed `input` at creation. */
  validate(s: Services, user: AuthUser, payload: any): Promise<Refused | Planned>
  preview(plan: Planned, payload: any): ActionPreview
  /** `epoch` goes to the service, whose write then lands only under the epoch the card was claimed in. */
  execute(s: Services, user: AuthUser, payload: any, opts: { from: ActionPreview['rows']; committed: Committed; epoch: number }): Promise<ServiceResult>
  undo?(s: Services, user: AuthUser, action: { payload: any; undo: any }, opts: { committed: Committed; epoch: number }): Promise<ServiceResult>
  /** Where a refusal sends the person next (F19). */
  nextStep: string
  /** R-11 events, always with source 'loopy'. */
  metricDone?(payload: any, body: Record<string, unknown>): Metric
  metricUndone?(payload: any): Metric
}

export const ACTIONS = new Map<string, ActionKind>([
  [
    'check-in.record',
    {
      roles: ['hrbp', 'manager'],
      tier: 'confirm',
      whenModes: 'unchanged',
      fromTap: true,
      input: z.object({ checkInId: z.number().int(), response: z.enum(CHECK_IN_RESPONSES) }).strict(),
      validate: (s, user, p) => recordCheckIn(s, user, p.checkInId, { response: p.response }, { dryRun: true }) as Promise<Refused | Planned>,
      // A check-in this far is open, so the screen shows it as not recorded (a date ahead of the app's clock reads as open).
      preview: (plan, p) => ({ title: plan.about!.title, question: 'Record this check-in?', form: plan.about!.form ?? null, rows: [{ label: 'Answer', before: 'Not recorded', after: p.response }], notes: plan.about!.notes ?? [] }),
      execute: (s, user, p, { committed, epoch }) => recordCheckIn(s, user, p.checkInId, { response: p.response }, { committed, epoch }),
      undo: (s, user, a, { committed, epoch }) => undoCheckIn(s, user, a.undo.id, { from: { response: a.payload.response, recordedById: a.undo.recordedById }, committed, epoch }),
      nextStep: 'Open the check-in to see it as it is now.',
      metricDone: (p, body) => ['checkin_recorded', { response: p.response, late: body.late as boolean, device: null, source: 'loopy' }],
      metricUndone: (p) => ['checkin_undone', { response: p.response, device: null, source: 'loopy' }],
    },
  ],
])
