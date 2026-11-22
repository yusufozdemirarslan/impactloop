// Read-only routes behind each screen. Role and data scope are enforced here, on the server.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Router, type Response } from 'express'
import { quarterById } from '../../shared/calendar'
import { addDays, formatDate } from '../../shared/dates'
import { OUTCOMES, REVIEW_QUESTIONS, SYNTHETIC_NOTICE, isItem, type MeasureId } from '../../shared/domain'
import type { CheckInsDto, EarlierResultDto } from '../../shared/api'
import type { Confidence, Tier, VerdictLabel } from '../../shared/domain'
import type { Assessment, InterventionChart } from '../../shared/types'
import type { AuthUser } from '../auth'
import { requireRole } from '../auth'
import { askerView, correctionsFor, currentAnswer, earlierQuestions, modedResult, rechecked, visibleTurn, type Modes } from '../agent/history'
import { isLate } from '../analysis/checkins'
import { cautionFlag, typeLabel, type Engine } from '../analysis/engine'
import { dashboard, interventionList, interventionSummary, leaderDashboard, playbook, quarterTrend, teamResults, weekTrend } from '../analysis/reports'
import { WORKSPACE } from '../data/org'
import type { Services } from '../services'
import { hiddenNoticeKinds, userOf } from '../services'
import { undoStop } from './write'

/** A result's state label while reviewers pause verdicts (FR-24); history.ts reads it from stored answers (agent-2). */
export const PAUSED_STATE_LABEL = 'Verdicts paused by reviewers'

/** Reviewer mode "pause verdicts" (FR-24): results stay descriptive, with no label, tier or confidence. */
export function applyModes(a: Assessment, modes: { pauseVerdicts: boolean }): Assessment & { paused?: boolean } {
  if (!modes.pauseVerdicts || a.state !== 'verdict') return a
  // Nothing that hints at the verdict held back: no comparison conclusion and no reason confidence was lowered (audit 7).
  const unmatched = (texts: string[]) => texts.filter((t) => !t.startsWith('Change matched'))
  return {
    ...a,
    matchedSimilarTeams: false,
    matchedBroaderTrend: false,
    caveats: unmatched(a.caveats),
    showYourWork: { ...a.showYourWork, confidenceReasons: [], limitations: unmatched(a.showYourWork.limitations) },
    paused: true,
    label: undefined,
    tier: 1,
    tierName: 'Descriptive',
    confidence: undefined,
    confidenceReasons: [],
    stateLabel: PAUSED_STATE_LABEL,
    direction: 'no verdict',
    lines: a.lines.map((l) => ({ ...l, meaningful: false, direction: 'no meaningful change', matchedSimilarTeams: false, matchedBroaderTrend: false })),
    nextStep: 'Continue; reviewers have paused verdicts',
    nextStepReason: 'Reviewers paused verdicts while they check answers. Changes are shown with their ranges only.',
    expansionQualifies: false,
    explanation: 'Reviewers have paused verdicts. Here is what has changed so far, shown with likely ranges and no label.',
  }
}

export async function modesOf(s: Services) {
  const st = await s.data.state()
  return { pauseVerdicts: st.pauseVerdicts, limitToDescriptions: st.limitToDescriptions }
}

export async function teamInScope(s: Services, user: AuthUser, teamId: string) {
  return (await s.scope(user)).teamIds.has(teamId)
}

/** A write service's refusal; the route sends `status` and `body` as they are. */
export type Refused = { ok: false; status: number; body: { error: string; code?: string; interventionId?: string; problems?: string[] } }
export const refuse = (status: number, error: string, extra?: Omit<Refused['body'], 'error'>): Refused => ({ ok: false, status, body: { error, ...extra } })

/** What a dry run returns right before the first write: the values the write would change, as they stand and as it would leave them. */
export type Planned = { ok: true; status: 200; body: null; plan: { before: Record<string, unknown>; after: Record<string, unknown> }; about?: PlanAbout }
/** What a confirmation card needs to name: the record, the teams it touches and a code-built title. */
export type PlanAbout = { target: string; teams: string[]; title: string; form?: string; notes?: string[]; units?: string[] }
export const planned = (before: Record<string, unknown>, after: Record<string, unknown>, about?: PlanAbout): Planned => ({ ok: true, status: 200, body: null, plan: { before, after }, ...(about ? { about } : {}) })

/**
 * Options of a write service. `dryRun` runs every check and writes nothing. `committed` runs right after the transaction
 * commits, before audit, notices or engine reads; every success fires it, a correction with nothing to change at once,
 * with null. `from` holds the values the write must still find. `epoch` is the one a Loopy card was claimed under.
 */
export type WriteOpts<Undo, From = never> = { dryRun?: true; committed?: (undo: Undo) => Promise<void>; from?: From; epoch?: number }

/** The check-in rows of the user's teams (F6), which the Check-ins page and Loopy both read live, never from a stored answer. */
export async function dueCheckIns(s: Services, user: AuthUser): Promise<CheckInsDto> {
  const engine = await s.data.engine()
  const scope = await s.scope(user)
  const rows = interventionList(engine, scope.teamIds)
  // Same-day check-ins in the order SQLite gave them (its interventionId, number index), which ids follow only until a
  // corrected schedule re-creates check-ins; the history keeps this order through its stable sort.
  const db = await s.db.checkIn.findMany({ where: { interventionId: { in: rows.map((x) => x.id) } }, orderBy: [{ dueDate: 'asc' }, { interventionId: 'asc' }, { number: 'asc' }] })
  const byIv = new Map(rows.map((x) => [x.id, x]))
  const dto = (c: (typeof db)[number]) => {
    const iv = byIv.get(c.interventionId)!
    const recorded = c.recordedDate && c.recordedDate <= engine.currentDate
    return {
      id: c.id,
      number: c.number,
      dueDate: c.dueDate,
      recordedDate: recorded ? c.recordedDate : null,
      response: recorded ? c.response : null,
      late: !!recorded && isLate(c.dueDate, c.recordedDate!, c.recordedById !== null),
      lateIfNow: !recorded && isLate(c.dueDate, engine.currentDate, true),
      overdue: !recorded && iv.checkInsOpen && c.dueDate < engine.currentDate,
      intervention: { id: iv.id, typeLabel: iv.typeLabel, teamId: iv.teamId, teamName: iv.teamName, status: iv.status },
    }
  }
  const active = db.filter((c) => byIv.get(c.interventionId)!.checkInsOpen)
  const recordedAll = db.filter((c) => c.recordedDate && c.recordedDate <= engine.currentDate)
  return {
    currentDate: engine.currentDate,
    reviewQuestions: REVIEW_QUESTIONS,
    // Q15b: a check-in is the team's own review, so Loopy offers managers the answers and HR business partners a link.
    answerInLoopy: user.role === 'manager',
    due: active.filter((c) => !(c.recordedDate && c.recordedDate <= engine.currentDate) && c.dueDate <= addDays(engine.currentDate, 14)).map(dto),
    history: recordedAll
      .sort((a, b) => b.recordedDate!.localeCompare(a.recordedDate!))
      .slice(0, 40)
      .map(dto),
    // Every check-in recorded on the user's teams: the history holds only the newest 40, and its note gives the total (log-2).
    historyTotal: recordedAll.length,
  }
}

/** What a removed entry's address says (H3): one plain line, and no page. */
export const removedText = (id: string, date: string) => `${id} was removed on ${formatDate(date)}, the day it was logged.`

/** Loads an intervention the user may see, or refuses 404/403; a removed one (H3) is no intervention. */
export async function findScopedIntervention(s: Services, user: AuthUser, id: string) {
  const iv = await s.db.intervention.findUnique({ where: { id } })
  if (!iv) return refuse(404, 'No intervention with that id.')
  if (!(await teamInScope(s, user, iv.teamId))) return refuse(403, 'This intervention is outside your teams.')
  if (iv.removedDate) return refuse(404, removedText(iv.id, iv.removedDate))
  return { ok: true as const, iv }
}

/** Loads an intervention the user may see, or answers 404/403. */
export async function scopedIntervention(s: Services, user: AuthUser, id: string, res: Response) {
  const found = await findScopedIntervention(s, user, id)
  if (!found.ok) return void res.status(found.status).json(found.body)
  return found.iv
}

/**
 * The notices a user sees in the role they act in (R-16): kinds meant for that role, an intervention's notice only
 * when the role's scope holds its team, so no notice leads to a screen the role cannot open, and, for the all-roles
 * account, a review outcome only when the role may reopen the turn it quotes. Newest first, at most 30, counted after
 * these checks, so notices hidden in this role never push visible ones out. Newest by id: notices are dated on the app's
 * clock (UX-04), which a reset moves back, so their dates alone could put a notice from before the reset first.
 */
async function visibleNotices(s: Services, user: AuthUser) {
  const all = await s.db.notification.findMany({ where: { userId: user.id, kind: { notIn: hiddenNoticeKinds(user.role) } }, orderBy: { id: 'desc' }, take: 300 })
  // An intervention's page, or its rows on Check-ins (a reminder, G2).
  const ivOf = (link: string | null) => /^\/(?:interventions\/|check-ins\?intervention=)(IL-\d+)$/.exec(link ?? '')?.[1]
  // A review outcome links to the asker's conversation and, since R-16, names the reviewed turn. An account with one role
  // reads every outcome of its own questions (FR-22, FR-23); only the all-roles account (D35) acts in roles other than
  // the one it asked in.
  const askOf = (n: { kind: string; link: string | null }) => {
    const m = n.kind === 'review' && user.roles.length > 1 ? /^\/ask\?c=([a-f0-9-]{36})(?:&turn=(\d+))?$/.exec(n.link ?? '') : null
    return m ? { conversationId: m[1], turn: m[2] ? Number(m[2]) : null } : null
  }
  const ids = all.flatMap((n) => ivOf(n.link) ?? [])
  const conversations = [...new Set(all.flatMap((n) => askOf(n)?.conversationId ?? []))]
  if (!ids.length && !conversations.length) return all.slice(0, 30)
  const scope = await s.scope(user)
  // An intervention a reset deleted, or one removed the day it was logged (H3), has no team, so its notice is not listed either.
  const teamOf = new Map((ids.length ? await s.db.intervention.findMany({ where: { id: { in: ids }, removedDate: null }, select: { id: true, teamId: true } }) : []).map((x) => [x.id, x.teamId]))
  // A review outcome quotes the question and the reviewer's note, so it follows Ask's own check (R-13): it shows only
  // while the active role may reopen the turn, or, for a notice from before notices named their turn, every turn of
  // its conversation. A turn that no longer exists, or whose conversation the asker deleted (D171), hides its notice.
  const turns = conversations.length ? await s.db.agentQuery.findMany({ where: { userId: user.id, conversationId: { in: conversations }, deletedAt: null }, select: { id: true, conversationId: true, question: true, answer: true, cacheKey: true, correctedExplanation: true, createdAt: true } }) : []
  const view = turns.length ? askerView(await s.data.engine(), user, scope) : null
  const corrections = await correctionsFor(s, turns)
  const earlier = earlierQuestions(turns)
  const visible = new Map(turns.map((q) => [q.id, !!view && visibleTurn(q.question, rechecked(currentAnswer(q, corrections), q.question, earlier.get(q.id)), view, earlier.get(q.id))]))
  // G2: a reminder shows on the app date it was sent (until the next add), while its intervention has an overdue check-in.
  const engine = all.some((n) => n.kind === 'reminder') ? await s.data.engine() : null
  const due = (n: { kind: string; createdAt: Date }, id: string) => {
    const iv = engine?.interventions.get(id)
    return !!iv && n.createdAt.toISOString().slice(0, 10) === engine!.currentDate && interventionSummary(engine!, iv).overdue > 0
  }
  return all
    .filter((n) => {
      const id = ivOf(n.link)
      if (id) return scope.teamIds.has(teamOf.get(id) ?? '') && (n.kind !== 'reminder' || due(n, id))
      const ask = askOf(n)
      if (!ask) return true
      if (ask.turn !== null) return visible.get(ask.turn) === true
      const own = turns.filter((q) => q.conversationId === ask.conversationId)
      return own.length > 0 && own.every((q) => visible.get(q.id))
    })
    .slice(0, 30)
}

/** Home's "Start here" example (R-08): the PRD's flagship story, weekly one-on-ones on Mortgage Servicing (Section 5, acceptance scenario 1). */
const START_HERE = { teamId: 'C', type: 'Weekly one-on-ones', question: 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?' }

/** The original intervention behind it (never one logged during use) and the question Ask opens with; null when Mortgage Servicing is outside the scope. */
export function startHere(engine: Engine, teamIds: Set<string>) {
  if (!teamIds.has(START_HERE.teamId)) return null
  const iv = [...engine.interventions.values()]
    .filter((x) => x.teamId === START_HERE.teamId && x.type === START_HERE.type && !x.loggedDuringUse)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  return iv ? { interventionId: iv.id, teamName: engine.teams.get(iv.teamId)!.name, typeLabel: typeLabel(iv), question: START_HERE.question } : null
}

export function readRoutes(s: Services) {
  const r = Router()
  const work = requireRole('hrbp', 'manager')

  r.get('/meta', requireRole(), async (req, res) => {
    const user = userOf(req)
    const st = await s.data.state()
    const scope = await s.scope(user)
    const items = await s.db.gallupItem.findMany({ orderBy: { sortOrder: 'asc' } })
    const menu = await s.db.menuOption.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] })
    const quarters = await s.db.quarter.findMany({ where: { loaded: true }, orderBy: { id: 'asc' } })
    const units = await s.db.unit.findMany({ where: { id: { in: [...scope.unitIds] } }, orderBy: { name: 'asc' } })
    const gallup = JSON.parse((await s.db.referenceDoc.findUniqueOrThrow({ where: { key: 'gallup' } })).content)
    const teams = await s.db.team.findMany({ where: { id: { in: [...scope.teamIds] } }, orderBy: { name: 'asc' } })
    res.json({
      workspace: WORKSPACE,
      currentDate: st.currentDate,
      loadedThrough: { id: st.loadedThrough, label: quarterById(st.loadedThrough)!.label },
      ruleVersion: st.ruleVersion,
      dataRevision: st.dataRevision,
      syntheticNotice: SYNTHETIC_NOTICE,
      gallupNotice: gallup.notice,
      reviewQuestions: REVIEW_QUESTIONS,
      modes: { pauseVerdicts: st.pauseVerdicts, limitToDescriptions: st.limitToDescriptions, pauseActions: st.pauseActions },
      items: items.map((i) => ({ id: i.id, name: i.name, level: i.level, foundation: i.foundation, wording: i.wording })),
      outcomes: OUTCOMES,
      menu: menu.map((m) => ({ id: m.id, type: m.type, description: m.description, definitionOfDone: m.definitionOfDone, focusItem: m.focusItem, outcome: m.outcome, status: m.status })),
      quarters: quarters.map((q) => ({ id: q.id, label: q.label, short: q.short })),
      units: units.map((u) => ({ id: u.id, name: u.name })),
      teams: teams.map((t) => ({ id: t.id, name: t.name, unitId: t.unitId, function: t.function })),
    })
  })

  r.get('/dashboard', requireRole('hrbp', 'manager', 'leader'), async (req, res) => {
    const user = userOf(req)
    const engine = await s.data.engine()
    const scope = await s.scope(user)
    // Follow-through only, with no verdict count, so nothing here changes while reviewers pause verdicts (api-1).
    if (user.role === 'leader') return void res.json({ kind: 'units', ...leaderDashboard(engine, scope.unitIds) })
    const modes = await modesOf(s)
    const d = dashboard(engine, scope.teamIds, user.role === 'hrbp')
    // Home's Start here card leads with a verdict, so it waits while reviewers pause verdicts (FR-24).
    if (!modes.pauseVerdicts) return void res.json({ kind: 'teams', ...d, startHere: startHere(engine, scope.teamIds) })
    res.json({
      kind: 'teams',
      ...d,
      startHere: null,
      kpis: { ...d.kpis, verdicts: null, improvements: null },
      recent: d.recent.map((x) => ({ ...x, assessment: applyModes(x.assessment, modes) })),
      rows: d.rows.map((row) => ({ ...row, latest: row.latest && { ...row.latest, label: null, tier: row.latest.state === 'verdict' ? 1 : row.latest.tier, stateLabel: row.latest.state === 'verdict' ? PAUSED_STATE_LABEL : row.latest.stateLabel } })),
    })
  })

  r.get('/teams', work, async (req, res) => {
    const engine = await s.data.engine()
    const scope = await s.scope(userOf(req))
    const modes = await modesOf(s)
    const rows = [...scope.teamIds]
      .map((id) => {
        const tr = teamResults(engine, id)
        return {
          team: tr.team,
          engagement: tr.engagement.value,
          responseRate: tr.responseRate,
          interventions: tr.interventions.length,
          latest: tr.interventions.length ? applyModes(tr.interventions[tr.interventions.length - 1].assessment, modes).stateLabel : null,
        }
      })
      .sort((a, b) => a.team.name.localeCompare(b.team.name, 'en', { numeric: true }))
    res.json({ latestQuarter: quarterById(engine.panel.quarterIds[engine.panel.quarterIds.length - 1])!.label, teams: rows })
  })

  r.get('/teams/:id', work, async (req, res) => {
    const id = String(req.params.id)
    const engine = await s.data.engine()
    if (!engine.teams.has(id)) return void res.status(404).json({ error: 'No team with that id.' })
    if (!(await teamInScope(s, userOf(req), id))) return void res.status(403).json({ error: 'This team is outside your scope.' })
    const modes = await modesOf(s)
    const tr = teamResults(engine, id)
    res.json({ ...tr, interventions: tr.interventions.map((x) => ({ ...x, assessment: applyModes(x.assessment, modes) })) })
  })

  r.get('/teams/:id/trend', work, async (req, res) => {
    const id = String(req.params.id)
    const measure = String(req.query.measure ?? '')
    const granularity = req.query.granularity === 'week' ? 'week' : 'quarter'
    const engine = await s.data.engine()
    if (!engine.teams.has(id)) return void res.status(404).json({ error: 'No team with that id.' })
    if (!(await teamInScope(s, userOf(req), id))) return void res.status(403).json({ error: 'This team is outside your scope.' })
    const weekly = ['absenteeism', 'productivity', 'csat', 'workCompleted', 'members']
    if (granularity === 'week' && !weekly.includes(measure)) return void res.status(400).json({ error: 'Weekly trends exist for absenteeism, productivity, csat, workCompleted and members.' })
    if (granularity === 'quarter' && !(isItem(measure) || ['turnover', 'absenteeism', 'productivity', 'csat', 'engagement', 'response'].includes(measure))) return void res.status(400).json({ error: 'Unknown measure.' })
    if (engine.panel.belowMinimum(id)) return void res.json({ team: id, measure, granularity, suppressed: true, points: [] })
    const points = granularity === 'week' ? weekTrend(engine, id, measure as 'absenteeism') : quarterTrend(engine, id, measure as MeasureId)
    res.json({ team: id, measure, granularity, suppressed: false, points })
  })

  r.get('/interventions', work, async (req, res) => {
    const engine = await s.data.engine()
    const scope = await s.scope(userOf(req))
    const modes = await modesOf(s)
    res.json({ interventions: interventionList(engine, scope.teamIds).map((x) => ({ ...x, assessment: applyModes(x.assessment, modes) })) })
  })

  r.get('/interventions/:id', work, async (req, res) => {
    const user = userOf(req)
    const iv = await scopedIntervention(s, user, String(req.params.id), res)
    if (!iv) return
    // H4: while its route would take it, the page offers Undo the stop with what it brings back (every check, run dry).
    const undo = iv.stoppedDate ? ((await undoStop(s, user, iv.id, { dryRun: true })) as Refused | Planned) : null
    res.json({ ...(await interventionDetail(s, await s.data.engine(), iv.id)), stopUndo: undo?.ok ? (undo.about?.notes?.[0] ?? null) : null })
  })

  r.get('/check-ins', work, async (req, res) => void res.json(await dueCheckIns(s, userOf(req))))

  r.get('/playbook', requireRole('hrbp', 'manager', 'reviewer'), async (req, res) => {
    const engine = await s.data.engine()
    const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : 'all'
    const withdrawn = await s.db.playbookWithdrawal.findMany({ orderBy: { id: 'asc' } })
    const menu = await s.db.menuOption.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] })
    const modes = await modesOf(s)
    const cells = playbook(engine, outcome, withdrawn, await s.menuTypes())
    res.json({
      outcome,
      paused: modes.pauseVerdicts,
      // While reviewers pause verdicts, no verdict counts are shown anywhere.
      cells: modes.pauseVerdicts ? cells.map((c) => ({ ...c, suppressed: true, teams: 0, counts: Object.fromEntries(Object.keys(c.counts).map((k) => [k, 0])), tier3: 0, tier2: 0, overlaps: 0 })) : cells,
      menu: menu.map((m) => ({ type: m.type, description: m.description, focusItem: m.focusItem, outcome: m.outcome, status: m.status })),
      withdrawals: userOf(req).role === 'reviewer' ? withdrawn : withdrawn.map((w) => ({ type: w.type, function: w.function })),
    })
  })

  r.get('/library', requireRole(), async (_req, res) => {
    const entries = await s.db.libraryEntry.findMany({ orderBy: { sortOrder: 'asc' } })
    const items = await s.db.gallupItem.findMany({ orderBy: { sortOrder: 'asc' } })
    const menu = await s.db.menuOption.findMany({ where: { status: 'Active' }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] })
    const gallup = JSON.parse((await s.db.referenceDoc.findUniqueOrThrow({ where: { key: 'gallup' } })).content)
    res.json({
      entries,
      items: items.map((i) => ({ id: i.id, name: i.name, level: i.level, foundation: i.foundation, wording: i.wording, discussion: JSON.parse(i.discussion) })),
      menu,
      reviewQuestions: gallup.reviewQuestions,
      gallupNotice: gallup.notice,
      gallupSource: gallup.source,
    })
  })

  r.get('/menu', requireRole('hrbp', 'admin'), async (_req, res) => {
    const menu = (await s.db.menuOption.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] })).map((m) => ({ id: m.id, type: m.type, description: m.description, definitionOfDone: m.definitionOfDone, focusItem: m.focusItem, outcome: m.outcome, status: m.status }))
    const engine = await s.data.engine()
    const scope = await s.scope(userOf(_req))
    const uncategorized = [...engine.interventions.values()]
      .filter((iv) => iv.type === 'Other' && !iv.playbookCategory && scope.teamIds.has(iv.teamId))
      .map((iv) => ({ id: iv.id, otherName: iv.otherName, teamId: iv.teamId, teamName: engine.teams.get(iv.teamId)!.name, startDate: iv.startDate, focusItem: iv.focusItem, outcome: iv.outcome, loggedDuringUse: iv.loggedDuringUse }))
    res.json({ menu, uncategorized })
  })

  r.get('/notifications', requireRole(), async (req, res) => {
    const list = await visibleNotices(s, userOf(req))
    res.json({ notifications: list, unread: list.filter((n) => !n.readAt).length })
  })

  // Opening the bell marks read only what this role sees: the all-roles account's other notices stay unread.
  r.post('/notifications/read', requireRole(), async (req, res) => {
    const ids = (await visibleNotices(s, userOf(req))).filter((n) => !n.readAt).map((n) => n.id)
    if (ids.length) await s.db.notification.updateMany({ where: { id: { in: ids } }, data: { readAt: new Date() } })
    res.status(204).end()
  })

  // The ground truth is read as shipped, never from a copy a database kept: an older copy, as a database seeded before
  // D86 and D87 holds, can name a headcount or a count below the privacy minimum, and none may leave the server (D26, D128).
  r.get('/data-guide', requireRole('reviewer'), async (_req, res) => {
    const truth = JSON.parse(readFileSync(join('data', 'ground_truth.json'), 'utf8'))
    const contract = JSON.parse((await s.db.referenceDoc.findUniqueOrThrow({ where: { key: 'data_contract' } })).content)
    const reports = await s.db.testReport.findMany({ orderBy: { createdAt: 'desc' }, take: 10 })
    res.json({ truth, contract, reports: reports.map((t) => ({ ...t, summary: JSON.parse(t.summary) })) })
  })

  return r
}


/**
 * An entry's earlier results (E4), newest first, each dated by the arrival that replaced it, under the reviewer modes as
 * the live result beside them. Kept as history only: no count, summary, playbook or tool reads them.
 */
export async function earlierResults(s: Services, id: string, modes: Modes): Promise<EarlierResultDto[]> {
  const rows = await s.db.resultSnapshot.findMany({ where: { interventionId: id }, orderBy: { quarterId: 'desc' } })
  return rows.map((r) => {
    const q = quarterById(r.quarterId)!
    const shown = modedResult({ state: r.state, stateLabel: r.stateLabel, label: r.label, tier: r.tier, confidence: r.confidence, flags: (r.reasons as string[]).map(cautionFlag) }, modes)
    return { quarterId: r.quarterId, quarterLabel: q.label, until: q.arrives, stateLabel: shown.stateLabel, label: shown.label as VerdictLabel | null, tier: shown.tier as Tier, confidence: shown.confidence as Confidence | null, flags: shown.flags, completion: r.completion, isFinal: r.isFinal }
  })
}

/** Everything the intervention detail screen needs (FR-05 to FR-10, FR-14). */
export async function interventionDetail(s: Services, engine: Engine, id: string) {
  const iv = engine.interventions.get(id)!
  const modes = await modesOf(s)
  const summary = interventionSummary(engine, iv)
  const assessment = applyModes(summary.assessment, modes)
  const item = await s.db.gallupItem.findUnique({ where: { id: iv.assessedFocusItem } })
  const gallup = JSON.parse((await s.db.referenceDoc.findUniqueOrThrow({ where: { key: 'gallup' } })).content)
  // In the order made, by id: also for changes saved within the same millisecond (a category and its undo, R-15), and
  // whatever their dates, which follow the app's clock (UX-04).
  const changes = await s.db.interventionChange.findMany({ where: { interventionId: id }, orderBy: { id: 'asc' } })
  const checkIns = await s.db.checkIn.findMany({ where: { interventionId: id }, orderBy: { number: 'asc' } })
  const suppressed = engine.panel.belowMinimum(iv.teamId)
  return {
    intervention: { ...summary, assessment },
    team: { id: iv.teamId, name: engine.teams.get(iv.teamId)!.name, function: engine.teams.get(iv.teamId)!.function, unitName: engine.teams.get(iv.teamId)!.unitName, suppressed },
    // No chart for a team below the privacy minimum, whatever the intervention's state (stopped included).
    charts: assessment.state === 'not-reportable' || suppressed ? [] : [engine.chart(id, iv.assessedOutcome as MeasureId), engine.chart(id, iv.assessedFocusItem)].filter((c): c is InterventionChart => !!c),
    earlierResults: suppressed ? [] : await earlierResults(s, id, { pauseVerdicts: modes.pauseVerdicts, limitToDescriptions: false }),
    checkIns: checkIns.map((c) => {
      const recorded = c.recordedDate && c.recordedDate <= engine.currentDate
      return { id: c.id, number: c.number, dueDate: c.dueDate, recordedDate: recorded ? c.recordedDate : null, response: recorded ? c.response : null, late: !!recorded && isLate(c.dueDate, c.recordedDate!, c.recordedById !== null), overdue: !recorded && summary.checkInsOpen && c.dueDate < engine.currentDate }
    }),
    history: changes.map((c) => ({ at: c.changedAt, kind: c.kind, field: c.field, from: c.oldValue, to: c.newValue, affectsAssessment: c.affectsAssessment })),
    discussion: item ? { item: { id: item.id, name: item.name, wording: item.wording }, paragraphs: (JSON.parse(item.discussion) as string[]).slice(0, 3), reviewQuestions: REVIEW_QUESTIONS, notice: gallup.notice } : null,
  }
}
