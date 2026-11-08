// Routes that change data: logging (FR-02), corrections, stops, categorization and its undo (FR-01, FR-03),
// check-ins (FR-03) and menu upkeep (FR-01). Scope and roles are checked on the server.
import { Router } from 'express'
import { z } from 'zod'
import { quarterById } from '../../shared/calendar'
import { addDays, daysBetween, formatDate, isIsoDate } from '../../shared/dates'
import { CHECK_IN_RESPONSES, ITEM_IDS, LOCK_DAYS, LOG_LIMIT_DAYS, MAX_FUTURE_START_DAYS, MAX_LOG_TEAMS, MAX_PAST_START_DAYS, OTHER_NAME_PATTERN, OUTCOME_IDS, OWNERS, measureName, type ItemId } from '../../shared/domain'
import { requireRole, type AuthUser } from '../auth'
import { isLate } from '../analysis/checkins'
import { combineVerdictDates, finalVerdictDate, NO_VERDICT_DATE, planQuarters, requiredAfter, typeLabel } from '../analysis/engine'
import type { RawIntervention } from '../analysis/types'
import type { Services } from '../services'
import { userOf } from '../services'
import { onAppDate } from '../services/clock'
import { changeSession, deviceOf, recordMetric } from '../services/metrics'
import { isRowId, plainError } from '../validation'
import { scopedIntervention, teamInScope } from './read'

const focusItem = z.enum(ITEM_IDS.filter((i) => i !== 'Q00') as [string, ...string[]])
const outcome = z.enum(OUTCOME_IDS)
const otherName = z
  .string({ error: 'Give the "Other" entry a short name.' })
  .trim()
  .min(2, 'The "Other" name needs at least 2 characters.')
  .max(60, 'Keep the "Other" name under 60 characters.')
  .regex(OTHER_NAME_PATTERN, 'Use letters, numbers and simple punctuation only.')

const logSchema = z.object({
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
  })
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.')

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

/** An identical intervention already exists (same team, type, start, focus item and outcome). */
class Duplicate extends Error {
  constructor(
    readonly id: string,
    readonly teamId: string,
  ) {
    super('duplicate intervention')
  }
}

export function writeRoutes(s: Services) {
  const r = Router()
  const work = requireRole('hrbp', 'manager')

  r.post('/interventions/preview', work, async (req, res) => {
    const parsed = z
      .object({ startDate: z.string().refine(isIsoDate), focusItem, outcome: outcome.optional(), teamIds: z.array(z.string().regex(/^[A-Z]{1,2}$/)).max(MAX_LOG_TEAMS).optional() })
      .safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Choose a start date and a focus item.' })
    const { startDate, focusItem: focus } = parsed.data
    const st = await s.data.state()
    const loaded = new Set((await s.db.quarter.findMany({ where: { loaded: true } })).map((q) => q.id))
    const plan = planQuarters(startDate, loaded)
    const engine = await s.data.engine()
    const scope = await s.scope(userOf(req))
    const chosen = (parsed.data.teamIds ?? []).filter((t) => scope.teamIds.has(t) && engine.teams.has(t))
    // With teams chosen, each is assessed as its saved entry will be, logged today (Engine.verdictDate), so the preview
    // promises only a date the entries get, and says why when none does (B03). Until the outcome is chosen, the focus
    // item stands in for it. With no team, the calendar gives the date, unless the start is too long ago.
    const { date, reason } = chosen.length
      ? combineVerdictDates(
          chosen.map((teamId) => {
            const iv = previewIntervention(teamId, focus, parsed.data.outcome ?? focus, startDate, st.currentDate)
            return engine.verdictDate(iv, engine.assessHypothetical(iv, []))
          }),
        )
      : daysBetween(startDate, st.currentDate) > LOG_LIMIT_DAYS
        ? { date: null, reason: NO_VERDICT_DATE.late }
        : { date: earliestVerdictDate(startDate, focus, loaded), reason: null }
    res.json({
      reason,
      baseline: plan.baseline.map((q) => quarterById(q)!.label),
      skipped: plan.skipped.map((q) => quarterById(q)!.label),
      firstAfter: plan.allAfter[0] ? quarterById(plan.allAfter[0])!.label : null,
      earliestVerdictDate: date,
      finalVerdictDate: finalVerdictDate(plan) ?? null,
      currentDate: st.currentDate,
    })
  })

  r.post('/interventions', work, async (req, res) => {
    const user = userOf(req)
    const parsed = logSchema.safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: plainError(parsed.error, 'Check the form and try again.') })
    const b = { ...parsed.data, teamIds: [...new Set(parsed.data.teamIds)] }
    const st = await s.data.state()
    if (user.role === 'manager' && b.teamIds.length > 1) return void res.status(400).json({ error: 'Log one team at a time.' })
    const scope = await s.scope(user)
    for (const t of b.teamIds) if (!scope.teamIds.has(t)) return void res.status(403).json({ error: `Team ${t} is outside your scope.` })
    const menu = await s.db.menuOption.findUnique({ where: { type: b.type } })
    // An option retired since the form opened is named, and the code tells the form to load the menu again, so it stops
    // offering the option and keeps everything else (B12).
    if (b.type !== 'Other' && (!menu || menu.status !== 'Active'))
      return void res.status(400).json({ error: menu ? `${menu.type} was retired, so teams can no longer log it. Choose another option or Other.` : 'Choose an active menu option or Other.', code: 'OPTION_INACTIVE' })
    if (b.type === 'Other' && !b.otherName) return void res.status(400).json({ error: 'Give the "Other" entry a short name.' })
    if (daysBetween(st.currentDate, b.startDate) > MAX_FUTURE_START_DAYS) return void res.status(400).json({ error: 'The start date can be at most 90 days ahead.' })
    if (daysBetween(b.startDate, st.currentDate) > MAX_PAST_START_DAYS) return void res.status(400).json({ error: 'The start date can be at most a year in the past.' })
    const loaded = new Set((await s.db.quarter.findMany({ where: { loaded: true } })).map((q) => q.id))
    let created: { id: string; teamId: string; earliestVerdictDate: string | null }[] = []
    for (let attempt = 1; ; attempt++) {
      try {
        created = await s.db.$transaction(async (tx) => {
          // One intervention per team, type, start, focus item and outcome: a double submit or a second entry for the same plan is refused.
          // An "Other" entry's name is the same plan whatever its case or spacing, as menu option names are (log-3); names
          // stay stored as typed. Menu types have no name. The first match by team and id is the one named (D153).
          const nameKey = (n: string | null) => (n ?? '').toLowerCase().replace(/ +/g, ' ')
          const candidates = await tx.intervention.findMany({ where: { teamId: { in: b.teamIds }, type: b.type, startDate: b.startDate, focusItem: b.focusItem, outcome: b.outcome, stoppedDate: null }, orderBy: [{ teamId: 'asc' }, { id: 'asc' }] })
          const same = candidates.find((x) => b.type !== 'Other' || nameKey(x.otherName) === nameKey(b.otherName!))
          if (same) throw new Duplicate(same.id, same.teamId)
          const max = Math.max(1100, ...(await tx.intervention.findMany({ select: { id: true } })).map((x) => Number(x.id.slice(3))))
          const out: typeof created = []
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
          },
        })
            const dues = checkInSchedule(b.startDate, st.currentDate, b.checkInWeeks, loaded)
            await tx.checkIn.createMany({ data: dues.map((dueDate, k) => ({ interventionId: id, number: k + 1, dueDate })) })
            out.push({ id, teamId, earliestVerdictDate: null })
          }
          await tx.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })
          return out
        })
        break
      } catch (e) {
        // The entry's id comes apart from the sentence too, so the form can link to it (B22).
        if (e instanceof Duplicate) return void res.status(409).json({ error: `Team ${e.teamId} already has this intervention starting ${formatDate(b.startDate)} (${e.id}). Open it to correct it instead.`, code: 'DUPLICATE', interventionId: e.id })
        // Two saves at the same moment can pick the same next id: try again, and the check above then sees the other save.
        if (attempt < 4 && (e as { code?: string }).code === 'P2002') continue
        throw e
      }
    }
    // The earliest verdict date comes from the assessment, by the preview's rule, so it is null when no verdict is
    // possible, and the reply says why (FR-02, B03).
    const engine = await s.data.engine()
    const dates = created.map((c) => engine.verdictDate(engine.interventions.get(c.id)!, engine.assess(c.id)))
    created.forEach((c, i) => (c.earliestVerdictDate = dates[i].date))
    for (const c of created) {
      await s.audit(user.id, 'log intervention', c.id, { teamId: c.teamId, type: b.type })
      const audience = (await s.teamAudience(c.teamId)).filter((id) => id !== user.id)
      await s.notify(audience, 'logged', `${b.type === 'Other' ? `Other: ${b.otherName}` : b.type} was logged for Team ${c.teamId}.`, `/interventions/${c.id}`)
    }
    // R-11: time to log, measured from the form opening this session last reported (log_form_opened); one event per save.
    // A refused save records nothing and keeps the opening, so a corrected save is timed from the first open.
    const form = req.session.logForm
    await recordMetric(s, req, 'log_saved', { durationSeconds: form ? Math.round((Date.now() - form.openedAt) / 1000) : null, teamCount: created.length, device: form?.device ?? null, aiFillUsed: form?.aiFill ?? false })
    await changeSession(req, () => {
      delete req.session.logForm
    })
    res.status(201).json({ created, reason: combineVerdictDates(dates).reason })
  })

  r.patch('/interventions/:id', work, async (req, res) => {
    const user = userOf(req)
    const iv = await scopedIntervention(s, user, String(req.params.id), res)
    if (!iv) return
    const parsed = correctSchema.safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: plainError(parsed.error, 'Check the changes.') })
    if (iv.stoppedDate) return void res.status(409).json({ error: 'A stopped intervention cannot be corrected.' })
    const st = await s.data.state()
    const b = parsed.data
    if (b.startDate && daysBetween(st.currentDate, b.startDate) > MAX_FUTURE_START_DAYS) return void res.status(400).json({ error: 'The start date can be at most 90 days ahead.' })
    // The Log form's limit as of the day the entry was logged, so a correction never gives it a start the form would have
    // refused, such as one years before the data (B05).
    if (b.startDate && daysBetween(b.startDate, iv.loggedDate) > MAX_PAST_START_DAYS) return void res.status(400).json({ error: `The start date can be at most a year before this intervention was logged (${formatDate(iv.loggedDate)}).` })
    if (b.otherName && iv.type !== 'Other') return void res.status(400).json({ error: 'Only "Other" entries have a name.' })
    // Changes more than 14 days after logging never alter what is assessed (FR-03).
    const locked = daysBetween(iv.loggedDate, st.currentDate) > LOCK_DAYS
    const data: Record<string, unknown> = {}
    const changes: { field: string; oldValue: string; newValue: string; affectsAssessment: boolean }[] = []
    const fields: [keyof typeof b, string][] = [['focusItem', 'assessedFocusItem'], ['outcome', 'assessedOutcome'], ['startDate', 'assessedStartDate'], ['owner', ''], ['checkInWeeks', ''], ['otherName', '']]
    for (const [field, assessed] of fields) {
      const next = b[field]
      if (next === undefined || String(next) === String(iv[field as keyof typeof iv])) continue
      data[field] = next
      const affects = !!assessed && !locked
      if (affects) data[assessed] = next
      changes.push({ field, oldValue: String(iv[field as keyof typeof iv]), newValue: String(next), affectsAssessment: affects })
    }
    if (!changes.length) return void res.json({ changed: 0 })
    // A result that is not reportable shows no measures, exploratory ones included (engine.ts), and a locked correction
    // never changes what is assessed, so it stays not reportable: its note promises no exploratory measures (D178).
    const measureKept = locked && changes.some((c) => c.field === 'focusItem' || c.field === 'outcome')
    const showsExploratory = measureKept && (await s.data.engine()).assess(iv.id).state !== 'not-reportable'
    // The change history shows its dates beside the app's date, so each step is stamped on the app's clock (UX-04).
    const changedAt = onAppDate(st.currentDate)
    try {
      await s.db.$transaction(async (tx) => {
        // Only while it is running: a stop since the read above wins, and no schedule is rebuilt for it.
        if (!(await tx.intervention.updateMany({ where: { id: iv.id, stoppedDate: null }, data })).count) throw new AlreadyStopped()
        await tx.interventionChange.createMany({ data: changes.map((c) => ({ interventionId: iv.id, changedById: user.id, kind: 'correct', changedAt, ...c })) })
        // A correction re-plans only check-ins not yet due: those due before the app's date stay as they are, recorded,
        // late or missed (FR-03), and the new schedule starts no earlier than that date, so a correction never makes a
        // check-in overdue at once (home-1). It still follows the start date that is assessed, so a correction after the
        // lock never moves it.
        if (b.checkInWeeks !== undefined || (b.startDate !== undefined && !locked)) {
          const loaded = new Set((await tx.quarter.findMany({ where: { loaded: true } })).map((q) => q.id))
          await tx.checkIn.deleteMany({ where: { interventionId: iv.id, recordedDate: null, dueDate: { gte: st.currentDate } } })
          const kept = await tx.checkIn.findMany({ where: { interventionId: iv.id }, select: { number: true, dueDate: true } })
          const lastDue = kept.reduce((last, c) => (c.dueDate > last ? c.dueDate : last), '')
          const lastNumber = Math.max(0, ...kept.map((c) => c.number))
          const scheduleStart = locked ? iv.assessedStartDate : (b.startDate ?? iv.startDate)
          const dues = checkInSchedule(scheduleStart, iv.loggedDate, b.checkInWeeks ?? iv.checkInWeeks, loaded).filter((d) => d >= st.currentDate && d > lastDue)
          await tx.checkIn.createMany({ data: dues.map((dueDate, k) => ({ interventionId: iv.id, number: lastNumber + k + 1, dueDate })) })
        }
        await tx.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })
      })
    } catch (e) {
      if (e instanceof AlreadyStopped) return void res.status(409).json({ error: 'A stopped intervention cannot be corrected.' })
      throw e
    }
    await s.audit(user.id, 'correct intervention', iv.id, changes)
    // The note names only what the assessment keeps (a check-in interval, owner or name is never assessed), and promises
    // exploratory measures only for a focus item or outcome, the only changes shown as exploratory (client-a-5, FR-03).
    // It names the assessed value, which an earlier locked correction may have left behind, and a change back to that
    // value keeps nothing apart from the entry (client-a-5 check).
    const assessed: Record<string, string> = { focusItem: iv.assessedFocusItem, outcome: iv.assessedOutcome, startDate: iv.assessedStartDate }
    const notAssessed = changes.filter((c) => !c.affectsAssessment && ['focusItem', 'outcome', 'startDate'].includes(c.field) && c.newValue !== assessed[c.field])
    res.json({
      changed: changes.length,
      locked,
      note: locked && notAssessed.length
        ? `Logged more than ${LOCK_DAYS} days ago, so the assessment still uses the original ${notAssessed.map((c) => (c.field === 'startDate' ? 'start date' : measureName(assessed[c.field]))).join(' and ')}${showsExploratory && notAssessed.some((c) => c.field !== 'startDate') ? '; the new measures appear as exploratory' : ''}.`
        : null,
    })
  })

  r.post('/interventions/:id/stop', work, async (req, res) => {
    const user = userOf(req)
    const iv = await scopedIntervention(s, user, String(req.params.id), res)
    if (!iv) return
    if (iv.stoppedDate) return void res.status(409).json({ error: 'This intervention is already stopped.' })
    const st = await s.data.state()
    // Check-ins end at a stop or when the final verdict's quarter arrives, whichever comes first (FR-03, D22), as the
    // check-in routes check: a later stop would take back a final verdict and change other results (home-4).
    const engine = await s.data.engine()
    const raw = engine.interventions.get(iv.id)
    if (raw && engine.endDate(raw) <= st.currentDate) return void res.status(409).json({ error: 'Check-ins ended when the fourth after quarter arrived, so this intervention can no longer be stopped.' })
    // No date means today; a date that is sent but cannot be read is refused, never taken as today (api-8).
    const sent = req.body?.stoppedDate
    if (sent !== undefined && sent !== null && !isIsoDate(sent)) return void res.status(400).json({ error: 'Choose a stop date.' })
    const date: string = typeof sent === 'string' ? sent : st.currentDate
    if (date > st.currentDate || date < iv.startDate) return void res.status(400).json({ error: 'The stop date must be between the start date and today.' })
    try {
      await s.db.$transaction(async (tx) => {
        // Only a running intervention whose start (perhaps corrected since the read above) is not after the stop date.
        if (!(await tx.intervention.updateMany({ where: { id: iv.id, stoppedDate: null, startDate: { lte: date } }, data: { stoppedDate: date } })).count) throw new AlreadyStopped()
        await tx.checkIn.deleteMany({ where: { interventionId: iv.id, recordedDate: null, dueDate: { gt: date } } })
        await tx.interventionChange.create({ data: { interventionId: iv.id, changedById: user.id, kind: 'stop', field: 'stoppedDate', oldValue: null, newValue: date, affectsAssessment: true, changedAt: onAppDate(st.currentDate) } })
        await tx.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })
      })
    } catch (e) {
      if (e instanceof AlreadyStopped) return void res.status(409).json({ error: 'This intervention is already stopped, or its start date changed. Reload it and try again.' })
      throw e
    }
    await s.audit(user.id, 'stop intervention', iv.id, { date })
    res.json({ stoppedDate: date, message: `Stopped on ${formatDate(date)}. Check-ins end here.` })
  })

  r.post('/interventions/:id/categorize', requireRole('hrbp'), async (req, res) => {
    const user = userOf(req)
    const iv = await scopedIntervention(s, user, String(req.params.id), res)
    if (!iv) return
    if (iv.type !== 'Other') return void res.status(400).json({ error: 'Only "Other" entries are categorized.' })
    const menu = await s.db.menuOption.findUnique({ where: { type: String(req.body?.category ?? '') } })
    if (!menu) return void res.status(400).json({ error: 'Choose a menu type.' })
    // The category the screen showed when this one was chosen, null while the entry waited (UX-11). A screen from before
    // sends none, and expects the category read here.
    const sent = req.body?.from
    if (sent !== undefined && sent !== null && typeof sent !== 'string') return void res.status(400).json({ error: 'Choose a menu type.' })
    const from: string | null = sent === undefined ? iv.playbookCategory : sent
    if (from === menu.type) return void res.status(400).json({ error: `This entry is already categorized as ${menu.type}.` })
    const st = await s.data.state()
    // Only while the entry still has that category, so two categorizations sent at once, or one from a stale tab, never
    // stack: the later one is refused, and Undo always has its own step to take back. The change is saved in the same
    // transaction, and its id is what Undo names (UX-11).
    const changeId = await s.db.$transaction(async (tx) => {
      const { count } = await tx.intervention.updateMany({ where: { id: iv.id, playbookCategory: from }, data: { playbookCategory: menu.type } })
      if (!count) return null
      const change = await tx.interventionChange.create({ data: { interventionId: iv.id, changedById: user.id, kind: 'categorize', field: 'playbookCategory', oldValue: from, newValue: menu.type, affectsAssessment: false, changedAt: onAppDate(st.currentDate) } })
      await tx.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })
      return change.id
    })
    if (changeId === null) return void res.status(409).json({ error: 'The category of this entry changed meanwhile. Reload the page to see it as it is now.' })
    await s.audit(user.id, 'categorize other entry', iv.id, { category: menu.type })
    res.json({ category: menu.type, changeId })
  })

  // A category set by mistake can be undone (R-15): the entry gets back the category it had before, which for a
  // first category means waiting again and leaving the playbook. Categories from the original data have no change
  // to undo. Like the category itself, the step joins the change history; no verdict depends on it.
  r.post('/interventions/:id/categorize/undo', requireRole('hrbp'), async (req, res) => {
    const user = userOf(req)
    const iv = await scopedIntervention(s, user, String(req.params.id), res)
    if (!iv) return
    if (iv.type !== 'Other') return void res.status(400).json({ error: 'Only "Other" entries are categorized.' })
    // The change a screen made, as categorizing returned it (UX-11): Undo takes back only that change, never a later one
    // made elsewhere. A screen from before names none, and takes back the latest change, as before.
    const changeId = req.body?.changeId ?? null
    if (changeId !== null && !(Number.isInteger(changeId) && changeId > 0)) return void res.status(400).json({ error: 'Name the category change to undo.' })
    const current = iv.playbookCategory
    if (!current) return void res.status(409).json({ error: 'This entry is not categorized, so there is nothing to undo.' })
    const last = await s.db.interventionChange.findFirst({ where: { interventionId: iv.id, field: 'playbookCategory' }, orderBy: { id: 'desc' } })
    if (!last) return void res.status(409).json({ error: 'This category came with the original data, so it cannot be undone here.' })
    const undone = { error: 'The latest category change was already undone.' }
    if ((changeId !== null && last.id !== changeId) || last.kind !== 'categorize' || last.newValue !== current) return void res.status(409).json(undone)
    const previous = last.oldValue
    const st = await s.data.state()
    const changed = await s.db.$transaction(async (tx) => {
      // Only while the entry still has the category being undone and that change is still the latest, so two undos sent
      // at once take back one step, and a change undone and made again since it was read is never taken back (UX-11).
      const { count } = await tx.intervention.updateMany({ where: { id: iv.id, playbookCategory: current, changes: { none: { field: 'playbookCategory', id: { gt: last.id } } } }, data: { playbookCategory: previous } })
      if (!count) return false
      await tx.interventionChange.create({ data: { interventionId: iv.id, changedById: user.id, kind: 'uncategorize', field: 'playbookCategory', oldValue: current, newValue: previous, affectsAssessment: false, changedAt: onAppDate(st.currentDate) } })
      await tx.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })
      return true
    })
    if (!changed) return void res.status(409).json(undone)
    await s.audit(user.id, 'undo categorize other entry', iv.id, { from: current, to: previous })
    const team = (await s.db.team.findUnique({ where: { id: iv.teamId } }))?.name ?? `Team ${iv.teamId}`
    const name = iv.otherName ?? 'This entry'
    res.json({
      category: previous,
      message: previous ? `Undone: ${name} on ${team} is categorized as ${previous} again.` : `Undone: ${name} on ${team} is no longer categorized as ${current}. It is waiting to be categorized again.`,
    })
  })

  r.post('/check-ins/:id', work, async (req, res) => {
    const user = userOf(req)
    const id = Number(req.params.id)
    const response = req.body?.response
    if (!CHECK_IN_RESPONSES.includes(response)) return void res.status(400).json({ error: 'Choose Done as planned, Partly done or Not done.' })
    const c = isRowId(id) ? await s.db.checkIn.findUnique({ where: { id }, include: { intervention: { include: { team: true } } } }) : null
    if (!c) return void res.status(404).json({ error: 'No check-in with that id.' })
    if (!(await teamInScope(s, user, c.intervention.teamId))) return void res.status(403).json({ error: 'This check-in is outside your teams.' })
    const st = await s.data.state()
    if (c.recordedDate && c.recordedDate <= st.currentDate) return void res.status(409).json({ error: 'This check-in is already recorded.' })
    if (c.intervention.stoppedDate) return void res.status(409).json({ error: 'Check-ins ended when the intervention stopped.' })
    const engine = await s.data.engine()
    const raw = engine.interventions.get(c.interventionId)
    if (raw && engine.endDate(raw) <= st.currentDate) return void res.status(409).json({ error: 'Check-ins ended with the final verdict.' })
    if (c.dueDate > addDays(st.currentDate, 14)) return void res.status(400).json({ error: 'This check-in is not due yet.' })
    // Only while the check-in is still open, so of two answers sent at once (two tabs, a resent request) one is recorded.
    const open = { OR: [{ recordedDate: null }, { recordedDate: { gt: st.currentDate } }] }
    const { count } = await s.db.checkIn.updateMany({ where: { id, ...open }, data: { recordedDate: st.currentDate, response, recordedById: user.id } })
    if (!count) return void res.status(409).json({ error: 'This check-in is already recorded.' })
    await s.data.bump()
    await s.audit(user.id, 'record check-in', c.interventionId, { number: c.number, response })
    const late = isLate(c.dueDate, st.currentDate, true)
    // R-11: the answer mix, lateness and device; an unknown device is stored as null, never refused.
    await recordMetric(s, req, 'checkin_recorded', { response, late, device: deviceOf(req.body?.device) })
    // The confirmation names what was recorded, so a tap on the wrong row is noticed (R-02).
    const what = `${response} for ${typeLabel(c.intervention)} on ${c.intervention.team.name}`
    res.json({ recordedDate: st.currentDate, late, message: late ? `Recorded: ${what}. It counts, and is marked late because it is more than 7 days past due.` : `Recorded on time: ${what}.` })
  })

  // A check-in recorded by mistake can be undone until the next quarter's results move the current date on;
  // the earlier answer stays in the intervention's change history (FR-03), and completion is reassessed.
  r.post('/check-ins/:id/undo', work, async (req, res) => {
    const user = userOf(req)
    const id = Number(req.params.id)
    const c = isRowId(id) ? await s.db.checkIn.findUnique({ where: { id }, include: { intervention: { include: { team: true } } } }) : null
    if (!c) return void res.status(404).json({ error: 'No check-in with that id.' })
    if (!(await teamInScope(s, user, c.intervention.teamId))) return void res.status(403).json({ error: 'This check-in is outside your teams.' })
    const st = await s.data.state()
    if (!c.recordedDate || c.recordedDate > st.currentDate) return void res.status(409).json({ error: 'This check-in is not recorded.' })
    // Only answers recorded in ImpactLoop on the current date; earlier ones may already stand behind a verdict.
    if (c.recordedDate !== st.currentDate || c.recordedById === null) return void res.status(409).json({ error: `Only check-ins recorded on the current date (${formatDate(st.currentDate)}) can be undone.` })
    if (c.intervention.stoppedDate) return void res.status(409).json({ error: 'Check-ins ended when the intervention stopped.' })
    const engine = await s.data.engine()
    const raw = engine.interventions.get(c.interventionId)
    if (raw && engine.endDate(raw) <= st.currentDate) return void res.status(409).json({ error: 'Check-ins ended with the final verdict.' })
    const undone = await s.db.$transaction(async (tx) => {
      // Only while the check-in still holds the answer being undone, so two undos sent at once take back one answer,
      // and a late one never clears an answer recorded since.
      const { count } = await tx.checkIn.updateMany({ where: { id, recordedDate: st.currentDate, response: c.response, recordedById: { not: null } }, data: { recordedDate: null, response: null, recordedById: null } })
      if (!count) return false
      await tx.interventionChange.create({ data: { interventionId: c.interventionId, changedById: user.id, kind: 'check-in', field: `Check-in ${c.number}`, oldValue: c.response, newValue: null, affectsAssessment: true, changedAt: onAppDate(st.currentDate) } })
      await tx.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })
      return true
    })
    if (!undone) return void res.status(409).json({ error: 'This answer was already undone or changed. Reload the page to see the check-in as it is now.' })
    await s.audit(user.id, 'undo check-in', c.interventionId, { number: c.number, response: c.response })
    await recordMetric(s, req, 'checkin_undone', { response: c.response, device: deviceOf(req.body?.device) })
    res.json({ message: `Undone: ${c.response} for ${typeLabel(c.intervention)} on ${c.intervention.team.name} is no longer recorded.` })
  })

  const menuBody = z.object({
    type: z.string().trim().min(3, 'Give the option a name of at least 3 characters.').max(60, 'Keep the name under 60 characters.').optional(),
    description: z.string().trim().min(5, 'Add a short description (at least 5 characters).').max(300, 'Keep the description under 300 characters.'),
    definitionOfDone: z.string().trim().min(5, 'Add a definition of done (at least 5 characters).').max(300, 'Keep the definition of done under 300 characters.'),
    focusItem,
    outcome,
  })

  r.post('/menu', requireRole('hrbp'), async (req, res) => {
    const parsed = menuBody.required({ type: true }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: plainError(parsed.error, 'Check the menu option.', MENU_FIELDS) })
    if (parsed.data.type.toLowerCase() === 'other') return void res.status(400).json({ error: '"Other" is always available and cannot be added.' })
    const names = (await s.db.menuOption.findMany({ select: { type: true } })).map((m) => m.type.toLowerCase())
    if (names.includes(parsed.data.type.toLowerCase())) return void res.status(409).json({ error: 'A menu option with that name exists.' })
    const max = await s.db.menuOption.aggregate({ _max: { sortOrder: true } })
    // Two adds of one name at once: the database's unique name decides, and the second gets the same 409 as above.
    const m = await s.db.menuOption.create({ data: { ...parsed.data, status: 'Active', sortOrder: (max._max.sortOrder ?? 0) + 1, updatedById: userOf(req).id } }).catch((e: { code?: string }) => {
      if (e.code === 'P2002') return null
      throw e
    })
    if (!m) return void res.status(409).json({ error: 'A menu option with that name exists.' })
    // The playbook lists every menu type, so Ask's stored playbook answers (keyed by the data revision) are out of date.
    await s.data.bump()
    await s.audit(userOf(req).id, 'add menu option', m.type)
    res.status(201).json(m)
  })

  r.patch('/menu/:id', requireRole('hrbp'), async (req, res) => {
    const id = Number(req.params.id)
    const existing = isRowId(id) ? await s.db.menuOption.findUnique({ where: { id } }) : null
    if (!existing) return void res.status(404).json({ error: 'No menu option with that id.' })
    // `from`: the fields a change edits as the screen showed them. A screen from before sends none, and its change is saved
    // over whatever the option holds.
    const shown = z.object({ description: z.string(), definitionOfDone: z.string(), focusItem: z.string(), outcome: z.string() }).partial()
    const parsed = menuBody.partial().extend({ status: z.enum(['Active', 'Retired']).optional(), from: shown.optional() }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: plainError(parsed.error, 'Check the menu option.', MENU_FIELDS) })
    const { type, from, ...rest } = parsed.data
    if (type !== undefined && type !== existing.type) return void res.status(400).json({ error: 'An option keeps its name, so past entries stay attached to it. Retire it and add a new option instead.' })
    if (!Object.keys(rest).length) return void res.status(400).json({ error: 'Change at least one field.' })
    // Past entries keep their own focus item and outcome, so editing the menu never alters them. The change is saved only
    // while each field still holds what the screen showed, so an edit from a stale tab never overwrites one saved
    // meanwhile, in another tab or by someone else (B08, as categorizing does, UX-11).
    const { count } = await s.db.menuOption.updateMany({ where: { id, ...from }, data: { ...rest, updatedById: userOf(req).id } })
    if (!count) return void res.status(409).json({ error: `${existing.type} changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.` })
    const m = await s.db.menuOption.findUniqueOrThrow({ where: { id } })
    await s.audit(userOf(req).id, parsed.data.status === 'Retired' ? 'retire menu option' : 'edit menu option', m.type)
    res.json(m)
  })

  return r
}

export type { AuthUser }
