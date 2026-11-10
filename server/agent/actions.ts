// The changes Loopy can offer (F4, contract section A), keyed by kind. An entry only calls services: every check and
// write stays in the service the page's own route uses. How a card is stored and confirmed is in pending.ts.
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { quarterById } from '../../shared/calendar'
import { formatLongDate } from '../../shared/dates'
import { CHECK_IN_RESPONSES, LOCK_DAYS, measureName, NAME_REFUSALS, type Role } from '../../shared/domain'
import type { ActionPreview, FieldSource, LogFormState } from '../../shared/api'
import type { AuthUser } from '../auth'
import type { Services } from '../services'
import type { MetricDetail } from '../services/metrics'
import type { MetricEvent } from '../../shared/metrics'
import { planned, refuse, type Planned, type Refused } from '../routes/read'
import { peoplePatterns, requestSummary, requestSummaryCounted } from '../routes/summaries'
import { categorizeIntervention, categorizeUndo, duplicateTeams, logIntervention, logSchema, previewLog, recordCheckIn, removeLoggedIntervention, undoCheckIn } from '../routes/write'
import { ACTION_TEXT } from './pending'

type Committed = (undo: unknown) => Promise<void>
type Done = { ok: true; status: number; body: { message?: string } & Record<string, unknown>; undo?: unknown }
/** What a service returns. */
export type ServiceResult = Refused | Planned | Done
type Metric = [MetricEvent, MetricDetail]

export interface ActionKind {
  roles: readonly Role[]
  /** F4's tier: 'confirm' is shown on a card and runs only on Confirm. */
  tier: 'confirm'
  /** F4: what each reviewer mode does to this kind: 'waits' while verdicts are paused, as summaries do (FR-24). */
  whenModes: 'unchanged' | 'waits'
  /** What the kind lets the role do, as Loopy lists it (N3 a); a kind without it is not listed. */
  does?: string
  /** May be created by a rules-built tap (POST /api/ask/actions); never from model text. */
  fromTap: boolean
  input: z.ZodType
  /** The service in dryRun: every check it makes, and the plan, with no write. `payload` passed `input` at creation. */
  validate(s: Services, user: AuthUser, payload: any): Promise<Refused | Planned>
  /** `gate` says where each field came from (contract section A), so a default can say it is one. */
  preview(plan: Planned, payload: any, gate?: Record<string, string>): ActionPreview
  /** `epoch` goes to the service, whose write then lands only under the epoch the card was claimed in. */
  execute(s: Services, user: AuthUser, payload: any, opts: { from: ActionPreview['rows']; committed: Committed; epoch: number }): Promise<ServiceResult>
  undo?(s: Services, user: AuthUser, action: { payload: any; undo: any }, opts: { committed: Committed; epoch: number }): Promise<ServiceResult>
  /** Where a refusal sends the person next (F19). */
  nextStep: string
  /** Where a refused Undo sends the person next, when it is not `nextStep`. */
  undoNextStep?: string
  /** R-11 events, always with source 'loopy'; `made` is how the card was made: 'fill', 'rules' (N1) or 'tap'. */
  metricDone?(payload: any, body: Record<string, unknown>, made: string): Metric
  metricUndone?(payload: any): Metric
  /** Parts of the service's reply a receipt needs, added to Confirm's reply (a log's new ids and verdict dates). */
  receipt?(body: Record<string, unknown>): Record<string, unknown>
}

type LogInput = z.infer<typeof logSchema>
/** A log card's fields, and the teams the asker named that already run the plan (B5): shown on the card, never saved; only code sets them, never a tap. */
type LogPayload = LogInput & { left?: string[] }
type LogPlan = LogInput & { teams: string[]; definitionOfDone: string | null; earliestVerdictDate: string | null; verdictReason: string | null; perTeam: { name: string; after: string; entry?: string }[] | null }

/** The Log page's words for a verdict date, none, or one not yet known (LoggedPanel). */
const verdictText = (date: string | null, reason: string | null) => (date ? formatLongDate(date) : reason ? `None: ${reason}` : 'Not yet known')
const SOURCES = new Set<string>(['text', 'reading', 'menu', 'default', 'pick', 'set', 'rules'] satisfies FieldSource[])

/** The Log form with a log's fields (F9, D48): menu fields in the address, the rest in router state, never the "Other" name in a link. */
export function logFormLink(p: Partial<LogInput>): { form: string; formState: LogFormState } {
  const q = new URLSearchParams([...(p.teamIds ?? []).map((t) => ['team', t]), ...(p.type ? [['type', p.type]] : []), ...(p.focusItem ? [['focus', p.focusItem]] : []), ...(p.outcome ? [['outcome', p.outcome]] : [])])
  return { form: `${q}` ? `/log?${q}` : '/log', formState: { startDate: p.startDate, owner: p.owner, checkInWeeks: p.checkInWeeks, name: p.otherName } }
}

/** How a card says a field was not in the asker's words (B1: "Defaults are labeled"). */
const DEFAULTED: Record<string, string> = { menu: ' (menu default)', default: ' (default)' }
/** A summary card's note (G5): the page's own rules, said before Confirm. */
export const SUMMARY_NOTE = 'Its wording is drafted with AI and checked; its figures come from the rules. Editing and approval stay on the Leadership summary page.'
/** The Log form's own sentence (LogInterventionPage). */
const LOCK_NOTE = `After ${LOCK_DAYS} days, changes to the start date, focus item, or outcome no longer alter what is assessed.`

export const ACTIONS = new Map<string, ActionKind>([
  [
    'check-in.record',
    {
      roles: ['hrbp', 'manager'],
      tier: 'confirm',
      whenModes: 'unchanged',
      does: 'record check-ins',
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
  [
    // B1: a log filled from the asker's sentence, 1 to 30 teams, all or none, a manager one team per save, as
    // POST /interventions saves it. Its Undo is H3's same-day removal. A tap makes one too: B1's "Same for another team"
    // sends a done card's fields with another team, which the checks below take as they take a form's save.
    'log',
    {
      roles: ['hrbp', 'manager'],
      tier: 'confirm',
      whenModes: 'unchanged',
      does: 'prepare log entries for you to check',
      fromTap: true,
      input: logSchema,
      validate: async (s, user, p: LogPayload) => {
        // An "Other" name on a card is a name, never a person's (contract section A), whichever way the card was made.
        if (p.type === 'Other' && p.otherName && (await peoplePatterns(s)).some((x) => x.test(p.otherName!))) return refuse(400, NAME_REFUSALS.person)
        const plan = (await logIntervention(s, user, p, { dryRun: true })) as Refused | Planned
        if (!plan.ok) return plan
        const b = plan.plan.after as LogInput & { definitionOfDone: string | null }
        const engine = await s.data.engine()
        const preview = await previewLog(s, user, { startDate: b.startDate, focusItem: b.focusItem, outcome: b.outcome, teamIds: b.teamIds, type: b.type, otherName: b.otherName })
        const teams = b.teamIds.map((t) => engine.teams.get(t)!).sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true }))
        // B5: a card for several teams says, team by team, its own verdict date or the reason it has none, and the save's
        // refusal for each team left out as already running the plan; predicted flags stay on the Log form (section 11).
        const left = p.left?.length ? await duplicateTeams(s, user, { ...b, teamIds: p.left }) : []
        const rollout = teams.length + left.length > 1
        const perTeam = rollout
          ? [...preview.teams.map((t) => ({ name: t.teamName, after: verdictText(t.earliestVerdictDate, t.reason) })), ...left.map((d) => ({ name: engine.teams.get(d.teamId)!.name, after: d.text, entry: d.id }))].sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true }))
          : null
        // The other teams' own lines, by name; a reason none of them gets a date is said once, under the date.
        const own = preview.teams.flatMap((t) => [...(t.reason && t.reason !== preview.reason ? [t.reason] : []), ...t.warnings].map((w) => `${t.teamName}: ${w}`))
        const after: LogPlan = { ...b, teams: teams.map((t) => `${t.name} (${t.unitName}, ${t.function})`), earliestVerdictDate: preview.earliestVerdictDate, verdictReason: preview.reason, perTeam }
        // A name is a value, so it stays out of the title (contract section A).
        const title = `${b.type === 'Other' ? 'Other entry' : b.type} for ${teams.length === 1 ? teams[0].name : `${teams.length} teams`}`
        // Each log card is a record of its own, so a second log for the same team never stands in the way of the first's Undo.
        // Its teams for the scope checks on reading the card are every team it names, those left out included.
        return planned({}, after, { target: `log:${[...b.teamIds].sort().join(',')}:${randomUUID()}`, teams: [...b.teamIds, ...left.map((d) => d.teamId)], title, notes: rollout ? [LOCK_NOTE] : [...preview.warnings, ...own, LOCK_NOTE] })
      },
      preview: (plan, p: LogInput, gate = {}) => {
        const a = plan.plan.after as LogPlan
        const tag = (field: string) => DEFAULTED[gate[field]] ?? ''
        // I3: where each field came from, as code set it; a tapped card's fields carry none.
        const row = (label: string, after: string, source?: string, entry?: string) => ({ label, before: null, after, ...(source && SOURCES.has(source) ? { source: source as FieldSource } : {}), ...(entry ? { entry } : {}) })
        return {
          title: plan.about!.title,
          question: 'Log this intervention?',
          ...logFormLink(p),
          rows: [
            row('Intervention', p.type, gate.type),
            ...(p.type === 'Other' ? [row('Name', p.otherName!, gate.otherName)] : []),
            row(a.teams.length === 1 ? 'Team' : 'Teams', a.teams.join('; '), gate.teamIds),
            row('Start date', formatLongDate(p.startDate) + tag('startDate'), gate.startDate),
            row('Focus item', measureName(p.focusItem) + tag('focusItem'), gate.focusItem),
            row('Intended outcome', measureName(p.outcome) + tag('outcome'), gate.outcome),
            row('Owner', p.owner + tag('owner'), gate.owner),
            row('Check-ins', `Every ${p.checkInWeeks} weeks${tag('checkInWeeks')}`, gate.checkInWeeks),
            ...(a.definitionOfDone ? [row('Done means', a.definitionOfDone, 'menu')] : []),
            ...(a.perTeam ? a.perTeam.map((t) => row(t.name, t.after, 'rules', t.entry)) : [row('Earliest verdict date', verdictText(a.earliestVerdictDate, a.verdictReason), 'rules')]),
          ],
          notes: plan.about!.notes ?? [],
        }
      },
      execute: (s, user, p, { committed, epoch }) => logIntervention(s, user, p, { committed, epoch }),
      undo: (s, user, a, { committed, epoch }) => removeLoggedIntervention(s, user, { ids: a.undo.ids }, { committed, epoch }),
      nextStep: 'Open the Log form to check the fields and save from there.',
      undoNextStep: 'Open the entry to see it as it is now.',
      metricDone: (_p, body, made) => ['log_saved', { durationSeconds: null, teamCount: (body.created as unknown[]).length, device: null, aiFillUsed: made !== 'rules', source: 'loopy' }],
      metricUndone: (p) => ['log_removed', { teamCount: p.teamIds.length, device: null, source: 'loopy' }],
      receipt: (body) => ({ created: body.created, reason: body.reason }),
    },
  ],
  [
    // G5: a quarter's leadership summary, as the page's Request summary makes it (POST /summaries), offered by the quarter
    // briefing. Its wording is an AI request: Confirm counts it on the account's shared AI limits and keeps the model call
    // inside the request deadline; over a limit, or when the model fails, the rule-based wording, as on the page. No Undo.
    'summary.request',
    {
      roles: ['hrbp'],
      tier: 'confirm',
      whenModes: 'waits',
      does: 'request leadership summaries',
      fromTap: true,
      input: z.object({ quarterId: z.string() }).strict(),
      validate: async (s, user, p) => {
        const plan = (await requestSummary(s, user, p, false, { dryRun: true })) as Refused | Planned
        if (!plan.ok) return plan
        const { quarterId, units } = plan.plan.after as { quarterId: string; units: string[] }
        return planned({}, { quarterId, units }, { target: `summary:${quarterId}`, teams: [], title: `Leadership summary for ${quarterById(quarterId)!.label}`, form: '/summary', notes: [SUMMARY_NOTE, ACTION_TEXT.noUndo] })
      },
      preview: (plan) => {
        const a = plan.plan.after as { quarterId: string; units: string[] }
        return { title: plan.about!.title, question: 'Request this leadership summary?', form: plan.about!.form!, rows: [{ label: 'Quarter', before: null, after: quarterById(a.quarterId)!.label }, { label: 'Units', before: null, after: a.units.join(', ') }], notes: plan.about!.notes! }
      },
      execute: (s, user, p, { committed, epoch }) => requestSummaryCounted(s, user, p, { committed, epoch }),
      nextStep: 'Open Leadership summary to request it there.',
    },
  ],
  [
    // G3: one waiting "Other" entry filed under a menu option, as Menu's Categorize saves it (from: null, so only while it
    // still waits), HR business partners only, as the route requires. The card shows the option's own description and
    // definition of done beside the entry, never a mark or a guess (Q17a). Its Undo is D51's, by the change id saved.
    'categorize',
    {
      roles: ['hrbp'],
      tier: 'confirm',
      whenModes: 'unchanged',
      does: 'categorize "Other" entries',
      fromTap: true,
      input: z.object({ interventionId: z.string(), category: z.string() }).strict(),
      validate: (s, user, p) => categorizeIntervention(s, user, p.interventionId, { category: p.category, from: null }, { dryRun: true }) as Promise<Refused | Planned>,
      preview: (plan) => {
        const a = plan.plan.after as { playbookCategory: string; name: string; description: string; definitionOfDone: string }
        return {
          title: plan.about!.title,
          question: `Categorize as ${a.playbookCategory}?`,
          form: plan.about!.form!,
          rows: [
            { label: 'Name', before: null, after: a.name },
            { label: 'Category', before: 'Waiting to be categorized', after: a.playbookCategory },
            { label: 'Description', before: null, after: a.description },
            { label: 'Done means', before: null, after: a.definitionOfDone },
          ],
          notes: plan.about!.notes!,
        }
      },
      execute: (s, user, p, { committed, epoch }) => categorizeIntervention(s, user, p.interventionId, { category: p.category, from: null }, { committed, epoch }),
      undo: (s, user, a, { committed, epoch }) => categorizeUndo(s, user, a.payload.interventionId, { changeId: a.undo.changeId }, { committed, epoch }),
      nextStep: 'Open Menu to categorize it there.',
      undoNextStep: 'Open Menu to see the entry as it is now.',
      receipt: (body) => ({ category: body.category }),
    },
  ],
])

/** The changes the role may ask Loopy for now, from the table Confirm enforces (N3 a): a kind that waits drops out while verdicts are paused. */
export const capabilities = (role: Role, modes: { pauseVerdicts: boolean }) => [...ACTIONS.values()].flatMap((k) => (k.does && k.roles.includes(role) && !(k.whenModes === 'waits' && modes.pauseVerdicts) ? [k.does] : []))
