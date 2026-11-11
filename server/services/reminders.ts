// G2: the app's own in-app reminder to a team's managers about overdue check-ins (FR-03). The same words for every team:
// no sender, no counts, no ranking, opening Check-ins at that intervention's rows (D39). At each quarter add, when
// check-ins fall overdue, it rides in the manager's one briefing notice (C2): the briefing lists it, read live, with the
// logging reminder a full quarter after an annual survey's results. An HR business partner can send it again from a Loopy
// card, once a quarter, as a notice that shows only on the app date it was sent and while its intervention still has an
// overdue check-in (visibleNotices). The app's date moves only at an add or a reset, so a day is a quarter here.
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { KICKOFF_TEXT } from '../../shared/briefing'
import { quarterById } from '../../shared/calendar'
import { addDays } from '../../shared/dates'
import type { Role } from '../../shared/domain'
import type { AuthUser } from '../auth'
import type { Engine } from '../analysis/engine'
import { dashboard, interventionList, interventionSummary } from '../analysis/reports'
import type { Db } from '../db'
import { findScopedIntervention, planned, refuse, type WriteOpts } from '../routes/read'
import type { NoticeKind, Services } from '.'
import { onAppDate } from './clock'
import { EpochMoved } from './data'

/** New copy (G2). */
export const REMINDER_TEXT = {
  notice: (what: string, team: string) => `${what} on ${team} has overdue check-ins. Open Check-ins to record them.`,
  /** A full quarter after an annual survey's results, a team with nothing logged since it: never a type or a focus item. */
  logging: (team: string, survey: string) => `Nothing is logged on ${team} since the ${survey} survey. Log an intervention once the team agrees on one.`,
  open: 'Open Check-ins',
  more: 'More reminders wait than one card holds: name the teams to send the rest.',
  title: 'Reminders about overdue check-ins',
  same: 'Each reminder reads the same for every team, names no sender and opens Check-ins at its intervention’s rows, in the app only.',
  noManager: 'Teams with no manager account in ImpactLoop get no reminder, so they are not listed.',
  capped: 'Reminders already sent again this quarter are not listed.',
  none: 'No check-in on these teams is overdue now.',
  allSent: 'Each of these reminders was already sent again this quarter, or its team has no manager account.',
  choose: 'Choose the reminders to send again.',
  notOverdue: (id: string) => `${id} has no overdue check-in now.`,
  noTeamManager: (id: string) => `No manager account would get the reminder for ${id}.`,
  again: (id: string) => `The reminder for ${id} was already sent again this quarter.`,
  sent: 'Sent again, in the app only.',
}

const KIND = 'reminder' satisfies NoticeKind
/** Sent again once a quarter: the add's own rides in the briefing. */
const MAX_SENDS = 1
/** The most one card sends again. */
const MAX_RESEND = 100
export const checkInsLink = (id: string) => `/check-ins?intervention=${id}`

/** Each team's managers, active accounts only (the all-roles account where it manages the team, D35). */
async function managersByTeam(db: Pick<Db, 'managerTeam'>) {
  const out = new Map<string, number[]>()
  for (const m of await db.managerTeam.findMany({ where: { user: { active: true } }, select: { userId: true, teamId: true } })) out.set(m.teamId, [...(out.get(m.teamId) ?? []), m.userId])
  return out
}

/** How many times each link's reminder went out on `day`: one send is one insert, so its sends are its distinct stamps. */
async function sendsOn(db: Pick<Db, 'notification'>, day: string, links: string[]) {
  const rows = await db.notification.findMany({ where: { kind: KIND, link: { in: links }, createdAt: { gte: new Date(`${day}T00:00:00.000Z`), lt: new Date(`${addDays(day, 1)}T00:00:00.000Z`) } }, select: { link: true, createdAt: true }, distinct: ['link', 'createdAt'] })
  const out = new Map<string, number>()
  for (const r of rows) out.set(r.link!, (out.get(r.link!) ?? 0) + 1)
  return out
}

/** By team name, then type: a list, never a ranking. */
const byTeam = (a: { teamName: string; typeLabel: string; id: string }, b: typeof a) => a.teamName.localeCompare(b.teamName, 'en', { numeric: true }) || a.typeLabel.localeCompare(b.typeLabel) || a.id.localeCompare(b.id)

/**
 * The add's reminders, in a manager's briefing (C2) and nowhere else, read live: each intervention on their teams with an
 * overdue check-in, and when the quarter before this one was an annual survey, each team with nothing logged since it.
 */
export function briefingReminders(engine: Engine, teamIds: Set<string>, role: Role) {
  if (role !== 'manager') return []
  const overdue = interventionList(engine, teamIds)
    .filter((r) => r.overdue > 0)
    .sort(byTeam)
    .map((r) => ({ text: REMINDER_TEXT.notice(r.typeLabel, r.teamName), link: { text: REMINDER_TEXT.open, to: checkInsLink(r.id) } }))
  // Never on the add that brings the annual results: a full quarter after them.
  if (quarterById(engine.panel.quarterIds.at(-2) ?? '')?.surveyKind !== 'Annual survey') return overdue
  const d = dashboard(engine, teamIds, false)
  return [...overdue, ...d.rows.filter((r) => !r.loggedSinceAnnual).map((r) => ({ text: REMINDER_TEXT.logging(r.team.name, d.latestAnnualSurvey), link: { text: KICKOFF_TEXT.logFor(r.team.name), to: `/log?team=${r.team.id}` } }))]
}

/** At most one card's worth, by team name, and whether more wait. */
export const firstResends = <T extends { teamName: string; typeLabel: string; id: string }>(rows: T[]) => ({ rows: [...rows].sort(byTeam).slice(0, MAX_RESEND), more: rows.length > MAX_RESEND })

/**
 * What a card to send reminders again can hold: the asker's interventions (on `teams` when their words name some) with an
 * overdue check-in, a team with a manager account, and a reminder not yet sent again this quarter; and whether any were
 * left out for either reason.
 */
export async function reminderCandidates(s: Services, user: AuthUser, teams: string[]) {
  const engine = await s.data.engine()
  const scope = (await s.scope(user)).teamIds
  const overdue = [...engine.interventions.values()].filter((iv) => scope.has(iv.teamId) && (!teams.length || teams.includes(iv.teamId)) && interventionSummary(engine, iv).overdue > 0)
  const managers = await managersByTeam(s.db)
  const sends = await sendsOn(s.db, engine.currentDate, overdue.map((iv) => checkInsLink(iv.id)))
  const reached = overdue.filter((iv) => managers.get(iv.teamId)?.length)
  const open = reached.filter((iv) => (sends.get(checkInsLink(iv.id)) ?? 0) < MAX_SENDS)
  const first = firstResends(open.map((iv) => interventionSummary(engine, iv)))
  return { ids: first.rows.map((r) => r.id), more: first.more, overdue: overdue.length > 0, noManager: reached.length < overdue.length, capped: open.length < reached.length }
}

export const resendInput = z.object({ interventionIds: z.array(z.string()).min(1).max(MAX_RESEND) })

/** Sends the reminders of these interventions again, each still in the asker's scope, overdue, reaching a manager and under the cap. No Undo: a notice read cannot be taken back. */
export async function resendReminders(s: Services, user: AuthUser, input: unknown, opts: WriteOpts<null> = {}) {
  const parsed = resendInput.safeParse(input)
  if (!parsed.success) return refuse(400, REMINDER_TEXT.choose)
  const engine = await s.data.engine()
  const managers = await managersByTeam(s.db)
  const rows: ReturnType<typeof interventionSummary>[] = []
  for (const id of [...new Set(parsed.data.interventionIds)]) {
    const found = await findScopedIntervention(s, user, id)
    if (!found.ok) return found
    const iv = engine.interventions.get(id)
    const r = iv && interventionSummary(engine, iv)
    if (!r?.overdue) return refuse(409, REMINDER_TEXT.notOverdue(id), { interventionId: id })
    if (!managers.get(r.teamId)?.length) return refuse(409, REMINDER_TEXT.noTeamManager(id), { interventionId: id })
    rows.push(r)
  }
  rows.sort(byTeam)
  const capped = async (db: Pick<Db, 'notification'>, day: string) => {
    const sends = await sendsOn(db, day, rows.map((r) => checkInsLink(r.id)))
    return rows.find((r) => (sends.get(checkInsLink(r.id)) ?? 0) >= MAX_SENDS)
  }
  const over = await capped(s.db, engine.currentDate)
  if (over) return refuse(409, REMINDER_TEXT.again(over.id), { interventionId: over.id })
  if (opts.dryRun) return planned({}, { reminders: rows.map((r) => ({ id: r.id, team: r.teamName, what: r.typeLabel })) }, { target: `reminders:${randomUUID()}`, teams: [...new Set(rows.map((r) => r.teamId))], title: REMINDER_TEXT.title, notes: [REMINDER_TEXT.same] })
  const sent = await s.db.$transaction(async (tx) => {
    // Under the lock every add and reset takes: a card from before one sends nothing, and two at once count each other.
    const [st] = await tx.$queryRaw<{ actionEpoch: number; currentDate: string }[]>`SELECT "actionEpoch", "currentDate" FROM "AppState" WHERE id = 1 FOR UPDATE`
    if (opts.epoch !== undefined && st.actionEpoch !== opts.epoch) throw new EpochMoved()
    const again = await capped(tx, st.currentDate)
    if (again) return again
    const createdAt = onAppDate(st.currentDate)
    await tx.notification.createMany({ data: rows.flatMap((r) => managers.get(r.teamId)!.map((userId) => ({ userId, kind: KIND, text: REMINDER_TEXT.notice(r.typeLabel, r.teamName), link: checkInsLink(r.id), createdAt }))) })
    return null
  })
  if (sent) return refuse(409, REMINDER_TEXT.again(sent.id), { interventionId: sent.id })
  await opts.committed?.(null)
  await s.audit(user.id, 'resend reminders', undefined, { interventionIds: rows.map((r) => r.id) })
  return { ok: true as const, status: 200, body: { message: REMINDER_TEXT.sent }, undo: null }
}
