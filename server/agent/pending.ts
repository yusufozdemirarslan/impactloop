// Pending actions (contract section A): a change Loopy offers is stored here and only a Confirm click runs it, once, as
// its owner (same user and session), through the same service the page uses. Every step is written to the audit log.
import { isDeepStrictEqual } from 'node:util'
import type { Request } from 'express'
import type { PendingAction, Prisma } from '../../generated/prisma/client'
import { ACTION_KINDS, ACTIONS_PAUSED, CARD_FIELDS, type ActionKindId, type CardField } from '../../shared/actions'
import type { ActionPreview, ActionReviewDto, ActionStatus, PendingActionDto } from '../../shared/api'
import type { AuthUser } from '../auth'
import type { Services } from '../services'
import { userOf } from '../services'
import { EpochMoved } from '../services/data'
import { recordMetric, type MetricDetail } from '../services/metrics'
import type { MetricEvent } from '../../shared/metrics'
import { sessionHashOf } from '../ratelimit'
import type { Refused } from '../routes/read'
import { ACTIONS, type ServiceResult } from './actions'
import { askerView, modedPreview, seesSummary, type Modes } from './history'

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
  /** A change saved before an administrator's Reset demo data, which took it away with the rest of the data. */
  reset: 'Reset demo data removed this change.',
  /** A change saved before the latest quarter add: it stands, and Loopy's Undo is closed with that quarter. */
  undoClosed: 'A new quarter was added since this change, so Loopy can no longer undo it.',
  /** I5 (new copy), shared with the card that shows it while paused. */
  paused: ACTIONS_PAUSED,
  /** I6's "Tell reviewers" (new copy): the asker's outcome and the reviewers' notice. */
  told: 'Sent. Reviewers will look at this card in their list.',
  toldNotice: 'A cancelled Loopy card was sent to reviewers. Open Loopy actions to see it.',
}

type Reply = { status: number; body: unknown }
const reply = (status: number, error: string, code: string, extra?: object): Reply => ({ status, body: { error, code, ...extra } })
const notFound = () => reply(404, ACTION_TEXT.notFound, 'ACTION_NOT_FOUND')
/** I5: the kind's own page is the next step, as for any refusal (F19). */
const paused = (kind: { nextStep: string }) => reply(409, ACTION_TEXT.paused, 'ACTION_PAUSED', { nextStep: kind.nextStep })
const previewOf = (a: PendingAction) => a.preview as unknown as ActionPreview

/** The one ownership test: confirm, cancel, undo and the list all use it. */
const ownerOf = (req: Request) => ({ userId: userOf(req).id, sessionHash: sessionHashOf(req) })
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

/** The two epochs a card is read against: the current one, and the one the last reset moved to. */
type Epochs = { actionEpoch: number; resetEpoch: number }

/**
 * The status a reader is told: expiry and a voiding epoch are derived, a change a reset has since taken away reads so
 * (never as saved), and a claim held too long may have saved.
 */
function shownStatus(a: PendingAction, st: Epochs, now: Date): ActionStatus {
  if (a.status === 'pending' && (a.expiresAt <= now || a.epoch !== st.actionEpoch)) return 'expired'
  if (a.epoch < st.resetEpoch && ['running', 'done', 'unknown', 'undoing'].includes(a.status)) return 'reset'
  const claimed = a.status === 'running' ? a.decidedAt : a.status === 'undoing' ? a.undoneAt : null
  if (claimed && now.getTime() - claimed.getTime() > STUCK_MS) return 'unknown'
  return a.status as ActionStatus
}

function toDto(a: PendingAction, st: Modes & Epochs, now: Date, latest = true): PendingActionDto {
  const status = shownStatus(a, st, now)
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
    open: a.epoch === st.actionEpoch ? openOf(a) : null,
  }
}

/**
 * I4: the page of the record a card changed: a saved log's first entry, the entry its target names, else the card's own
 * page. A log with no stored entries (one that may have saved) opens Interventions at its team, where any entry it made is;
 * a removed log has none.
 */
function openOf(a: PendingAction) {
  if (a.kind === 'log') {
    const ids = (a.undo as { ids?: string[] } | null)?.ids
    if (a.status === 'undone') return null
    if (a.status === 'done' && ids?.length) return `/interventions/${ids[0]}`
    const teams = a.targetTeams as string[]
    return teams.length === 1 ? `/interventions?teamId=${teams[0]}` : '/interventions'
  }
  const entry = /\bIL-\d+/.exec(a.target)?.[0]
  return entry ? `/interventions/${entry}` : previewOf(a).form
}

/** How a card was made, for the metrics (F12, I6): a tap's gate says so (insertAction), else its source. */
const madeOf = (a: PendingAction) => (Object.values((a.gate ?? {}) as Record<string, unknown>).includes('tap') ? 'tap' : a.source)

/** I6: a card's event, with its kind and fixed values only (D47); as recordMetric writes it, for a turn that has no request. */
async function cardMetric(s: Services, { user, visit }: Actor, event: MetricEvent, detail: MetricDetail) {
  await s.audit(user.id, event, undefined, { ...detail, role: user.role, visit }).catch((e: unknown) => logged(event, e))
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
  if (st.pauseActions) return paused(kind)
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
  await cardMetric(s, actor, 'action_proposed', { kind: name, source: madeOf(row) })
  return { status: 201, body: { action: toDto(row, st, now) } }
}

/** Why a claim on a card touched nothing. */
async function claimRefusal(s: Services, id: string, owner: Owner, user: AuthUser, st: Epochs, now: Date): Promise<Reply> {
  const a = await s.db.pendingAction.findFirst({ where: { id, ...owner } })
  if (!a) return notFound()
  const status = shownStatus(a, st, now)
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

/** `result.code`: the F19 code of a refusal, so the reviewers' counts tell one from a Confirm that threw (I4, I6). */
async function settle(s: Services, req: Request, a: PendingAction, status: 'failed' | 'unknown', result: { message: string; code?: string }, event: string, reversed = false) {
  await s.db.pendingAction.update({ where: { id: a.id }, data: { status, result } })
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
    if (!count) return null
    await tx.auditLog.create({ data: auditRow(actorOf(req), a, 'confirm') })
    // I5: a pause turned on since the card was made ends it unsaved. Read after the claim, so a pause set before it is
    // seen, and in its transaction, so a failed read leaves the card pending rather than claimed for good.
    if (!(await tx.appState.findUniqueOrThrow({ where: { id: 1 } })).pauseActions) return 'claimed'
    await tx.pendingAction.update({ where: { id }, data: { status: 'failed', result: { message: ACTION_TEXT.paused, code: 'ACTION_PAUSED' } } })
    await tx.auditLog.create({ data: auditRow(actorOf(req), a, 'paused') })
    return 'paused'
  })
  if (!claimed) return claimRefusal(s, id, owner, user, st, now)
  /** I6: the app refused the card at Confirm, by its F19 code. */
  const refused = (code: string) => cardMetric(s, actorOf(req), 'action_refused', { kind: a.kind, code })
  if (claimed === 'paused') {
    await refused('ACTION_PAUSED')
    return paused(kind)
  }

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
      return kind.execute(s, user, a.payload, { from: stored, committed, epoch, sessionHash: owner.sessionHash })
    },
  )
  if (outcome.kind === 'refused') {
    const code = outcome.body.code ?? 'ACTION_REFUSED'
    await settle(s, req, a, 'failed', { message: outcome.body.error, code }, 'failed')
    await refused(code)
    return { status: outcome.status, body: { ...outcome.body, code, nextStep: kind.nextStep } }
  }
  if (outcome.kind === 'threw') {
    // A throw before the service ran tried nothing, whatever the error was.
    const failed = outcome.rolledBack || !tried
    await settle(s, req, a, failed ? 'failed' : 'unknown', { message: failed ? ACTION_TEXT.failed : ACTION_TEXT.unknown }, failed ? 'failed' : 'unknown')
    return failed ? reply(500, ACTION_TEXT.failed, 'ACTION_FAILED') : reply(500, ACTION_TEXT.unknown, 'ACTION_UNKNOWN')
  }
  const made = madeOf(a)
  const { message, extra } = await followUps(s, req, a, 'done', outcome, kind.metricDone && ((body) => kind.metricDone!(a.payload, body, made)))
  await cardMetric(s, actorOf(req), 'action_saved', { kind: a.kind, source: made })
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
  if (!count) return claimRefusal(s, id, owner, user, st, now)
  await cardMetric(s, actorOf(req), 'action_cancelled', { kind: a.kind, source: madeOf(a) })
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
  // A card that saved nothing (a correction already in place at Confirm) kept no snapshot, so it has nothing to undo (agent-5).
  if (a.status === 'done' && a.undo === null) return reply(409, ACTION_TEXT.noUndo, 'ACTION_NO_UNDO')
  const st = await s.data.state()
  const epoch = st.actionEpoch
  const now = new Date()
  const claimed = await s.db.$transaction(async (tx) => {
    // One statement, so a newer action confirmed at this moment cannot slip between the check and the claim.
    const n = await tx.$executeRaw`UPDATE "PendingAction" AS a SET "status" = 'undoing', "undoneAt" = ${now} WHERE a."id" = ${id} AND a."userId" = ${owner.userId} AND a."sessionHash" = ${owner.sessionHash} AND a."status" = 'done' AND a."undo" IS NOT NULL AND a."epoch" = ${epoch} AND a."undoneAt" IS NULL AND NOT EXISTS (SELECT 1 FROM "PendingAction" n WHERE n."sessionHash" = a."sessionHash" AND n."target" = a."target" AND n."id" <> a."id" AND n."status" IN ('running', 'done', 'undoing', 'undone') AND n."decidedAt" > a."decidedAt")`
    if (n) await tx.auditLog.create({ data: auditRow(actorOf(req), a, 'undo', true) })
    return n
  })
  if (!claimed) {
    const row = await s.db.pendingAction.findFirstOrThrow({ where: { id, ...owner } })
    const status = shownStatus(row, st, now)
    // Its own sentence, never "This card expired": the change is gone with the reset, or stands past a quarter add.
    if (status === 'reset') return reply(410, ACTION_TEXT.reset, 'ACTION_RESET')
    if (status === 'running' || status === 'undoing') return reply(409, ACTION_TEXT.running, 'ACTION_RUNNING')
    if (status === 'done') return row.epoch !== epoch ? reply(410, ACTION_TEXT.undoClosed, 'ACTION_UNDO_CLOSED', { nextStep: kind.undoNextStep ?? kind.nextStep }) : reply(409, ACTION_TEXT.notLatest, 'ACTION_NOT_LATEST')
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
    await settle(s, req, a, 'unknown', { message: ACTION_TEXT.unknown }, 'undo unknown', true)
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
  return new Map(rows.map((a) => [a.id, { status: shownStatus(a, st, now), message: (a.result as { message?: string } | null)?.message ?? null }]))
}

/** The asker's cards in this session whose teams are all still in the current scope, and a summary's only as visibleTurn shows one (G4), newest first. */
export async function listActions(s: Services, req: Request): Promise<PendingActionDto[]> {
  const user = userOf(req)
  const scope = await s.scope(user)
  const view = askerView(await s.data.engine(), user, scope)
  const st = await s.data.state()
  const now = new Date()
  const rows = await s.db.pendingAction.findMany({ where: ownerOf(req), orderBy: { createdAt: 'desc' }, take: 50 })
  const newest = new Map<string, number>()
  for (const a of rows) if (a.decidedAt && ['running', 'done', 'undoing', 'undone'].includes(a.status)) newest.set(a.target, Math.max(newest.get(a.target) ?? 0, a.decidedAt.getTime()))
  return rows.filter((a) => (a.targetTeams as string[]).every((t) => scope.teamIds.has(t)) && seesSummary(a.kind, previewOf(a).units, view)).map((a) => toDto(a, st, now, newest.get(a.target) === a.decidedAt?.getTime()))
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10)

/**
 * I4: what reviewers see of Loopy's cards since the last reset or quarter add (the current epoch): counts by kind, and the
 * cards that may have been wrong, worded about the card: one its asker cancelled and sent to reviewers (I6), one saved
 * and then undone the same real day, or a log card whose field Loopy read from the words (I3) was corrected since. The
 * app's date moves only with the epoch (a quarter add or a reset), so every card here was decided on today's app date: a
 * row is dated so, and "within two app days" of the log reads as "before the next quarter". Never a name, a person or a
 * team, and never a check-in as a row (counted only). Rows a reviewer noted leave the list. Section 11: no random
 * spot-check of actions and no 14-day correction flag.
 */
export async function actionReview(s: Services): Promise<ActionReviewDto> {
  const st = await s.data.state()
  const now = new Date()
  const rows = await s.db.pendingAction.findMany({ where: { epoch: st.actionEpoch }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] })
  const counts = ACTION_KINDS.flatMap((kind) => {
    const of = rows.filter((a) => a.kind === kind)
    const shown = of.map((a) => shownStatus(a, st, now))
    const n = (...statuses: ActionStatus[]) => shown.filter((x) => statuses.includes(x)).length
    // Refused at Confirm by an F19 code, as the action_refused event counts them; a Confirm that threw is not a refusal.
    const refused = of.filter((a) => a.status === 'failed' && (a.result as { code?: string } | null)?.code).length
    // Open: still to decide, or being saved; so the buckets add up to what was made while a card is on screen (X13).
    return of.length ? [{ kind, made: of.length, open: n('pending', 'running'), saved: n('done', 'undoing', 'undone'), undone: n('undone'), cancelled: n('cancelled'), refused, expired: n('expired') }] : []
  })
  const open = rows.filter((a) => !a.notedAt && a.kind !== 'check-in.record' && a.decidedAt)
  // Log cards still saved, with the fields Loopy read and the entries they made; the field of a correction of one since.
  const logs = open.flatMap((a) => {
    const read = Object.entries((a.gate ?? {}) as Record<string, unknown>).flatMap(([f, v]) => (v === 'reading' && f in CARD_FIELDS ? [f as CardField] : []))
    const ids = (a.undo as { ids?: string[] } | null)?.ids
    return a.kind === 'log' && a.status === 'done' && read.length && ids?.length ? [{ a, read, ids }] : []
  })
  const changes = logs.length ? await s.db.interventionChange.findMany({ where: { interventionId: { in: logs.flatMap((l) => l.ids) }, kind: 'correct' }, orderBy: { id: 'asc' } }) : []
  const corrected = new Map(
    logs.flatMap(({ a, read, ids }) => {
      const fix = changes.find((c) => ids.includes(c.interventionId) && read.includes(c.field as CardField))
      return fix ? [[a.id, CARD_FIELDS[fix.field as CardField]] as const] : []
    }),
  )
  const signalOf = (a: PendingAction): Pick<ActionReviewDto['signals'][number], 'signal' | 'field'> | null =>
    a.toldAt ? { signal: 'told', field: null } : a.status === 'undone' && a.undoneAt && dayOf(a.undoneAt) === dayOf(a.decidedAt!) ? { signal: 'undone', field: null } : corrected.has(a.id) ? { signal: 'corrected', field: corrected.get(a.id)! } : null
  const signals = open.flatMap((a) => {
    const x = signalOf(a)
    return x ? [{ id: a.id, date: st.currentDate, kind: a.kind as ActionKindId, ...x }] : []
  })
  return { counts, signals }
}

/**
 * I6's "Tell reviewers": a card its owner cancelled joins the reviewers' Needs a look (I4) and they get a notice, once.
 * Never a check-in card (counted, never listed) or one from before a reset or new quarter, which the list no longer reads.
 */
export async function tellReviewers(s: Services, req: Request, id: string): Promise<Reply> {
  const { actionEpoch } = await s.data.state()
  const { count } = await s.db.pendingAction.updateMany({ where: { id, ...ownerOf(req), status: 'cancelled', toldAt: null, epoch: actionEpoch, kind: { not: 'check-in.record' } }, data: { toldAt: new Date() } })
  if (!count) return notFound()
  await s.notify(await s.roleHolders('reviewer'), 'flag', ACTION_TEXT.toldNotice, '/review?tab=actions')
  await s.audit(userOf(req).id, 'tell reviewers about loopy card', id)
  return { status: 200, body: { told: true, message: ACTION_TEXT.told } }
}

/** I4's one outcome for a row: "Noted; add as a test case". Once, audited; an unknown or already noted card is 404. */
export async function noteAction(s: Services, req: Request, id: string): Promise<Reply> {
  const { count } = await s.db.pendingAction.updateMany({ where: { id, notedAt: null, decidedAt: { not: null } }, data: { notedAt: new Date() } })
  if (!count) return notFound()
  await s.audit(userOf(req).id, 'note loopy action', id)
  return { status: 200, body: { noted: true } }
}
