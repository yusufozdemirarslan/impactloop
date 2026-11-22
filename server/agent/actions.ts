// The changes Loopy can offer (F4, contract section A), keyed by kind. An entry only calls services: every check and
// write stays in the service the page's own route uses. How a card is stored and confirmed is in pending.ts.
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { quarterById } from '../../shared/calendar'
import { correctionWarnings, lockNote } from '../../shared/corrections'
import { addDays, datePhrasesIn, daysBetween, formatLongDate, resolveRelativeDate } from '../../shared/dates'
import { CHECK_IN_RESPONSES, LOCK_DAYS, MAX_FUTURE_START_DAYS, MAX_LOG_TEAMS, MAX_PAST_START_DAYS, measureName, NAME_REFUSALS, OWNERS, type Role } from '../../shared/domain'
import { correctable, stoppable } from '../../shared/links'
import { WORDING_PARTS } from '../../shared/summaries'
import type { ActionPreview, AnswerHandoff, FieldSource, LogFormState } from '../../shared/api'
import { interventionSummary } from '../analysis/reports'
import { teamName } from '../data/org'
import type { AuthUser } from '../auth'
import type { Engine } from '../analysis/engine'
import type { Services } from '../services'
import type { MetricDetail } from '../services/metrics'
import type { MetricEvent } from '../../shared/metrics'
import { dueCheckIns, findScopedIntervention, planned, refuse, type Planned, type Refused } from '../routes/read'
import { draftFor, editSummary, partsSaid, peoplePatterns, requestSummary, requestSummaryCounted, suggestWording, WORDING_KEYS, WORDING_TEXT, wordingSchema } from '../routes/summaries'
import { REMINDER_TEXT, reminderCandidates, resendInput, resendReminders } from '../services/reminders'
import { addMenuOption, categorizeIntervention, categorizeUndo, correctEntries, duplicateTeams, logEntries, logIntervention, logSchema, previewLog, recordCheckIn, removeLoggedIntervention, undoCheckIn, undoCorrect, undoStop } from '../routes/write'
import { inWords, teamsSaid, withTeamIds } from './check'
import type { ToolDef } from './llm'
import { ACTION_TEXT } from './pending'
import { weeksIn } from './readRequest'
import { fn, idsIn, nullable, obj, OUTSIDE_SCOPE, teamIdOf } from './tools'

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
  /** `epoch` goes to the service, whose write then lands only under the epoch the card was claimed in. `sessionHash`: whose AI limits count a model call (Q11b). */
  execute(s: Services, user: AuthUser, payload: any, opts: { from: ActionPreview['rows']; committed: Committed; epoch: number; sessionHash: string }): Promise<ServiceResult>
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
  /** What makes two proposals of one turn the same change when their inputs differ (G4's wording, drafted afresh on each call); else the whole input. */
  same?(input: any): string
  /**
   * F1: the read-only tool a model may call to propose this kind, which joins Ask's one fixed tool list. `asked`: words
   * that ask for the change, which the asker's own words must hold (F4's gate). `input`: the kind's input from the tool's
   * arguments, every target and value taken from the asker's words, never chosen by the model; or why not. It only reads.
   * `sessionHash`: the asker's session, whose AI limits count a model call the input makes (G4); none from a script.
   */
  propose?: { tool: ToolDef; asked: RegExp; input(s: Services, user: AuthUser, args: Record<string, unknown>, gate: Gate, sessionHash?: string): Promise<{ input: unknown; gate: Record<string, string> } | { error: string } | { handoff: Handoff }> }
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
  /** The teams the words name themselves, never through an IL id: the only ones a decline may name back (agent-2). */
  said?: string[]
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
  const said = teamsSaid(words.replace(/\b(teams?\s+[a-z]{1,2})['’]s\b/gi, '$1'))
  return { words, ids, said, teams: [...new Set([...said, ...ids.map((id) => engine.interventions.get(id)!.teamId)])] }
}

/**
 * The entry a proposal is about, or why none: one the asker named by its IL id or, naming none, the one entry of `open` on
 * a team they named, or the one there whose menu option they named. Two that fit are never the model's to choose between.
 */
export async function entryNamed(s: Services, gate: Gate, id: unknown, open: { id: string; teamId: string; type: string }[]) {
  const iv = typeof id === 'string' ? (await s.data.engine()).interventions.get(id.trim().toUpperCase()) : undefined
  if (!iv || !(gate.ids.length ? gate.ids.includes(iv.id) : gate.teams.includes(iv.teamId))) return PROPOSE_TEXT.notNamed
  if (gate.ids.length) return iv
  const there = open.filter((o) => o.teamId === iv.teamId)
  // The kind's own name first, so a short name in other words ("one-on-one coaching") never makes it ambiguous.
  const exact = there.filter((o) => inWords(gate.words, o.type))
  const typed = exact.length ? exact : there.filter((o) => kindSaid(gate.words, o.type))
  const one = new Set((typed.length ? typed : there).map((o) => o.id))
  return one.size === 1 && one.has(iv.id) ? iv : PROPOSE_TEXT.entry
}

/**
 * The words name an entry's kind: its whole menu option, the short name people use ("one-on-ones", "1:1s",
 * "recognition"), or an "Other" entry's own name. "Our one-on-ones check-in for Team A" named no entry when the team ran
 * two, since only "Weekly one-on-ones" counted (D198).
 */
const SHORT_KIND: Record<string, string[]> = { 'Weekly one-on-ones': ['one-on-ones', 'one-on-one', '1:1s', '1:1'], 'Recognition routine': ['recognition'], 'Workload rebalancing': ['rebalancing'], 'Work-schedule redesign': ['schedule redesign', 'shift schedule'] }
export const kindSaid = (words: string, type: string) => inWords(words, type, ...(SHORT_KIND[type] ?? []), type.startsWith('Other: ') ? type.slice(7) : null)

/**
 * The date phrases that can be a corrected start: a date the words rule out ("not August 24", "instead of", "rather
 * than") that is the entry's start already is the date being corrected, which made the sentence's two dates refuse the
 * card (D198). Every other date stays, so a date the user rules out is never proposed and two candidates still refuse.
 */
export const newDates = (words: string, current: string, today: string) =>
  datePhrasesIn(words).filter((p) => {
    const at = words.indexOf(p)
    const ruledOut = /\b(?:not|instead\s+of|rather\s+than|wasn['’]t|isn['’]t)\s+(?:on\s+|the\s+)?$/i.test(words.slice(Math.max(0, at - 24), at))
    const r = resolveRelativeDate(p, today)
    return !(ruledOut && r.length === 1 && r[0] === current)
  })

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
  /** A question that names only teams outside the asker's scope, as the asker named them: code's decline, whatever the model read (FR-04). */
  outsideScope: (teams: string[]) => `${teams.join(' and ')} ${teams.length > 1 ? 'are' : 'is'} outside your scope, so Loopy shows no results for ${teams.length > 1 ? 'them' : 'it'}.`,
  /** The same decline for entries named only by IL id: their teams are never named back (agent-2). */
  outsideEntry: 'That intervention is outside your scope, so Loopy shows no results for it.',
  /** Q3a: a logging request typed into Ask. */
  logging: 'Loopy logs interventions in its own mode: choose "Log an intervention" in Loopy and describe it there, or open the Log form. What you typed here was not stored.',
  /** A3: a catch-up of check-ins typed into Ask; code places it in that mode, so the AI never chooses which check-ins it is for. */
  checkIns: 'Loopy places answers on several check-ins in its logging mode: choose "Log an intervention" in Loopy and say it there, or open the Check-ins page. What you typed here was not stored.',
  /** What an action turn stores in place of the asker's words, naming its teams so a role switch hides it (visibleTurn). */
  summary: (label: 'Change request' | 'Log request', title: string | null, teams: string[]) => (title ? `${label}: ${title}` : teams.length ? `${label} for ${teams.map(teamName).join(', ')}` : label),
}

/** New copy (S7b, H2): what a correction card and its refusals say, built by code from the rules. */
export const CORRECT_TEXT = {
  chasing: 'A correction records only what really happened, never a change so that a result reads better: results are read from what was logged. Ask for the entry’s results as they are.',
  startDate: 'Say the start date, such as Monday, October 19.',
  interval: 'Say the check-in interval, such as every 2 weeks.',
  owner: 'Say the owner: owned by the manager or by a team member.',
  name: 'Say the new name of the "Other" entry in your own words.',
  intervalOnPage: 'Its check-in interval comes from the original data, so it is changed in the Correct panel on its page.',
  nameOnPage: 'Its new name is not in your words, so it is left out here: give it in the Correct panel on its page.',
  wholeLog: 'Only the entries of one log made in ImpactLoop are corrected together: name one entry at a time.',
  saved: 'Correction saved. The change history keeps the earlier values.',
  startUsed: `Logged within ${LOCK_DAYS} days, so the assessment uses the new start date.`,
  replanned: 'Check-ins not yet due are planned again.',
  entries: (list: string[]) => `Entries of one log: ${list.join(', ')}.`,
}
/** A correction asked for so that a result reads differently (B.3): never a card. */
const CHASING = /\b(?:improv\w*|better|worse|verdicts?|results?|scores?|tiers?|confidence|meaningful|descriptive)\b/i
/** Words that ask for every entry of the log at once. */
const WHOLE_LOG = /\b(?:whole|entire|every|all)\b[^.?!]{0,30}\b(?:log|entries|teams)\b|\ball of them\b/i
/** An owner said as the Log form names it ("owned by a team member", "the owner is the manager"). */
const OWNER_SAID = /\b(?:owned\s+by|owner(?:\s+(?:is|to|should\s+be))?:?)\s+(?:the\s+|a\s+)?(manager|team\s+member)\b/gi
const CORRECT_LABELS: Record<string, string> = { startDate: 'Start date', owner: 'Owner', checkInWeeks: 'Check-ins', otherName: 'Name' }
const correctValue = (field: string, v: unknown) => (v === null || v === undefined ? 'None' : field === 'startDate' ? formatLongDate(String(v)) : field === 'checkInWeeks' ? `Every ${v} weeks` : String(v))
type CorrectInput = { interventionIds: string[]; changes: Record<string, unknown>; from: Record<string, unknown>; intervalOnPage?: true; nameOnPage?: true }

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
/** FR-03's lock rule, said on Loopy's log card before Confirm (the Log form dropped it in D193; the intervention page says it with its date). */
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
        tool: fn('propose_check_in', 'Propose recording the check-in answer the user stated for one intervention.', obj({ intervention_id: { type: 'string', description: 'IL id' }, response: { type: 'string', enum: [...CHECK_IN_RESPONSES] } })),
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
        return { title: plan.about!.title, question: 'Request this leadership summary?', form: plan.about!.form!, rows: [{ label: 'Quarter', before: null, after: quarterById(a.quarterId)!.label }, { label: 'Units', before: null, after: a.units.join(', ') }], notes: plan.about!.notes!, units: a.units }
      },
      execute: (s, user, p, { committed, epoch, sessionHash }) => requestSummaryCounted(s, user, p, sessionHash, { committed, epoch }),
      nextStep: 'Open Leadership summary to request it there.',
      // G4: the new draft, which the card sets beside the approved summary before it.
      receipt: (body) => ({ summary: body.id }),
      propose: {
        tool: fn('propose_summary_request', 'Propose requesting the leadership summary for the quarter the user named.', obj({ quarter_id: { type: 'string', description: 'Such as "2026Q3"' } })),
        // The noun: "Quick audit request: ..., then summarize the coaching result" asks for no leadership summary (D198).
        asked: /\b(?:request|create)\b[^.?!]*\bsummar(?:y|ies)\b/i,
        input: async (s, user, args, gate) => {
          const q = typeof args.quarter_id === 'string' ? quarterById(args.quarter_id) : undefined
          if (!q || !inWords(gate.words, q.label, q.id)) return { error: PROPOSE_TEXT.quarter }
          // G4: that quarter's draft for the same units is opened on its page, never requested a second time.
          const draft = await draftFor(s, user, q.id)
          if (draft !== null) return { handoff: { panel: 'summary', links: [{ text: WORDING_TEXT.openDraft(q.label), to: '/summary', state: { summary: draft } }], title: WORDING_TEXT.openDraft(q.label), text: WORDING_TEXT.draftExists(q.label) } }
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
            // The entry keeps its own name: a row for context, the same on both sides, never "Not set -> name" (X8).
            { label: 'Name', before: a.name, after: a.name },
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
        tool: fn('propose_categorize', 'Propose filing one waiting "Other" entry under the menu option the user named.', obj({ intervention_id: { type: 'string', description: 'IL id' }, category: { type: 'string', description: 'Menu option name' } })),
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
  [
    // H2: a correction by sentence, as the Correct panel saves it (PATCH /interventions/:id), of only the fields the asker
    // names among start date, check-in interval, owner and "Other" name, each value read from their words by code; or the
    // same correction on every entry of one multi-team log made during use, all or none. Its Undo is Change it back.
    'correct',
    {
      roles: ['hrbp', 'manager'],
      tier: 'confirm',
      whenModes: 'unchanged',
      fromTap: false,
      input: z
        .object({
          interventionIds: z.array(z.string()).min(1).max(MAX_LOG_TEAMS),
          changes: z.object({ startDate: z.string(), checkInWeeks: z.number().int(), owner: z.string(), otherName: z.string() }).partial().strict(),
          from: z.object({ startDate: z.string(), checkInWeeks: z.number().int(), owner: z.string(), otherName: z.string().nullable() }).partial().strict(),
          intervalOnPage: z.literal(true).optional(),
          nameOnPage: z.literal(true).optional(),
        })
        .strict(),
      validate: async (s, user, p: CorrectInput) => {
        const plan = (await correctEntries(s, user, p.interventionIds, { ...p.changes, from: p.from }, { dryRun: true })) as Refused | Planned
        if (!plan.ok) return plan
        const engine = await s.data.engine()
        const today = engine.currentDate
        const ivs = p.interventionIds.map((id) => engine.interventions.get(id)!)
        // Stopped or past the page's own Correct rule: no card, at the proposal and at Confirm (the route alone would take a
        // correction after check-ins end).
        for (const iv of ivs) {
          const row = interventionSummary(engine, iv)
          if (!correctable(row, today)) return refuse(409, row.status === 'Stopped' ? HANDOFF_TEXT.stopped : HANDOFF_TEXT.correctEnded, { interventionId: iv.id })
        }
        const iv = ivs[0]
        const team = (t: string) => engine.teams.get(t)!.name
        const what = iv.type === 'Other' ? 'Other entry' : iv.type
        // A name is a value, so it stays out of the title (contract section A).
        const title = ivs.length === 1 ? `${iv.id}, ${what} on ${team(iv.teamId)}` : `${what} for ${ivs.length} teams (${iv.id} and ${ivs.length - 1} more)`
        const start = p.changes.startDate as string | undefined
        const locked = daysBetween(iv.loggedDate, today) > LOCK_DAYS
        // The rules' lines, as the correction route's reply and the Correct panel say them (H1).
        const notes = [
          ...(ivs.length > 1 ? [CORRECT_TEXT.entries(ivs.map((x) => `${x.id} on ${team(x.teamId)}`))] : []),
          ...(start ? (locked ? (start !== iv.assessedStartDate ? [lockNote(['start date'], false)] : []) : [CORRECT_TEXT.startUsed, ...correctionWarnings(iv, start, today)]) : []),
          ...(p.changes.checkInWeeks !== undefined || (start && !locked) ? [CORRECT_TEXT.replanned] : []),
          ...(p.intervalOnPage ? [CORRECT_TEXT.intervalOnPage] : []),
          ...(p.nameOnPage ? [CORRECT_TEXT.nameOnPage] : []),
        ]
        return planned(plan.plan.before, plan.plan.after, { target: `correct:${[...p.interventionIds].sort().join(',')}`, teams: [...new Set(ivs.map((x) => x.teamId))], title, form: `/interventions/${iv.id}?panel=correct`, notes })
      },
      preview: (plan) => ({
        title: plan.about!.title,
        question: 'Save this correction?',
        form: plan.about!.form!,
        rows: Object.keys(plan.plan.after).map((k) => ({ label: CORRECT_LABELS[k], before: correctValue(k, plan.plan.before[k]), after: correctValue(k, plan.plan.after[k]) })),
        notes: plan.about!.notes!,
      }),
      // `from` is what the card read, so a change saved since is refused, never overwritten (I1).
      execute: async (s, user, p: CorrectInput, { committed, epoch }) => {
        const r = await correctEntries(s, user, p.interventionIds, { ...p.changes, from: p.from }, { committed, epoch })
        return r.ok && 'undo' in r ? { ...r, body: { ...r.body, message: [CORRECT_TEXT.saved, 'note' in r.body ? r.body.note : null].filter(Boolean).join(' ') } } : r
      },
      undo: (s, user, a, { committed, epoch }) => undoCorrect(s, user, a.undo, { committed, epoch }),
      nextStep: 'Open the Correct panel to correct it there.',
      undoNextStep: 'Open the entry to see it as it is now.',
      propose: {
        tool: fn(
          'propose_correction',
          "Propose correcting one intervention's start date, check-in interval, owner or \"Other\" name, as a card the user confirms. Fill only the fields the user's words change, null for the rest; whole_log true only when they ask for every entry of that log. It saves nothing.",
          obj({ intervention_id: { type: 'string', description: 'IL id' }, whole_log: { type: 'boolean' }, start_date: nullable('string', { description: 'YYYY-MM-DD' }), check_in_weeks: nullable('integer'), owner: { type: ['string', 'null'], enum: [...OWNERS, null] }, other_name: nullable('string') }),
        ),
        // "Correct" or "fix" only with what is corrected, so "What went wrong?" or "Is it correct?" stays a question.
        asked: /\b(?:correct|fix)\s+(?:IL-\d+|it|this|that|its|the\s+(?:whole\s+)?(?:log|entry|start|owner|name|interval|check[-\s]?ins?)|team\s+[a-z]{1,2}\b)|\b(?:really|actually)\s+(?:started|began)\b|\bchange\b[^.?!]*\b(?:start|check[-\s]?ins?|interval|owner|name)\b/i,
        input: async (s, user, args, gate) => {
          // Results are read from what was logged as it happened (Sections 3 and 12): never a card to move one.
          if (CHASING.test(gate.words)) return { error: CORRECT_TEXT.chasing }
          const engine = await s.data.engine()
          const today = engine.currentDate
          const scope = (await s.scope(user)).teamIds
          const rows = [...engine.interventions.values()].filter((x) => scope.has(x.teamId)).map((x) => interventionSummary(engine, x))
          const iv = await entryNamed(s, gate, args.intervention_id, rows.filter((r) => correctable(r, today)).map((r) => ({ id: r.id, teamId: r.teamId, type: r.type })))
          if (typeof iv === 'string') return { error: iv }
          const row = rows.find((r) => r.id === iv.id)
          if (!row) return { error: PROPOSE_TEXT.notNamed }
          // Each value from the asker's words, read by code; the model only says which fields they name.
          const changes: Record<string, unknown> = {}
          if (args.start_date != null) {
            const phrases = newDates(gate.words, iv.startDate, today)
            const readings = phrases.length === 1 ? resolveRelativeDate(phrases[0], today) : []
            if (readings.length !== 1 || !START_SAID.test(gate.words.slice(0, gate.words.indexOf(phrases[0])))) return { error: CORRECT_TEXT.startDate }
            changes.startDate = readings[0]
          }
          if (args.check_in_weeks != null) {
            const said = [...new Set(weeksIn(gate.words))]
            if (said.length !== 1) return { error: CORRECT_TEXT.interval }
            changes.checkInWeeks = said[0]
          }
          if (args.owner != null) {
            const said = [...new Set([...gate.words.matchAll(OWNER_SAID)].map((m) => (m[1].toLowerCase().startsWith('team') ? 'Team member' : 'Manager')))]
            if (said.length !== 1) return { error: CORRECT_TEXT.owner }
            changes.owner = said[0]
          }
          // A name not in the asker's words is dropped, and the card's form link opens the Correct panel (contract section A).
          let nameOnPage: true | undefined
          if (typeof args.other_name === 'string' && args.other_name.trim()) {
            const name = args.other_name.trim()
            if (!inWords(gate.words, name)) nameOnPage = true
            else if ((await peoplePatterns(s)).some((x) => x.test(name))) return { error: NAME_REFUSALS.person }
            else changes.otherName = name
          }
          let intervalOnPage: true | undefined
          if (changes.checkInWeeks !== undefined && !iv.loggedDuringUse) {
            delete changes.checkInWeeks
            intervalOnPage = true
          }
          if (!Object.keys(changes).length && (nameOnPage || intervalOnPage)) return { error: nameOnPage ? CORRECT_TEXT.name : CORRECT_TEXT.intervalOnPage }
          // Only what changes: a field already holding the value is dropped.
          const current = iv as unknown as Record<string, unknown>
          for (const k of Object.keys(changes)) if (String(changes[k]) === String(current[k])) delete changes[k]
          if (!Object.keys(changes).length) return { error: ACTION_TEXT.noChange }
          const from = Object.fromEntries(Object.keys(changes).map((k) => [k, current[k]]))
          let ids = [iv.id]
          if (args.whole_log === true) {
            // One log made during use, whole, as code finds it: its entries still holding the values the card changes.
            const log = WHOLE_LOG.test(gate.words) ? await logEntries(s, user, iv.id) : []
            const same = log.filter((id) => {
              const x = engine.interventions.get(id)
              const r = rows.find((y) => y.id === id)
              return x && r && correctable(r, today) && Object.keys(from).every((k) => String((x as unknown as Record<string, unknown>)[k]) === String(from[k]))
            })
            if (same.length < 2) return { error: CORRECT_TEXT.wholeLog }
            ids = same.slice(0, MAX_LOG_TEAMS)
          }
          const fields = Object.fromEntries(Object.keys(changes).map((k) => [k, 'text']))
          return { input: { interventionIds: ids, changes, from, ...(intervalOnPage ? { intervalOnPage } : {}), ...(nameOnPage ? { nameOnPage } : {}) }, gate: { intervention: gate.ids.includes(iv.id) ? (gate.via ?? 'text') : 'reading', team: gate.via ?? 'text', ...fields, ...(ids.length > 1 ? { entries: 'rules' } : {}) } }
        },
      },
    },
  ],
  [
    // H4: undo a stop saved today, as the entry page's Undo the stop does (POST /interventions/:id/stop/undo). It has no
    // Undo of its own; stopping stays the page's (P1).
    'stop.undo',
    {
      roles: ['hrbp', 'manager'],
      tier: 'confirm',
      whenModes: 'unchanged',
      fromTap: false,
      input: z.object({ interventionId: z.string() }).strict(),
      validate: async (s, user, p) => {
        const plan = (await undoStop(s, user, p.interventionId, { dryRun: true })) as Refused | Planned
        return plan.ok ? { ...plan, about: { ...plan.about!, notes: [...plan.about!.notes!, ACTION_TEXT.noUndo] } } : plan
      },
      preview: (plan) => ({ title: plan.about!.title, question: 'Undo the stop?', form: plan.about!.form!, rows: [{ label: 'Stop date', before: formatLongDate(plan.plan.before.stoppedDate as string), after: 'None: it runs again' }], notes: plan.about!.notes! }),
      execute: (s, user, p, { committed, epoch }) => undoStop(s, user, p.interventionId, { committed, epoch }),
      nextStep: 'Open the entry to see it as it is now.',
      propose: {
        // Named for what it offers, never for an act: no tool in the list confirms, cancels, undoes or stops (F1).
        tool: fn('propose_resume', 'Propose taking back a stop saved today on one intervention.', obj({ intervention_id: { type: 'string', description: 'IL id' } })),
        // "Undo" only with what is undone, so "Can I undo a stop?" stays a question.
        asked: /\bundo\s+(?:that|it|this|the\s+stop)\b|\bun-?stop\b/i,
        input: async (s, user, args, gate) => {
          const scope = (await s.scope(user)).teamIds
          const stopped = [...(await s.data.engine()).interventions.values()].filter((x) => x.stoppedDate && scope.has(x.teamId))
          const iv = await entryNamed(s, gate, args.intervention_id, stopped)
          if (typeof iv === 'string') return { error: iv }
          return { input: { interventionId: iv.id }, gate: { intervention: gate.ids.includes(iv.id) ? (gate.via ?? 'text') : 'reading', team: gate.via ?? 'text' } }
        },
      },
    },
  ],
  [
    // G4: new connecting wording for the asker's newest draft leadership summary, drafted from its facts as their words ask
    // and shown only once the wording check passes; saved as the page's Save wording saves it (PATCH /summaries/:id), with
    // `from` the wording the card read, so wording changed since is refused, never overwritten (I1). Its Undo is the same
    // service with the earlier wording and `from` the new. No kind approves: approval stays the page's two steps.
    'summary.wording',
    {
      roles: ['hrbp'],
      tier: 'confirm',
      whenModes: 'waits',
      fromTap: false,
      input: z.object({ summaryId: z.number().int(), wording: wordingSchema, from: wordingSchema, template: z.boolean(), kept: z.boolean() }).strict(),
      validate: async (s, user, p) => {
        const plan = (await editSummary(s, user, p.summaryId, { wording: p.wording, from: p.from }, { dryRun: true })) as Refused | Planned
        return plan.ok ? { ...plan, about: { ...plan.about!, notes: [...(p.kept ? [WORDING_TEXT.kept] : []), ...(p.template ? [WORDING_TEXT.template] : []), WORDING_TEXT.checked, WORDING_TEXT.approve] } } : plan
      },
      // Each part it changes, before and after, as plain text in a row of its own (contract section A).
      preview: (plan, p) => {
        const [before, after] = [plan.plan.before, plan.plan.after].map((x) => JSON.parse(x.wording as string) as Record<string, string>)
        const rows = WORDING_KEYS.filter((k) => before[k] !== after[k]).map((k) => ({ label: WORDING_PARTS[k], before: before[k], after: after[k] }))
        return { title: plan.about!.title, question: 'Save this wording?', form: plan.about!.form!, rows, notes: plan.about!.notes!, summary: p.summaryId, units: plan.about!.units }
      },
      // One draft's same parts, whatever words each call drafted.
      same: (p) => `${p.summaryId} ${WORDING_KEYS.filter((k) => p.wording[k] !== p.from[k])}`,
      execute: (s, user, p, { committed, epoch }) => editSummary(s, user, p.summaryId, { wording: p.wording, from: p.from }, { committed, epoch }),
      undo: (s, user, a, { committed, epoch }) => editSummary(s, user, a.undo.id, a.undo.input, { from: a.undo.from, committed, epoch }),
      nextStep: 'Open Leadership summary to edit the wording there.',
      undoNextStep: 'Open Leadership summary to see the draft as it is now.',
      propose: {
        tool: fn(
          'propose_summary_wording',
          "Propose new wording for the parts the user names of their newest draft leadership summary; code drafts it.",
          obj({ parts: { type: 'array', items: { type: 'string', enum: [...WORDING_KEYS] } } }),
        ),
        // The results part only as a part ("the results paragraph"), so "How did the results change?" stays a question.
        asked: /\b(?:make|change|edit|rewrite|reword|shorten|simplify|tighten)\b[^.?!]*\b(?:intro(?:duction)?|caveats?|closing|wording|results?\s+(?:part|paragraph|section|wording))\b|\b(?:rewrite|reword|shorten)\b[^.?!]*\bsummar/i,
        input: async (s, user, args, gate, sessionHash) => {
          // I5's pause makes no card, so no model call drafts wording for one.
          if ((await s.data.state()).pauseActions) return { error: ACTION_TEXT.paused }
          // The parts the asker's words name; the model's list can only narrow them.
          const named: readonly unknown[] = Array.isArray(args.parts) && args.parts.length ? args.parts : WORDING_KEYS
          const parts = partsSaid(gate.words).filter((k) => named.includes(k))
          if (!parts.length) return { error: WORDING_TEXT.parts }
          const r = await suggestWording(s, user, gate.words, parts, sessionHash)
          return r.error !== undefined ? { error: r.error } : { input: r, gate: { summary: 'reading', wording: r.template ? 'rules' : 'model' } }
        },
      },
    },
  ],
  [
    // G2: the app's reminders about overdue check-ins sent again to the managers of the asker's teams (or of the teams their
    // words name), HR business partners only and never in their name: the same words for every team, no sender, no counts.
    // Once a quarter for each intervention beyond the add's own, counted from the stored notices. No Undo, and it says so.
    'reminder.resend',
    {
      roles: ['hrbp'],
      tier: 'confirm',
      whenModes: 'unchanged',
      fromTap: false,
      input: resendInput.extend({ noManager: z.boolean(), capped: z.boolean(), more: z.boolean() }).strict(),
      validate: async (s, user, p) => {
        const plan = (await resendReminders(s, user, p, { dryRun: true })) as Refused | Planned
        return plan.ok ? { ...plan, about: { ...plan.about!, notes: [...plan.about!.notes!, ...(p.noManager ? [REMINDER_TEXT.noManager] : []), ...(p.capped ? [REMINDER_TEXT.capped] : []), ...(p.more ? [REMINDER_TEXT.more] : []), ACTION_TEXT.noUndo] } } : plan
      },
      preview: (plan) => ({
        title: plan.about!.title,
        question: 'Send these reminders again?',
        // No page sends reminders, so the card has no form to edit in (Q4a).
        form: null,
        rows: (plan.plan.after.reminders as { id: string; team: string; what: string }[]).map((r) => ({ label: `${r.team}, ${r.id}`, before: null, after: r.what })),
        notes: plan.about!.notes!,
      }),
      execute: (s, user, p, { committed, epoch }) => resendReminders(s, user, p, { committed, epoch }),
      nextStep: 'Open Check-ins to see what is overdue now.',
      propose: {
        tool: fn('propose_reminder_resend', "Propose sending the app's reminders about overdue check-ins again to the managers of the teams the user's words name, or all their teams.", obj({ team_ids: { type: 'array', items: { type: 'string' } } })),
        // "Remind" with what about, never "remind me"; or "resend"; or, asked for ("Nudge the managers again about Team DD's
        // overdue check-ins", "Can you chase ..."), "nudge", "chase" or "follow up with", never inside advice ("How
        // should managers follow up with ...", D198).
        asked: /\b(?:remind\b(?!\s+(?:me|us)\b)|re-?send\b)[^.?!]*\b(?:check[-\s]?ins?|overdue|reminders?)\b|(?:^|[.!?,:;]\s*|\bplease\s+|\b(?:can|could|would|will)\s+you\s+)(?:nudge|chase|follow[-\s]up\s+with)\b[^.?!]*\b(?:check[-\s]?ins?|overdue|reminders?)\b/i,
        input: async (s, user, _args, gate) => {
          // The teams from the asker's words (or the record on their screen), never the model's.
          const c = await reminderCandidates(s, user, gate.teams)
          if (!c.ids.length) return { error: c.overdue ? REMINDER_TEXT.allSent : REMINDER_TEXT.none }
          return { input: { interventionIds: c.ids, noManager: c.noManager, capped: c.capped, more: c.more }, gate: { teams: gate.teams.length ? (gate.via ?? 'text') : 'rules' } }
        },
      },
    },
  ],
  [
    // G7: a waiting "Other" entry offered on the menu, as Menu's Add option saves it (POST /menu), HR business partners
    // only. Code copies the entry's name, focus item and intended outcome; what the team does and when it is done are the
    // asker's own typed words, never the model's: without both, Menu's Add an option opens with the copied fields instead.
    // No Undo (every team's Log form offers it at once, and its name never changes, D25); its receipt offers G3's categorize.
    'menu.add',
    {
      roles: ['hrbp'],
      tier: 'confirm',
      whenModes: 'unchanged',
      fromTap: false,
      input: z.object({ interventionId: z.string(), type: z.string(), focusItem: z.string(), outcome: z.string(), description: z.string(), definitionOfDone: z.string() }).strict(),
      validate: async (s, user, { interventionId, ...option }) => {
        const iv = await findScopedIntervention(s, user, interventionId)
        if (!iv.ok) return iv
        const plan = (await addMenuOption(s, user, option, { dryRun: true })) as Refused | Planned
        if (!plan.ok) return plan
        return planned({}, plan.plan.after, { target: `menu:${option.type.toLowerCase()}`, teams: [iv.iv.teamId], title: MENU_TEXT.title(interventionId), form: '/menu', notes: [MENU_TEXT.everyTeam, ACTION_TEXT.noUndo] })
      },
      preview: (plan, p) => ({
        title: plan.about!.title,
        question: 'Add this menu option?',
        form: plan.about!.form!,
        formState: { option: { name: p.type, focusItem: p.focusItem, outcome: p.outcome } },
        rows: [
          { label: 'Name', before: null, after: p.type },
          { label: 'Focus item', before: null, after: measureName(p.focusItem) },
          { label: 'Intended outcome', before: null, after: measureName(p.outcome) },
          { label: 'What the team does', before: null, after: p.description },
          { label: 'Done means', before: null, after: p.definitionOfDone },
        ],
        notes: plan.about!.notes!,
      }),
      execute: async (s, user, { interventionId, ...option }, { committed, epoch }) => {
        const r = await addMenuOption(s, user, option, { committed, epoch })
        return r.ok && 'undo' in r ? { ...r, body: { ...r.body, message: MENU_TEXT.added(option.type), entry: interventionId } } : r
      },
      nextStep: 'Open Menu to add it there.',
      // G3's next step: the entry it came from, filed under it by its own card.
      receipt: (body) => ({ categorize: { interventionId: body.entry, category: body.type } }),
      propose: {
        tool: fn(
          'propose_menu_option',
          'Propose adding one waiting "Other" entry the user names to the menu; code copies its name, focus item and outcome. What the team does and its definition of done only as the user\'s own words state them, else null.',
          obj({ intervention_id: { type: 'string', description: 'IL id' }, description: nullable('string'), definition_of_done: nullable('string') }),
        ),
        asked: /\b(?:make|add|turn)\b[^.?!]*\bmenu\s+option\b|\badd\b[^.?!]*\bto\s+the\s+menu\b/i,
        input: async (s, user, args, gate) => {
          const scope = (await s.scope(user)).teamIds
          const waiting = [...(await s.data.engine()).interventions.values()].filter((iv) => iv.type === 'Other' && !iv.playbookCategory && iv.otherName && scope.has(iv.teamId))
          const iv = await entryNamed(s, gate, args.intervention_id, waiting)
          if (typeof iv === 'string') return { error: iv }
          // An IL id the asker named outside their scope reads as one not named: the hand-off below runs no validate (agent-1).
          if (!waiting.some((w) => w.id === iv.id)) return { error: PROPOSE_TEXT.notNamed }
          const option = { name: iv.otherName!, focusItem: iv.focusItem, outcome: iv.outcome }
          // Free text only as the asker typed it (contract section A); quotes and a closing stop are not part of it.
          const own = (v: unknown) => {
            const t = typeof v === 'string' ? v.trim().replace(/^["'“‘]+|["'”’.!?]+$/g, '') : ''
            return t && inWords(gate.words, t) ? t : null
          }
          const [description, definitionOfDone] = [own(args.description), own(args.definition_of_done)]
          if (!description || !definitionOfDone) return { handoff: { interventionId: iv.id, teamId: iv.teamId, panel: 'menu', links: [{ text: MENU_TEXT.open, to: '/menu', state: { option } }], title: MENU_TEXT.title(iv.id), text: MENU_TEXT.typeThem } }
          const how = gate.ids.includes(iv.id) ? (gate.via ?? 'text') : 'reading'
          return { input: { interventionId: iv.id, type: option.name, focusItem: option.focusItem, outcome: option.outcome, description, definitionOfDone }, gate: { intervention: how, team: gate.via ?? 'text', type: 'rules', description: 'text', definitionOfDone: 'text' } }
        },
      },
    },
  ],
])

/** New copy (G7): a menu option from a waiting "Other" entry. */
export const MENU_TEXT = {
  title: (id: string) => `Menu option from ${id}`,
  everyTeam: 'Once added, every team’s Log form offers it, and its name can never change.',
  added: (name: string) => `${name} is on the menu.`,
  open: 'Open Add an option on Menu',
  typeThem: 'Loopy copies the entry’s name, focus item and intended outcome into Menu’s Add an option. Write what the team does and the definition of done there, then press Add option.',
}

/** Ask's proposal tools (F1), one per kind that has one, in the one fixed tool list. */
export const PROPOSE_TOOLS = [...ACTIONS.values()].flatMap((k) => (k.propose ? [k.propose.tool] : []))
const byTool = (tool: string) => [...ACTIONS].find(([, k]) => k.propose?.tool.function.name === tool)
export const isProposal = (tool: string) => !!byTool(tool)
/** Whether the asker's own words ask for a change a model may propose: such a turn always reaches the model, and is never kept to be served again (F3). */
export const asksChange = (gate: Gate) => [...ACTIONS.values()].some((k) => k.propose?.asked.test(withTeamIds(gate.words)))

export interface Candidate {
  kind: string
  input: unknown
  /** Where each target and value came from, stored on the card (contract section A). */
  gate: Record<string, string>
  teams: string[]
  title: string
}
/** Two proposals of one turn are one change when this is equal. */
export const sameChange = (c: Candidate) => `${c.kind} ${ACTIONS.get(c.kind)!.same?.(c.input) ?? JSON.stringify(c.input)}`

/**
 * Runs a proposal tool (F1): F4's gate, the role, the kind's input (whose targets are the asker's), its schema and its dry
 * run. It writes nothing; a card is stored only after the answer's checks (agent.ts). `refusal` is said to the model and,
 * on an action turn, to the asker.
 */
export async function propose(s: Services, user: AuthUser, tool: string, args: Record<string, unknown>, gate: Gate, sessionHash?: string): Promise<{ result: unknown; candidate?: Candidate; refusal?: string; handoff?: Handoff }> {
  const [name, kind] = byTool(tool)!
  const no = (refusal: string) => ({ result: { error: refusal }, refusal })
  // A call for words that ask for no change: the model is told to answer the question itself.
  if (!kind.propose!.asked.test(withTeamIds(gate.words))) return { result: { error: PROPOSE_TEXT.notAsked, note: PROPOSE_TEXT.answerInstead }, refusal: PROPOSE_TEXT.notAsked }
  if (!kind.roles.includes(user.role)) return no(ACTION_TEXT.roleCreate)
  const read = await kind.propose!.input(s, user, args, gate, sessionHash)
  if ('error' in read) return no(read.error)
  // A page where the person makes the change themselves (G4's existing draft, G7's descriptions to type), as P1's panels.
  if ('handoff' in read) return { result: { link: read.handoff.links.at(-1)!.text, note: HANDOFF_TEXT.page }, handoff: read.handoff }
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
export const OPEN_PANEL = fn('open_panel', "Offer a link to one intervention's own Stop or Correct panel, for a stop or correction the user describes in their own words. It changes nothing: only the user's Confirm stop or Save correction on that page does.",obj({ intervention_id: { type: 'string', description: 'IL id' }, panel: { type: 'string', enum: ['stop', 'correct'] } }))

/** New copy (S7a): what a hand-off says, built by code from the rules' fields, never the model's words. */
export const HANDOFF_TEXT = {
  stopped: 'A stopped intervention cannot be corrected.',
  stopEnded: 'Check-ins have ended, so this intervention can no longer be stopped.',
  alreadyStopped: 'This intervention is already stopped.',
  correctEnded: 'Its check-ins have ended, so this intervention can no longer be corrected.',
  /** To the model only. */
  offered: 'Code shows this link under your answer. Nothing changes until the user confirms on that page: never say it is stopped or corrected.',
  /** To the model only, for a page where the user makes the change (G4, G7). */
  page: 'Code shows this link under your answer. Nothing changes until the user does it on that page: never say it is done.',
  stop: (who: string, overdue: number, date: string | undefined) =>
    `That is ${who}. A stop can be undone only until the next quarter is added${overdue ? `, and ${overdue === 1 ? 'its overdue check-in' : `its ${overdue} overdue check-ins`} can no longer be recorded after it` : ''}. ${date ? `The Stop panel opens with ${formatLongDate(date)} as the stop date: check it, then press Confirm stop.` : 'Set the stop date in the Stop panel, then press Confirm stop.'} Nothing changes until you do.`,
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
  const phrases = panel === 'correct' ? newDates(gate.words, row.startDate, today) : datePhrasesIn(gate.words)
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

/**
 * P6 (phase 2): a typed request for a team's review that the scene's own reader does not read whole opens the same scene
 * card (SceneBlock, read live from E1's brief), for a team the asker named or has on screen, in the scope. It only reads.
 */
export const OPEN_SCENE = fn('open_scene', "Show one team's review set, for a request to get ready for that team's review. It only reads.", obj({ team_id: { type: 'string' } }))

export function openScene(scope: { teamIds: Set<string> }, args: Record<string, unknown>, gate: Gate): { result: unknown; teamId?: string } {
  const team = teamIdOf(args.team_id)
  if (!/\breview/i.test(gate.words)) return { result: { error: SCENE_TOOL_TEXT.notAsked } }
  if (!gate.teams.includes(team)) return { result: { error: SCENE_TOOL_TEXT.notNamed } }
  if (!scope.teamIds.has(team)) return { result: { error: OUTSIDE_SCOPE } }
  return { result: { scene: teamName(team), note: SCENE_TOOL_TEXT.shown }, teamId: team }
}

/** To the model only (S11). */
export const SCENE_TOOL_TEXT = {
  notAsked: 'The user did not ask to get ready for a team review: answer with the other tools.',
  // The next question is read alone, so the user says it all again with the team.
  notNamed: 'The user named no team for the review: ask them to repeat the whole request with the team’s name.',
  shown: 'Code shows this team’s review set under your answer, built by the rules.',
}

/** The changes the role may ask Loopy for now, from the table Confirm enforces (N3 a): a kind that waits drops out while verdicts are paused. */
export const capabilities = (role: Role, modes: { pauseVerdicts: boolean }) => [...ACTIONS.values()].flatMap((k) => (k.does && k.roles.includes(role) && !(k.whenModes === 'waits' && modes.pauseVerdicts) ? [k.does] : []))
