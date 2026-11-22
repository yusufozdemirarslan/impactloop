// Routes that change data: logging (FR-02), corrections, stops, categorization and its undo (FR-01, FR-03),
// check-ins (FR-03) and menu upkeep (FR-01). Scope and roles are checked on the server. Each change is a service here,
// so a confirmed Loopy action runs the same checks and writes as its route; the route adds only what needs the request.
import { Router } from 'express'
import { z } from 'zod'
import type { Intervention, Prisma } from '../../generated/prisma/client'
import type { PreviewDto } from '../../shared/api'
import { categorizeText, PLAN_TEXT } from '../../shared/briefing'
import { quarterById } from '../../shared/calendar'
import { lockNote } from '../../shared/corrections'
import { addDays, daysBetween, formatDate, isIsoDate } from '../../shared/dates'
import { CHECK_IN_RESPONSES, ITEM_IDS, LATE_DAYS, LOCK_DAYS, LOG_LIMIT_DAYS, MAX_FUTURE_START_DAYS, MAX_LOG_TEAMS, MAX_PAST_START_DAYS, NAME_REFUSALS, OTHER_NAME_PATTERN, OUTCOME_IDS, OWNERS, measureName, type ItemId } from '../../shared/domain'
import { requireRole, type AuthUser } from '../auth'
import { isLate } from '../analysis/checkins'
import { combineVerdictDates, finalVerdictDate, NO_VERDICT_DATE, planQuarters, requiredAfter, typeLabel } from '../analysis/engine'
import type { RawIntervention } from '../analysis/types'
import { teamName } from '../data/org'
import type { NoticeKind, Services } from '../services'
import { userOf } from '../services'
import { onAppDate } from '../services/clock'
import { changeSession, deviceOf, recordMetric } from '../services/metrics'
import { isRowId, plainError } from '../validation'
import { findScopedIntervention, planned, refuse, teamInScope, type Refused, type WriteOpts } from './read'
import { peoplePatterns } from './summaries'

const focusItem = z.enum(ITEM_IDS.filter((i) => i !== 'Q00') as [string, ...string[]])
const outcome = z.enum(OUTCOME_IDS)
const otherName = z
  .string({ error: 'Give the "Other" entry a short name.' })
  .trim()
  .min(2, 'The "Other" name needs at least 2 characters.')
  .max(60, 'Keep the "Other" name under 60 characters.')
  .regex(OTHER_NAME_PATTERN, 'Use letters, numbers and simple punctuation only.')

/** The Log form's fields, as POST /interventions checks them; a log Loopy fills is checked by the same schema (B1). */
export const logSchema = z.object({
  teamIds: z.array(z.string().regex(/^[A-Z]{1,2}$/)).min(1).max(MAX_LOG_TEAMS),
  type: z.string().min(1).max(60),
  otherName: otherName.optional(),
  focusItem,
  outcome,
  startDate: z.string().refine(isIsoDate, 'Use a valid date.'),
  owner: z.enum(OWNERS),
  checkInWeeks: z.number({ error: 'Choose a check-in interval.' }).int().min(2, 'Check-ins are every 2 to 8 weeks.').max(8, 'Check-ins are every 2 to 8 weeks.'),
})

const correctSchema = z
  .object({
    focusItem: focusItem.optional(),
    outcome: outcome.optional(),
    startDate: z.string().refine(isIsoDate, 'Use a valid date.').optional(),
    owner: z.enum(OWNERS).optional(),
    checkInWeeks: z.number().int().min(2).max(8).optional(),
    otherName: otherName.optional(),
    // What the screen showed for the fields it changes. A screen from before sends none, and its change is saved as before.
    from: z.object({ focusItem: z.string(), outcome: z.string(), startDate: z.string(), owner: z.string(), checkInWeeks: z.number().int(), otherName: z.string().nullable() }).partial().optional(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'from'), 'Change at least one field.')

const menuBody = z.object({
  type: z.string().trim().min(3, 'Give the option a name of at least 3 characters.').max(60, 'Keep the name under 60 characters.').optional(),
  description: z.string().trim().min(5, 'Add a short description (at least 5 characters).').max(300, 'Keep the description under 300 characters.'),
  definitionOfDone: z.string().trim().min(5, 'Add a definition of done (at least 5 characters).').max(300, 'Keep the definition of done under 300 characters.'),
  focusItem,
  outcome,
})

/** When this intervention's earliest verdict could arrive, given the calendar. */
export function earliestVerdictDate(startDate: string, focus: string, loaded: Set<string>) {
  const plan = planQuarters(startDate, loaded)
  const q = plan.allAfter[requiredAfter(focus) - 1]
  return q ? quarterById(q)!.arrives : null
}

/** The entry a save would create for one team, logged today, as the preview assesses it. */
function previewIntervention(teamId: string, focus: string, outcome: string, startDate: string, today: string): RawIntervention {
  const item = focus as ItemId
  return {
    id: 'IL-preview',
    teamId,
    type: 'Preview',
    otherName: null,
    playbookCategory: null,
    focusItem: item,
    outcome,
    startDate,
    loggedDate: today,
    owner: 'Manager',
    checkInWeeks: 4,
    stoppedDate: null,
    assessedFocusItem: item,
    assessedOutcome: outcome,
    assessedStartDate: startDate,
    loggedDuringUse: true,
  }
}

/** Check-in schedule from the start, every interval, until the final verdict date. */
export function checkInSchedule(startDate: string, loggedDate: string, weeks: number, loaded: Set<string>) {
  const plan = planQuarters(startDate, loaded)
  const end = finalVerdictDate(plan) ?? addDays(startDate, 730)
  const dues: string[] = []
  for (let due = addDays(startDate, weeks * 7); due < end; due = addDays(due, weeks * 7)) if (due >= loggedDate) dues.push(due)
  return dues
}

/** On the menu form, "type" is the option's own name. */
const MENU_FIELDS = { type: 'Give the option a name of 3 to 60 characters.' }

/** A stop landed between a route's read and its write, so the write would act on a stopped intervention (audit 5). */
class AlreadyStopped extends Error {}

/** A refusal found inside a transaction: thrown, so everything the transaction wrote rolls back. */
class Blocked extends Error {
  constructor(readonly refused: Refused) {
    super('refused')
  }
}

/** An identical intervention already exists (same team, type, start, focus item and outcome). */
class Duplicate extends Error {
  constructor(
    readonly id: string,
    readonly teamId: string,
  ) {
    super('duplicate intervention')
  }
}

/** `except`: an entry that is never its own duplicate (H4: a stop undone meanwhile makes it running again). */
type Plan = { teamIds: string[]; type: string; otherName?: string | null; startDate: string; focusItem: string; outcome: string; except?: string }

/**
 * The running entry a log of this plan would repeat, shared by the save and the preview (H1): one per team, type, start,
 * focus item and outcome. An "Other" entry's name is the same plan whatever its case or spacing, as menu option names are
 * (log-3); names stay stored as typed. Menu types have no name. The first match by team and id is the one named (D153).
 */
async function duplicatesOf(db: Prisma.TransactionClient, b: Plan) {
  const nameKey = (n: string | null | undefined) => (n ?? '').toLowerCase().replace(/ +/g, ' ')
  const candidates = await db.intervention.findMany({ where: { teamId: { in: b.teamIds }, type: b.type, startDate: b.startDate, focusItem: b.focusItem, outcome: b.outcome, stoppedDate: null, removedDate: null, ...(b.except ? { id: { not: b.except } } : {}) }, orderBy: [{ teamId: 'asc' }, { id: 'asc' }] })
  const byTeam = new Map<string, Intervention>()
  for (const x of candidates) if ((b.type !== 'Other' || nameKey(x.otherName) === nameKey(b.otherName)) && !byTeam.has(x.teamId)) byTeam.set(x.teamId, x)
  return byTeam
}
const findDuplicate = async (db: Prisma.TransactionClient, b: Plan) => [...(await duplicatesOf(db, b)).values()][0] ?? null

/** The save's refusal of a duplicate, which the preview says before Save (H1). */
const duplicateText = (teamId: string, startDate: string, id: string) => `${teamName(teamId)} already has this intervention starting ${formatDate(startDate)} (${id}). Open it to correct it instead.`

/** B5: each of the plan's teams in the user's scope that already runs it, with the save's own refusal for that team. */
export async function duplicateTeams(s: Services, user: AuthUser, b: Plan) {
  const scope = await s.scope(user)
  const found = await duplicatesOf(s.db, { ...b, teamIds: b.teamIds.filter((t) => scope.teamIds.has(t)) })
  return [...found.values()].map((x) => ({ teamId: x.teamId, id: x.id, text: duplicateText(x.teamId, b.startDate, x.id) }))
}

/** One field of an unchecked body, as `req.body?.name` reads it; each service checks what it reads. */
const field = (input: unknown, name: string) => (input as Record<string, any> | null | undefined)?.[name]

export async function logIntervention(s: Services, user: AuthUser, input: unknown, opts: WriteOpts<{ ids: string[]; loggedDate: string }> = {}) {
  const parsed = logSchema.safeParse(input)
  if (!parsed.success) return refuse(400, plainError(parsed.error, 'Check the form and try again.'))
  const b = { ...parsed.data, teamIds: [...new Set(parsed.data.teamIds)] }
  const st = await s.data.state()
  if (user.role === 'manager' && b.teamIds.length > 1) return refuse(400, 'Log one team at a time.')
  const scope = await s.scope(user)
  for (const t of b.teamIds) if (!scope.teamIds.has(t)) return refuse(403, 'This team is outside your scope.')
  const menu = await s.db.menuOption.findUnique({ where: { type: b.type } })
  // An option retired since the form opened is named, and the code tells the form to load the menu again, so it stops
  // offering the option and keeps everything else (B12).
  if (b.type !== 'Other' && (!menu || menu.status !== 'Active'))
    return refuse(400, menu ? `${menu.type} was retired, so teams can no longer log it. Choose another option or Other.` : 'Choose an active menu option or Other.', { code: 'OPTION_INACTIVE' })
  if (b.type === 'Other' && !b.otherName) return refuse(400, 'Give the "Other" entry a short name.')
  if (daysBetween(st.currentDate, b.startDate) > MAX_FUTURE_START_DAYS) return refuse(400, 'The start date can be at most 90 days ahead.')
  if (daysBetween(b.startDate, st.currentDate) > MAX_PAST_START_DAYS) return refuse(400, 'The start date can be at most a year in the past.')
  const loaded = new Set((await s.db.quarter.findMany({ where: { loaded: true } })).map((q) => q.id))
  const dues = checkInSchedule(b.startDate, st.currentDate, b.checkInWeeks, loaded)
  type Created = { id: string; teamId: string; earliestVerdictDate: string | null }
  let created: Created[] | null = []
  for (let attempt = 1; ; attempt++) {
    try {
      created = await s.db.$transaction(async (tx) => {
        // The lock the save's bump takes anyway, taken first, so an undone stop (H4) committed meanwhile is seen as running.
        if (!opts.dryRun) await tx.$queryRaw`SELECT id FROM "AppState" WHERE id = 1 FOR UPDATE`
        // One intervention per team, type, start, focus item and outcome: a double submit or a second entry for the same plan is refused.
        const same = await findDuplicate(tx, b)
        if (same) throw new Duplicate(same.id, same.teamId)
        if (opts.dryRun) return null
        const max = Math.max(1100, ...(await tx.intervention.findMany({ select: { id: true } })).map((x) => Number(x.id.slice(3))))
        // G6: one save for several teams is one rollout, named by its first new id on each entry; a one-team save has none.
        const batchId = b.teamIds.length > 1 ? `IL-${String(max + 1).padStart(4, '0')}` : null
        const out: Created[] = []
        for (const [i, teamId] of b.teamIds.entries()) {
          const id = `IL-${String(max + i + 1).padStart(4, '0')}`
          await tx.intervention.create({
            data: {
              id,
              teamId,
              type: b.type,
              otherName: b.type === 'Other' ? b.otherName! : null,
              playbookCategory: b.type === 'Other' ? null : b.type,
              focusItem: b.focusItem,
              outcome: b.outcome,
              startDate: b.startDate,
              loggedDate: st.currentDate,
              owner: b.owner,
              checkInWeeks: b.checkInWeeks,
              assessedFocusItem: b.focusItem,
              assessedOutcome: b.outcome,
              assessedStartDate: b.startDate,
              loggedById: user.id,
              loggedDuringUse: true,
              batchId,
            },
          })
          await tx.checkIn.createMany({ data: dues.map((dueDate, k) => ({ interventionId: id, number: k + 1, dueDate })) })
          out.push({ id, teamId, earliestVerdictDate: null })
        }
        await s.data.bump(tx, opts.epoch)
        return out
      })
      break
    } catch (e) {
      // The entry's id comes apart from the sentence too, so the form can link to it (B22).
      if (e instanceof Duplicate) return refuse(409, duplicateText(e.teamId, b.startDate, e.id), { code: 'DUPLICATE', interventionId: e.id })
      // Two saves at the same moment can pick the same next id: try again, and the check above then sees the other save.
      if (attempt < 4 && (e as { code?: string }).code === 'P2002') continue
      throw e
    }
  }
  // A Loopy card names the option's definition of done, as read here (contract section A: the registry reads no table).
  if (!created) return planned({}, { ...b, dues, definitionOfDone: b.type === 'Other' ? null : (menu?.definitionOfDone ?? null) })
  const entries = created
  const undo = { ids: entries.map((c) => c.id), loggedDate: st.currentDate }
  await opts.committed?.(undo)
  // The earliest verdict date comes from the assessment, by the preview's rule, so it is null when no verdict is
  // possible, and the reply says why (FR-02, B03).
  const engine = await s.data.engine()
  const dates = entries.map((c) => engine.verdictDate(engine.interventions.get(c.id)!, engine.assess(c.id)))
  entries.forEach((c, i) => (c.earliestVerdictDate = dates[i].date))
  for (const c of entries) {
    await s.audit(user.id, 'log intervention', c.id, { teamId: c.teamId, type: b.type })
    const audience = (await s.teamAudience(c.teamId)).filter((id) => id !== user.id)
    await s.notify(audience, 'logged', `${b.type === 'Other' ? `Other: ${b.otherName}` : b.type} was logged for ${teamName(c.teamId)}.`, `/interventions/${c.id}`)
  }
  return { ok: true as const, status: 201, body: { created: entries, reason: combineVerdictDates(dates).reason }, undo }
}

/** What Change it back restores (H2): the fields as they were, and the check-ins not yet due that the correction planned again. */
export type CorrectUndo = { id: string; appDate: string; restore: Record<string, unknown>; applied: Record<string, unknown>; schedule: { removed: { number: number; dueDate: string }[]; rebuiltAfter: number } | null; lastChange: number }

export async function correctIntervention(s: Services, user: AuthUser, id: string, input: unknown, opts: WriteOpts<CorrectUndo | null, Prisma.InterventionWhereInput> = {}) {
  const r = await correctEntries(s, user, [id], input, { ...opts, committed: opts.committed && ((undo) => opts.committed!(undo?.[0] ?? null)) })
  return r.ok && 'undo' in r ? { ...r, undo: r.undo?.[0] ?? null } : r
}

/**
 * One correction of the same fields on several entries, all or none in one transaction (H2: the entries of one log made
 * during use); the route corrects one. A dry run plans the first entry's values.
 */
export async function correctEntries(s: Services, user: AuthUser, ids: string[], input: unknown, opts: WriteOpts<CorrectUndo[] | null, Prisma.InterventionWhereInput> = {}) {
  const entries: Intervention[] = []
  for (const id of ids) {
    const found = await findScopedIntervention(s, user, id)
    if (!found.ok) return found
    entries.push(found.iv)
  }
  const parsed = correctSchema.safeParse(input)
  if (!parsed.success) return refuse(400, plainError(parsed.error, 'Check the changes.'))
  const st = await s.data.state()
  const { from, ...b } = parsed.data
  // Changes more than 14 days after logging never alter what is assessed (FR-03).
  const plans = []
  for (const iv of entries) {
    if (iv.stoppedDate) return refuse(409, 'A stopped intervention cannot be corrected.')
    if (b.startDate && daysBetween(st.currentDate, b.startDate) > MAX_FUTURE_START_DAYS) return refuse(400, 'The start date can be at most 90 days ahead.')
    // The Log form's limit as of the day the entry was logged, so a correction never gives it a start the form would have
    // refused, such as one years before the data (B05).
    if (b.startDate && daysBetween(b.startDate, iv.loggedDate) > MAX_PAST_START_DAYS) return refuse(400, `The start date can be at most a year before this intervention was logged (${formatDate(iv.loggedDate)}).`)
    if (b.otherName && iv.type !== 'Other') return refuse(400, 'Only "Other" entries have a name.')
    const locked = daysBetween(iv.loggedDate, st.currentDate) > LOCK_DAYS
    const data: Record<string, unknown> = {}
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    const changes: { field: string; oldValue: string; newValue: string; affectsAssessment: boolean }[] = []
    const fields: [keyof typeof b, string][] = [['focusItem', 'assessedFocusItem'], ['outcome', 'assessedOutcome'], ['startDate', 'assessedStartDate'], ['owner', ''], ['checkInWeeks', ''], ['otherName', '']]
    for (const [field, assessed] of fields) {
      const next = b[field]
      if (next === undefined) continue
      before[field] = iv[field as keyof typeof iv]
      after[field] = next
      if (String(next) === String(iv[field as keyof typeof iv])) continue
      data[field] = next
      const affects = !!assessed && !locked
      if (affects) data[assessed] = next
      changes.push({ field, oldValue: String(iv[field as keyof typeof iv]), newValue: String(next), affectsAssessment: affects })
    }
    plans.push({ iv, locked, data, before, after, changes })
  }
  if (opts.dryRun) return planned(plans[0].before, plans[0].after)
  const changing = plans.filter((p) => p.changes.length)
  if (!changing.length) {
    await opts.committed?.(null)
    return { ok: true as const, status: 200, body: { changed: 0 }, undo: null }
  }
  const { iv, locked, changes } = changing[0]
  // A result that is not reportable shows no measures, exploratory ones included (engine.ts), and a locked correction
  // never changes what is assessed, so it stays not reportable: its note promises no exploratory measures (D178).
  const measureKept = locked && changes.some((c) => c.field === 'focusItem' || c.field === 'outcome')
  const showsExploratory = measureKept && (await s.data.engine()).assess(iv.id).state !== 'not-reportable'
  // The change history shows its dates beside the app's date, so each step is stamped on the app's clock (UX-04).
  const changedAt = onAppDate(st.currentDate)
  // Compared only on the fields this correction changes (I1).
  const guarded = !!(opts.from ?? from)
  let undo: CorrectUndo[]
  try {
    undo = await s.db.$transaction(async (tx) => {
      await s.data.lock(tx)
      const done: CorrectUndo[] = []
      for (const p of changing) {
        const guard = opts.from ?? (from && Object.fromEntries(Object.entries(from).filter(([k]) => k in p.data)))
        // Only while it is running and still as the screen showed it: a stop or a correction since the read above wins, and
        // no schedule is rebuilt for it.
        if (!(await tx.intervention.updateMany({ where: { ...guard, id: p.iv.id, stoppedDate: null, removedDate: null }, data: p.data })).count) throw new AlreadyStopped()
        await tx.interventionChange.createMany({ data: p.changes.map((c) => ({ interventionId: p.iv.id, changedById: user.id, kind: 'correct', changedAt, ...c })) })
        let rebuilt: CorrectUndo['schedule'] = null
        // A correction re-plans only check-ins not yet due: those due before the app's date stay as they are, recorded,
        // late or missed (FR-03), and the new schedule starts no earlier than that date, so a correction never makes a
        // check-in overdue at once (home-1). It still follows the start date that is assessed, so a correction after the
        // lock never moves it.
        if (b.checkInWeeks !== undefined || (b.startDate !== undefined && !p.locked)) {
          const loaded = new Set((await tx.quarter.findMany({ where: { loaded: true } })).map((q) => q.id))
          const open = { interventionId: p.iv.id, recordedDate: null, dueDate: { gte: st.currentDate } }
          const removed = await tx.checkIn.findMany({ where: open, select: { number: true, dueDate: true } })
          await tx.checkIn.deleteMany({ where: open })
          const kept = await tx.checkIn.findMany({ where: { interventionId: p.iv.id }, select: { number: true, dueDate: true } })
          const lastDue = kept.reduce((last, c) => (c.dueDate > last ? c.dueDate : last), '')
          const lastNumber = Math.max(0, ...kept.map((c) => c.number))
          const scheduleStart = p.locked ? p.iv.assessedStartDate : (b.startDate ?? p.iv.startDate)
          const dues = checkInSchedule(scheduleStart, p.iv.loggedDate, b.checkInWeeks ?? p.iv.checkInWeeks, loaded).filter((d) => d >= st.currentDate && d > lastDue)
          await tx.checkIn.createMany({ data: dues.map((dueDate, k) => ({ interventionId: p.iv.id, number: lastNumber + k + 1, dueDate })) })
          rebuilt = { removed, rebuiltAfter: lastNumber }
        }
        // The history's newest step, so Change it back can tell any later change apart.
        const lastChange = (await tx.interventionChange.findFirstOrThrow({ where: { interventionId: p.iv.id }, orderBy: { id: 'desc' }, select: { id: true } })).id
        done.push({ id: p.iv.id, appDate: st.currentDate, restore: Object.fromEntries(Object.keys(p.data).map((k) => [k, p.iv[k as keyof Intervention]])), applied: p.data, schedule: rebuilt, lastChange })
      }
      await s.data.bump(tx, opts.epoch)
      return done
    })
  } catch (e) {
    if (!(e instanceof AlreadyStopped)) throw e
    // A removal landing since the read (H3) reads as a change, as a stale screen's does.
    const removed = !guarded && (await s.db.intervention.count({ where: { id: { in: ids }, removedDate: { not: null } } }))
    return refuse(409, guarded || removed ? 'This intervention changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.' : 'A stopped intervention cannot be corrected.')
  }
  await opts.committed?.(undo)
  for (const p of changing) await s.audit(user.id, 'correct intervention', p.iv.id, p.changes)
  // The note names only what the assessment keeps (a check-in interval, owner or name is never assessed), and promises
  // exploratory measures only for a focus item or outcome, the only changes shown as exploratory (client-a-5, FR-03).
  // It names the assessed value, which an earlier locked correction may have left behind, and a change back to that
  // value keeps nothing apart from the entry (client-a-5 check).
  const assessed: Record<string, string> = { focusItem: iv.assessedFocusItem, outcome: iv.assessedOutcome, startDate: iv.assessedStartDate }
  const notAssessed = changes.filter((c) => !c.affectsAssessment && ['focusItem', 'outcome', 'startDate'].includes(c.field) && c.newValue !== assessed[c.field])
  return {
    ok: true as const,
    status: 200,
    body: {
      changed: changing.reduce((n, p) => n + p.changes.length, 0),
      locked,
      note: locked && notAssessed.length
        ? lockNote(
            notAssessed.map((c) => (c.field === 'startDate' ? 'start date' : measureName(assessed[c.field]))),
            showsExploratory && notAssessed.some((c) => c.field !== 'startDate'),
          )
        : null,
    },
    undo,
  }
}

/**
 * H2: the entries of the one log made during use that `id` belongs to (same person, logged date, type, name, start, focus
 * item and outcome), in the asker's scope, by id; none for an entry from the original data.
 */
export async function logEntries(s: Services, user: AuthUser, id: string) {
  const iv = await s.db.intervention.findUnique({ where: { id } })
  if (!iv?.loggedDuringUse) return []
  const scope = await s.scope(user)
  const rows = await s.db.intervention.findMany({ where: { loggedDuringUse: true, removedDate: null, loggedById: iv.loggedById, loggedDate: iv.loggedDate, type: iv.type, otherName: iv.otherName, startDate: iv.startDate, focusItem: iv.focusItem, outcome: iv.outcome }, orderBy: { id: 'asc' } })
  return rows.filter((r) => scope.teamIds.has(r.teamId)).map((r) => r.id)
}

/** H2's Change it back refusals and reply (new copy, decisions.md S7b). */
export const CHANGE_BACK_TEXT = {
  notToday: (today: string) => `Only corrections saved on the current date (${formatDate(today)}) can be changed back.`,
  changed: 'This entry changed after the correction, so it can no longer be changed back. Reload the page to see it as it is now.',
  recorded: 'A check-in the correction planned was recorded since, so the correction can no longer be changed back.',
  done: (ids: string[]) => `Changed back: ${ids.join(', ')} ${ids.length > 1 ? 'have their' : 'has its'} earlier values again. The change history keeps both steps.`,
}

/**
 * Change it back (H2): a correction saved on the current app date, while every value it wrote is still in place, nothing
 * was changed on the entry since and no check-in it planned was recorded. One conditional transaction puts back the
 * earlier values and the check-ins not yet due it planned again; the history keeps both steps, each a correction.
 */
export async function undoCorrect(s: Services, user: AuthUser, undos: CorrectUndo[], opts: WriteOpts<null> = {}) {
  for (const u of undos) {
    const found = await findScopedIntervention(s, user, u.id)
    if (!found.ok) return found
  }
  const st = await s.data.state()
  if (undos.some((u) => u.appDate !== st.currentDate)) return refuse(409, CHANGE_BACK_TEXT.notToday(st.currentDate), { interventionId: undos[0].id })
  const changedAt = onAppDate(st.currentDate)
  try {
    await s.db.$transaction(async (tx) => {
      // First, so a correction that commits while this waits is seen by the check below: a statement waiting on the entry's
      // row would re-read the row alone, never the change history its subquery reads (server-3).
      await s.data.lock(tx)
      for (const u of undos) {
        if (!(await tx.intervention.updateMany({ where: { ...u.applied, id: u.id, stoppedDate: null, removedDate: null, changes: { none: { id: { gt: u.lastChange } } } }, data: u.restore })).count) throw new AlreadyStopped(CHANGE_BACK_TEXT.changed)
        if (u.schedule) {
          const rebuilt = { interventionId: u.id, number: { gt: u.schedule.rebuiltAfter } }
          // Delete, then look: an answer recorded before the delete stays and refuses; one sent after it finds no row.
          await tx.checkIn.deleteMany({ where: { ...rebuilt, recordedDate: null } })
          if (await tx.checkIn.count({ where: rebuilt })) throw new AlreadyStopped(CHANGE_BACK_TEXT.recorded)
          await tx.checkIn.createMany({ data: u.schedule.removed.map((c) => ({ interventionId: u.id, number: c.number, dueDate: c.dueDate })) })
        }
        const fields = Object.keys(u.applied).filter((k) => !k.startsWith('assessed'))
        await tx.interventionChange.createMany({ data: fields.map((field) => ({ interventionId: u.id, changedById: user.id, kind: 'correct', field, oldValue: String(u.applied[field]), newValue: String(u.restore[field]), affectsAssessment: `assessed${field[0].toUpperCase()}${field.slice(1)}` in u.applied, changedAt })) })
      }
      await s.data.bump(tx, opts.epoch)
    })
  } catch (e) {
    if (!(e instanceof AlreadyStopped)) throw e
    return refuse(409, e.message, { interventionId: undos[0].id })
  }
  await opts.committed?.(null)
  for (const u of undos) await s.audit(user.id, 'undo correct intervention', u.id, { restore: u.restore })
  return { ok: true as const, status: 200, body: { message: CHANGE_BACK_TEXT.done(undos.map((u) => u.id)) }, undo: null }
}

export async function stopIntervention(s: Services, user: AuthUser, id: string, input: unknown, opts: WriteOpts<null> = {}) {
  const found = await findScopedIntervention(s, user, id)
  if (!found.ok) return found
  const { iv } = found
  if (iv.stoppedDate) return refuse(409, 'This intervention is already stopped.')
  const st = await s.data.state()
  // Check-ins end at a stop or when the final verdict's quarter arrives, whichever comes first (FR-03, D22), as the
  // check-in routes check: a later stop would take back a final verdict and change other results (home-4).
  const engine = await s.data.engine()
  const raw = engine.interventions.get(iv.id)
  if (raw && engine.endDate(raw) <= st.currentDate) return refuse(409, 'Check-ins ended when the fourth after quarter arrived, so this intervention can no longer be stopped.')
  // No date means today; a date that is sent but cannot be read is refused, never taken as today (api-8).
  const sent = field(input, 'stoppedDate')
  if (sent !== undefined && sent !== null && !isIsoDate(sent)) return refuse(400, 'Choose a stop date.')
  const date: string = typeof sent === 'string' ? sent : st.currentDate
  if (date > st.currentDate || date < iv.startDate) return refuse(400, 'The stop date must be between the start date and today.')
  if (opts.dryRun) return planned({ stoppedDate: iv.stoppedDate }, { stoppedDate: date })
  try {
    await s.db.$transaction(async (tx) => {
      await s.data.lock(tx)
      // Only a running intervention whose start (perhaps corrected since the read above) is not after the stop date.
      if (!(await tx.intervention.updateMany({ where: { id: iv.id, stoppedDate: null, removedDate: null, startDate: { lte: date } }, data: { stoppedDate: date } })).count) throw new AlreadyStopped()
      // Kept on the stop's own row with its real time, so an undo today restores exactly these (H4).
      const open = { interventionId: iv.id, recordedDate: null, dueDate: { gt: date } }
      const found = await tx.checkIn.findMany({ where: open, select: { number: true, dueDate: true }, orderBy: { number: 'asc' } })
      await tx.checkIn.deleteMany({ where: open })
      // Only the rows really gone: one recorded between the read and the delete stays, so an undo never adds it twice.
      const left = new Set((await tx.checkIn.findMany({ where: { interventionId: iv.id, number: { in: found.map((c) => c.number) } }, select: { number: true } })).map((c) => c.number))
      const rows = found.filter((c) => !left.has(c.number))
      await tx.interventionChange.create({ data: { interventionId: iv.id, changedById: user.id, kind: 'stop', field: 'stoppedDate', oldValue: null, newValue: date, affectsAssessment: true, changedAt: onAppDate(st.currentDate), removedCheckIns: { rows, at: new Date().toISOString() } } })
      await s.data.bump(tx, opts.epoch)
    })
  } catch (e) {
    if (e instanceof AlreadyStopped) return refuse(409, 'This intervention is already stopped, or its start date changed. Reload it and try again.')
    throw e
  }
  await opts.committed?.(null)
  await s.audit(user.id, 'stop intervention', iv.id, { date })
  return { ok: true as const, status: 200, body: { stoppedDate: date, message: `Stopped on ${formatDate(date)}. Check-ins end here.` }, undo: null }
}

/** H4's refusals and reply (new copy, decisions.md S7b). */
export const STOP_UNDO_TEXT = {
  notStopped: 'This intervention is not stopped.',
  noRecord: 'This stop came with the original data or was saved before stops kept their check-ins, so it cannot be undone here.',
  notToday: (today: string) => `Only stops saved on the current date (${formatDate(today)}) can be undone.`,
  ended: 'Check-ins ended when the fourth after quarter arrived, so this stop can no longer be undone.',
  loggedAgain: (id: string) => `The same intervention was logged again since the stop (${id}), so the stop can no longer be undone.`,
  summary: 'A leadership summary was frozen after the stop, so the stop can no longer be undone.',
  changed: 'This stop was already undone or changed. Reload the page to see the intervention as it is now.',
  checkIns: (removed: number, overdue: number) => `${removed ? 'Its later check-ins come back' : 'No check-ins come back'}${overdue ? `, and ${overdue === 1 ? 'its overdue one' : `its ${overdue} overdue ones`} can be recorded again` : ''}.`,
}

/**
 * Undo a stop (H4), by anyone with the team in scope, as an answer recorded today can be (D38): only a stop saved in the
 * app on the current app date with its kept record, while check-ins would still be open, never one from the original data,
 * and not once the same plan was logged again or a leadership summary of its unit was approved since. One conditional transaction
 * clears the stop date, restores exactly the check-ins the stop removed and adds a "Stop undone" step to the history.
 */
export async function undoStop(s: Services, user: AuthUser, id: string, opts: WriteOpts<null> = {}) {
  const found = await findScopedIntervention(s, user, id)
  if (!found.ok) return found
  const { iv } = found
  const no = (error: string, extra?: { interventionId: string }) => refuse(409, error, extra)
  if (!iv.stoppedDate) return no(STOP_UNDO_TEXT.notStopped)
  const st = await s.data.state()
  const last = await s.db.interventionChange.findFirst({ where: { interventionId: iv.id, field: 'stoppedDate' }, orderBy: { id: 'desc' } })
  const kept = last?.kind === 'stop' && last.newValue === iv.stoppedDate ? (last.removedCheckIns as { rows: { number: number; dueDate: string }[]; at: string } | null) : null
  if (!last || !kept) return no(STOP_UNDO_TEXT.noRecord)
  if (last.changedAt.toISOString().slice(0, 10) !== st.currentDate) return no(STOP_UNDO_TEXT.notToday(st.currentDate))
  const engine = await s.data.engine()
  const raw = engine.interventions.get(iv.id)
  if (raw && engine.endDate({ ...raw, stoppedDate: null }) <= st.currentDate) return no(STOP_UNDO_TEXT.ended)
  const unit = engine.teams.get(iv.teamId)?.unitName
  /** What happened since the stop, read on `db`: the write reads it again inside its transaction, under the AppState lock. */
  const since = async (db: Prisma.TransactionClient) => {
    // The duplicate check skips stopped entries, so the same plan may have been logged again since the stop.
    const again = await findDuplicate(db, { teamIds: [iv.teamId], type: iv.type, otherName: iv.otherName, startDate: iv.startDate, focusItem: iv.focusItem, outcome: iv.outcome, except: iv.id })
    if (again) return no(STOP_UNDO_TEXT.loggedAgain(again.id), { interventionId: again.id })
    // A summary of the entry's unit approved since may rest on the stop. Real time on both sides: approval sets updatedAt and
    // the stop keeps its own, as the app clock's stamps (the example summary's noon) cannot be compared to the hour.
    const approved = await db.leadershipSummary.findMany({ where: { status: 'Approved', updatedAt: { gt: new Date(kept.at) } }, select: { unitIds: true } })
    return approved.some((x) => (JSON.parse(x.unitIds) as string[]).includes(unit!)) ? no(STOP_UNDO_TEXT.summary) : null
  }
  if (opts.dryRun) {
    const blocked = await since(s.db)
    if (blocked) return blocked
    const team = engine.teams.get(iv.teamId)?.name ?? `Team ${iv.teamId}`
    // An "Other" entry's name is someone's typed text, so a title names it by its id alone (I2).
    const title = `${iv.id}, ${iv.type === 'Other' ? 'an Other entry' : iv.type} on ${team}`
    const overdue = kept.rows.filter((c) => c.dueDate < st.currentDate).length
    return planned({ stoppedDate: iv.stoppedDate }, { stoppedDate: null }, { target: `stop:${iv.id}`, teams: [iv.teamId], title, form: `/interventions/${iv.id}`, notes: [STOP_UNDO_TEXT.checkIns(kept.rows.length, overdue)] })
  }
  try {
    await s.db.$transaction(async (tx) => {
      // A log takes this lock before its duplicate check, and an approval holds it until it commits, so neither lands unseen
      // between this read and the commit: whichever comes second sees the other. So does a quarter add or a reset: one
      // since the checks above moved the epoch (and the app's date), and the stop is no longer today's. Taken first, as
      // every write takes it (server-2).
      const [now] = await tx.$queryRaw<{ currentDate: string; actionEpoch: number }[]>`SELECT "currentDate", "actionEpoch" FROM "AppState" WHERE id = 1 FOR UPDATE`
      if (now.actionEpoch !== st.actionEpoch) throw new Blocked(no(STOP_UNDO_TEXT.notToday(now.currentDate)))
      // Only while it is stopped on that date and the stop is still its latest stop step, so two undos sent at once act once;
      // a later step of another kind (a category) leaves it open, as the dry run does.
      if (!(await tx.intervention.updateMany({ where: { id: iv.id, stoppedDate: iv.stoppedDate, removedDate: null, changes: { none: { field: 'stoppedDate', id: { gt: last.id } } } }, data: { stoppedDate: null } })).count) throw new AlreadyStopped()
      const blocked = await since(tx)
      if (blocked) throw new Blocked(blocked)
      await tx.checkIn.createMany({ data: kept.rows.map((c) => ({ interventionId: iv.id, number: c.number, dueDate: c.dueDate })) })
      await tx.interventionChange.create({ data: { interventionId: iv.id, changedById: user.id, kind: 'unstop', field: 'stoppedDate', oldValue: iv.stoppedDate, newValue: null, affectsAssessment: true, changedAt: onAppDate(st.currentDate) } })
      await s.data.bump(tx, opts.epoch)
    })
  } catch (e) {
    if (e instanceof AlreadyStopped) return no(STOP_UNDO_TEXT.changed)
    if (e instanceof Blocked) return e.refused
    throw e
  }
  await opts.committed?.(null)
  await s.audit(user.id, 'undo stop intervention', iv.id, { date: iv.stoppedDate })
  const what = `${typeLabel(iv)} on ${engine.teams.get(iv.teamId)?.name ?? `Team ${iv.teamId}`}`
  return { ok: true as const, status: 200, body: { message: `Stop undone: ${what} (${iv.id}) runs again; its history shows both steps.` }, undo: null }
}

export async function categorizeIntervention(s: Services, user: AuthUser, id: string, input: unknown, opts: WriteOpts<{ changeId: number }, { playbookCategory: string | null }> = {}) {
  const found = await findScopedIntervention(s, user, id)
  if (!found.ok) return found
  const { iv } = found
  if (iv.type !== 'Other') return refuse(400, 'Only "Other" entries are categorized.')
  const menu = await s.db.menuOption.findUnique({ where: { type: String(field(input, 'category') ?? '') } })
  if (!menu) return refuse(400, 'Choose a menu type.')
  // The category the screen showed when this one was chosen, null while the entry waited (UX-11). A screen from before
  // sends none, and expects the category read here.
  const sent = field(input, 'from')
  if (sent !== undefined && sent !== null && typeof sent !== 'string') return refuse(400, 'Choose a menu type.')
  const from: string | null = opts.from ? opts.from.playbookCategory : sent === undefined ? iv.playbookCategory : sent
  if (from === menu.type) return refuse(400, `This entry is already categorized as ${menu.type}.`)
  const changed = 'The category of this entry changed meanwhile. Reload the page to see it as it is now.'
  if (opts.dryRun) {
    // The write below lands only over the category `from` names, so a plan is refused here as that write would be (G3).
    if (iv.playbookCategory !== from) return refuse(409, changed)
    const team = (await s.db.team.findUniqueOrThrow({ where: { id: iv.teamId } })).name
    const name = iv.otherName ?? 'Unnamed entry'
    // A name is a value, so it stays out of the title (contract section A); Menu's own question and sentence (D51, D27).
    return planned(
      { playbookCategory: iv.playbookCategory },
      { playbookCategory: menu.type, name, description: menu.description, definitionOfDone: menu.definitionOfDone },
      { target: `categorize:${iv.id}`, teams: [iv.teamId], title: `Other entry on ${team}`, form: `/menu?entry=${iv.id}`, notes: [categorizeText(name, menu.type, iv.loggedDuringUse)] },
    )
  }
  const st = await s.data.state()
  // Only while the entry still has that category, so two categorizations sent at once, or one from a stale tab, never
  // stack: the later one is refused, and Undo always has its own step to take back. The change is saved in the same
  // transaction, and its id is what Undo names (UX-11).
  const changeId = await s.db.$transaction(async (tx) => {
    await s.data.lock(tx)
    const { count } = await tx.intervention.updateMany({ where: { id: iv.id, playbookCategory: from, removedDate: null }, data: { playbookCategory: menu.type } })
    if (!count) return null
    const change = await tx.interventionChange.create({ data: { interventionId: iv.id, changedById: user.id, kind: 'categorize', field: 'playbookCategory', oldValue: from, newValue: menu.type, affectsAssessment: false, changedAt: onAppDate(st.currentDate) } })
    await s.data.bump(tx, opts.epoch)
    return change.id
  })
  if (changeId === null) return refuse(409, changed)
  await opts.committed?.({ changeId })
  await s.audit(user.id, 'categorize other entry', iv.id, { category: menu.type })
  return { ok: true as const, status: 200, body: { category: menu.type, changeId }, undo: { changeId } }
}

// A category set by mistake can be undone (R-15): the entry gets back the category it had before, which for a
// first category means waiting again and leaving the playbook. Categories from the original data have no change
// to undo. Like the category itself, the step joins the change history; no verdict depends on it.
export async function categorizeUndo(s: Services, user: AuthUser, id: string, input: unknown, opts: WriteOpts<null> = {}) {
  const found = await findScopedIntervention(s, user, id)
  if (!found.ok) return found
  const { iv } = found
  if (iv.type !== 'Other') return refuse(400, 'Only "Other" entries are categorized.')
  // The change a screen made, as categorizing returned it (UX-11): Undo takes back only that change, never a later one
  // made elsewhere. A screen from before names none, and takes back the latest change, as before.
  const changeId = field(input, 'changeId') ?? null
  if (changeId !== null && !(Number.isInteger(changeId) && changeId > 0)) return refuse(400, 'Name the category change to undo.')
  const current = iv.playbookCategory
  if (!current) return refuse(409, 'This entry is not categorized, so there is nothing to undo.')
  const last = await s.db.interventionChange.findFirst({ where: { interventionId: iv.id, field: 'playbookCategory' }, orderBy: { id: 'desc' } })
  if (!last) return refuse(409, 'This category came with the original data, so it cannot be undone here.')
  const undone = 'The latest category change was already undone.'
  if ((changeId !== null && last.id !== changeId) || last.kind !== 'categorize' || last.newValue !== current) return refuse(409, undone)
  const previous = last.oldValue
  if (opts.dryRun) return planned({ playbookCategory: current }, { playbookCategory: previous })
  const st = await s.data.state()
  const changed = await s.db.$transaction(async (tx) => {
    await s.data.lock(tx)
    // Only while the entry still has the category being undone and that change is still the latest, so two undos sent
    // at once take back one step, and a change undone and made again since it was read is never taken back (UX-11).
    const { count } = await tx.intervention.updateMany({ where: { id: iv.id, playbookCategory: current, removedDate: null, changes: { none: { field: 'playbookCategory', id: { gt: last.id } } } }, data: { playbookCategory: previous } })
    if (!count) return false
    await tx.interventionChange.create({ data: { interventionId: iv.id, changedById: user.id, kind: 'uncategorize', field: 'playbookCategory', oldValue: current, newValue: previous, affectsAssessment: false, changedAt: onAppDate(st.currentDate) } })
    await s.data.bump(tx, opts.epoch)
    return true
  })
  if (!changed) return refuse(409, undone)
  await opts.committed?.(null)
  await s.audit(user.id, 'undo categorize other entry', iv.id, { from: current, to: previous })
  const team = (await s.db.team.findUnique({ where: { id: iv.teamId } }))?.name ?? `Team ${iv.teamId}`
  const name = iv.otherName ?? 'This entry'
  return {
    ok: true as const,
    status: 200,
    body: {
      category: previous,
      message: previous ? `Undone: ${name} on ${team} is categorized as ${previous} again.` : `Undone: ${name} on ${team} is no longer categorized as ${current}. It is waiting to be categorized again.`,
    },
    undo: null,
  }
}

export async function recordCheckIn(s: Services, user: AuthUser, id: number, input: unknown, opts: WriteOpts<{ id: number; recordedById: number }> = {}) {
  const response = field(input, 'response')
  if (!CHECK_IN_RESPONSES.includes(response)) return refuse(400, 'Choose Done as planned, Partly done or Not done.')
  const c = isRowId(id) ? await s.db.checkIn.findUnique({ where: { id }, include: { intervention: { include: { team: true } } } }) : null
  if (!c) return refuse(404, 'No check-in with that id.')
  if (!(await teamInScope(s, user, c.intervention.teamId))) return refuse(403, 'This check-in is outside your teams.')
  const st = await s.data.state()
  if (c.recordedDate && c.recordedDate <= st.currentDate) return refuse(409, 'This check-in is already recorded.')
  if (c.intervention.stoppedDate) return refuse(409, 'Check-ins ended when the intervention stopped.')
  const engine = await s.data.engine()
  const raw = engine.interventions.get(c.interventionId)
  if (raw && engine.endDate(raw) <= st.currentDate) return refuse(409, 'Check-ins ended with the final verdict.')
  if (c.dueDate > addDays(st.currentDate, 14)) return refuse(400, 'This check-in is not due yet.')
  if (opts.dryRun) return planned({ recordedDate: c.recordedDate, response: c.response, recordedById: c.recordedById }, { recordedDate: st.currentDate, response, recordedById: user.id }, { target: `check-in:${id}`, teams: [c.intervention.teamId], title: `Check-in ${c.number} for ${c.interventionId} on ${c.intervention.team.name}`, form: `/check-ins?intervention=${c.interventionId}`, notes: isLate(c.dueDate, st.currentDate, true) ? [`Counts, but marked late: more than ${LATE_DAYS} days past due.`] : [] })
  // Only while the check-in is still open, so of two answers sent at once (two tabs, a resent request) one is recorded.
  const open = { OR: [{ recordedDate: null }, { recordedDate: { gt: st.currentDate } }] }
  const recorded = await s.db.$transaction(async (tx) => {
    await s.data.lock(tx)
    const { count } = await tx.checkIn.updateMany({ where: { id, ...open, intervention: { removedDate: null } }, data: { recordedDate: st.currentDate, response, recordedById: user.id } })
    if (!count) return false
    await s.data.bump(tx, opts.epoch)
    return true
  })
  if (!recorded) return refuse(409, 'This check-in is already recorded.')
  const undo = { id, recordedById: user.id }
  await opts.committed?.(undo)
  await s.audit(user.id, 'record check-in', c.interventionId, { number: c.number, response })
  const late = isLate(c.dueDate, st.currentDate, true)
  // The confirmation names what was recorded, so a tap on the wrong row is noticed (R-02).
  const what = `${response} for ${typeLabel(c.intervention)} on ${c.intervention.team.name}`
  return { ok: true as const, status: 200, body: { recordedDate: st.currentDate, late, message: late ? `Recorded: ${what}. It counts, and is marked late because it is more than 7 days past due.` : `Recorded on time: ${what}.` }, undo }
}

// A check-in recorded by mistake can be undone until the next quarter's results move the current date on;
// the earlier answer stays in the intervention's change history (FR-03), and completion is reassessed.
export async function undoCheckIn(s: Services, user: AuthUser, id: number, opts: WriteOpts<{ response: string | null }, { response: string | null; recordedById: number }> = {}) {
  const c = isRowId(id) ? await s.db.checkIn.findUnique({ where: { id }, include: { intervention: { include: { team: true } } } }) : null
  if (!c) return refuse(404, 'No check-in with that id.')
  if (!(await teamInScope(s, user, c.intervention.teamId))) return refuse(403, 'This check-in is outside your teams.')
  const st = await s.data.state()
  if (!c.recordedDate || c.recordedDate > st.currentDate) return refuse(409, 'This check-in is not recorded.')
  // Only answers recorded in ImpactLoop on the current date; earlier ones may already stand behind a verdict.
  if (c.recordedDate !== st.currentDate || c.recordedById === null) return refuse(409, `Only check-ins recorded on the current date (${formatDate(st.currentDate)}) can be undone.`)
  if (c.intervention.stoppedDate) return refuse(409, 'Check-ins ended when the intervention stopped.')
  const engine = await s.data.engine()
  const raw = engine.interventions.get(c.interventionId)
  if (raw && engine.endDate(raw) <= st.currentDate) return refuse(409, 'Check-ins ended with the final verdict.')
  if (opts.dryRun) return planned({ recordedDate: c.recordedDate, response: c.response, recordedById: c.recordedById }, { recordedDate: null, response: null, recordedById: null })
  const undone = await s.db.$transaction(async (tx) => {
    await s.data.lock(tx)
    // Only while the check-in still holds the answer being undone, so two undos sent at once take back one answer,
    // and a late one never clears a different answer. A confirmed Loopy action names the answer and recorder it wrote (`from`).
    const { count } = await tx.checkIn.updateMany({ where: { id, recordedDate: st.currentDate, intervention: { removedDate: null }, ...(opts.from ?? { response: c.response, recordedById: { not: null } }) }, data: { recordedDate: null, response: null, recordedById: null } })
    if (!count) return false
    await tx.interventionChange.create({ data: { interventionId: c.interventionId, changedById: user.id, kind: 'check-in', field: `Check-in ${c.number}`, oldValue: c.response, newValue: null, affectsAssessment: true, changedAt: onAppDate(st.currentDate) } })
    await s.data.bump(tx, opts.epoch)
    return true
  })
  if (!undone) return refuse(409, 'This answer was already undone or changed. Reload the page to see the check-in as it is now.')
  const undo = { response: c.response }
  await opts.committed?.(undo)
  await s.audit(user.id, 'undo check-in', c.interventionId, { number: c.number, response: c.response })
  return { ok: true as const, status: 200, body: { message: `Undone: ${c.response} for ${typeLabel(c.intervention)} on ${c.intervention.team.name} is no longer recorded.` }, undo }
}

export async function addMenuOption(s: Services, user: AuthUser, input: unknown, opts: WriteOpts<null> = {}) {
  const parsed = menuBody.required({ type: true }).safeParse(input)
  if (!parsed.success) return refuse(400, plainError(parsed.error, 'Check the menu option.', MENU_FIELDS))
  if (parsed.data.type.toLowerCase() === 'other') return refuse(400, '"Other" is always available and cannot be added.')
  // G7: a name, never markup or a person. A name can never change (D25), so this is its only check.
  if (!OTHER_NAME_PATTERN.test(parsed.data.type)) return refuse(400, NAME_REFUSALS.characters)
  if ((await peoplePatterns(s)).some((p) => p.test(parsed.data.type))) return refuse(400, NAME_REFUSALS.person)
  const names = (await s.db.menuOption.findMany({ select: { type: true } })).map((m) => m.type.toLowerCase())
  if (names.includes(parsed.data.type.toLowerCase())) return refuse(409, 'A menu option with that name exists.')
  if (opts.dryRun) return planned({}, parsed.data)
  const max = await s.db.menuOption.aggregate({ _max: { sortOrder: true } })
  // Two adds of one name at once: the database's unique name decides, and the second gets the same 409 as above. The
  // playbook lists every menu type, so Ask's stored playbook answers (keyed by the data revision) are out of date.
  const m = await s.db
    .$transaction(async (tx) => {
      await s.data.lock(tx)
      const added = await tx.menuOption.create({ data: { ...parsed.data, status: 'Active', sortOrder: (max._max.sortOrder ?? 0) + 1, updatedById: user.id } })
      await s.data.bump(tx, opts.epoch)
      return added
    })
    .catch((e: { code?: string }) => {
      if (e.code === 'P2002') return null
      throw e
    })
  if (!m) return refuse(409, 'A menu option with that name exists.')
  await opts.committed?.(null)
  await s.audit(user.id, 'add menu option', m.type)
  return { ok: true as const, status: 201, body: m, undo: null }
}

type MenuEditUndo = { id: number; input: Record<string, unknown>; from: Record<string, unknown> }

export async function editMenuOption(s: Services, user: AuthUser, id: number, input: unknown, opts: WriteOpts<MenuEditUndo, Prisma.MenuOptionWhereInput> = {}) {
  const existing = isRowId(id) ? await s.db.menuOption.findUnique({ where: { id } }) : null
  if (!existing) return refuse(404, 'No menu option with that id.')
  // `from`: the fields a change edits as the screen showed them. A screen from before sends none, and its change is saved
  // over whatever the option holds.
  const shown = z.object({ description: z.string(), definitionOfDone: z.string(), focusItem: z.string(), outcome: z.string() }).partial()
  const parsed = menuBody.partial().extend({ status: z.enum(['Active', 'Retired']).optional(), from: shown.optional() }).safeParse(input)
  if (!parsed.success) return refuse(400, plainError(parsed.error, 'Check the menu option.', MENU_FIELDS))
  const { type, from, ...rest } = parsed.data
  if (type !== undefined && type !== existing.type) return refuse(400, 'An option keeps its name, so past entries stay attached to it. Retire it and add a new option instead.')
  if (!Object.keys(rest).length) return refuse(400, 'Change at least one field.')
  const before = Object.fromEntries(Object.keys(rest).map((k) => [k, existing[k as keyof typeof existing]]))
  if (opts.dryRun) return planned(before, rest)
  // Past entries keep their own focus item and outcome, so editing the menu never alters them. The change is saved only
  // while each field still holds what the screen showed, so an edit from a stale tab never overwrites one saved
  // meanwhile, in another tab or by someone else (B08, as categorizing does, UX-11).
  const saved = await s.db.$transaction(async (tx) => {
    await s.data.lock(tx)
    const { count } = await tx.menuOption.updateMany({ where: { ...(opts.from ?? from), id }, data: { ...rest, updatedById: user.id } })
    if (!count) return false
    await s.data.bump(tx, opts.epoch)
    return true
  })
  if (!saved) return refuse(409, `${existing.type} changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.`)
  const undo = { id, input: before, from: rest }
  await opts.committed?.(undo)
  const m = await s.db.menuOption.findUniqueOrThrow({ where: { id } })
  await s.audit(user.id, parsed.data.status === 'Retired' ? 'retire menu option' : 'edit menu option', m.type)
  return { ok: true as const, status: 200, body: m, undo }
}

const previewBody = z.object({
  startDate: z.string().refine(isIsoDate),
  focusItem,
  outcome: outcome.optional(),
  teamIds: z.array(z.string().regex(/^[A-Z]{1,2}$/)).max(MAX_LOG_TEAMS).optional(),
  // H1: with the type (and an Other entry's name), the save's own duplicate match runs before Save.
  type: z.string().min(1).max(60).optional(),
  otherName: z.string().max(60).optional(),
})

/** What a log of this plan would get (FR-02, F13, H1): the Log form's preview and Loopy's log card read the same one. */
export async function previewLog(s: Services, user: AuthUser, body: z.infer<typeof previewBody>): Promise<PreviewDto> {
  const { startDate, focusItem: focus } = body
  const st = await s.data.state()
  const loaded = new Set((await s.db.quarter.findMany({ where: { loaded: true } })).map((q) => q.id))
  const plan = planQuarters(startDate, loaded)
  const engine = await s.data.engine()
  const scope = await s.scope(user)
  const chosen = (body.teamIds ?? []).filter((t) => scope.teamIds.has(t) && engine.teams.has(t))
  // With teams chosen, each is assessed as its saved entry will be, logged today (Engine.verdictDate), so the preview
  // promises only a date the entries get, and says why when none does (B03). Until the outcome is chosen, the focus
  // item stands in for it. With no team, the calendar gives the date, unless the start is too long ago.
  const entry = (teamId: string) => previewIntervention(teamId, focus, body.outcome ?? focus, startDate, st.currentDate)
  const perTeam = chosen
    .map((teamId) => {
      const iv = entry(teamId)
      const d = engine.verdictDate(iv, engine.assessHypothetical(iv, []))
      return { teamId, teamName: engine.teams.get(teamId)!.name, earliestVerdictDate: d.date, reason: d.reason, flags: engine.predictedFlags(iv).filter((f) => f !== d.reason) }
    })
    .sort((a, b) => a.teamName.localeCompare(b.teamName, 'en', { numeric: true }))
  const { date, reason } = chosen.length
    ? combineVerdictDates(perTeam.map((t) => ({ date: t.earliestVerdictDate, reason: t.reason })))
    : daysBetween(startDate, st.currentDate) > LOG_LIMIT_DAYS
      ? { date: null, reason: NO_VERDICT_DATE.late }
      : { date: earliestVerdictDate(startDate, focus, loaded), reason: null }
  // What the rules will flag (F13): once for what every chosen team shares, then each team's own, by team name; first, a
  // running entry the save would refuse as the same plan, in the save's words (H1).
  const { type, otherName } = body
  const same = type && body.outcome && chosen.length ? await findDuplicate(s.db, { teamIds: chosen, type, otherName, startDate, focusItem: focus, outcome: body.outcome }) : null
  const warnings = [
    ...(same ? [duplicateText(same.teamId, startDate, same.id)] : []),
    ...(perTeam.length ? perTeam[0].flags.filter((f) => perTeam.every((t) => t.flags.includes(f))) : engine.predictedFlags(entry(''))),
  ]
  // E3: the evidence calendar as facts, for a start not yet past that no rule rules out: a baseline quarter still to
  // arrive, then when the first after quarter's survey opens and the six-week rule. Past starts get the 7- and 30-day
  // rules only, and a team below the privacy minimum its reason only.
  const first = plan.allAfter[0] ? quarterById(plan.allAfter[0])! : null
  const calendar =
    startDate >= st.currentDate && !reason
      ? [
          ...plan.baseline.filter((q) => !loaded.has(q)).map((q) => PLAN_TEXT.pending(quarterById(q)!.label, formatDate(quarterById(q)!.arrives))),
          ...(first ? [PLAN_TEXT.cutoff(first.label, formatDate(first.surveyOpens))] : []),
        ]
      : []
  return {
    reason,
    baseline: plan.baseline.map((q) => quarterById(q)!.label),
    skipped: plan.skipped.map((q) => quarterById(q)!.label),
    firstAfter: plan.allAfter[0] ? quarterById(plan.allAfter[0])!.label : null,
    earliestVerdictDate: date,
    finalVerdictDate: finalVerdictDate(plan) ?? null,
    currentDate: st.currentDate,
    warnings,
    teams: perTeam.map(({ flags, ...t }) => ({ ...t, warnings: flags.filter((f) => !warnings.includes(f)) })),
    calendar,
  }
}

/** H3's refusals (new copy, decisions.md S5a). */
export const REMOVE_TEXT = {
  choose: 'Choose the entries to remove.',
  original: 'Entries from the original data cannot be removed.',
  notYours: 'Only the person who logged this entry can remove it.',
  stopped: 'A stopped intervention cannot be removed.',
  recorded: 'This entry has a recorded check-in, so it can no longer be removed.',
  changedSince: 'This entry was changed after it was logged, so it can no longer be removed.',
  changed: 'This entry changed meanwhile. Reload the page to see it as it is now.',
  notToday: (today: string) => `Only entries logged on the current date (${formatDate(today)}) can be removed.`,
}

/**
 * Same-day removal of a mistaken log (H3): entries this user logged in ImpactLoop on the current app date, not
 * stopped, with no recorded check-in and no change row (contract section A), so no verdict, playbook or summary rests on them (D27).
 * All or none, in one conditional transaction: the entries are marked removed (never deleted), their open check-ins
 * deleted, a "remove" step joins each history, and the "logged" notices make way for a short removal notice. Every read
 * then leaves the entries out (services/data.ts, findScopedIntervention, the page guard, notices, counts, the duplicate
 * match); new ids still count them, so an id is never used twice.
 */
export async function removeLoggedIntervention(s: Services, user: AuthUser, input: unknown, opts: WriteOpts<null> = {}) {
  const parsed = z.object({ ids: z.array(z.string().regex(/^IL-\d+$/)).min(1).max(MAX_LOG_TEAMS) }).safeParse(input)
  if (!parsed.success) return refuse(400, REMOVE_TEXT.choose)
  const ids = [...new Set(parsed.data.ids)].sort()
  const st = await s.data.state()
  const today = st.currentDate
  const entries: Intervention[] = []
  for (const id of ids) {
    const found = await findScopedIntervention(s, user, id)
    if (!found.ok) return found
    const { iv } = found
    const no = (error: string) => refuse(409, error, { interventionId: id })
    if (!iv.loggedDuringUse) return no(REMOVE_TEXT.original)
    if (iv.loggedById !== user.id) return no(REMOVE_TEXT.notYours)
    if (iv.loggedDate !== today) return no(REMOVE_TEXT.notToday(today))
    if (iv.stoppedDate) return no(REMOVE_TEXT.stopped)
    if (await s.db.checkIn.count({ where: { interventionId: id, recordedDate: { not: null } } })) return no(REMOVE_TEXT.recorded)
    if (await s.db.interventionChange.count({ where: { interventionId: id } })) return no(REMOVE_TEXT.changedSince)
    entries.push(iv)
  }
  if (opts.dryRun) return planned({ removedDate: null }, { removedDate: today })
  const label = (iv: Intervention) => (iv.type === 'Other' ? `Other: ${iv.otherName}` : iv.type)
  const notices: Prisma.NotificationCreateManyInput[] = []
  for (const iv of entries) for (const userId of (await s.teamAudience(iv.teamId)).filter((id) => id !== user.id)) notices.push({ userId, kind: 'logged' satisfies NoticeKind, text: `${label(iv)}, logged for ${teamName(iv.teamId)} on ${formatDate(today)}, was removed.`, link: null, createdAt: onAppDate(today) })
  try {
    await s.db.$transaction(async (tx) => {
      await s.data.lock(tx)
      // The entries' rows next: a correction or category holding them commits before any check below, each a later
      // statement that sees its change row (a waiting update would recheck the row alone, not its changes).
      await tx.$queryRaw`SELECT id FROM "Intervention" WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`
      // The open check-ins next: the delete waits for a recording in flight and then skips it, so the check below,
      // a statement later, sees it committed. A recording that comes after finds no open check-in.
      await tx.checkIn.deleteMany({ where: { interventionId: { in: ids }, recordedDate: null } })
      // Every check above again, in the write itself: a stop, check-in or change landing since the reads wins.
      const where = { id: { in: ids }, removedDate: null, stoppedDate: null, loggedDuringUse: true, loggedById: user.id, loggedDate: today, checkIns: { none: { recordedDate: { not: null } } }, changes: { none: {} } }
      if ((await tx.intervention.updateMany({ where, data: { removedDate: today } })).count !== ids.length) throw new AlreadyStopped()
      await tx.interventionChange.createMany({ data: ids.map((interventionId) => ({ interventionId, changedById: user.id, kind: 'remove', field: 'removedDate', oldValue: null, newValue: today, affectsAssessment: true, changedAt: onAppDate(today) })) })
      await tx.notification.deleteMany({ where: { kind: 'logged', link: { in: ids.map((id) => `/interventions/${id}`) } } })
      await tx.notification.createMany({ data: notices })
      await s.data.bump(tx, opts.epoch)
    })
  } catch (e) {
    if (e instanceof AlreadyStopped) return refuse(409, REMOVE_TEXT.changed)
    throw e
  }
  await opts.committed?.(null)
  for (const iv of entries) await s.audit(user.id, 'remove intervention', iv.id, { teamId: iv.teamId, type: iv.type })
  const list = entries.map((iv) => `${iv.id} (${label(iv)}, ${teamName(iv.teamId)})`).join(', ')
  return { ok: true as const, status: 200, body: { removed: ids, message: `Removed: ${list}. ${ids.length === 1 ? 'It no longer counts' : 'They no longer count'}, and a record of the removal is kept.` }, undo: null }
}

export function writeRoutes(s: Services) {
  const r = Router()
  const work = requireRole('hrbp', 'manager')

  r.post('/interventions/preview', work, async (req, res) => {
    const parsed = previewBody.safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Choose a start date and a focus item.' })
    res.json(await previewLog(s, userOf(req), parsed.data))
  })

  r.post('/interventions', work, async (req, res) => {
    const result = await logIntervention(s, userOf(req), req.body)
    if (!result.ok || 'plan' in result) return void res.status(result.status).json(result.body)
    // R-11: time to log, measured from the form opening this session last reported (log_form_opened); one event per save.
    // A refused save records nothing and keeps the opening, so a corrected save is timed from the first open.
    const form = req.session.logForm
    await recordMetric(s, req, 'log_saved', { durationSeconds: form ? Math.round((Date.now() - form.openedAt) / 1000) : null, teamCount: result.body.created.length, device: form?.device ?? null, aiFillUsed: form?.aiFill ?? false, source: form?.aiFill ? 'ai-fill' : 'form' })
    await changeSession(req, () => {
      delete req.session.logForm
    })
    res.status(result.status).json(result.body)
  })

  r.post('/interventions/remove', work, async (req, res) => {
    const result = await removeLoggedIntervention(s, userOf(req), req.body)
    if (!result.ok || 'plan' in result) return void res.status(result.status).json(result.body)
    await recordMetric(s, req, 'log_removed', { teamCount: result.body.removed.length, device: deviceOf(req.body?.device), source: 'form' })
    res.status(result.status).json(result.body)
  })

  r.patch('/interventions/:id', work, async (req, res) => {
    const result = await correctIntervention(s, userOf(req), String(req.params.id), req.body)
    res.status(result.status).json(result.body)
  })

  r.post('/interventions/:id/stop', work, async (req, res) => {
    const result = await stopIntervention(s, userOf(req), String(req.params.id), req.body)
    res.status(result.status).json(result.body)
  })

  r.post('/interventions/:id/stop/undo', work, async (req, res) => {
    const result = await undoStop(s, userOf(req), String(req.params.id))
    res.status(result.status).json(result.body)
  })

  r.post('/interventions/:id/categorize', requireRole('hrbp'), async (req, res) => {
    const result = await categorizeIntervention(s, userOf(req), String(req.params.id), req.body)
    res.status(result.status).json(result.body)
  })

  r.post('/interventions/:id/categorize/undo', requireRole('hrbp'), async (req, res) => {
    const result = await categorizeUndo(s, userOf(req), String(req.params.id), req.body)
    res.status(result.status).json(result.body)
  })

  r.post('/check-ins/:id', work, async (req, res) => {
    const result = await recordCheckIn(s, userOf(req), Number(req.params.id), req.body)
    if (!result.ok || 'plan' in result) return void res.status(result.status).json(result.body)
    // R-11: the answer mix, lateness and device; an unknown device is stored as null, never refused.
    await recordMetric(s, req, 'checkin_recorded', { response: req.body.response, late: result.body.late, device: deviceOf(req.body?.device), source: 'form' })
    res.status(result.status).json(result.body)
  })

  r.post('/check-ins/:id/undo', work, async (req, res) => {
    const result = await undoCheckIn(s, userOf(req), Number(req.params.id))
    if (!result.ok || 'plan' in result) return void res.status(result.status).json(result.body)
    await recordMetric(s, req, 'checkin_undone', { response: result.undo.response, device: deviceOf(req.body?.device) })
    res.status(result.status).json(result.body)
  })

  r.post('/menu', requireRole('hrbp'), async (req, res) => {
    const result = await addMenuOption(s, userOf(req), req.body)
    res.status(result.status).json(result.body)
  })

  r.patch('/menu/:id', requireRole('hrbp'), async (req, res) => {
    const result = await editMenuOption(s, userOf(req), Number(req.params.id), req.body)
    res.status(result.status).json(result.body)
  })

  return r
}

export type { AuthUser }
