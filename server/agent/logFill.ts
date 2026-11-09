// Logging from a sentence (FR-02, B1). The AI fill turns a description into the Log form's fields and keeps nothing:
// the description goes to the model once and is never written to the database, the audit log, the query log or a log
// line. POST /interventions/parse hands the fields to the Log form; POST /api/ask/log-request (Loopy) has code check
// them, read the start date on the app's clock (F15) and store a card that only Confirm saves (contract section A).
import { randomUUID } from 'node:crypto'
import type { Request } from 'express'
import { z } from 'zod'
import { FILL_PAUSED } from '../../shared/ai'
import type { LogRequestDto, PendingActionDto } from '../../shared/api'
import { datePhrasesIn, formatLongDate, resolveRelativeDate } from '../../shared/dates'
import { ITEM_IDS, OTHER_NAME_PATTERN, OUTCOME_IDS, OWNERS } from '../../shared/domain'
import type { AuthUser } from '../auth'
import type { Services } from '../services'
import { userOf } from '../services'
import { changeSession } from '../services/metrics'
import { peoplePatterns } from '../routes/summaries'
import { logIntervention, logSchema } from '../routes/write'
import { plainError } from '../validation'
import { logFormLink } from './actions'
import { teamsSaid } from './check'
import { LlmError } from './llm'
import { MeteredLlm } from './metered'
import { ACTION_TEXT, insertAction } from './pending'
import { STORED_TEXT_RULE } from './prompt'

/** The fill's reply to every description it filled. */
export const FILL_NOTE = 'Check each field before saving. Your description was not stored.'
/** New copy for a logging request (decisions.md S5a). */
export const LOG_REQUEST_TEXT = {
  startUnread: 'Check the start date: say a day, such as next Monday or November 2, or choose it in the form.',
  chooseDate: 'Choose one of the dates offered.',
  whichDate: (today: string) => `Today is ${formatLongDate(today)}. Which start date do you mean?`,
}
const FILL_FAILED = 'The AI could not fill the form. Fill it in directly.'
const PICK_MS = 5 * 60_000

// The interval as the description gives it, even one the form does not offer (2 to 8 weeks), as "weekly" or "every 10
// weeks" gives: the Log form's fill leaves such a value unfilled (formWeeks, D48), and Loopy names it in the form's own
// refusal, never swapping in the default (B1). Only a reply that is not the form fails the fill (D85, log-1).
const fillReply = z.object({ type: z.string().nullable(), other_name: z.string().nullable(), team_ids: z.array(z.string()), start_date: z.string().nullable(), focus_item: z.string().nullable(), intended_outcome: z.string().nullable(), owner: z.string().nullable(), check_in_weeks: z.number().int().nullable().catch(null) })
export type LogFill = z.infer<typeof fillReply>
/** The interval for the Log form: one it offers, or none. */
export const formWeeks = (weeks: number | null) => (weeks !== null && weeks >= 2 && weeks <= 8 ? weeks : null)
type Failed = { ok: false; status: number; body: { error: string; code?: string } }

const paused = (error: string): Failed => ({ ok: false, status: 503, body: { error, code: 'AI_UNAVAILABLE' } })
const failed = (): Failed => ({ ok: false, status: 502, body: { error: FILL_FAILED } })

/** The AI fill (FR-02): the form's fields from a description, team ids only from the user's scope. */
export async function fillLogForm(s: Services, user: AuthUser, description: unknown): Promise<{ ok: true; fields: LogFill } | Failed> {
  const text = typeof description === 'string' ? description.trim() : ''
  if (text.length < 10 || text.length > 600) return { ok: false, status: 400, body: { error: 'Describe the intervention in a sentence or two.' } }
  // This month's spending limit before the configuration, in the order the AI's status gives them, as Ask meets them (B17).
  if (s.llm instanceof MeteredLlm && (await s.llm.status()).paused) return paused(FILL_PAUSED.limit)
  if (!s.llm.available()) return paused(FILL_PAUSED.config)
  const scope = await s.scope(user)
  const menu = await s.db.menuOption.findMany({ where: { status: 'Active' }, orderBy: { id: 'asc' } })
  const st = await s.data.state()
  const schema = {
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
  try {
    const out = await s.llm.chat({
      messages: [
        { role: 'system', content: `Fill an intervention-logging form from a manager's description. Today is ${st.currentDate}. Menu: ${JSON.stringify(menu.map((m) => ({ stored_name: m.type, focus: m.focusItem, outcome: m.outcome })))}. Use null when the description does not say. The form holds one intervention: when the description names several, fill only the first one named, with only the teams it names. Never copy people's names. ${STORED_TEXT_RULE}` },
        { role: 'user', content: text },
      ],
      jsonSchema: { name: 'log_form', schema },
      maxTokens: 800,
      reasoningEffort: 'low',
    })
    const parsed = fillReply.safeParse(JSON.parse(out.content ?? '{}'))
    if (!parsed.success) return failed()
    return { ok: true, fields: { ...parsed.data, team_ids: parsed.data.team_ids.filter((t) => scope.teamIds.has(t)) } }
  } catch (e) {
    // The service's safety filter, or a reply that is not the form, is this description's problem, not an outage.
    if (!(e instanceof LlmError) || e.kind === 'filtered') return failed()
    return paused(e.kind === 'limit' ? FILL_PAUSED.limit : e.kind === 'auth' ? FILL_PAUSED.auth : e.kind === 'config' ? FILL_PAUSED.config : FILL_PAUSED.down)
  }
}

/**
 * The Log form's input from a fill, checked by code against the asker's own words (contract section A), with where each
 * field came from and the start date's readings on the app's clock (F15). Teams are the fill's teams the sentence names;
 * an "Other" name only as the sentence writes it, and only a name, never a person (G7); a field the sentence leaves out
 * takes the menu's or the form's default. No date phrase means today, unless the fill saw one no rule here reads: then
 * no reading, so the asker is asked to check it rather than given a guess. A phrase found that reads as no date (as
 * "February 30") gives no reading either, whatever the fill made of it.
 */
export async function logRequestFields(s: Pick<Services, 'db'>, text: string, f: LogFill, today: string) {
  const menu = f.type && f.type !== 'Other' ? await s.db.menuOption.findUnique({ where: { type: f.type } }) : null
  const said = teamsSaid(text)
  const name = f.type === 'Other' ? f.other_name?.trim() : undefined
  const ownName = name && text.toLowerCase().includes(name.toLowerCase()) && OTHER_NAME_PATTERN.test(name) && !(await peoplePatterns(s)).some((p) => p.test(name)) ? name : undefined
  const read = datePhrasesIn(text).map((p) => resolveRelativeDate(p, today))
  const readings = [...new Set(read.flat())].sort()
  const input = {
    teamIds: f.team_ids.filter((t) => said.includes(t)),
    ...(f.type ? { type: f.type } : {}),
    ...(ownName ? { otherName: ownName } : {}),
    focusItem: f.focus_item ?? menu?.focusItem,
    outcome: f.intended_outcome ?? menu?.outcome,
    owner: f.owner ?? 'Manager',
    checkInWeeks: f.check_in_weeks ?? 4,
  }
  const from = (filled: unknown, fallback: unknown, label: string) => (filled !== null && filled !== fallback ? 'text' : label)
  const gate: Record<string, string> = {
    teamIds: 'text',
    type: 'text',
    ...(ownName ? { otherName: 'text' } : {}),
    focusItem: from(f.focus_item, menu?.focusItem, 'menu'),
    outcome: from(f.intended_outcome, menu?.outcome, 'menu'),
    owner: from(f.owner, null, 'default'),
    checkInWeeks: from(f.check_in_weeks, null, 'default'),
    startDate: readings.length ? 'text' : 'default',
  }
  return { input, gate, dates: read.some((r) => !r.length) ? [] : readings.length ? readings : f.start_date ? [] : [today] }
}

type Reply = { status: number; body: unknown }

/** A logging request that makes no card: the reason, and the Log form with what was understood. */
const notCarded = (status: number, body: object, input: Record<string, unknown>): Reply => ({ status, body: { ...body, ...logFormLink(input), note: FILL_NOTE } })

/** The card, after the Log form's own schema (contract section A: "re-validated by logSchema"). */
async function card(s: Services, req: Request, input: Record<string, unknown>, gate: Record<string, string>): Promise<Reply> {
  const parsed = logSchema.safeParse(input)
  if (!parsed.success) return notCarded(400, { error: plainError(parsed.error, 'Check the form and try again.') }, input)
  const made = await insertAction(s, req, 'log', parsed.data, 'fill', gate)
  if (made.status !== 201) return notCarded(made.status, made.body as object, input)
  return { status: 201, body: { kind: 'card', action: (made.body as { action: PendingActionDto }).action, note: FILL_NOTE } satisfies LogRequestDto }
}

/**
 * POST /api/ask/log-request (B1): `{text}` is filled and checked into a card, or a pick between the readings of an unclear
 * start date; `{pick, startDate}` chooses one, which makes the card. A pick lives in the session for five minutes, holds
 * the checked fields and never the sentence, and is used once. Nothing is written when the fill fails.
 */
export async function logRequest(s: Services, req: Request): Promise<Reply> {
  const body = (req.body ?? {}) as { text?: unknown; pick?: unknown; startDate?: unknown }
  const st = await s.data.state()
  if (typeof body.pick === 'string') {
    const pick = req.session.logPick
    if (!pick || pick.id !== body.pick || pick.expiresAt <= Date.now() || pick.epoch !== st.actionEpoch) return { status: 410, body: { error: ACTION_TEXT.expired, code: 'ACTION_EXPIRED' } }
    if (typeof body.startDate !== 'string' || !pick.choices.includes(body.startDate)) return { status: 400, body: { error: LOG_REQUEST_TEXT.chooseDate } }
    await changeSession(req, () => delete req.session.logPick)
    return card(s, req, { ...pick.input, startDate: body.startDate }, { ...pick.gate, startDate: 'pick' })
  }
  const fill = await fillLogForm(s, userOf(req), body.text)
  if (!fill.ok) return fill
  const { input, gate, dates } = await logRequestFields(s, String(body.text).trim(), fill.fields, st.currentDate)
  // A field the save would refuse is said before any question about the date: the save's own checks, run on today's
  // date, less the one that turns on the date (the duplicate, which the card's dry run checks once the date is known).
  const early = await logIntervention(s, userOf(req), { ...input, startDate: st.currentDate }, { dryRun: true })
  if (!early.ok && early.body.code !== 'DUPLICATE') return notCarded(early.status, early.body, input)
  if (!dates.length) return notCarded(400, { error: LOG_REQUEST_TEXT.startUnread }, input)
  if (dates.length === 1) return card(s, req, { ...input, startDate: dates[0] }, gate)
  const id = randomUUID()
  await changeSession(req, () => void (req.session.logPick = { id, expiresAt: Date.now() + PICK_MS, epoch: st.actionEpoch, input, gate, choices: dates }))
  const choices = dates.map((d) => ({ startDate: d, label: `${formatLongDate(d)}${d === st.currentDate ? ' (today)' : ''}` }))
  return { status: 200, body: { kind: 'clarify', question: LOG_REQUEST_TEXT.whichDate(st.currentDate), choices, pick: id, note: FILL_NOTE } satisfies LogRequestDto }
}
