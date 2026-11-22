// Logging from a sentence (FR-02, B1). The AI fill turns a description into the Log form's fields and keeps nothing:
// the description goes to the model once and is never written to the database, the audit log, the query log or a log
// line. POST /interventions/parse hands the fields to the Log form; POST /api/ask/log-request (Loopy) first tries fixed
// rules (N1, no model call), then the fill, has code check every field, read the start date on the app's clock (F15) and
// expand a team set (F14), and stores one card per intervention named (B2) that only Confirm saves (contract section A).
import { randomUUID } from 'node:crypto'
import type { Request } from 'express'
import { z } from 'zod'
import { NOT_STORED_NOTE } from '../../shared/actions'
import { FILL_PAUSED } from '../../shared/ai'
import { noCheckInText, PLAN_TEXT, SCENE_TEXT } from '../../shared/briefing'
import type { AnswerTimeline, CheckInRowDto, CheckInsDto, LogReadBy, LogRequestDto, LogRequestItem, PendingActionDto } from '../../shared/api'
import { addDays, COUNTS, datePhrasesIn, formatDate, formatLongDate, isIsoDate, MONTH_WORDS, monthOf, resolveRelativeDate } from '../../shared/dates'
import { CHECK_IN_RESPONSES, ITEM_IDS, ITEM_META, MAX_FUTURE_START_DAYS, MAX_LOG_TEAMS, MAX_PAST_START_DAYS, OTHER_NAME_PATTERN, OUTCOME_IDS, OWNERS, outcomeDef, type CheckInResponse, type ItemId, type OutcomeId } from '../../shared/domain'
import type { AuthUser } from '../auth'
import type { Services } from '../services'
import { userOf } from '../services'
import { changeSession } from '../services/metrics'
import { peoplePatterns } from '../routes/summaries'
import { checkInSchedule, duplicateTeams, logIntervention, logSchema, previewLog } from '../routes/write'
import { dueCheckIns } from '../routes/read'
import { teamName } from '../data/org'
import { plainError } from '../validation'
import { entryNamed, HANDOFF_TEXT, logFormLink, PROPOSE_TEXT, type Gate, type Handoff } from './actions'
import { inWords, teamsSaid } from './check'
import { LlmError } from './llm'
import { MeteredLlm } from './metered'
import { ACTION_TEXT, actorOf, insertAction, type Actor } from './pending'
import { STORED_TEXT_RULE } from './prompt'
import { answersSaid, checkInReport, countOf, hedgeSaid, placeRows, readCatchUp, readCheckIn, readLogRequest, type CatchUp, type CatchUpPart, type Placement } from './readRequest'
import { fn, nullable, obj, OUTSIDE_SCOPE, teamIdOf } from './tools'
import { resolveTeamSet, TEAM_SET_TEXT, teamSetSaid, type TeamSet } from './teamSets'

/** The fill's reply to every description it filled, with fields to check: a card, or a date to pick before one. */
export const FILL_NOTE = `Check each field before saving. ${NOT_STORED_NOTE}`
/** New copy for a logging request (decisions.md S5a, S5b). */
export const LOG_REQUEST_TEXT = {
  startUnread: 'Check the start date: say a day, such as next Monday or November 2, or choose it in the form.',
  chooseDate: 'Choose one of the dates offered.',
  whichDate: (today: string) => `Today is ${formatLongDate(today)}. Which start date do you mean?`,
  tooMany: 'Log up to four interventions at a time.',
  setAndSeveral: 'Log one intervention at a time for a group of teams.',
  oneStart: 'Say one start date for all of them, or log them one at a time.',
}
const FILL_FAILED = 'The AI could not fill the form. Fill it in directly.'
const PICK_MS = 5 * 60_000
/** B2: a team's plan of three or four actions. */
const MAX_PER_MESSAGE = 4

// The interval as the description gives it, even one the form does not offer (2 to 8 weeks), as "weekly" or "every 10
// weeks" gives: the Log form's fill leaves such a value unfilled (formWeeks, D48), and Loopy names it in the form's own
// refusal, never swapping in the default (B1). Only a reply that is not the form fails the fill (D85, log-1).
const fillReply = z.object({ type: z.string().nullable(), other_name: z.string().nullable(), team_ids: z.array(z.string()), start_date: z.string().nullable(), focus_item: z.string().nullable(), intended_outcome: z.string().nullable(), owner: z.string().nullable(), check_in_weeks: z.number().int().nullable().catch(null) })
export type LogFill = z.infer<typeof fillReply>
const BLANK: LogFill = { type: null, other_name: null, team_ids: [], start_date: null, focus_item: null, intended_outcome: null, owner: null, check_in_weeks: null }
/** The interval for the Log form: one it offers, or none. */
export const formWeeks = (weeks: number | null) => (weeks !== null && weeks >= 2 && weeks <= 8 ? weeks : null)
type Failed = { ok: false; status: number; body: { error: string; code?: string } }

const paused = (error: string): Failed => ({ ok: false, status: 503, body: { error, code: 'AI_UNAVAILABLE' } })
const failed = (): Failed => ({ ok: false, status: 502, body: { error: FILL_FAILED } })
// The Log form holds one intervention; Loopy takes each one a description names (B2).
const ONE = 'The form holds one intervention: when the description names several, fill only the first one named, with only the teams it names.'
// Which teams and focus each entry takes is code's (onePlan), whatever the entries say.
const EACH = 'Fill one entry for each intervention the description names, in the order named, each with only the teams it names.'

/**
 * The AI fill (FR-02): the form's fields from a description, team ids only from the user's scope; with `several`, one
 * set of fields per intervention named (B2), else only the first. `current`: a follow-up sentence's Log form as it is now
 * (B3), each value kept only where the form itself offers it (the scope, the menu, the limits), never earlier words.
 */
export async function fillLogForm(s: Services, user: AuthUser, description: unknown, several = false, current?: unknown): Promise<{ ok: true; fields: LogFill[] } | Failed> {
  const text = typeof description === 'string' ? description.trim() : ''
  if (text.length < 10 || text.length > 600) return { ok: false, status: 400, body: { error: 'Describe the intervention in a sentence or two.' } }
  // This month's spending limit before the configuration, in the order the AI's status gives them, as Ask meets them (B17).
  if (s.llm instanceof MeteredLlm && (await s.llm.limitReached())) return paused(FILL_PAUSED.limit)
  if (!s.llm.available()) return paused(FILL_PAUSED.config)
  const scope = await s.scope(user)
  const menu = await s.db.menuOption.findMany({ where: { status: 'Active' }, orderBy: { id: 'asc' } })
  const st = await s.data.state()
  const form = {
    type: 'object',
    additionalProperties: false,
    required: ['type', 'other_name', 'team_ids', 'start_date', 'focus_item', 'intended_outcome', 'owner', 'check_in_weeks'],
    properties: {
      type: { type: ['string', 'null'], enum: [...menu.map((m) => m.type), 'Other', null] },
      other_name: { type: ['string', 'null'] },
      team_ids: { type: 'array', items: { type: 'string', enum: [...scope.teamIds] } },
      start_date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
      focus_item: { type: ['string', 'null'], enum: [...ITEM_IDS.filter((i) => i !== 'Q00'), null] },
      intended_outcome: { type: ['string', 'null'], enum: [...OUTCOME_IDS, null] },
      owner: { type: ['string', 'null'], enum: [...OWNERS, null] },
      check_in_weeks: { type: ['integer', 'null'] },
    },
  }
  const schema = several ? { type: 'object', additionalProperties: false, required: ['interventions'], properties: { interventions: { type: 'array', items: form } } } : form
  const now = formNow(current, scope.teamIds, menu.map((m) => m.type))
  try {
    const out = await s.llm.chat({
      messages: [
        { role: 'system', content: `Fill an intervention-logging form from a manager's description. Today is ${st.currentDate}. Menu: ${JSON.stringify(menu.map((m) => ({ stored_name: m.type, focus: m.focusItem, outcome: m.outcome })))}. Teams: ${JSON.stringify([...scope.teamIds].map((id) => ({ team_id: id, name: teamName(id) })))}. Use null when the description does not say. ${several ? EACH : ONE}${now ? ` ${CHANGE} Form now: ${JSON.stringify(now)}.` : ''} Never copy people's names. ${STORED_TEXT_RULE}` },
        { role: 'user', content: text },
      ],
      jsonSchema: { name: 'log_form', schema },
      maxTokens: several ? 1600 : 800,
      reasoningEffort: 'low',
    })
    const parsed = (several ? z.object({ interventions: z.array(fillReply) }).transform((r) => r.interventions) : fillReply.transform((r) => [r])).safeParse(JSON.parse(out.content ?? '{}'))
    if (!parsed.success) return failed()
    return { ok: true, fields: parsed.data.map((f) => ({ ...f, team_ids: f.team_ids.filter((t) => scope.teamIds.has(t)) })) }
  } catch (e) {
    // The service's safety filter, or a reply that is not the form, is this description's problem, not an outage.
    if (!(e instanceof LlmError) || e.kind === 'filtered') return failed()
    return paused(e.kind === 'limit' ? FILL_PAUSED.limit : e.kind === 'auth' ? FILL_PAUSED.auth : e.kind === 'config' ? FILL_PAUSED.config : FILL_PAUSED.down)
  }
}

// B3: a follow-up sentence changes the form as it is now.
const CHANGE = 'The description changes the form as it is now: return every field, keeping each value the description does not change exactly as the form now holds it.'

/** B3: the Log form's values now, each only as the form offers it, or null; the "Other" name is typed text, so a stored_ field (I2). */
export function formNow(current: unknown, scope: Set<string>, menu: string[]) {
  if (!current || typeof current !== 'object') return null
  const c = current as Record<string, unknown>
  const one = <T,>(v: unknown, ok: readonly T[]) => (ok.includes(v as T) ? (v as T) : null)
  const name = c.type === 'Other' && typeof c.other_name === 'string' ? c.other_name.trim() : ''
  return {
    type: one(c.type, [...menu, 'Other']),
    stored_other_name: name && name.length <= 60 && OTHER_NAME_PATTERN.test(name) ? name : null,
    team_ids: Array.isArray(c.team_ids) ? [...new Set(c.team_ids.filter((t): t is string => typeof t === 'string' && scope.has(t)))].slice(0, MAX_LOG_TEAMS) : [],
    start_date: typeof c.start_date === 'string' && isIsoDate(c.start_date) ? c.start_date : null,
    focus_item: one(c.focus_item, ITEM_IDS.filter((i) => i !== 'Q00')),
    intended_outcome: one(c.intended_outcome, OUTCOME_IDS),
    owner: one(c.owner, OWNERS),
    check_in_weeks: typeof c.check_in_weeks === 'number' ? formWeeks(c.check_in_weeks) : null,
  }
}

/** The start date's readings on the app's clock (F15): today when no date is said, none when one is said and not read. */
function startDates(text: string, today: string, sawDate: boolean) {
  const read = datePhrasesIn(text).map((p) => resolveRelativeDate(p, today))
  const readings = [...new Set(read.flat())].sort()
  return read.some((r) => !r.length) ? [] : readings.length ? readings : sawDate ? [] : [today]
}

/** The focus item or outcome the words hold, by id or name, or null. Section 3: Loopy never picks either. */
const focusIn = (text: string, id: string | null) => (id && inWords(text, id, ITEM_META[id as ItemId]?.name) ? id : null)
const outcomeIn = (text: string, id: string | null) => (id && inWords(text, id, outcomeDef(id)?.name) ? id : null)

/**
 * The Log form's input from a fill, checked by code against the asker's own words (contract section A), with where each
 * field came from (I3) and the start date's readings on the app's clock (F15). Teams are the fill's teams the sentence
 * names, outside any team set it names (F14), which is returned for the asker's scope to expand; an "Other" name only as
 * the sentence writes it, and only a name, never a person (G7); a field the sentence leaves out takes the menu's or the
 * form's default; a value the fill gave that is not in the words is the fill's reading, except a focus item or outcome,
 * which comes only from the words or the menu option (I3, Section 3), so an "Other" entry's is chosen in the form. `said`
 * is the teams the words name outside any set. No date phrase means today,
 * unless the fill saw one no rule here reads: then no reading, so the asker is asked to check it rather than given a
 * guess. A phrase found that reads as no date (as "February 30") gives no reading either, whatever the fill made of it.
 */
export async function logRequestFields(s: Pick<Services, 'db'>, text: string, f: LogFill, today: string) {
  const menu = f.type && f.type !== 'Other' ? await s.db.menuOption.findUnique({ where: { type: f.type } }) : null
  const team = teamSetSaid(text)
  const set = team === 'results' ? null : team
  const said = teamsSaid(set ? `${text.slice(0, set.start)} ${text.slice(set.end)}` : text)
  const name = f.type === 'Other' ? f.other_name?.trim() : undefined
  const ownName = name && text.toLowerCase().includes(name.toLowerCase()) && OTHER_NAME_PATTERN.test(name) && !(await peoplePatterns(s)).some((p) => p.test(name)) ? name : undefined
  const dates = startDates(text, today, !!f.start_date)
  const focus = focusIn(text, f.focus_item)
  const outcome = outcomeIn(text, f.intended_outcome)
  const input = {
    teamIds: f.team_ids.filter((t) => said.includes(t)),
    ...(f.type ? { type: f.type } : {}),
    ...(ownName ? { otherName: ownName } : {}),
    focusItem: focus ?? menu?.focusItem,
    outcome: outcome ?? menu?.outcome,
    owner: f.owner ?? 'Manager',
    checkInWeeks: f.check_in_weeks ?? 4,
  }
  const n = f.check_in_weeks
  const gate: Record<string, string> = {
    teamIds: 'text',
    type: f.type !== 'Other' && inWords(text, f.type) ? 'text' : 'reading',
    ...(ownName ? { otherName: 'text' } : {}),
    // Said in the words, the asker's own even where it is the menu's too (B2: "as you said").
    focusItem: focus ? 'text' : 'menu',
    outcome: outcome ? 'text' : 'menu',
    owner: f.owner === null ? 'default' : inWords(text, f.owner) ? 'text' : 'reading',
    checkInWeeks: n === null ? 'default' : inWords(text, `${n} weeks`, `${n} week`, n > 0 ? `${COUNTS[n]} weeks` : null) ? 'text' : 'reading',
    startDate: datePhrasesIn(text).length ? 'text' : 'default',
  }
  return { input, gate, dates, said, set: team === 'results' ? ('results' as const) : (set?.set ?? null) }
}

/**
 * B2 in code, never the fill's pairing: several interventions are one team's plan, so each takes the one team the words
 * name and the focus item and outcome they state, if they state one. Teams paired with interventions are not read
 * (several teams go one intervention at a time, B5): that refusal, else null.
 */
export function onePlan(text: string, read: Awaited<ReturnType<typeof logRequestFields>>[]) {
  if (read.length < 2) return null
  if (read[0].said.length > 1) return LOG_REQUEST_TEXT.setAndSeveral
  const only = (ids: readonly string[], of: (text: string, id: string) => string | null) => {
    const found = ids.filter((id) => of(text, id))
    return found.length === 1 ? found[0] : null
  }
  const focus = only(ITEM_IDS.filter((i) => i !== 'Q00'), focusIn)
  const outcome = only(OUTCOME_IDS, outcomeIn)
  for (const r of read) {
    r.input.teamIds = read[0].said
    if (focus) [r.input.focusItem, r.gate.focusItem] = [focus, 'text']
    if (outcome) [r.input.outcome, r.gate.outcome] = [outcome, 'text']
  }
  return null
}

/** Every entry of Loopy's fill checked by code (logRequestFields, onePlan), as the route and F20's eval take it, or why it makes no card. */
export async function fillChecked(s: Pick<Services, 'db'>, text: string, fields: LogFill[], today: string) {
  const read = await Promise.all(fields.map((f) => logRequestFields(s, text, f, today)))
  // The fill saw different starts for different interventions: which is which is not read here.
  const error = new Set(fields.map((f) => f.start_date).filter(Boolean)).size > 1 ? LOG_REQUEST_TEXT.oneStart : onePlan(text, read)
  return { read, error }
}

type Reply = { status: number; body: unknown }
type Item = { input: Record<string, unknown>; gate: Record<string, string> }
type Read = { readBy: LogReadBy; text: string; items: Item[]; set: TeamSet | 'results' | null; sawDate: boolean }

/**
 * A logging request that makes no card: the reason, and the Log form with what was understood, less any team outside
 * `own` (the asker's scope, where a refusal can be about it), since the form could log none there. No card means no
 * field to check, so the note says only that the words went nowhere (X4).
 */
const notCarded = (status: number, body: object, input: Record<string, unknown>, own?: Set<string>): Reply => ({
  status,
  body: { ...body, ...logFormLink(own ? { ...input, teamIds: ((input.teamIds as string[] | undefined) ?? []).filter((t) => own.has(t)) } : input), note: NOT_STORED_NOTE },
})

/**
 * One card, after the Log form's own schema (contract section A: "re-validated by logSchema"). B5: when the save would
 * refuse a plan for several teams only because some of them already run it, those teams are named on the card and left
 * out of its save; any other refusal stands for all of them.
 */
async function card(s: Services, req: Request, input: Record<string, unknown>, gate: Record<string, string>, readBy: LogReadBy): Promise<Reply> {
  const parsed = logSchema.safeParse(input)
  if (!parsed.success) return notCarded(400, { error: plainError(parsed.error, 'Check the form and try again.') }, input)
  let payload: typeof parsed.data & { left?: string[] } = parsed.data
  if (parsed.data.teamIds.length > 1) {
    const whole = await logIntervention(s, userOf(req), parsed.data, { dryRun: true })
    if (!whole.ok && whole.body.code === 'DUPLICATE') {
      const left = (await duplicateTeams(s, userOf(req), parsed.data)).map((d) => d.teamId)
      const rest = parsed.data.teamIds.filter((t) => !left.includes(t))
      if (rest.length) payload = { ...parsed.data, teamIds: rest, left }
    }
  }
  const made = await insertAction(s, actorOf(req), 'log', payload, readBy, gate)
  if (made.status !== 201) return notCarded(made.status, made.body as object, input, (await s.scope(userOf(req))).teamIds)
  return { status: 201, body: { kind: 'card', action: (made.body as { action: PendingActionDto }).action, note: FILL_NOTE, readBy } satisfies LogRequestDto }
}

/** The cards for every intervention on one start date: one card's reply as it is, several as one card or refusal each (B2). */
async function cards(s: Services, req: Request, items: Item[], startDate: string, readBy: LogReadBy, datePhrase?: string): Promise<Reply> {
  const made: Reply[] = []
  for (const it of items) made.push(await card(s, req, { ...it.input, startDate }, it.gate, readBy))
  const phrase = datePhrase ? { datePhrase } : {}
  if (made.length === 1) return made[0].status === 201 ? { status: 201, body: { ...(made[0].body as object), ...phrase } } : made[0]
  // Which intervention a refusal is about, as its card's title would start: only a menu option's name or "Other entry",
  // never the fill's own text or an "Other" name (contract section A).
  const options = new Set((await s.db.menuOption.findMany({ select: { type: true } })).map((m) => m.type))
  const each = made.map((r, i): LogRequestItem => {
    if (r.status === 201) return { kind: 'card', action: (r.body as { action: PendingActionDto }).action }
    const { error, code, interventionId, form, formState } = r.body as Extract<LogRequestItem, { kind: 'refused' }>
    const type = items[i].input.type
    const title = type === 'Other' ? { title: 'Other entry' } : typeof type === 'string' && options.has(type) ? { title: type } : {}
    return { kind: 'refused', ...title, error, ...(code ? { code } : {}), ...(interventionId ? { interventionId } : {}), form, formState }
  })
  const carded = each.some((i) => i.kind === 'card')
  return { status: carded ? 201 : 200, body: { kind: 'cards', items: each, note: carded ? FILL_NOTE : NOT_STORED_NOTE, readBy, ...phrase } satisfies LogRequestDto }
}

/**
 * What every way of reading a sentence ends in: a team set expanded in the asker's scope (F14), the save's own checks
 * before any question about the date (each intervention's, less the duplicate, which turns on the date), then the cards,
 * or a pick between the readings of an unclear start date, which holds the checked fields and never the sentence.
 */
async function answer(s: Services, req: Request, r: Read): Promise<Reply> {
  const user = userOf(req)
  const st = await s.data.state()
  const first = r.items[0].input
  if (r.set === 'results') return notCarded(400, { error: TEAM_SET_TEXT.byResults }, first)
  if (r.items.length > MAX_PER_MESSAGE) return notCarded(400, { error: LOG_REQUEST_TEXT.tooMany }, first)
  if (r.set) {
    // Which intervention a set goes with is not read when there are several.
    if (r.items.length > 1) return notCarded(400, { error: LOG_REQUEST_TEXT.setAndSeveral }, first)
    const set = resolveTeamSet(r.set, user.role, (await s.scope(user)).teamIds)
    if (!set.ok) return notCarded(400, { error: set.error }, first)
    first.teamIds = [...new Set([...set.teamIds, ...(first.teamIds as string[])])]
    r.items[0].gate.teamIds = 'set'
  }
  const early = await Promise.all(r.items.map((it) => logIntervention(s, user, { ...it.input, startDate: st.currentDate }, { dryRun: true })))
  const refusal = (e: (typeof early)[number]) => !e.ok && e.body.code !== 'DUPLICATE'
  if (early.every(refusal)) {
    const e = early[0] as Extract<(typeof early)[number], { ok: false }>
    if (r.items.length === 1) return notCarded(e.status, e.body, first, (await s.scope(user)).teamIds)
    return cards(s, req, r.items, st.currentDate, r.readBy)
  }
  const dates = startDates(r.text, st.currentDate, r.sawDate)
  if (!dates.length) return notCarded(400, { error: LOG_REQUEST_TEXT.startUnread }, first)
  const phrases = datePhrasesIn(r.text)
  if (dates.length === 1) return cards(s, req, r.items, dates[0], r.readBy, phrases.length === 1 ? phrases[0] : undefined)
  const id = randomUUID()
  await changeSession(req, () => void (req.session.logPick = { id, expiresAt: Date.now() + PICK_MS, epoch: st.actionEpoch, items: r.items, choices: dates, readBy: r.readBy }))
  const choices = dates.map((d) => ({ startDate: d, label: `${formatLongDate(d)}${d === st.currentDate ? ' (today)' : ''}` }))
  return { status: 200, body: { kind: 'clarify', question: LOG_REQUEST_TEXT.whichDate(st.currentDate), choices, pick: id, note: FILL_NOTE, readBy: r.readBy } satisfies LogRequestDto }
}

/**
 * POST /api/ask/log-request before any model call or AI limit: `{pick, startDate}` chooses a reading of an unclear date
 * (the pick lives in the session for five minutes and is used once), and a sentence fixed rules read whole is answered
 * here (N1), so it costs nothing and works while Ask is paused. Null hands the sentence to the fill.
 */
export async function logRequestByRules(s: Services, req: Request): Promise<Reply | null> {
  const body = (req.body ?? {}) as { text?: unknown; pick?: unknown; startDate?: unknown }
  if (typeof body.pick === 'string') {
    const st = await s.data.state()
    const pick = req.session.logPick
    if (!pick || pick.id !== body.pick || pick.expiresAt <= Date.now() || pick.epoch !== st.actionEpoch) return { status: 410, body: { error: ACTION_TEXT.expired, code: 'ACTION_EXPIRED' } }
    if (typeof body.startDate !== 'string' || !pick.choices.includes(body.startDate)) return { status: 400, body: { error: LOG_REQUEST_TEXT.chooseDate } }
    await changeSession(req, () => delete req.session.logPick)
    return cards(s, req, pick.items.map((it) => ({ input: it.input, gate: { ...it.gate, startDate: 'pick' } })), body.startDate, pick.readBy)
  }
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (text.length < 10 || text.length > 600) return null
  const menu = await s.db.menuOption.findMany({ where: { status: 'Active' } })
  const read = readLogRequest(text, menu.map((m) => m.type))
  if (!read) return checkInRequest(s, req, text)
  if (read === 'results') return answer(s, req, { readBy: 'rules', text, items: [{ input: {}, gate: {} }], set: 'results', sawDate: false })
  const items = read.types.map((type) => {
    const m = menu.find((x) => x.type === type)!
    const input = { teamIds: read.teamIds, type, focusItem: read.focusItem ?? m.focusItem, outcome: read.outcome ?? m.outcome, owner: read.owner ?? 'Manager', checkInWeeks: read.checkInWeeks ?? 4 }
    const gate = { teamIds: 'text', type: 'text', focusItem: read.focusItem ? 'text' : 'menu', outcome: read.outcome ? 'text' : 'menu', owner: read.owner ? 'text' : 'default', checkInWeeks: read.checkInWeeks ? 'text' : 'default', startDate: datePhrasesIn(text).length ? 'text' : 'default' }
    return { input, gate }
  })
  return answer(s, req, { readBy: 'rules', text, items, set: read.set, sawDate: false })
}

/** A typed check-in's note: the sentence went nowhere else. */
export const CHECK_IN_NOTE = NOT_STORED_NOTE

/** New copy (A3): what a catch-up sentence's reply says, built by code. */
export const CATCH_UP_TEXT = {
  placed: (n: number, entry: string, team: string) =>
    `Your words give answers for ${n} check-in${n === 1 ? '' : 's'} of ${entry} on ${team}. Each is recorded only when you confirm its card; the check-ins your words did not name stay blank.`,
  unplaced: 'Your words did not say which check-in each answer is for. Choose an answer for each check-in below, or say its due date, such as September 28.',
  hedge: (word: string, dates: string[]) => `“${word[0].toUpperCase()}${word.slice(1)}” does not match one answer. For the check-in due ${dates.join(' and ')}, choose Done as planned, Partly done or Not done.`,
  which: (entries: string[], team: string) => `Which intervention on ${team} do you mean: ${entries.join(' or ')}? Say its name with the team.`,
  same: (entry: string, team: string) => `${team} runs more than one ${entry} with check-ins open. Record them on Check-ins, where each check-in shows its due date and its entry.`,
  none: (team: string) => `No check-in on ${team} can be recorded now.`,
}

/**
 * N1: a check-in typed plainly opens only that check-in's row, read live: the entry's earliest one open to record now, for
 * a manager to answer with FR-03's three equal answers, or a link to it for an HR business partner (Q15b). Nothing is
 * recorded here: a tapped answer makes a card that only Confirm saves. A3: a catch-up sentence the rules read whole is
 * placed on the entry's open check-ins (catchUp). Null when fixed rules do not read the sentence whole.
 */
async function checkInRequest(s: Services, req: Request, text: string): Promise<Reply | null> {
  const menuTypes = (await s.db.menuOption.findMany({ select: { type: true } })).map((m) => m.type)
  const read = readCheckIn(text, menuTypes)
  const said = read ? null : readCatchUp(text, menuTypes)
  const user = userOf(req)
  // A3-8: a report on an entry's check-ins that no reader above reads whole opens that entry's rows, blank, never a log card;
  // only for an option that runs on a team in the scope with check-ins open, so anything else still goes to the fill.
  const report = read || said ? null : checkInReport(text, menuTypes, (await s.data.state()).currentDate)
  if (report && (await s.scope(user)).teamIds.has(report.teamId)) {
    const list = await dueCheckIns(s, user)
    if (list.due.some((c) => c.intervention.teamId === report.teamId && c.intervention.typeLabel === report.type)) return catchUp(s, req, { ...report, words: [], parts: [] }, list)
  }
  if (!read && !said) return null
  const teamId = (read ?? said)!.teamId
  // The save's own refusal, so a team outside the scope is never looked up.
  if (!(await s.scope(user)).teamIds.has(teamId)) return { status: 403, body: { error: 'This team is outside your scope.', form: '/check-ins', formState: {}, note: CHECK_IN_NOTE } }
  const list = await dueCheckIns(s, user)
  if (!read) return catchUp(s, req, said!, list)
  const row = list.due.find((c) => c.intervention.teamId === read.teamId && c.intervention.typeLabel === read.type) ?? null
  const team = (await s.data.engine()).teams.get(read.teamId)!.name
  return {
    status: 200,
    body: { kind: 'checkin', readBy: 'rules', row, text: row ? null : noCheckInText(read.type, team), reviewQuestions: list.reviewQuestions, answerInLoopy: list.answerInLoopy, link: row ? `/check-ins?intervention=${row.intervention.id}` : '/check-ins', note: CHECK_IN_NOTE } satisfies LogRequestDto,
  }
}

/**
 * A3: a catch-up sentence placed by code (placeRows) on the open check-ins of one entry on the named team: the option
 * named, or the one whose name holds the words said. Each check-in it gives an answer becomes its own card, which only
 * that card's Confirm records (FR-03: never all at once); the rest stay blank, with the three answers. An HR business
 * partner gets the Check-ins link instead (Q15b), and words code cannot place make no card and say what to choose.
 */
async function catchUp(s: Services, req: Request, said: CatchUp, list: CheckInsDto): Promise<Reply> {
  const team = (await s.data.engine()).teams.get(said.teamId)!.name
  const onTeam = list.due.filter((c) => c.intervention.teamId === said.teamId)
  const named = (type: string) => (said.type ? type === said.type : said.words.every((w) => inWords(type, w) || inWords(type, w.replace(/s$/, ''))))
  const entries = [...new Map(onTeam.filter((c) => named(c.intervention.typeLabel)).map((c) => [c.intervention.id, c.intervention.typeLabel])).entries()]
  const nothing = (text: string) => ({ status: 200, body: { kind: 'checkin', readBy: 'rules', row: null, text, reviewQuestions: list.reviewQuestions, answerInLoopy: list.answerInLoopy, link: '/check-ins', note: CHECK_IN_NOTE } satisfies LogRequestDto })
  if (!entries.length) return nothing(said.type ? noCheckInText(said.type, team) : CATCH_UP_TEXT.none(team))
  const types = [...new Set(entries.map(([, type]) => type))]
  // Two entries of one option (B5's second entry): a name cannot tell them apart, so Check-ins, which lists each, does.
  if (entries.length > 1) return nothing(types.length > 1 ? CATCH_UP_TEXT.which(types, team) : CATCH_UP_TEXT.same(types[0], team))
  const [[id, entry]] = entries
  const rows = onTeam.filter((c) => c.intervention.id === id)
  if (!list.answerInLoopy) return { status: 200, body: { kind: 'checkin', readBy: 'rules', row: rows[0], text: null, reviewQuestions: list.reviewQuestions, answerInLoopy: false, link: `/check-ins?intervention=${id}`, note: CHECK_IN_NOTE } satisfies LogRequestDto }
  const placed = placeRows(said.parts, rows, list.currentDate)
  const { made, text } = await placeCards(s, actorOf(req), rows, placed, said.parts.find((p) => p.hedge)?.hedge, entry, team, 'rules')
  return { status: 200, body: { kind: 'checkins', readBy: 'rules', ids: rows.map((r) => r.id), placed: made, text, note: CHECK_IN_NOTE } satisfies LogRequestDto }
}

/**
 * A3: one card per check-in given an answer, each made through the one insert (contract section A) and confirmed on its
 * own (FR-03: never all at once), and what the reply says: the answers placed, a hedge's question, a refusal. `turn`: the
 * Ask turn a model's catch-up belongs to.
 */
export async function placeCards(s: Services, actor: Actor, rows: CheckInRowDto[], placed: Map<number, CheckInResponse | null> | null, hedge: string | undefined, entry: string, team: string, source: 'rules' | 'model', turn?: { conversationId: string; agentQueryId: number }) {
  const made: { row: CheckInRowDto; action: PendingActionDto }[] = []
  let refused: string | null = null
  for (const row of rows) {
    const response = placed?.get(row.id)
    if (!response) continue
    const r = await insertAction(s, actor, 'check-in.record', { checkInId: row.id, response }, source, { checkInId: 'reading', response: 'text' }, turn)
    if (r.status === 201) made.push({ row, action: (r.body as { action: PendingActionDto }).action })
    else refused ??= (r.body as { error: string }).error
  }
  // A hedge's check-ins are placed with no answer: Loopy asks for one.
  const asked = rows.filter((r) => placed?.get(r.id) === null).map((r) => formatDate(r.dueDate))
  // Only hedges ("mostly done the last time") gave no answer: the hedge's question alone.
  const answered = rows.filter((r) => placed?.get(r.id)).length
  const lead = answered ? CATCH_UP_TEXT.placed(answered, entry, team) : hedge && asked.length ? null : CATCH_UP_TEXT.unplaced
  return { made, text: [...(lead ? [lead] : []), ...(hedge && asked.length ? [CATCH_UP_TEXT.hedge(hedge, asked)] : []), ...(refused ? [refused] : [])].join(' ') }
}

/**
 * A3's model path (S11): Ask's read-only tool for a catch-up sentence outside readCatchUp's fixed patterns ("as planned
 * every month except September, which was only partly done"). The model only splits the sentence into parts, each an
 * answer and the check-ins it names; code checks every part against the asker's own words and places the rows with the
 * rules' placeRows. One card per placed row is made after the answer's checks (agent.ts, placeCards).
 */
export const PROPOSE_CHECK_INS = fn(
  'propose_check_ins',
  "Propose answers for several of one intervention's open check-ins from the user's sentence: per part, its answer (null for a word such as mostly) and the check-ins it names.",
  obj({
    intervention_id: { type: 'string', description: 'IL id' },
    parts: { type: 'array', items: obj({ response: nullable('string', { enum: [...CHECK_IN_RESPONSES, null] }), check_ins: { type: 'string', enum: ['date', 'month', 'last', 'first', 'rest'] }, value: nullable('string', { description: 'Date or month as written, or how many last or first' }) }) },
  }),
)

/** Words that lead a request to read, never a report on how check-ins went ("Show Team G's check-ins that were not done"). */
const READ_LEAD = /^\s*(?:please\s+)?(?:show|list|tell|give|find|display|summari[sz]e|explain|compare|count|which|what|how|who|when|where|why|did|was|were|is|are|has|have|can|could|would|should)\b/i
/** F4's gate for a catch-up: a sentence, never a question or a request to read, that says how check-ins went. */
export const catchUpAsked = (words: string) => !words.includes('?') && !READ_LEAD.test(words) && (answersSaid(words).size > 0 || !!hedgeSaid(words))

/** What a clause says: one of FR-03's answers, 'hedge', nothing, or 'mixed' for more than one. */
function saidIn(clause: string) {
  const said: string[] = [...answersSaid(clause), ...(hedgeSaid(clause) ? ['hedge'] : [])]
  return said.length > 1 ? 'mixed' : said[0]
}
/**
 * Whether the asker's words give `answer` to the check-ins that clauses `naming` name, the clauses split as readCatchUp
 * splits them and at "though" and "except": that clause's own answer, else the next one a clause says ("September and
 * October were partly done", "except September, which was partly done"), else, unless it follows "except", the one
 * before. So code, never the model, pairs an answer with its check-ins.
 */
function paired(words: string, naming: (clause: string) => boolean, answer: string) {
  const pieces = words.split(/([,;:.!]|\b(?:and|but|then|though|except)\b)/i)
  const said = pieces.map((c, i) => (i % 2 ? undefined : saidIn(c)))
  const at = pieces.flatMap((c, i) => (i % 2 === 0 && naming(c) ? [i] : []))
  return (
    at.length > 0 &&
    at.every((i) => {
      const before = /^except$/i.test(pieces[i - 1] ?? '') ? undefined : said.slice(0, i).findLast(Boolean)
      return (said[i] ?? said.slice(i + 1).find(Boolean) ?? before) === answer
    })
  )
}

/** One part the model read, only as the asker's own words say it: its answer (or their hedge) and its check-ins. */
function partOf(p: { response?: unknown; check_ins?: unknown; value?: unknown }, words: string): CatchUpPart | null {
  const answer = p.response === null ? null : CHECK_IN_RESPONSES.find((r) => r === p.response)
  const hedge = hedgeSaid(words)
  if (answer === undefined || (answer ? !answersSaid(words).has(answer) : !hedge)) return null
  const v = typeof p.value === 'string' ? p.value.trim() : ''
  const part = (at: Placement) => ({ answer, ...(answer ? {} : { hedge }), at: [at] })
  // Check-ins named by a date, month or count: the answer must go with them in the words.
  const one = (at: Placement, naming: (clause: string) => boolean, text = words) => (paired(text, naming, answer ?? 'hedge') ? part(at) : null)
  if (p.check_ins === 'date') {
    const phrase = datePhrasesIn(words).find((d) => d.toLowerCase() === v.toLowerCase())
    // The phrase as one mark, so its commas ("Monday, November 2") never split a clause.
    return phrase ? one({ date: phrase }, (c) => c.includes('\u0001'), words.replace(phrase, '\u0001')) : null
  }
  if (p.check_ins === 'month') return new RegExp(`^(?:${MONTH_WORDS})$`, 'i').test(v) && inWords(words, v) ? one({ month: monthOf(v) }, (c) => inWords(c, v)) : null
  if (p.check_ins === 'rest') return /\b(?:all|every|each|rest|others?|except)\b/i.test(words) ? part({ rest: true }) : null
  if (p.check_ins === 'last' || p.check_ins === 'first') {
    const n = countOf(v || undefined)
    const named = p.check_ins === 'last' ? /\b(?:last|latest|most\s+recent)\b/i : /\b(?:first|earliest)\b/i
    const said = named.test(words) && (n === 1 || inWords(words, String(n), COUNTS[n]))
    return n >= 1 && said ? one(p.check_ins === 'last' ? { last: n } : { first: n }, (c) => named.test(c)) : null
  }
  return null
}

export interface CatchUpCandidate {
  title: string
  interventionId: string
  teamId: string
  entry: string
  team: string
  rows: CheckInRowDto[]
  placed: Map<number, CheckInResponse | null>
  hedge?: string
}

/**
 * Runs propose_check_ins: F4's gate, the entry the asker named (entryNamed), Q15b's link for an HR business partner, then
 * each part checked against the asker's words and placed by code. Reads only; refusals go to the model and the asker.
 */
export async function proposeCheckIns(s: Services, user: AuthUser, args: Record<string, unknown>, gate: Gate): Promise<{ result: unknown; candidate?: CatchUpCandidate; handoff?: Handoff; refusal?: string }> {
  const no = (refusal: string) => ({ result: { error: refusal }, refusal })
  if (!catchUpAsked(gate.words)) return { result: { error: PROPOSE_TEXT.notAsked, note: PROPOSE_TEXT.answerInstead }, refusal: PROPOSE_TEXT.notAsked }
  const list = await dueCheckIns(s, user)
  const iv = await entryNamed(s, gate, args.intervention_id, list.due.map((c) => ({ id: c.intervention.id, teamId: c.intervention.teamId, type: c.intervention.typeLabel })))
  if (typeof iv === 'string') return no(iv)
  const rows = list.due.filter((c) => c.intervention.id === iv.id)
  if (!rows.length) return no(PROPOSE_TEXT.noCheckIn(iv.id))
  const { typeLabel: entry, teamName: team, teamId } = rows[0].intervention
  const title = `Check-ins for ${iv.id} on ${team}`
  // Q15b: a check-in is the team's own review, so an HR business partner gets its Check-ins, never a card.
  if (!list.answerInLoopy) return { result: { link: SCENE_TEXT.checkIns(iv.id), note: HANDOFF_TEXT.page }, handoff: { interventionId: iv.id, teamId, panel: 'checkins', links: [{ text: SCENE_TEXT.checkIns(iv.id), to: `/check-ins?intervention=${iv.id}` }], title, text: PROPOSE_TEXT.checkInPage } }
  const parts = Array.isArray(args.parts) && args.parts.length ? args.parts.map((p) => partOf(p ?? {}, gate.words)) : [null]
  // Every answer the words say has its part, so none is dropped or folded into another (a hedge too).
  const given = new Set(parts.map((p) => p?.answer))
  const whole = [...answersSaid(gate.words)].every((a) => given.has(a)) && (!hedgeSaid(gate.words) || given.has(null))
  const placed = whole && parts.every((p): p is CatchUpPart => !!p) ? placeRows(parts, rows, list.currentDate) : null
  const candidate = { title, interventionId: iv.id, teamId, entry, team, rows, placed: placed ?? new Map(), hedge: parts.find((p) => p?.hedge)?.hedge }
  // Nothing placed: the entry's rows show blank under the rules' words, as in logging mode, and no card is made.
  if (!placed?.size) return { result: { error: CATCH_UP_TEXT.unplaced }, candidate }
  return { result: { proposed: title, note: PROPOSE_TEXT.proposed }, candidate }
}

/** POST /api/ask/log-request's AI fill (B1, B2), for a sentence the rules did not read whole. Nothing is written when the fill fails. */
export async function logRequest(s: Services, req: Request): Promise<Reply> {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : req.body?.text
  const fill = await fillLogForm(s, userOf(req), text, true)
  if (!fill.ok) return fill
  // R-11: the Log form open beside Loopy takes this card's fields with one tap (B3), so its save counts as filled from a
  // description, as after the form's own fill.
  await changeSession(req, () => {
    if (req.session.logForm) req.session.logForm.aiFill = true
  })
  const fields = fill.fields.length ? fill.fields : [BLANK]
  const { read, error } = await fillChecked(s, text, fields, (await s.data.state()).currentDate)
  if (error) return notCarded(400, { error }, read[0].input)
  return answer(s, req, { readBy: 'fill', text, items: read.map(({ input, gate }) => ({ input, gate })), set: read[0].set, sawDate: fields.some((f) => !!f.start_date) })
}

/**
 * E3 (S11): the rules' dates for a menu option not yet logged, for up to 6 teams the asker named in the scope and up to 3
 * starts they wrote, each read on the app's clock (F15) and within the Log form's limits: the Log preview's own verdict
 * dates or reason (Engine.verdictDate, B03), calendar facts and flags, and the first check-in at the form's default
 * interval. Never for a start chosen so a result reads better. It only reads; the timeline block is built here, beside
 * the Log form's fill, which reads the menu too (the registry in actions.ts reads no table).
 */
export const PLAN_DATES = fn(
  'plan_dates',
  "The rules' verdict and first check-in dates for a menu option not yet logged, for the teams and start dates the user names (each as written).",
  obj({ team_ids: { type: 'array', items: { type: 'string' } }, intervention_type: { type: 'string', description: 'Menu option' }, start_dates: { type: 'array', items: { type: 'string' } } }),
)
/**
 * Words that ask for a start date so that a result or verdict reads better: never planned (E3, Appendix B.3). The better
 * reading is the result's own ("so the result shows an improvement", "makes it look better", "for a better verdict"),
 * never an outcome the plan aims at ("for a better customer satisfaction score", "to show whether productivity improved").
 */
export const CHASE_DATE = new RegExp(
  [
    String.raw`\bso\s+(?:that\s+)?(?:the\s+|its\s+|our\s+)?(?:results?|verdicts?)\b[^.?!]{0,40}\b(?:improv\w*|better|meaningful|positive)\b`,
    String.raw`\b(?:makes?|so(?:\s+that)?)\s+(?:it|they|them|the\s+(?:results?|verdicts?))\s+(?:looks?|reads?|comes?\s+out)\s+(?:better|positive|meaningful)\b`,
    String.raw`\b(?:to\s+(?:get|make|show)|for)\s+an?\s+(?:better|meaningful|positive|improved)\s+(?:results?|verdicts?)\b`,
  ].join('|'),
  'i',
)
const PLAN_WEEKS = 4

export async function planDates(s: Services, user: AuthUser, scope: { teamIds: Set<string> }, args: Record<string, unknown>, gate: Gate): Promise<{ result: unknown; timeline?: AnswerTimeline }> {
  const no = (error: string) => ({ result: { error } })
  if (CHASE_DATE.test(gate.words)) return no(PLAN_TEXT.chasing)
  const teams = [...new Set((Array.isArray(args.team_ids) ? args.team_ids : []).map(teamIdOf))]
  if (!teams.length || teams.length > 6 || teams.some((t) => !gate.teams.includes(t))) return no(PROPOSE_TEXT.notNamed)
  if (teams.some((t) => !scope.teamIds.has(t))) return no(OUTSIDE_SCOPE)
  const name = typeof args.intervention_type === 'string' ? args.intervention_type.trim().toLowerCase() : ''
  const option = (await s.db.menuOption.findMany({ where: { status: 'Active' } })).find((m) => m.type.toLowerCase() === name)
  if (!option || !inWords(gate.words, option.type, `${option.type}s`)) return no(PLAN_TEXT.option)
  const engine = await s.data.engine()
  const today = engine.currentDate
  // Each start as the asker wrote it, with one reading: a vague one gets the model's one clarifying question.
  const said = datePhrasesIn(gate.words).map((p) => p.toLowerCase())
  const starts = [...new Set((Array.isArray(args.start_dates) ? args.start_dates : []).map((p) => String(p).trim().toLowerCase()))]
  const read = starts.map((p) => (said.includes(p) ? resolveRelativeDate(p, today) : []))
  if (!starts.length || starts.length > 3 || read.some((r) => r.length !== 1)) return no(PLAN_TEXT.date)
  const dates = [...new Set(read.flat())].sort()
  if (dates.some((d) => d < addDays(today, -MAX_PAST_START_DAYS) || d > addDays(today, MAX_FUTURE_START_DAYS))) return no(PLAN_TEXT.range)
  const rows: AnswerTimeline['rows'] = []
  const facts: Record<string, unknown>[] = []
  for (const startDate of dates)
    for (const teamId of teams) {
      const p = await previewLog(s, user, { startDate, focusItem: option.focusItem, outcome: option.outcome as OutcomeId, teamIds: [teamId], type: option.type })
      const t = p.teams[0]
      const first = checkInSchedule(startDate, today, PLAN_WEEKS, engine.loaded)[0] ?? null
      const final = t.earliestVerdictDate ? p.finalVerdictDate : null
      rows.push({
        teamId,
        title: PLAN_TEXT.ifStarts(t.teamName, formatLongDate(startDate)),
        lines: [t.earliestVerdictDate ? PLAN_TEXT.verdicts(formatDate(t.earliestVerdictDate), final && formatDate(final)) : PLAN_TEXT.noVerdict(t.reason), ...(first ? [PLAN_TEXT.firstCheckIn(formatLongDate(first), PLAN_WEEKS)] : []), ...p.calendar, ...p.warnings],
      })
      facts.push({ team: t.teamName, start_date: startDate, earliest_verdict_date: t.earliestVerdictDate, final_verdict_date: final, no_verdict_reason: t.reason, first_check_in: first })
    }
  const link = logFormLink({ teamIds: teams, type: option.type, focusItem: option.focusItem, outcome: option.outcome as OutcomeId, ...(dates.length === 1 ? { startDate: dates[0] } : {}) })
  return { result: { dates: facts, note: PLAN_TEXT.shown }, timeline: { rows, ...link } }
}
