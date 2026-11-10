// Pending actions (contract section A): a change Loopy offers is stored here and only a Confirm click runs it, once, as
// its owner (same user and session), through the same service the page uses. Every step is written to the audit log.
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Request } from 'express'
import type { PendingAction, Prisma } from '../../generated/prisma/client'
import type { ActionPreview, ActionStatus, PendingActionDto } from '../../shared/api'
import type { AuthUser } from '../auth'
import type { Services } from '../services'
import { userOf } from '../services'
import { EpochMoved } from '../services/data'
import { recordMetric, type MetricDetail } from '../services/metrics'
import type { MetricEvent } from '../../shared/metrics'
import type { Refused } from '../routes/read'
import { ACTIONS, type ServiceResult } from './actions'
import { modedPreview, type Modes } from './history'

const OPEN_MS = 5 * 60_000
const STUCK_MS = 2 * 60_000
const MAX_OPEN = 10

export const ACTION_TEXT = {
  notFound: 'No pending action with that id.',
  unknownKind: 'That is not a change Loopy can offer.',
  badInput: 'Send a known change with its listed fields.',
  noChange: 'Nothing to change: the record already holds these values.',
  cap: 'Too many open cards. Confirm or cancel one first.',
  roleCreate: 'This role cannot make that change.',
  role: 'This card was made in another role. Switch back to act on it.',
  running: 'This change is already being saved.',
  decided: 'This card was already decided.',
  expired: 'This card expired. Ask again to get a new one.',
  changed: 'This record changed after the card was made. Check the new values and ask again.',
  failed: 'That could not be saved, and nothing changed. Try again.',
  unknown: 'May have saved. Open the record to check.',
  followUp: 'Saved. A later step did not finish; the change stands.',
  notLatest: 'Only the last confirmed change to this record can be undone.',
  noUndo: 'This cannot be undone.',
}

type Reply = { status: number; body: unknown }
const reply = (status: number, error: string, code: string, extra?: object): Reply => ({ status, body: { error, code, ...extra } })
const notFound = () => reply(404, ACTION_TEXT.notFound, 'ACTION_NOT_FOUND')
const previewOf = (a: PendingAction) => a.preview as unknown as ActionPreview

/** The one ownership test: confirm, cancel, undo and the list all use it. */
const ownerOf = (req: Request) => ({ userId: userOf(req).id, sessionHash: createHash('sha256').update(req.sessionID).digest('hex') })
type Owner = ReturnType<typeof ownerOf>

/** Who makes or decides a card: the user, their session (only its hash) and their visit, for the audit row. Ask's turn carries it in (SM). */
export interface Actor {
  user: AuthUser
  sessionHash: string
  visit: string | null
}
export const actorOf = (req: Request): Actor => ({ user: userOf(req), sessionHash: ownerOf(req).sessionHash, visit: req.session?.visit ?? null })

/** A card that can still be decided. */
const decidable = (user: AuthUser, epoch: number, now: Date) => ({ status: 'pending', activeRole: user.role, expiresAt: { gt: now }, epoch })

/** The status a reader is told: expiry and a voiding epoch are derived, and a claim held too long may have saved. */
function shownStatus(a: PendingAction, epoch: number, now: Date): ActionStatus {
  if (a.status === 'pending' && (a.expiresAt <= now || a.epoch !== epoch)) return 'expired'
  const claimed = a.status === 'running' ? a.decidedAt : a.status === 'undoing' ? a.undoneAt : null
  if (claimed && now.getTime() - claimed.getTime() > STUCK_MS) return 'unknown'
  return a.status as ActionStatus
}

function toDto(a: PendingAction, st: Modes & { actionEpoch: number }, now: Date, latest = true): PendingActionDto {
  const status = shownStatus(a, st.actionEpoch, now)
  return {
    id: a.id,
    kind: a.kind,
    status,
    preview: modedPreview(previewOf(a), st),
    createdAt: a.createdAt.toISOString(),
    expiresAt: a.expiresAt.toISOString(),
    decidedAt: a.decidedAt?.toISOString() ?? null,
    undoneAt: a.status === 'undone' ? (a.undoneAt?.toISOString() ?? null) : null,
    canUndo: status === 'done' && a.epoch === st.actionEpoch && a.undo !== null && !!ACTIONS.get(a.kind)?.undo && latest,
  }
}

/** Who did what, with the values on the card; an undo reads the card backwards. */
function auditRow({ user, visit }: Actor, a: PendingAction, event: string, reversed = false) {
  const { title, rows } = previewOf(a)
  const side = (key: 'before' | 'after') => Object.fromEntries(rows.map((r) => [r.label, r[key]]))
  return { userId: user.id, action: `loopy action ${event}`, target: a.target, detail: JSON.stringify({ id: a.id, kind: a.kind, title, before: side(reversed ? 'after' : 'before'), after: side(reversed ? 'before' : 'after'), via: 'loopy', role: user.role, visit }) }
}

/** A rules-built tap. */
export async function createAction(s: Services, req: Request, body: unknown): Promise<Reply> {
  const { kind: name, input } = (body ?? {}) as { kind?: unknown; input?: unknown }
  const kind = typeof name === 'string' ? ACTIONS.get(name) : undefined
  if (!kind?.fromTap) return reply(400, ACTION_TEXT.unknownKind, 'ACTION_UNKNOWN_KIND')
  if (!kind.roles.includes(userOf(req).role)) return reply(403, ACTION_TEXT.roleCreate, 'ACTION_ROLE')
  const parsed = kind.input.safeParse(input)
  if (!parsed.success) return reply(400, ACTION_TEXT.badInput, 'ACTION_BAD_INPUT')
  return insertAction(s, actorOf(req), name as string, parsed.data, 'rules')
}

/**
 * The one insert every way of making a card ends in (contract section A): the role, the kind's dry run, the cap, the row
 * and its audit entry. `payload` has passed the kind's input schema; `gate` says where each field came from; `turn` is
 * the Ask turn a model's proposal belongs to.
 */
export async function insertAction(s: Services, actor: Actor, name: string, payload: unknown, source: 'rules' | 'fill' | 'model', gate?: Record<string, string>, turn?: { conversationId: string; agentQueryId: number }): Promise<Reply> {
  const { user } = actor
  const kind = ACTIONS.get(name)!
  if (!kind.roles.includes(user.role)) return reply(403, ACTION_TEXT.roleCreate, 'ACTION_ROLE')
  // Read before the dry run: a reset landing between the two leaves a card that is already void, never a live stale one.
  const st = await s.data.state()
  const epoch = st.actionEpoch
  const plan = await kind.validate(s, user, payload)
  if (!plan.ok) return { status: plan.status, body: plan.body }
  if (isDeepStrictEqual(plan.plan.before, plan.plan.after)) return reply(400, ACTION_TEXT.noChange, 'ACTION_NO_CHANGE')
  const { target, teams } = plan.about!
  const owner = { userId: user.id, sessionHash: actor.sessionHash }
  const now = new Date()
  const row = await s.db.$transaction(async (tx) => {
    // One creation at a time per session, so two at once cannot both pass the count.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${owner.sessionHash}))`
    if ((await tx.pendingAction.count({ where: { sessionHash: owner.sessionHash, status: 'pending', expiresAt: { gt: now }, epoch } })) >= MAX_OPEN) return null
    const a = await tx.pendingAction.create({ data: { ...owner, ...turn, activeRole: user.role, epoch, kind: name, target, targetTeams: teams, payload: payload as Prisma.InputJsonValue, preview: kind.preview(plan, payload, gate) as unknown as Prisma.InputJsonValue, gate: gate ?? { [target]: 'tap' }, source, expiresAt: new Date(now.getTime() + OPEN_MS) } })
    await tx.auditLog.create({ data: auditRow(actor, a, 'create') })
    return a
  })
  if (!row) return reply(429, ACTION_TEXT.cap, 'ACTION_CAP')
  return { status: 201, body: { action: toDto(row, st, now) } }
}

/** Why a claim on a card touched nothing. */
async function claimRefusal(s: Services, id: string, owner: Owner, user: AuthUser, epoch: number, now: Date): Promise<Reply> {
  const a = await s.db.pendingAction.findFirst({ where: { id, ...owner } })
  if (!a) return notFound()
  const status = shownStatus(a, epoch, now)
  if (status === 'expired') return reply(410, ACTION_TEXT.expired, 'ACTION_EXPIRED')
  if (status === 'pending' && a.activeRole !== user.role) return reply(403, ACTION_TEXT.role, 'ACTION_ROLE')
  if (status === 'pending' || status === 'running' || status === 'undoing') return reply(409, ACTION_TEXT.running, 'ACTION_RUNNING')
  return reply(409, ACTION_TEXT.decided, 'ACTION_ALREADY_DECIDED', { outcome: { status, message: (a.result as { message?: string } | null)?.message ?? null } })
}

/** P2 errors are the database refusing a statement, so the transaction rolled back; anything else, as a lost connection, may have committed. */
const rolledBack = (e: unknown) => /^P2(?!024|028)/.test(String((e as { code?: unknown } | null)?.code ?? ''))

const logged = (id: string, e: unknown) => console.error(`[${new Date().toISOString()}] pending action ${id}: ${(e as Error).message}`)

type Outcome = { kind: 'ok'; body: { message?: string } & Record<string, unknown> } | { kind: 'refused'; status: number; body: Refused['body'] } | { kind: 'followUpFailed' } | { kind: 'threw'; rolledBack: boolean }

/** Runs a service under a claim and says how far it got. `saved` builds the row's update, written the moment the service's transaction commits. */
async function runClaimed(s: Services, id: string, epoch: number, saved: (undo: unknown) => Prisma.PendingActionUpdateInput, call: (committed: (undo: unknown) => Promise<void>) => Promise<ServiceResult>): Promise<Outcome> {
  let entered = false
  let marked = false
  try {
    const result = await call(async (undo) => {
      entered = true
      await s.db.pendingAction.update({ where: { id }, data: saved(undo) })
      marked = true
    })
    // A reset renumbers check-ins, so a service can refuse before the bump does, in a sentence about a row that is gone.
    if (!result.ok && (await s.data.state()).actionEpoch !== epoch) throw new EpochMoved()
    if (!result.ok) return { kind: 'refused', status: result.status, body: result.body }
    return { kind: 'ok', body: result.body ?? {} }
  } catch (e) {
    if (e instanceof EpochMoved) return { kind: 'refused', status: 409, body: { error: ACTION_TEXT.changed, code: 'ACTION_CHANGED' } }
    logged(id, e)
    return marked ? { kind: 'followUpFailed' } : { kind: 'threw', rolledBack: !entered && rolledBack(e) }
  }
}

/** The steps after a change saved. None can take the change back, so a failure only shows as followUpFailed. Returns whether all went well. */
async function followUps(s: Services, req: Request, a: PendingAction, event: 'done' | 'undone', outcome: Outcome, metric?: (body: Record<string, unknown>) => [MetricEvent, MetricDetail]) {
  let ok = outcome.kind === 'ok'
  try {
    await s.db.auditLog.create({ data: auditRow(actorOf(req), a, event, event === 'undone') })
    if (outcome.kind === 'ok' && metric) await recordMetric(s, req, ...metric(outcome.body))
  } catch (e) {
    logged(a.id, e)
    ok = false
  }
  const message = ok && outcome.kind === 'ok' ? (outcome.body.message ?? null) : ACTION_TEXT.followUp
  await s.db.pendingAction.update({ where: { id: a.id }, data: { result: { message, ...(ok ? {} : { followUpFailed: true }) } } }).catch((e) => logged(a.id, e))
  return { message, extra: ok ? {} : { followUpFailed: true } }
}

async function settle(s: Services, req: Request, a: PendingAction, status: 'failed' | 'unknown', message: string, event: string, reversed = false) {
  await s.db.pendingAction.update({ where: { id: a.id }, data: { status, result: { message } } })
  await s.db.auditLog.create({ data: auditRow(actorOf(req), a, event, reversed) })
}

export async function confirmAction(s: Services, req: Request, id: string): Promise<Reply> {
  const user = userOf(req)
  const owner = ownerOf(req)
  const a = await s.db.pendingAction.findFirst({ where: { id, ...owner } })
  if (!a) return notFound()
  const kind = ACTIONS.get(a.kind)
  if (!kind?.roles.includes(user.role)) return reply(403, ACTION_TEXT.role, 'ACTION_ROLE')
  const st = await s.data.state()
  const epoch = st.actionEpoch
  const now = new Date()
  const claimed = await s.db.$transaction(async (tx) => {
    const { count } = await tx.pendingAction.updateMany({ where: { id, ...owner, ...decidable(user, epoch, now) }, data: { status: 'running', decidedAt: now } })
    if (count) await tx.auditLog.create({ data: auditRow(actorOf(req), a, 'confirm') })
    return count
  })
  if (!claimed) return claimRefusal(s, id, owner, user, epoch, now)

  const stored = previewOf(a).rows
  let undo: unknown = null
  let tried = false
  const outcome = await runClaimed(
    s,
    id,
    epoch,
    (snapshot) => {
      undo = snapshot
      return { status: 'done', ...(snapshot === null || snapshot === undefined ? {} : { undo: snapshot as Prisma.InputJsonValue }) }
    },
    async (committed) => {
      const fresh = await kind.validate(s, user, a.payload)
      if (!fresh.ok) return fresh
      const rows = kind.preview(fresh, a.payload).rows
      if (!isDeepStrictEqual(rows.map((r) => r.before), stored.map((r) => r.before))) return { ok: false, status: 409, body: { error: ACTION_TEXT.changed, code: 'ACTION_CHANGED', fresh: rows } } as Refused
      tried = true
      return kind.execute(s, user, a.payload, { from: stored, committed, epoch })
    },
  )
  if (outcome.kind === 'refused') {
    await settle(s, req, a, 'failed', outcome.body.error, 'failed')
    return { status: outcome.status, body: { ...outcome.body, code: outcome.body.code ?? 'ACTION_REFUSED', nextStep: kind.nextStep } }
  }
  if (outcome.kind === 'threw') {
    // A throw before the service ran tried nothing, whatever the error was.
    const failed = outcome.rolledBack || !tried
    await settle(s, req, a, failed ? 'failed' : 'unknown', failed ? ACTION_TEXT.failed : ACTION_TEXT.unknown, failed ? 'failed' : 'unknown')
    return failed ? reply(500, ACTION_TEXT.failed, 'ACTION_FAILED') : reply(500, ACTION_TEXT.unknown, 'ACTION_UNKNOWN')
  }
  // How the card was made: a tap's gate says so (insertAction), else its source.
  const made = Object.values((a.gate ?? {}) as Record<string, unknown>).includes('tap') ? 'tap' : a.source
  const { message, extra } = await followUps(s, req, a, 'done', outcome, kind.metricDone && ((body) => kind.metricDone!(a.payload, body, made)))
  const receipt = outcome.kind === 'ok' && kind.receipt ? kind.receipt(outcome.body) : {}
  return { status: 200, body: { action: toDto({ ...a, status: 'done', decidedAt: now, undo: undo as Prisma.JsonValue }, st, now), message, ...receipt, ...extra } }
}

export async function cancelAction(s: Services, req: Request, id: string): Promise<Reply> {
  const user = userOf(req)
  const owner = ownerOf(req)
  const a = await s.db.pendingAction.findFirst({ where: { id, ...owner } })
  if (!a) return notFound()
  const st = await s.data.state()
  const epoch = st.actionEpoch
  const now = new Date()
  const count = await s.db.$transaction(async (tx) => {
    const { count: n } = await tx.pendingAction.updateMany({ where: { id, ...owner, ...decidable(user, epoch, now) }, data: { status: 'cancelled', decidedAt: now } })
    if (n) await tx.auditLog.create({ data: auditRow(actorOf(req), a, 'cancel') })
    return n
  })
  if (!count) return claimRefusal(s, id, owner, user, epoch, now)
  return { status: 200, body: { action: toDto({ ...a, status: 'cancelled', decidedAt: now }, st, now) } }
}

export async function undoAction(s: Services, req: Request, id: string): Promise<Reply> {
  const user = userOf(req)
  const owner = ownerOf(req)
  const a = await s.db.pendingAction.findFirst({ where: { id, ...owner } })
  if (!a) return notFound()
  const kind = ACTIONS.get(a.kind)
  if (!kind?.undo) return reply(409, ACTION_TEXT.noUndo, 'ACTION_NO_UNDO')
  if (!kind.roles.includes(user.role)) return reply(403, ACTION_TEXT.role, 'ACTION_ROLE')
  const st = await s.data.state()
  const epoch = st.actionEpoch
  const now = new Date()
  const claimed = await s.db.$transaction(async (tx) => {
    // One statement, so a newer action confirmed at this moment cannot slip between the check and the claim.
    const n = await tx.$executeRaw`UPDATE "PendingAction" AS a SET "status" = 'undoing', "undoneAt" = ${now} WHERE a."id" = ${id} AND a."userId" = ${owner.userId} AND a."sessionHash" = ${owner.sessionHash} AND a."status" = 'done' AND a."epoch" = ${epoch} AND a."undoneAt" IS NULL AND NOT EXISTS (SELECT 1 FROM "PendingAction" n WHERE n."sessionHash" = a."sessionHash" AND n."target" = a."target" AND n."id" <> a."id" AND n."status" IN ('running', 'done', 'undoing', 'undone') AND n."decidedAt" > a."decidedAt")`
    if (n) await tx.auditLog.create({ data: auditRow(actorOf(req), a, 'undo', true) })
    return n
  })
  if (!claimed) {
    const row = await s.db.pendingAction.findFirstOrThrow({ where: { id, ...owner } })
    const status = shownStatus(row, epoch, now)
    if (status === 'running' || status === 'undoing') return reply(409, ACTION_TEXT.running, 'ACTION_RUNNING')
    if (status === 'done') return row.epoch !== epoch ? reply(410, ACTION_TEXT.expired, 'ACTION_EXPIRED') : reply(409, ACTION_TEXT.notLatest, 'ACTION_NOT_LATEST')
    return reply(409, ACTION_TEXT.decided, 'ACTION_ALREADY_DECIDED', { outcome: { status, message: (row.result as { message?: string } | null)?.message ?? null } })
  }

  const putBack = async (event: string) => {
    await s.db.pendingAction.update({ where: { id }, data: { status: 'done', undoneAt: null } })
    await s.db.auditLog.create({ data: auditRow(actorOf(req), a, event, true) })
  }
  const undoneAt = new Date()
  const outcome = await runClaimed(s, id, epoch, () => ({ status: 'undone', undoneAt }), (committed) => kind.undo!(s, user, a, { committed, epoch }))
  if (outcome.kind === 'refused') {
    await putBack('undo refused')
    const { error, interventionId } = outcome.body
    return { status: 409, body: { error, code: 'ACTION_CHANGED', nextStep: kind.undoNextStep ?? kind.nextStep, ...(interventionId ? { interventionId } : {}) } }
  }
  if (outcome.kind === 'threw') {
    if (outcome.rolledBack) {
      await putBack('undo failed')
      return reply(500, ACTION_TEXT.failed, 'ACTION_FAILED')
    }
    await settle(s, req, a, 'unknown', ACTION_TEXT.unknown, 'undo unknown', true)
    return reply(500, ACTION_TEXT.unknown, 'ACTION_UNKNOWN')
  }
  const { message, extra } = await followUps(s, req, a, 'undone', outcome, kind.metricUndone && (() => kind.metricUndone!(a.payload)))
  return { status: 200, body: { action: toDto({ ...a, status: 'undone', undoneAt }, st, now), message, ...extra } }
}

/** How each stored card ended, for a reopened conversation (F18). By account, not session: a later session reopens it. */
export async function cardOutcomes(s: Services, userId: number, ids: string[]): Promise<Map<string, { status: ActionStatus; message: string | null }>> {
  if (!ids.length) return new Map()
  const st = await s.data.state()
  const now = new Date()
  const rows = await s.db.pendingAction.findMany({ where: { userId, id: { in: ids } } })
  return new Map(rows.map((a) => [a.id, { status: shownStatus(a, st.actionEpoch, now), message: (a.result as { message?: string } | null)?.message ?? null }]))
}

/** The asker's cards in this session whose teams are all still in the current scope, newest first. */
export async function listActions(s: Services, req: Request): Promise<PendingActionDto[]> {
  const scope = await s.scope(userOf(req))
  const st = await s.data.state()
  const now = new Date()
  const rows = await s.db.pendingAction.findMany({ where: ownerOf(req), orderBy: { createdAt: 'desc' }, take: 50 })
  const newest = new Map<string, number>()
  for (const a of rows) if (a.decidedAt && ['running', 'done', 'undoing', 'undone'].includes(a.status)) newest.set(a.target, Math.max(newest.get(a.target) ?? 0, a.decidedAt.getTime()))
  return rows.filter((a) => (a.targetTeams as string[]).every((t) => scope.teamIds.has(t))).map((a) => toDto(a, st, now, newest.get(a.target) === a.decidedAt?.getTime()))
}
