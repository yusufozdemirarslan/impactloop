// The changes Loopy can offer (F4, contract section A), keyed by kind. An entry only calls services: every check and
// write stays in the service the page's own route uses. How a card is stored and confirmed is in pending.ts.
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { quarterById } from '../../shared/calendar'
import { addDays, datePhrasesIn, formatLongDate, resolveRelativeDate } from '../../shared/dates'
import { CHECK_IN_RESPONSES, LOCK_DAYS, MAX_FUTURE_START_DAYS, MAX_PAST_START_DAYS, measureName, NAME_REFUSALS, type Role } from '../../shared/domain'
import { correctable, stoppable } from '../../shared/links'
import type { ActionPreview, AnswerHandoff, FieldSource, LogFormState } from '../../shared/api'
import { interventionSummary } from '../analysis/reports'
import type { AuthUser } from '../auth'
import type { Engine } from '../analysis/engine'
import type { Services } from '../services'
import type { MetricDetail } from '../services/metrics'
import type { MetricEvent } from '../../shared/metrics'
import { dueCheckIns, planned, refuse, type Planned, type Refused } from '../routes/read'
import { peoplePatterns, requestSummary, requestSummaryCounted } from '../routes/summaries'
import { categorizeIntervention, categorizeUndo, duplicateTeams, logIntervention, logSchema, previewLog, recordCheckIn, removeLoggedIntervention, undoCheckIn } from '../routes/write'
import { inWords, teamsSaid } from './check'
import type { ToolDef } from './llm'
import { ACTION_TEXT } from './pending'
import { fn, idsIn, obj } from './tools'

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
  /**
   * F1: the read-only tool a model may call to propose this kind, which joins Ask's one fixed tool list. `asked`: words
   * that ask for the change, which the asker's own words must hold (F4's gate). `input`: the kind's input from the tool's
   * arguments, every target and value taken from the asker's words, never chosen by the model; or why not. It only reads.
   */
  propose?: { tool: ToolDef; asked: RegExp; input(s: Services, user: AuthUser, args: Record<string, unknown>, gate: Gate): Promise<{ input: unknown; gate: Record<string, string> } | { error: string }> }
}

/**
 * F4's your-words gate, read once per Ask turn from the asker's question (contract section A): the IL ids it names, and
 * the teams it names in any letter case (Team C apart from Team CC, "Team G's" too) or through those ids. The stored
 * "Other" names of the asker's teams are cut out first, whole words in any case, so such a name, however it reads, is never
 * the asker's words (I2). Only names of three words or more that are not one of FR-03's answers: a short one ("Not", "Team
 * G", "record") is everyday words, which a name must never take out of anyone's question.
 */
export interface Gate {
  words: string
  ids: string[]
  teams: string[]
  /**
   * Where the ids and teams came from when the words name none (S7a): the record on the asker's screen, resolved by code
   * (P2), or a clarifying question's choice the asker tapped (A4). Neither adds words, so neither can ask for a change.
   */
  via?: 'page' | 'pick'
}

export function yourWords(engine: Engine, question: string, scopeTeams: Set<string>): Gate {
  const cut = (n: string) => n.trim().split(/\s+/).length >= 3 && !CHECK_IN_RESPONSES.some((r) => r.toLowerCase() === n.trim().toLowerCase())
  const names = [...new Set([...engine.interventions.values()].flatMap((iv) => (iv.otherName && scopeTeams.has(iv.teamId) && cut(iv.otherName) ? [iv.otherName] : [])))].sort((a, b) => b.length - a.length)
  const words = names.reduce((t, n) => t.replace(new RegExp(`(?<!\\w)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'gi'), ' '), question)
  const ids = idsIn(words).filter((id) => engine.interventions.has(id))
  // A possessive ("Team G's") names the team, as N1's reader takes it (readCheckIn).
  return { words, ids, teams: [...new Set([...teamsSaid(words.replace(/\b(teams?\s+[a-z]{1,2})['’]s\b/gi, '$1')), ...ids.map((id) => engine.interventions.get(id)!.teamId)])] }
}

/**
 * The entry a proposal is about, or why none: one the asker named by its IL id or, naming none, the one entry of `open` on
 * a team they named, or the one there whose menu option they named. Two that fit are never the model's to choose between.
 */
async function entryNamed(s: Services, gate: Gate, id: unknown, open: { id: string; teamId: string; type: string }[]) {
  const iv = typeof id === 'string' ? (await s.data.engine()).interventions.get(id.trim().toUpperCase()) : undefined
  if (!iv || !(gate.ids.length ? gate.ids.includes(iv.id) : gate.teams.includes(iv.teamId))) return PROPOSE_TEXT.notNamed
  if (gate.ids.length) return iv
  const there = open.filter((o) => o.teamId === iv.teamId)
  const typed = there.filter((o) => inWords(gate.words, o.type))
  const one = new Set((typed.length ? typed : there).map((o) => o.id))
  return one.size === 1 && one.has(iv.id) ? iv : PROPOSE_TEXT.entry
}

/** New copy (SM): why a model's proposal makes no card, and the words code writes on an action turn (F3). */
export const PROPOSE_TEXT = {
  notAsked: 'Loopy prepares a card only for a change you ask for in your own words.',
  notNamed: 'Name the team or the IL id the change is for.',
  entry: 'Name the IL id of the entry the change is for.',
  /** Q15b: a check-in is the team's own review, so an HR business partner gets the page, never a card to confirm. */
  checkInPage: 'A check-in is the team’s own review: open it on the Check-ins page.',
  answer: 'Say the answer: Done as planned, Partly done or Not done.',
  noCheckIn: (id: string) => `${id} has no check-in to record now.`,
  category: 'Say the menu option to file the entry under.',
  quarter: 'Say the quarter, such as Q3 2026.',
  /** To the model only, after a proposal tool called for words that ask for no change. */
  answerInstead: 'The user asked for no change: answer their question with the other tools, as if this tool had not been called.',
  /** To the model only, with a proposal's title. */
  proposed: 'Code shows this card under your answer, and only the user’s Confirm saves it: never say the change is made.',
  made: 'Check the card: nothing changes until you confirm it.',
  none: 'No card was made. Ask again, naming the team and the change.',
  which: (titles: string[]) => `Which change do you mean: ${titles.join(', or ')}? Ask for one at a time.`,
  /** A question that names only teams outside the asker's scope: code's decline, whatever the model read (FR-04). */
  outsideScope: (teams: string[]) => `${teams.map((t) => `Team ${t}`).join(' and ')} ${teams.length > 1 ? 'are' : 'is'} outside your scope, so Loopy shows no results for ${teams.length > 1 ? 'them' : 'it'}.`,
  /** Q3a: a logging request typed into Ask. */
  logging: 'Loopy logs interventions in its own mode: choose "Log an intervention" in Loopy and describe it there, or open the Log form. What you typed here was not stored.',
  /** What an action turn stores in place of the asker's words, naming its teams so a role switch hides it (visibleTurn). */
  summary: (label: 'Change request' | 'Log request', title: string | null, teams: string[]) => (title ? `${label}: ${title}` : teams.length ? `${label} for ${teams.map((t) => `Team ${t}`).join(', ')}` : label),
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
      propose: {
        tool: fn('propose_check_in', "Propose recording the check-in answer the user stated for one intervention, as a card the user confirms. It saves nothing.", obj({ intervention_id: { type: 'string', description: 'IL id' }, response: { type: 'string', enum: [...CHECK_IN_RESPONSES] } })),
        asked: /\b(?:record|mark)\b/i,
        input: async (s, user, args, gate) => {
          // Q15b, as N1 offers it: answers for a manager, the page for an HR business partner.
          if (user.role !== 'manager') return { error: PROPOSE_TEXT.checkInPage }
          // Check-ins open to record now, as the Check-ins page lists them.
          const due = (await dueCheckIns(s, user)).due
          const iv = await entryNamed(s, gate, args.intervention_id, due.map((c) => ({ id: c.intervention.id, teamId: c.intervention.teamId, type: c.intervention.typeLabel })))
          if (typeof iv === 'string') return { error: iv }
          // FR-03's answer exactly as the asker said it, one of the three: Loopy never picks it (R-02).
          const said = CHECK_IN_RESPONSES.filter((r) => inWords(gate.words, r))
          if (said.length !== 1 || said[0] !== args.response) return { error: PROPOSE_TEXT.answer }
          // The entry's earliest one.
          const row = due.find((c) => c.intervention.id === iv.id)
          if (!row) return { error: PROPOSE_TEXT.noCheckIn(iv.id) }
          return { input: { checkInId: row.id, response: said[0] }, gate: { intervention: gate.ids.includes(iv.id) ? (gate.via ?? 'text') : 'reading', team: gate.via ?? 'text', response: 'text' } }
        },
      },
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
      propose: {
        tool: fn('propose_summary_request', "Propose requesting the leadership summary for the quarter the user named, as a card the user confirms. It saves nothing.", obj({ quarter_id: { type: 'string', description: 'Quarter id such as "2026Q3"' } })),
        asked: /\b(?:request|create)\b[^.?!]*\bsummar/i,
        input: async (_s, _user, args, gate) => {
          const q = typeof args.quarter_id === 'string' ? quarterById(args.quarter_id) : undefined
          if (!q || !inWords(gate.words, q.label, q.id)) return { error: PROPOSE_TEXT.quarter }
          return { input: { quarterId: q.id }, gate: { quarter: 'text' } }
        },
      },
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
      propose: {
        tool: fn('propose_categorize', 'Propose filing one waiting "Other" entry under the menu option the user named, as a card the user confirms. It saves nothing.', obj({ intervention_id: { type: 'string', description: 'IL id' }, category: { type: 'string', description: 'Menu option name' } })),
        asked: /\bcategori[sz]e\b/i,
        input: async (s, _user, args, gate) => {
          const waiting = [...(await s.data.engine()).interventions.values()].filter((iv) => iv.type === 'Other' && !iv.playbookCategory)
          const iv = await entryNamed(s, gate, args.intervention_id, waiting)
          if (typeof iv === 'string') return { error: iv }
          // The option the asker named, never a guess (Q17a), in the menu's own spelling.
          const option = typeof args.category === 'string' && inWords(gate.words, args.category) ? (await s.menuTypes()).find((t) => t.toLowerCase() === (args.category as string).trim().toLowerCase()) : undefined
          if (!option) return { error: PROPOSE_TEXT.category }
          return { input: { interventionId: iv.id, category: option }, gate: { intervention: gate.ids.includes(iv.id) ? (gate.via ?? 'text') : 'reading', team: gate.via ?? 'text', category: 'text' } }
        },
      },
    },
  ],
])

/** Ask's proposal tools (F1), one per kind that has one, in the one fixed tool list. */
export const PROPOSE_TOOLS = [...ACTIONS.values()].flatMap((k) => (k.propose ? [k.propose.tool] : []))
const byTool = (tool: string) => [...ACTIONS].find(([, k]) => k.propose?.tool.function.name === tool)
export const isProposal = (tool: string) => !!byTool(tool)
/** Whether the asker's own words ask for a change a model may propose: such a turn always reaches the model, and is never kept to be served again (F3). */
export const asksChange = (gate: Gate) => [...ACTIONS.values()].some((k) => k.propose?.asked.test(gate.words))

export interface Candidate {
  kind: string
  input: unknown
  /** Where each target and value came from, stored on the card (contract section A). */
  gate: Record<string, string>
  teams: string[]
  title: string
}

/**
 * Runs a proposal tool (F1): F4's gate, the role, the kind's input (whose targets are the asker's), its schema and its dry
 * run. It writes nothing; a card is stored only after the answer's checks (agent.ts). `refusal` is said to the model and,
 * on an action turn, to the asker.
 */
export async function propose(s: Services, user: AuthUser, tool: string, args: Record<string, unknown>, gate: Gate): Promise<{ result: unknown; candidate?: Candidate; refusal?: string }> {
  const [name, kind] = byTool(tool)!
  const no = (refusal: string) => ({ result: { error: refusal }, refusal })
  // A call for words that ask for no change: the model is told to answer the question itself.
  if (!kind.propose!.asked.test(gate.words)) return { result: { error: PROPOSE_TEXT.notAsked, note: PROPOSE_TEXT.answerInstead }, refusal: PROPOSE_TEXT.notAsked }
  if (!kind.roles.includes(user.role)) return no(ACTION_TEXT.roleCreate)
  const read = await kind.propose!.input(s, user, args, gate)
  if ('error' in read) return no(read.error)
  const parsed = kind.input.safeParse(read.input)
  if (!parsed.success) return no(ACTION_TEXT.badInput)
  const plan = await kind.validate(s, user, parsed.data)
  if (!plan.ok) return no(plan.body.error)
  const { teams, title } = plan.about!
  return { result: { proposed: title, note: PROPOSE_TEXT.proposed }, candidate: { kind: name, input: parsed.data, gate: read.gate, teams, title } }
}

/**
 * P1: a link to an entry's own Stop or Correct panel, in the one fixed tool list. Stopping is no kind of change Loopy makes
 * (contract section A): the page's own Confirm stop or Save correction is the only write, so this tool only reads.
 */
export const OPEN_PANEL = fn('open_panel', "Offer a link to one intervention's own Stop or Correct panel, for a stop or correction the user describes in their own words. It changes nothing: only the user's Confirm stop or Save correction on that page does.", obj({ intervention_id: { type: 'string', description: 'IL id' }, panel: { type: 'string', enum: ['stop', 'correct'] } }))

/** New copy (S7a): what a hand-off says, built by code from the rules' fields, never the model's words. */
export const HANDOFF_TEXT = {
  stopped: 'A stopped intervention cannot be corrected.',
  stopEnded: 'Check-ins have ended, so this intervention can no longer be stopped.',
  alreadyStopped: 'This intervention is already stopped.',
  correctEnded: 'Its check-ins have ended, so this intervention can no longer be corrected.',
  /** To the model only. */
  offered: 'Code shows this link under your answer. Nothing changes until the user confirms on that page: never say it is stopped or corrected.',
  stop: (who: string, overdue: number, date: string | undefined) =>
    `That is ${who}. A stop cannot be undone${overdue ? `, and ${overdue === 1 ? 'its overdue check-in' : `its ${overdue} overdue check-ins`} can no longer be recorded after it` : ''}. ${date ? `The Stop panel opens with ${formatLongDate(date)} as the stop date: check it, then press Confirm stop.` : 'Set the stop date in the Stop panel, then press Confirm stop.'} Nothing changes until you do.`,
  correct: (who: string, date: string | undefined) =>
    `That is ${who}. ${date ? `The Correct panel opens with ${formatLongDate(date)} as the start date: check it, then press Save correction.` : 'Make the correction in the Correct panel, then press Save correction.'} Nothing changes until you do.`,
}

export type Handoff = AnswerHandoff & { title: string; text: string }

/** F4's gate for a hand-off, as `asked` is for a proposal: words that ask for the stop or the correction. */
const PANEL_ASKED = { stop: /\b(?:stop(?:s|ped|ping)?|ended)\b/i, correct: /\b(?:correct(?:s|ed|ing|ion)?|wrong(?:ly)?)\b/i }
/** A date said of the start ("began on January 12", "the start date should be Monday"): a few words at most before it. */
const START_SAID = /\b(?:start(?:s|ed)?|began|begins?|launched)\b(?:\W+\w+){0,3}\W*$/i

/**
 * P1: the panel for an entry the asker named (F4's gate: its IL id, or the one entry on a team they named, here or on the
 * screen), in the scope and open to that panel now, as the page itself decides. A date the asker's words hold, read by
 * code on the app's clock (F15), travels to the panel once in router state; the stop date only within the panel's limits.
 */
export async function openPanel(s: Services, scope: { teamIds: Set<string> }, args: Record<string, unknown>, gate: Gate): Promise<{ result: unknown; handoff?: Handoff; refusal?: string }> {
  const no = (refusal: string) => ({ result: { error: refusal }, refusal })
  const panel = args.panel === 'stop' || args.panel === 'correct' ? args.panel : null
  if (!panel) return no(PROPOSE_TEXT.notNamed)
  // A page or a tapped choice adds no words, so the stop or correction must be in the asker's own (SM-2).
  if (!PANEL_ASKED[panel].test(gate.words)) return { result: { error: PROPOSE_TEXT.notAsked, note: PROPOSE_TEXT.answerInstead }, refusal: PROPOSE_TEXT.notAsked }
  const engine = await s.data.engine()
  const today = engine.currentDate
  const rows = [...engine.interventions.values()].filter((iv) => scope.teamIds.has(iv.teamId)).map((iv) => interventionSummary(engine, iv))
  const open = rows.filter((r) => (panel === 'stop' ? stoppable(r) : correctable(r, today)))
  const iv = await entryNamed(s, gate, args.intervention_id, open.map((r) => ({ id: r.id, teamId: r.teamId, type: r.type })))
  // An entry outside the scope reads as one not named, so the reply says nothing about it.
  if (typeof iv === 'string' || !scope.teamIds.has(iv.teamId)) return no(typeof iv === 'string' ? iv : PROPOSE_TEXT.notNamed)
  const row = rows.find((r) => r.id === iv.id)!
  if (panel === 'stop' && !stoppable(row)) return no(row.status === 'Stopped' ? HANDOFF_TEXT.alreadyStopped : HANDOFF_TEXT.stopEnded)
  if (panel === 'correct' && !correctable(row, today)) return no(row.status === 'Stopped' ? HANDOFF_TEXT.stopped : HANDOFF_TEXT.correctEnded)
  const phrases = datePhrasesIn(gate.words)
  const readings = phrases.length === 1 ? resolveRelativeDate(phrases[0], today) : []
  // Within the panel's own limits; a correction's date only when the words say it is the start.
  const fits = (d: string) =>
    panel === 'stop' ? d >= row.startDate && d <= today : START_SAID.test(gate.words.slice(0, gate.words.indexOf(phrases[0]))) && d >= addDays(row.loggedDate, -MAX_PAST_START_DAYS) && d <= addDays(today, MAX_FUTURE_START_DAYS)
  const date = readings.length === 1 && fits(readings[0]) ? readings[0] : undefined
  // An "Other" entry's name is someone's typed text, so code's sentences name it by its id alone (I2).
  const who = `${row.id}, ${row.type === 'Other' ? 'an Other entry' : row.type} on ${row.teamName}`
  const label = panel === 'stop' ? 'Stop panel' : 'Correct panel'
  return {
    result: { link: `Open the ${label}`, note: HANDOFF_TEXT.offered },
    handoff: {
      interventionId: row.id,
      teamId: row.teamId,
      panel,
      links: [...(panel === 'stop' && row.overdue ? [{ text: 'Record the check-ins first', to: `/check-ins?intervention=${row.id}` }] : []), { text: `Open the ${label}`, to: `/interventions/${row.id}?panel=${panel}`, state: date ? { date } : {} }],
      title: `${label} for ${row.id} on ${row.teamName}`,
      text: panel === 'stop' ? HANDOFF_TEXT.stop(who, row.overdue, date) : HANDOFF_TEXT.correct(who, date),
    },
  }
}

/** The changes the role may ask Loopy for now, from the table Confirm enforces (N3 a): a kind that waits drops out while verdicts are paused. */
export const capabilities = (role: Role, modes: { pauseVerdicts: boolean }) => [...ACTIONS.values()].flatMap((k) => (k.does && k.roles.includes(role) && !(k.whenModes === 'waits' && modes.pauseVerdicts) ? [k.does] : []))
