// The Ask agent (FR-04, FR-19, FR-21): tool calling over scoped, read-only tools; answers are
// assembled on the server from the rules' results, checked, cached and logged.
import { createHash, randomUUID } from 'node:crypto'
import { ASK_PAUSED, ASK_STEPS } from '../../shared/ai'
import { causalPhrasesIn, PLAYBOOK_MIN, measureName, type MeasureId } from '../../shared/domain'
import type { AnswerDto, AnswerLink, AnswerOption, AnswerProposal, AnswerTimeline, AskProgress, PendingActionDto } from '../../shared/api'
import { formatLongDate } from '../../shared/dates'
import { interventionsLink, listed, playbookLink, rolloutLink, teamResultsLink, type ListFilters } from '../../shared/links'
import type { InterventionChart } from '../../shared/types'
import type { AuthUser } from '../auth'
import { typeLabel, type Engine } from '../analysis/engine'
import { interventionList, interventionSummary, playbook, quarterTrend, summaryFacts, weekTrend } from '../analysis/reports'
import type { RawIntervention } from '../analysis/types'
import { teamName } from '../data/org'
import { modesOf, startHere } from '../routes/read'
import { dueBy, onAppDate } from '../routes/review'
import type { Scope } from '../scope'
import type { Services } from '../services'
import { answerFacts, checkExplanation, inWords, collectDates, collectNumbers, isPrivacyProblem, labelsNamed, numbersWritten, outsideScope, overstates, teamsNamed, unlistedDates, unlistedNumbers } from './check'
import { askerView, CLARIFY_DEFAULT, correctionsFor, currentAnswer, DECLINE_DEFAULTS, directionFails, earlierQuestions, LIMITED_NOTE, moded, PAUSED_PLAYBOOK_NOTE, PAUSED_SUMMARY_NOTE, pausedCells, rechecked, RULE_BASED_NOTE, ruleBasedExplanation, visibleTurn, withModes, wordsFail } from './history'
import { asksChange, isProposal, OPEN_PANEL, OPEN_SCENE, openPanel, openScene, propose, PROPOSE_TEXT, PROPOSE_TOOLS, sameChange, yourWords, type Candidate, type Gate, type Handoff } from './actions'
import { catchUpAsked, placeCards, PLAN_DATES, planDates, PROPOSE_CHECK_INS, proposeCheckIns, type CatchUpCandidate } from './logFill'
import { MeteredLlm } from './metered'
import { LlmError, type ChatMessage } from './llm'
import { pageContext } from './pageContext'
import { insertAction, type Actor } from './pending'
import { FIXED_PROMPT, PROMPT_VERSION, requestContext, REVIEW_PROMPT, REWRITE_PROMPT } from './prompt'
import { readCatchUp, readCheckIn, readLogRequest } from './readRequest'
import { ANSWER_TYPES, FINAL_ANSWER, NO_SUMMARY_QUARTER, TOOL_DEFS, entriesNamed, focusEntries, idsIn, impactFacts, rollouts, runTool, scopeSummary, startedCounts, summaryForModel, type ToolContext } from './tools'

export type AnswerType = (typeof ANSWER_TYPES)[number]

export interface FinalArgs {
  answer_type: AnswerType
  restatement: string
  explanation: string
  intervention_ids: string[]
  team_ids: string[]
  trend_metric: string | null
  trend_granularity: 'quarter' | 'week' | null
  playbook_outcome: string | null
  library_ids: string[]
  decline_reason: string | null
  alternative: string | null
  clarifying_question: string | null
}

export class AskError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
  ) {
    super(message)
  }
}

const MAX_ROUNDS = 6
/**
 * SP: the AI service counts each call's output reservation against its token-per-minute limit, cached prompt or not
 * (S3-18). One call wrote at most 554 tokens in the paid runs since S3 (reasoning included); a round cut off here is asked
 * again at the full limit (AzureLlm).
 */
export const ROUND_MAX_TOKENS = 1200
const NO_ANSWER = 'The assistant could not finish this answer. Try rephrasing the question.'

/**
 * What the browser gets: the stored answer without the answer check's internal lists, kept for reviewers' corrections,
 * the started counts of the summaries it read among them (review-2).
 */
export function publicAnswer<T extends object>(answer: T): Omit<T, 'allowedNumbers' | 'allowedTeams' | 'summaryCounts' | 'storedNames' | 'scopeTeams'> {
  const { allowedNumbers: _numbers, allowedTeams: _teams, summaryCounts: _summaries, storedNames: _names, scopeTeams: _scope, ...rest } = answer as T & { allowedNumbers?: unknown; allowedTeams?: unknown; summaryCounts?: unknown; storedNames?: unknown; scopeTeams?: unknown }
  return rest
}
export const normalizeQuestion = (q: string) => q.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** A tool call's arguments; null when they do not parse, as when the reply was cut off at its output limit. */
function parseArgs(raw: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' ? v : {}
  } catch {
    return null
  }
}

/** One fixed list for every round, request and role, so the provider's prompt cache holds it (S3); the proposal tools too (SM), P1's hand-off, and S11's scene, catch-up and dates. */
export const ROUND_TOOLS = [...TOOL_DEFS, ...PROPOSE_TOOLS, OPEN_PANEL, OPEN_SCENE, PROPOSE_CHECK_INS, PLAN_DATES, FINAL_ANSWER]
/** New copy (A4): a tapped choice that its conversation no longer offers. */
export const PICK_GONE = 'That choice is no longer offered. Type your answer in the question box below.'

/**
 * What the screen adds to a question (S7a), all of it untrusted: `at`, the page's path, of which code keeps only a record
 * id in the scope (P2); `pick`, a clarifying question's choice, which must be one its conversation's newest turn offered (A4).
 */
export interface AskContext {
  at?: string
  pick?: string
}
/** How a page's record reads in words: its IL id, or its team. */
const pageWords = (p: NonNullable<AnswerDto['page']>) => (p.kind === 'intervention' ? p.id : teamName(p.id))
/** Cards and choices in team-name order, then type, never the model's order (FR-13). */
const teamOrder = (engine: Engine) => (x: string, y: string) => {
  const [a, b] = [engine.interventions.get(x)!, engine.interventions.get(y)!]
  return engine.teams.get(a.teamId)!.name.localeCompare(engine.teams.get(b.teamId)!.name, 'en', { numeric: true }) || typeLabel(a).localeCompare(typeLabel(b))
}
const FORCE_FINAL = { type: 'function', function: { name: 'final_answer' } } as const

/** A stored-answer key no question can match: an action turn is never served again (F3). */
const actionKey = () => createHash('sha256').update(randomUUID()).digest('hex')
/** Q3a: a request that starts with the verb "log" (never "log in" or "log out"); "the audit log" or "what did Team C log?" is a question. */
const LOG_VERB = /^(?:please\s+)?log\b(?![\s-]*(?:in|out)\b)/i
/** G1: words about expanding or discontinuing, never "expand on" (explain more). */
const EXPAND = /\bexpand(?:s|ed|ing)?\b(?!\s+(?:on|upon)\b)|\bdiscontinu\w*/i
/** Words that say a change was made or a card exists: on an action's turn only code may say them (F3). */
const CLAIMS = /\b(?:saved|recorded|marked|categori[sz]ed|requested|filed|stopped|corrected|undone|undid)\b|\bcards?\b/i

/**
 * `actor` is the asker's session (contract section A): a model's proposal becomes a card only with one, so a script that
 * asks with none (the FR-25 evaluation) never makes a card.
 */
export async function ask(s: Services, user: AuthUser, question: string, conversationId?: string, onEvent?: (event: AskProgress) => void, actor?: Actor, context: AskContext = {}): Promise<AnswerDto> {
  const started = Date.now()
  const typed = question.trim()
  if (context.pick === undefined && (typed.length < 3 || typed.length > 500)) throw new AskError(400, 'Ask a question between 3 and 500 characters.', 'BAD_QUESTION')
  const scope = await s.scope(user)
  const st = await s.data.state()
  // The reviewer modes are fields of the AppState row just read (modesOf would read it again).
  const modes = { pauseVerdicts: st.pauseVerdicts, limitToDescriptions: st.limitToDescriptions }
  const engine = await s.data.engine()
  const requested = conversationId && /^[a-f0-9-]{36}$/.test(conversationId) ? conversationId : null
  // A conversation the asker deleted stays deleted (D171): a question sent to it starts a new conversation instead.
  const deleted = requested ? await s.db.agentQuery.findFirst({ where: { conversationId: requested, userId: user.id, deletedAt: { not: null } }, select: { id: true } }) : null
  const convId = requested && !deleted ? requested : randomUUID()
  // A4: a tapped choice sends code's question naming it, never typed text, and only one this conversation still offers.
  const picked = context.pick === undefined ? null : await pickedOption(s, user, requested && !deleted ? requested : null, context.pick, engine, scope)
  if (context.pick !== undefined && !picked) throw new AskError(400, PICK_GONE, 'BAD_PICK')
  const q = picked?.question ?? typed
  // F4's your-words gate, read once from the question (contract section A); the asker's own teams it names title an action
  // turn. Words that name no team and no entry are about the tapped choice, else the record on the asker's screen (P2):
  // code resolves the page's path to a record id in the scope, and nothing else of it is ever read, stored or sent.
  const own = yourWords(engine, q, scope.teamIds)
  const onScreen = picked || own.ids.length || own.teams.length ? null : pageContext(engine, scope, context.at)
  const page: AnswerDto['page'] = onScreen?.kind === 'intervention' ? { kind: 'intervention', id: onScreen.iv.id, teamId: onScreen.iv.teamId } : onScreen ? { kind: 'team', id: onScreen.teamId, teamId: onScreen.teamId } : undefined
  // A pick's question is code's, built from stored names (a menu option's), so it adds no words to the gate (agent-4).
  const gate: Gate = picked ? { ...own, words: '', ids: [picked.id], teams: [picked.teamId], via: 'pick' } : page ? { ...own, ids: page.kind === 'intervention' ? [page.id] : [], teams: [page.teamId], via: 'page' } : own
  const ownTeams = gate.teams.filter((t) => scope.teamIds.has(t)).sort()
  // Q3a: a logging request typed here is answered by code with a pointer to Loopy's logging mode, and what is stored is a
  // summary built by code, never the words (FR-02, F3), so it needs no model and works while Ask is paused. Only a request
  // led by "log", or a sentence N1's reader reads whole: teams chosen by results ("the worst teams") is not one.
  const menuTypes = await s.menuTypes()
  const read = picked ? null : readLogRequest(q, menuTypes)
  if (!picked && ((LOG_VERB.test(gate.words.trim()) && !/\bcheck[-\s]?ins?\b/i.test(q)) || (read !== null && read !== 'results'))) return loggingTurn(s, user, convId, q, PROPOSE_TEXT.summary('Log request', null, ownTeams), started, st.actionEpoch)
  // A3: a catch-up of check-ins N1 does not read alone gets the same pointer, so code, never the AI, places its answers.
  if (!picked && !readCheckIn(q, menuTypes) && readCatchUp(q, menuTypes)) return loggingTurn(s, user, convId, q, PROPOSE_TEXT.summary('Change request', null, ownTeams), started, st.actionEpoch, 'checkins')

  // Earlier turns give context for follow-ups, from this conversation only (D172): each conversation stands alone, so
  // Loopy never reads another one, nor a deleted one (D171). The latest six the asker may see in this role, as they read
  // now, so a conversation reopened after a role switch (D35) gives the AI nothing outside the scope (PRD Section 4), and
  // an explanation that fails today's direction check gives it the rule-based one instead. A turn a reviewer retracted is
  // left out entirely (FR-23), so the AI can never repeat the withdrawn answer.
  const latest = (await s.db.agentQuery.findMany({ where: { conversationId: convId, userId: user.id, retracted: false, deletedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 6 })).reverse()
  const corrections = await correctionsFor(s, latest)
  const view = askerView(engine, user, scope)
  const earlier = earlierQuestions(latest)
  const history = latest.map((h) => ({ question: h.question, answerType: h.answerType, answer: rechecked(currentAnswer(h, corrections), h.question, earlier.get(h.id)) })).filter((h, i) => visibleTurn(h.question, h.answer, view, earlier.get(latest[i].id)))
  const historyKey = history.map((h) => `${normalizeQuestion(h.question)}${h.answer.page ? `@${pageWords(h.answer.page)}` : ''}>${(h.answer.verdicts ?? []).map((v) => v.interventionId).join(',')}`).join('|')
  // F3: words that ask for a change always reach the model, under a key no later question matches; so does a sentence
  // that says how check-ins went (A3), which is an action turn only once propose_check_ins reads it.
  const changing = asksChange(gate)
  const catchUpSaid = catchUpAsked(gate.words)
  // The page's record, never its path, joins the key (P2, FR-19): "Did this make a difference?" is a question per record.
  const cacheKey = changing || catchUpSaid
    ? actionKey()
    : createHash('sha256')
        .update([normalizeQuestion(q), [...scope.teamIds].sort().join(','), user.role, st.dataRevision, PROMPT_VERSION, historyKey, page ? pageWords(page) : ''].join('#'))
        .digest('hex')
  // Teams the asker named, in this question or in an earlier one of this conversation that this role shows: naming them
  // back reveals nothing, as after a decline about Team CC its follow-up "Why not?" (D129). The tools still give no data
  // outside the scope. The cache key holds those earlier questions. The record on the screen counts as named (P2).
  const named = [...new Set([...[...history.map((h) => h.question), q].flatMap(teamsNamed), ...(page ? [page.teamId] : [])])]
  // A team outside the scope that the asker did not name, in words an answer shows: a privacy problem (FR-21, K10).
  const outside = (text: string | null | undefined) => (text ? teamsNamed(text).filter((t) => !scope.teamIds.has(t) && !named.includes(t)) : [])

  // PRD Section 11: at the spending limit Ask pauses; every other screen keeps its rule-based results.
  if (s.llm instanceof MeteredLlm && (await s.llm.limitReached())) throw new AskError(503, ASK_PAUSED.limit, 'AI_UNAVAILABLE')

  // FR-19: the same question, access and data return the stored answer. One stored before the check read every word an
  // answer shows (D122) is served again only while those words pass it, one with an AI-written explanation only while
  // that passes today's direction check (D82, D123), and a decline or a clarifying question only while its words pass
  // today's figure check (D133); otherwise it is answered afresh (D130). An answer from a conversation its asker deleted
  // is never served again (D171).
  const stored = changing || catchUpSaid ? null : await s.db.agentQuery.findFirst({ where: { cacheKey, fromCache: false, retracted: false, deletedAt: null, checkStatus: { not: 'withheld' } }, orderBy: { createdAt: 'desc' } })
  const reusable = (a: ReturnType<typeof currentAnswer>) =>
    ![a.restatement, a.explanation, a.decline?.reason, a.decline?.alternative, a.clarifyingQuestion].flatMap(outside).length && !directionFails(a) && !wordsFail(a, q, history.map((h) => h.question))
  if (stored && reusable(currentAnswer(stored))) {
    // A reviewer's correction travels with every copy, so the copy also reopens corrected (FR-23).
    const answer = currentAnswer(stored)
    const row = await s.db.agentQuery.create({
      data: { userId: user.id, conversationId: convId, question: q, answerType: stored.answerType, answer: stored.answer, model: stored.model, toolsCalled: stored.toolsCalled, latencyMs: Date.now() - started, cacheKey, fromCache: true, checkStatus: stored.checkStatus, checkNotes: stored.checkNotes, correctedExplanation: stored.correctedExplanation },
    })
    await dropIfReset(s, row, st.actionEpoch)
    await joinDeletion(s, row)
    return { ...publicAnswer(answer), id: row.id, conversationId: convId, question: q, fromCache: true, latencyMs: Date.now() - started }
  }

  if (!s.llm.available()) throw new AskError(503, ASK_PAUSED.config, 'AI_UNAVAILABLE')

  const ctx: ToolContext = { s, user, scope, engine, modes }
  // The entries this question or the last turn names outright, facts already in hand for them: a question they answer
  // needs no tool call. Their numbers are the only ones the data message makes allowable (FR-21).
  const last = history.at(-1)
  // The record on the screen comes first: the question names nothing else (P2).
  const focusIds = focusEntries(engine, scope, page ? `${pageWords(page)} ${q}` : q, last ? [last.question, last.answer.page ? pageWords(last.answer.page) : '', last.answer.explanation ?? '', ...(last.answer.verdicts ?? []).map((v) => v.interventionId)].join(' ') : '')
  const focusFacts = focusIds.map((id) => impactFacts(engine, id, modes))
  const messages: ChatMessage[] = [
    { role: 'system', content: FIXED_PROMPT },
    { role: 'user', content: requestContext(user, scope, engine.currentDate, modes, scopeSummary(engine, user, scope, modes), focusFacts, page ? pageWords(page) : undefined) },
  ]
  for (const h of history.slice(-3)) {
    // Under a reviewer mode, an explanation written before it (it may state a verdict) is left out, as on screen (FR-24).
    const a = withModes(h.answer, modes)
    // A follow-up keeps the record an earlier question was asked about (P2): code's id, never the page's path.
    messages.push({ role: 'user', content: h.answer.page ? `[viewing ${pageWords(h.answer.page)}] ${h.question}` : h.question })
    // A reviewer may have typed this explanation, so the earlier answer comes back as marked data (I2).
    messages.push({ role: 'assistant', content: JSON.stringify({ answer_type: h.answerType, stored_text: `${a.restatement ?? ''} ${a.explanation ?? ''}`.trim(), interventions: (a.verdicts ?? []).map((v) => `${v.interventionId} on ${v.teamName}`) }) })
  }
  messages.push({ role: 'user', content: q })

  const toolsCalled: { name: string; args: Record<string, unknown> }[] = []
  const toolResults: unknown[] = []
  // A proposal tool's candidates and its last refusal (F1): nothing is written inside the loop.
  const candidates: Candidate[] = []
  const proposed = new Map<string, Awaited<ReturnType<typeof propose>>>()
  // P1's hand-offs: links to an entry's own panel, which only read.
  const handoffs: Handoff[] = []
  // S11: the review sets (P6), catch-ups (A3) and planned dates (E3) the tools read; nothing is written inside the loop.
  const scenes = new Set<string>()
  const catchUps: CatchUpCandidate[] = []
  const timelines: AnswerTimeline[] = []
  let refusal: string | undefined
  let final: FinalArgs | null = null
  let model = ''
  let lookedUp = false
  try {
    onEvent?.({ type: 'step', label: ASK_STEPS.read })
    for (let round = 0; round < MAX_ROUNDS && !final; round++) {
      const lastRound = round === MAX_ROUNDS - 1
      const res = await s.llm.chat({ messages, tools: ROUND_TOOLS, toolChoice: lastRound ? FORCE_FINAL : 'required', reasoningEffort: 'low', maxTokens: ROUND_MAX_TOKENS })
      model = res.model
      if (!res.toolCalls.length) {
        messages.push({ role: 'assistant', content: res.content })
        messages.push({ role: 'user', content: 'Call final_answer now.' })
        continue
      }
      messages.push({ role: 'assistant', content: res.content, tool_calls: res.toolCalls })
      if (!lookedUp && res.toolCalls.some((tc) => tc.function.name !== 'final_answer')) {
        lookedUp = true
        onEvent?.({ type: 'step', label: ASK_STEPS.lookup })
      }
      for (const tc of res.toolCalls) {
        const parsed = parseArgs(tc.function.arguments)
        if (tc.function.name === 'final_answer') {
          // SP: cut-off arguments are no answer, never an empty one stored as checked and served from the cache.
          if (!parsed) throw new AskError(502, NO_ANSWER, 'NO_ANSWER')
          final = normalizeFinal(parsed)
          messages.push({ role: 'tool', tool_call_id: tc.id, content: '{"ok":true}' })
          continue
        }
        const args = parsed ?? {}
        toolsCalled.push({ name: tc.function.name, args })
        let result: unknown
        if (isProposal(tc.function.name)) {
          // The same call twice in a turn is read once: G4's wording costs a model call each time.
          const key = `${tc.function.name} ${JSON.stringify(args)}`
          const p = proposed.get(key) ?? (await propose(s, user, tc.function.name, args, gate, actor?.sessionHash))
          proposed.set(key, p)
          if (p.candidate) candidates.push(p.candidate)
          if (p.handoff) handoffs.push(p.handoff)
          refusal = p.refusal ?? refusal
          result = p.result
        } else if (tc.function.name === OPEN_PANEL.function.name) {
          const h = await openPanel(s, scope, args, gate)
          if (h.handoff) handoffs.push(h.handoff)
          refusal = h.refusal ?? refusal
          result = h.result
        } else if (tc.function.name === PROPOSE_CHECK_INS.function.name) {
          const p = await proposeCheckIns(s, user, args, gate)
          if (p.candidate) catchUps.push(p.candidate)
          if (p.handoff) handoffs.push(p.handoff)
          refusal = p.refusal ?? refusal
          result = p.result
        } else if (tc.function.name === OPEN_SCENE.function.name) {
          const o = openScene(scope, args, gate)
          if (o.teamId) scenes.add(o.teamId)
          result = o.result
        } else if (tc.function.name === PLAN_DATES.function.name) {
          const d = await planDates(s, user, scope, args, gate)
          if (d.timeline) timelines.push(d.timeline)
          result = d.result
        } else result = await runTool(tc.function.name, args, ctx)
        toolResults.push(result)
        messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result) })
      }
    }
  } catch (e) {
    // On the action path the declined turn keeps no words either (F3); its key is already one no question matches.
    if (e instanceof LlmError && e.kind === 'filtered') return filteredDecline(s, user, q, convId, cacheKey, started, engine.currentDate, changing || catchUpSaid ? PROPOSE_TEXT.summary('Change request', null, ownTeams) : q)
    if (e instanceof LlmError && e.kind === 'limit') throw new AskError(503, ASK_PAUSED.limit, 'AI_UNAVAILABLE')
    if (e instanceof LlmError) {
      await s.audit(user.id, 'ask failed', undefined, { kind: e.kind, status: e.status ?? null })
      throw new AskError(503, ASK_PAUSED[e.kind === 'auth' ? 'auth' : 'down'], 'AI_UNAVAILABLE')
    }
    throw e
  }
  if (!final) throw new AskError(502, NO_ANSWER, 'NO_ANSWER')
  // One change a turn: the same proposal twice is one, and two make the turn a clarifying question with no card (contract
  // section A).
  const proposals = candidates.filter((c, i) => candidates.findIndex((d) => sameChange(d) === sameChange(c)) === i)
  // P1's hand-offs count as changes too: the same link twice is one. So does a catch-up (A3), however many rows it places.
  const panels = [...new Map(handoffs.map((h) => [h.links.at(-1)!.to, h])).values()]
  const caught = [...new Map(catchUps.map((c) => [JSON.stringify([c.interventionId, [...c.placed]]), c])).values()]
  const changes = [...proposals.map((p) => p.title), ...panels.map((h) => h.title), ...caught.map((c) => c.title)]
  if (changes.length > 1) final.answer_type = 'clarify'
  // F3: an action turn keeps none of the asker's words, nor the model's, which may repeat them: one with a proposal, or
  // one whose words ask for a change and that called a proposal tool, declines or clarifies. So is one whose explanation
  // says a change was made or a card exists, once its words ask for a change or a proposal tool ran: only code says that,
  // after a card is stored. A stray proposal call to words that ask for nothing (a stored name obeyed) keeps the answer.
  // P1: one hand-off a turn and no other change; it is an action turn too, so it keeps code's summary (F3).
  const handoff = changes.length === 1 ? panels[0] : undefined
  const proposing = toolsCalled.some((t) => isProposal(t.name) || t.name === OPEN_PANEL.function.name || t.name === PROPOSE_CHECK_INS.function.name)
  // A3: a sentence on how check-ins went that propose_check_ins read is a change request, even when it places nothing;
  // one the model only read about ("Show Team C's check-ins that were partly done") keeps its checked answer.
  const catchingUp = catchUpSaid && toolsCalled.some((t) => t.name === PROPOSE_CHECK_INS.function.name)
  let actionTurn = changes.length > 0 || catchingUp || (changing && (proposing || final.answer_type === 'decline' || final.answer_type === 'clarify')) || ((changing || proposing) && CLAIMS.test(final.explanation))
  // The asker named only teams outside their scope ("Team R"), so no result can answer them: one the model read about
  // another team ("Team RR", from the scope list) is never shown. Unless the checks withhold it, code declines (FR-04).
  const outsideOnly = final.answer_type !== 'decline' && gate.teams.length > 0 && gate.teams.every((t) => !scope.teamIds.has(t))

  onEvent?.({ type: 'step', label: ASK_STEPS.check })
  // Cards from the focus facts: a question that names entries or teams of its own gets only its own, never the last turn's.
  // A question about the page in view gets the record's own (P2).
  const cardIds = idsIn(q).length || teamsNamed(q).length ? entriesNamed(engine, scope, [q]).slice(0, 4) : page ? entriesNamed(engine, scope, [pageWords(page)]).slice(0, 4) : focusIds
  const assembled = await assemble(s, engine, user, scope, modes, final, toolResults, cardIds, actionTurn)
  const notes: string[] = [...assembled.notes]
  let checkStatus: 'passed' | 'rewritten' | 'rule-based-only' | 'withheld' = 'passed'
  let explanation = final.explanation.trim()
  // The rules' text and the answer's own words may quote an entry's name, so a digit in one is cut there, as in a marked
  // field (I2): 360 in "360 feedback" is neither allowed as a figure nor refused as one.
  const storedNames = [...new Set([...engine.interventions.values()].filter((iv) => scope.teamIds.has(iv.teamId)).map((iv) => iv.otherName ?? iv.type))].filter((n) => /\d/.test(n))
  // Never the summary's own digits (an IL id, a date), only tool results and the focus facts sent: the facts the words
  // were read from (FR-21, hard rule 3).
  const allowedNumbers = [...collectNumbers(toolResults), ...collectNumbers(focusFacts), ...collectNumbers(assembled.verdicts.map((v) => v.assessment), new Set(), false, storedNames)]
  // A decline or a clarifying question shows no results and a general answer reads the scope list, so each may name any of
  // the asker's own teams, as when it offers them instead ("You can ask about Team C or Team G"). Any answer may name a
  // team the asker named (`named`); a team outside the scope that the asker did not name is still a privacy problem, and the
  // answer is withheld (FR-21).
  let statesNoResult = final.answer_type === 'decline' || final.answer_type === 'clarify'
  const anyOwnTeam = statesNoResult || final.answer_type === 'general'
  const allowedTeams = [...new Set([...assembled.teamIds, ...assembled.verdicts.map((v) => v.teamId), ...[...scope.teamIds].filter((t) => anyOwnTeam || named.includes(t))]), ...named.filter((t) => !scope.teamIds.has(t))]
  // A verdict's label, tier, confidence and the direction of each change (FR-21), and the started counts of each
  // leadership summary the tools gave, which run to the quarter's end (FR-12, loopy-2). toolsCalled and toolResults share
  // an index.
  const summaries = toolsCalled.flatMap((t, i) => (t.name === 'get_leadership_summary' && !(toolResults[i] as { error?: string }).error ? [startedCounts(toolResults[i] as ReturnType<typeof summaryForModel>)] : []))
  // An answer that cites entries with no card (one read from the summary) is held to their labels and directions too,
  // read now so the summary needs no lines; as a completion, so without the yes-or-no rule, which is a verdict's.
  const citedIds = statesNoResult || ['verdict', 'completion'].includes(final.answer_type) ? [] : [...new Set([...final.intervention_ids, ...idsIn(final.explanation), ...(final.answer_type === 'general' ? entriesNamed(engine, scope, [final.explanation, final.team_ids.map((t) => `Team ${t}`).join(' ')]) : [])])].filter((id) => scope.teamIds.has(engine.interventions.get(id)?.teamId ?? ''))
  const citedRows = citedIds.map((id) => ({ teamId: engine.interventions.get(id)!.teamId, assessment: moded(engine.assess(id), modes) }))
  const verdictFacts = answerFacts(final.answer_type, assembled.verdicts) ?? (citedRows.length ? answerFacts('completion', citedRows) : undefined)
  // S11 (F15's review note): a date the words write comes from code, as a figure does: the tools' results, the facts and
  // index sent, today's date, or a calendar date the asker wrote in this conversation (its month and day only).
  const dates = [...collectDates([toolResults, focusFacts, assembled.verdicts.map((v) => v.assessment), scopeSummary(engine, user, scope, modes), engine.currentDate]), ...collectDates([...history.map((h) => h.question), q], true)]
  const facts = { ...verdictFacts, ...(summaries.length ? { summaries } : {}), names: storedNames, dates, ...(['verdict', 'completion'].includes(final.answer_type) && assembled.verdicts.length ? { fixedFormat: true } : {}) }
  // The model's other words that Ask shows: the restatement, and a decline's reason and alternative or a clarifying
  // question. They state no results, so they may name the asker's own teams and any team the asker named, but a team
  // outside the scope that the asker did not name is a privacy problem there too, and the answer is withheld (FR-21, K10).
  const shownWords = [final.restatement, ...(final.answer_type === 'decline' ? [final.decline_reason, final.alternative] : []), ...(final.answer_type === 'clarify' ? [final.clarifying_question] : [])]

  let problems = [...new Set([...checkExplanation(explanation, allowedNumbers, allowedTeams, facts), ...shownWords.flatMap(outside).map(outsideScope)])]
  if (problems.some(isPrivacyProblem) || assembled.privacyBreach) {
    checkStatus = 'withheld'
    notes.push('This answer was withheld because it may have shown information outside your scope or below the privacy minimum. A reviewer will check it.')
  } else if (outsideOnly) {
    // Code declines below: no card is streamed and no review is needed for words that are never shown.
    // Only teams the asker wrote are named back: the team of an IL id outside the scope is never told (agent-2), and a
    // team written by its id is named by its id, so its name is never told either (D201).
    const said = gate.teams.filter((t) => gate.said?.includes(t)).map((t) => (inWords(gate.words, teamName(t)) ? teamName(t) : `Team ${t}`))
    Object.assign(final, { answer_type: 'decline', restatement: '', decline_reason: said.length ? PROPOSE_TEXT.outsideScope(said) : PROPOSE_TEXT.outsideEntry, alternative: DECLINE_DEFAULTS.alternative })
    Object.assign(assembled, { verdicts: [], trend: null, playbook: null, summary: null })
    explanation = ''
    statesNoResult = true
    actionTurn ||= changing
  } else {
    const factsText = JSON.stringify(assembled.verdicts.map((v) => impactFacts(engine, v.interventionId, modes)))
    // An answer built from a data tool with no result card (a trend, the playbook, a summary, a general reading of
    // results) is reviewed against those tools' results, so a trend told the wrong way round is caught too (audit 10). So
    // is an answer that states a team or a figure read from the data message; a decline or a clarifying question states no
    // result, and the review would only find that the facts do not back it.
    const reviewed = assembled.verdicts.length > 0 || toolsCalled.some((t) => DATA_TOOLS.has(t.name)) || (!statesNoResult && (teamsNamed(explanation).length > 0 || numbersWritten(explanation).length > 0))
    const reviewFacts = assembled.verdicts.length ? factsText : JSON.stringify([...toolResults, ...focusFacts, ...citedIds.filter((id) => !focusIds.includes(id)).map((id) => impactFacts(engine, id, modes))]).slice(0, 6000)
    // An action turn shows only code's words (F3), so the model's explanation gets the code check (a failed turn still
    // makes no card, contract section A) but no model review: reviewing words nobody sees cost up to three model calls
    // and read the card's own steps as recommendations (D198).
    // The rules' blocks, which no review can change, as soon as the code check has passed.
    if (!problems.length && (assembled.verdicts.length || assembled.trend || assembled.playbook || assembled.summary)) onEvent?.({ type: 'card', answerType: final.answer_type, verdicts: assembled.verdicts, trend: assembled.trend, playbook: assembled.playbook, summary: assembled.summary })
    if (!actionTurn && !problems.length && reviewed) problems = await aiReview(s, reviewFacts, explanation)
    if (problems.length) {
      // An answer with no results is rewritten from the tools' results: factsText is then "[]", which is never empty, so
      // the rewrite was sent no facts at all (loopy-2).
      const rewritten = await rewrite(s, reviewFacts, explanation, problems)
      const again = rewritten ? checkExplanation(rewritten, allowedNumbers, allowedTeams, facts) : ['No rewrite returned.']
      // An action turn's rewrite is not reviewed either: its words are never shown (F3).
      const review = !actionTurn && !again.length && reviewed && rewritten ? await aiReview(s, reviewFacts, rewritten) : []
      if (rewritten && !again.length && !review.length) {
        explanation = rewritten
        checkStatus = 'rewritten'
      } else {
        checkStatus = 'rule-based-only'
        explanation = assembled.verdicts.length ? ruleBasedExplanation(assembled.verdicts) : 'ImpactLoop could not phrase this answer safely. The rule-based results below are unchanged.'
        notes.push(RULE_BASED_NOTE)
      }
    }
  }

  const withheld = checkStatus === 'withheld'
  // A decline's reason and alternative and a clarifying question state no result, so a figure in them must come from the
  // analysis or the tools, or from the asker's own questions in this conversation, as a team named there may (D129). One
  // from elsewhere is no privacy problem, since the tools give nothing outside the scope: that field shows its default
  // wording instead, the answer keeps its type, and the check notes say why (RV-06 b).
  const figures = [...allowedNumbers, ...[...history.map((h) => h.question), q].flatMap(numbersWritten)]
  const wordProblems: string[] = []
  // They are shown as written, so they keep the explanation's word rules too: no causal wording, no claim of proof (hard
  // rule 5); one that breaks them shows its default instead (audit 3).
  const figuresChecked = (field: string, text: string | null) => {
    if (!text) return text
    const unlisted = unlistedNumbers(text, figures, storedNames)
    // A date too comes from code or the asker's words (E3): a clarifying question names no day the model worked out.
    const undated = unlistedDates(text, dates)
    const causal = causalPhrasesIn(text)[0]
    wordProblems.push(...unlisted.map((n) => `The ${field} mentions a number (${n}) that is not in the analysis or the question.`))
    wordProblems.push(...undated.map((d) => `The ${field} mentions a date (${d}) that is not in the analysis or the question.`))
    if (causal) wordProblems.push(`The ${field} uses causal wording ("${causal}").`)
    if (overstates(text)) wordProblems.push(`The ${field} overstates certainty.`)
    return unlisted.length || undated.length || causal || overstates(text) ? null : text
  }
  const restatement = figuresChecked('restatement', final.restatement) ?? ''
  const decline = !withheld && final.answer_type === 'decline' ? { reason: figuresChecked('decline reason', final.decline_reason) ?? DECLINE_DEFAULTS.reason, alternative: figuresChecked('alternative', final.alternative) ?? DECLINE_DEFAULTS.alternative } : null
  // With no clarifying question to show, the explanation asks it if it passed the check, else one general question.
  const clarifyingQuestion = !withheld && final.answer_type === 'clarify' ? (figuresChecked('clarifying question', final.clarifying_question) ?? ((checkStatus !== 'rule-based-only' && explanation) || CLARIFY_DEFAULT)) : null
  const checkNotes = [...new Set([...problems, ...wordProblems])]
  // Every field of the model's words that visibleTurn reads: any of them may quote the scope summary sent on every request.
  const said = [restatement, explanation, clarifyingQuestion, decline?.reason, decline?.alternative].filter(Boolean).join(' ')
  // A card is made after the checks, from one proposal, for an answer that passed and states a result or none (contract
  // section A), and only in the asker's session.
  const cardable = proposals.length === 1 && !!actor && (checkStatus === 'passed' || checkStatus === 'rewritten') && !statesNoResult
  // A3: a catch-up's cards on the same terms, one per row placed, when it is the turn's one change.
  // (Two changes make the answer a clarifying question, so `!statesNoResult` also keeps a catch-up beside another change.)
  const catchUp = caught.length === 1 && !!actor && (checkStatus === 'passed' || checkStatus === 'rewritten') && !statesNoResult ? caught[0] : undefined
  // P1's link, on the same terms; it needs no session, since it stores nothing.
  const handedOff = handoff && (checkStatus === 'passed' || checkStatus === 'rewritten') && !statesNoResult ? handoff : undefined
  // An action turn's words are code's (F3): its summary, the rules' explanation of any card, else what became of the change.
  const summaryLine = actionTurn ? PROPOSE_TEXT.summary('Change request', changes.length === 1 ? changes[0] : null, ownTeams) : null
  // A hand-off's own text comes first, before any card's rule-based explanation, so its warning and date always show.
  const ruled = assembled.verdicts.length ? ruleBasedExplanation(assembled.verdicts) : null
  const actionText = handedOff ? [handedOff.text, ruled].filter(Boolean).join(' ') : (ruled ?? (statesNoResult ? null : cardable || catchUp ? PROPOSE_TEXT.made : (refusal ?? PROPOSE_TEXT.none)))
  // S11: one team's review set (P6) and the planned dates (E3), on an answer that shows results or none, never a withheld one.
  const scene = !withheld && !statesNoResult && scenes.size === 1 ? { teamId: [...scenes][0] } : undefined
  const timeline = !withheld && !statesNoResult ? timelines.at(-1) : undefined
  // G1: which results to expand or discontinue, asked by an HR business partner, shows the rules' decision view, read live.
  const portfolio = user.role === 'hrbp' && final.answer_type === 'general' && !withheld && EXPAND.test(gate.words)
  // A4: a clarifying question's choices, never on a tapped choice's own answer, so the asker meets one question at most.
  const options = !withheld && !actionTurn && !picked && final.answer_type === 'clarify' ? choices(engine, scope, final.intervention_ids, toolResults) : []
  // P3: the filtered views the answer's own fields and tool arguments name.
  const links = withheld ? [] : viewLinks(engine, user, scope, modes, final.answer_type, assembled, toolsCalled, toolResults, gate.words)
  const answer = {
    answerType: final.answer_type,
    // A withheld answer keeps only a restatement that names no team outside the scope, and none of the model's other words.
    restatement: summaryLine ?? (withheld && outside(restatement).length ? '' : restatement),
    explanation: withheld ? null : actionTurn ? actionText : explanation,
    explanationSource: (actionTurn || outsideOnly || checkStatus === 'rule-based-only' ? 'rule-based' : 'ai') as 'ai' | 'rule-based',
    verdicts: withheld ? [] : assembled.verdicts,
    trend: withheld ? null : assembled.trend,
    playbook: withheld ? null : assembled.playbook,
    summary: withheld ? null : assembled.summary,
    library: assembled.library,
    decline: actionTurn && decline && !outsideOnly ? { reason: refusal ?? DECLINE_DEFAULTS.reason, alternative: DECLINE_DEFAULTS.alternative } : decline,
    clarifyingQuestion: actionTurn && clarifyingQuestion ? (changes.length > 1 ? PROPOSE_TEXT.which(changes) : (refusal ?? CLARIFY_DEFAULT)) : clarifyingQuestion,
    ...(portfolio ? { portfolio } : {}),
    ...(page ? { page } : {}),
    ...(links.length ? { links } : {}),
    ...(options.length ? { options } : {}),
    ...(handedOff ? { handoff: { interventionId: handedOff.interventionId, teamId: handedOff.teamId, panel: handedOff.panel, links: handedOff.links } } : {}),
    ...(scene ? { scene } : {}),
    ...(timeline ? { timeline } : {}),
    notes,
    checkStatus,
    model,
    synthetic: true,
    allowedNumbers: [...new Set(allowedNumbers.map((n) => Math.round(n * 1000) / 1000))].slice(0, 400),
    allowedTeams,
    // The summaries the wording was checked against, whatever their quarter, so a reviewer's correction is too (review-2).
    summaryCounts: summaries,
    storedNames,
    // An answer read from the data may state results across the asker's teams without naming them ("21 of your 24
    // teams"): it is shown again only to a role that sees all of them (visibleTurn, audit 14). So may one read from the
    // scope summary, which is sent on every request: words naming a team, a figure, an entry or a result label, in any
    // field shown (a decline's alternative or a clarifying question too), say it was read.
    // A count of the Interventions page's rows (P3) is one such statement.
    scopeTeams: portfolio || links.some((l) => l.of !== undefined) || toolsCalled.some((t) => t.name !== 'search_library') || teamsNamed(said).length > 0 || numbersWritten(said).length > 0 || citedIds.length > 0 || idsIn(said).length > 0 || labelsNamed(said).length > 0 ? [...scope.teamIds].sort() : undefined,
  }
  const asked = summaryLine ?? q
  const row = await s.db.agentQuery.create({
    data: {
      userId: user.id,
      conversationId: convId,
      question: asked,
      answerType: final.answer_type,
      answer: JSON.stringify(answer),
      model,
      // An action turn keeps which tools ran, never their arguments, which may copy the asker's words (F3).
      toolsCalled: JSON.stringify(actionTurn ? toolsCalled.map((t) => ({ name: t.name, args: {} })) : toolsCalled),
      latencyMs: Date.now() - started,
      // get_summaries reads the asker's own summaries, so its answer is never served to another account (agent-3).
      cacheKey: actionTurn || toolsCalled.some((t) => t.name === 'get_summaries') ? actionKey() : cacheKey,
      checkStatus,
      checkNotes: checkNotes.length ? JSON.stringify(checkNotes) : null,
    },
  })
  await dropIfReset(s, row, st.actionEpoch)
  const joined = await joinDeletion(s, row)
  // The card, re-validated by the one insert every card ends in, after the turn is stored (contract section A). A refusal
  // there, a conversation deleted meanwhile or an insert that throws leaves the turn with no card and says why.
  let shown: typeof answer & { proposal?: AnswerProposal; checkIns?: AnswerDto['checkIns'] } = answer
  // A3: each placed row's card, made the same way after the turn is stored; the cards go back on the reply only, and a
  // reopened turn shows the entry's rows as they are then (A1).
  let placed: NonNullable<AnswerDto['checkIns']>['placed']
  if (catchUp) {
    const c = catchUp
    const made = joined
      ? { made: [], text: PROPOSE_TEXT.none }
      : await placeCards(s, actor!, c.rows, c.placed, c.hedge, c.entry, c.team, 'model', { conversationId: convId, agentQueryId: row.id }).catch((e: unknown) => {
          console.error('Loopy could not store a card:', e)
          return { made: [], text: PROPOSE_TEXT.none }
        })
    placed = made.made
    shown = { ...answer, explanation: made.text, checkIns: { interventionId: c.interventionId, teamId: c.teamId, ids: c.rows.map((r) => r.id) } }
    await s.db.agentQuery.update({ where: { id: row.id }, data: { answer: JSON.stringify(shown) } })
  }
  if (cardable) {
    const c = proposals[0]
    const made = joined
      ? null
      : await insertAction(s, actor!, c.kind, c.input, 'model', c.gate, { conversationId: convId, agentQueryId: row.id }).catch((e: unknown) => {
          console.error('Loopy could not store a card:', e)
          return null
        })
    const action = made?.status === 201 ? (made.body as { action: PendingActionDto }).action : null
    // A refusal says its next step too (F19), as a paused card names the kind's page (I5).
    const refused = made?.body as { error?: string; nextStep?: string } | undefined
    const why = refused?.error ? [refused.error, refused.nextStep].filter(Boolean).join(' ') : PROPOSE_TEXT.none
    shown = action ? { ...answer, proposal: { actionId: action.id, kind: action.kind, targetTeams: c.teams, preview: action.preview } } : answer.verdicts.length ? { ...answer, notes: [...notes, why] } : { ...answer, explanation: why }
    await s.db.agentQuery.update({ where: { id: row.id }, data: { answer: JSON.stringify(shown) } })
  }
  // FR-23: flagged, withheld and rule-based-only answers go to review, plus a random 1 in 10 of the others.
  const reason = checkStatus === 'withheld' ? 'Withheld' : checkStatus === 'rule-based-only' ? 'Rule-based only' : Math.random() < 0.1 ? 'Random spot-check' : null
  if (reason) await s.db.reviewItem.create({ data: { queryId: row.id, reason, dueBy: dueBy(engine.currentDate), receivedAt: onAppDate(engine.currentDate) } })
  // The reply carries the words back to the screen that sent them; only the summary is kept.
  return { ...publicAnswer(shown), ...(placed && shown.checkIns ? { checkIns: { ...shown.checkIns, placed } } : {}), id: row.id, conversationId: convId, question: q, fromCache: false, latencyMs: Date.now() - started }
}

/** Q3a: a logging request typed into Ask, answered by code with a pointer to logging mode; only `summary` is kept (F3). */
/** Q3a, A3: the pointer to Loopy's logging mode, whose `mode` gives the answer that mode's button and the page's link, and no rating, as it answers nothing (X7). */
async function loggingTurn(s: Services, user: AuthUser, convId: string, q: string, summary: string, started: number, epoch: number, mode: 'log' | 'checkins' = 'log'): Promise<AnswerDto> {
  const answer = { answerType: 'general' as const, mode, restatement: summary, explanation: mode === 'log' ? PROPOSE_TEXT.logging : PROPOSE_TEXT.checkIns, explanationSource: 'rule-based' as const, verdicts: [], trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed' as const, model: 'rules', synthetic: true, allowedNumbers: [], allowedTeams: [] }
  const row = await s.db.agentQuery.create({ data: { userId: user.id, conversationId: convId, question: summary, answerType: 'general', answer: JSON.stringify(answer), model: 'rules', toolsCalled: '[]', latencyMs: Date.now() - started, cacheKey: actionKey(), checkStatus: 'passed' } })
  await dropIfReset(s, row, epoch)
  await joinDeletion(s, row)
  return { ...publicAnswer(answer), id: row.id, conversationId: convId, question: q, fromCache: false, latencyMs: Date.now() - started }
}

/**
 * A reset removes every conversation (FR-16), so a turn begun before one goes too, rather than staying behind and quoting
 * entries that may be gone. The reset holds this row until it commits, so this read waits for one under way: either its
 * delete saw the turn, or the epoch read here has moved. KEY SHARE, so an ordinary revision bump never makes it wait.
 */
async function dropIfReset(s: Services, row: { id: number }, epoch: number) {
  const [now] = await s.db.$queryRaw<{ actionEpoch: number }[]>`SELECT "actionEpoch" FROM "AppState" WHERE id = 1 FOR KEY SHARE`
  if (now.actionEpoch === epoch) return
  await s.db.agentQuery.deleteMany({ where: { id: row.id } })
  throw new AskError(502, NO_ANSWER, 'NO_ANSWER')
}

/**
 * A turn stored while its conversation was being deleted, from another tab or by another viewer of the shared demo
 * account (D35), joins the deletion, so the conversation never comes back holding only its newest turn (D171). The turn is
 * stored first and the deletion looked for after, while the delete marks the turns and then looks again for one stored
 * meanwhile (routes/ask.ts), so one of the two always sees the other.
 */
async function joinDeletion(s: Services, row: { id: number; userId: number; conversationId: string }) {
  const deleted = await s.db.agentQuery.findFirst({ where: { userId: row.userId, conversationId: row.conversationId, deletedAt: { not: null } }, select: { deletedAt: true } })
  if (deleted) await s.db.agentQuery.update({ where: { id: row.id }, data: { deletedAt: deleted.deletedAt } })
  return !!deleted
}

/**
 * The AI service's safety filter refused the request (for example a jailbreak attempt): decline politely. `kept` is what
 * the turn stores as its question: on the action path a summary, never the words (F3).
 */
async function filteredDecline(s: Services, user: AuthUser, q: string, convId: string, cacheKey: string, started: number, currentDate: string, kept = q): Promise<AnswerDto> {
  const answer = {
    answerType: 'decline' as const,
    restatement: 'You asked ImpactLoop to set aside its rules or reach information outside your scope.',
    explanation: 'ImpactLoop keeps the same rules for every question: team-level results for your own teams only, with the privacy minimum applied.',
    explanationSource: 'rule-based' as const,
    verdicts: [],
    trend: null,
    playbook: null,
    summary: null,
    library: [],
    decline: { reason: 'This request asks ImpactLoop to bypass its rules or show data outside your scope.', alternative: 'Ask about an intervention on one of your teams, for example whether it coincided with a change in turnover.' },
    clarifyingQuestion: null,
    notes: ['The AI service’s safety filter declined this request.'],
    checkStatus: 'passed' as const,
    model: 'safety filter',
    synthetic: true,
    allowedNumbers: [],
    allowedTeams: [],
  }
  const row = await s.db.agentQuery.create({
    data: { userId: user.id, conversationId: convId, question: kept, answerType: 'decline', answer: JSON.stringify(answer), model: 'safety filter', toolsCalled: '[]', latencyMs: Date.now() - started, cacheKey, checkStatus: 'passed', checkNotes: JSON.stringify(['Request blocked by the AI service content filter.']) },
  })
  await joinDeletion(s, row)
  // A request the safety filter blocked gets a rule-based answer, so a reviewer always sees it (FR-23).
  await s.db.reviewItem.create({ data: { queryId: row.id, reason: 'Rule-based only', dueBy: dueBy(currentDate), receivedAt: onAppDate(currentDate) } })
  return { ...publicAnswer(answer), id: row.id, conversationId: convId, question: q, fromCache: false, latencyMs: Date.now() - started }
}

function normalizeFinal(a: Record<string, unknown>): FinalArgs {
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.toUpperCase().replace(/^TEAM\s+/, '')) : [])
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const type = (ANSWER_TYPES as readonly string[]).includes(String(a.answer_type)) ? (a.answer_type as AnswerType) : 'general'
  return {
    answer_type: type,
    restatement: str(a.restatement) ?? '',
    explanation: str(a.explanation) ?? '',
    intervention_ids: arr(a.intervention_ids),
    team_ids: arr(a.team_ids),
    trend_metric: str(a.trend_metric),
    trend_granularity: a.trend_granularity === 'week' ? 'week' : a.trend_granularity === 'quarter' ? 'quarter' : null,
    playbook_outcome: str(a.playbook_outcome),
    library_ids: Array.isArray(a.library_ids) ? a.library_ids.filter((x): x is string => typeof x === 'string') : [],
    decline_reason: str(a.decline_reason),
    alternative: str(a.alternative),
    clarifying_question: str(a.clarifying_question),
  }
}

/** Builds everything the answer shows from the rules, never from the model's text. */
async function assemble(s: Services, engine: Engine, user: AuthUser, scope: Scope, modes: Awaited<ReturnType<typeof modesOf>>, f: FinalArgs, toolResults: unknown[], focusIds: string[], actionTurn: boolean) {
  const notes: string[] = []
  let privacyBreach = false
  const mentioned = [...f.intervention_ids]
  // Interventions assessed by tools count too, so a verdict answer always shows its result.
  for (const r of toolResults) for (const a of (r as { assessments?: { intervention_id: string }[] })?.assessments ?? []) if (!mentioned.includes(a.intervention_id)) mentioned.push(a.intervention_id)
  // Answered from the focus facts with no tool call, it shows their cards.
  if (!mentioned.length && ['verdict', 'completion'].includes(f.answer_type)) mentioned.push(...focusIds)
  const ids = [...new Set(mentioned)].filter((id) => {
    const iv = engine.interventions.get(id)
    if (!iv) return false
    if (!scope.teamIds.has(iv.teamId)) {
      privacyBreach = true
      return false
    }
    return true
  })
  // Verdict answers show their results; a decline still shows not-reportable results (they carry no numbers).
  // The four cards are the first in team-name order, never the model's (FR-13, P3); the rest are one link away.
  const shownIds = (['verdict', 'completion'].includes(f.answer_type) ? ids : f.answer_type === 'decline' ? ids.filter((id) => engine.assess(id).state === 'not-reportable') : []).sort(teamOrder(engine))
  const verdicts = shownIds.length
    ? await Promise.all(
        shownIds.slice(0, 4).map(async (id) => {
          const iv = engine.interventions.get(id)!
          const sum = interventionSummary(engine, iv)
          const assessment = moded(sum.assessment, modes)
          const item = await s.db.gallupItem.findUnique({ where: { id: iv.assessedFocusItem } })
          return {
            interventionId: id,
            teamId: iv.teamId,
            teamName: sum.teamName,
            typeLabel: sum.typeLabel,
            status: sum.status,
            assessment,
            charts: assessment.state === 'not-reportable' || engine.panel.belowMinimum(iv.teamId) ? [] : [engine.chart(id, iv.assessedOutcome as MeasureId), engine.chart(id, iv.assessedFocusItem)].filter((c): c is InterventionChart => !!c),
            discussion: item ? { item: { id: item.id, name: item.name, wording: item.wording }, paragraphs: (JSON.parse(item.discussion) as string[]).slice(0, 3) } : null,
          }
        }),
      )
    : []
  if (modes.limitToDescriptions && verdicts.length) notes.push(LIMITED_NOTE)

  let trend = null
  const trendTeam = f.team_ids.find((t) => scope.teamIds.has(t))
  if (f.answer_type === 'trend' && trendTeam) {
    // "How is Team X doing?" names no measure: show the engagement score, so every trend answer has its chart (FR-09).
    const requested = f.trend_metric ?? 'engagement'
    const weekly = f.trend_granularity === 'week' && ['absenteeism', 'productivity', 'csat', 'work_completed'].includes(requested)
    const team = engine.teams.get(trendTeam)!
    const suppressed = engine.panel.belowMinimum(trendTeam)
    const metric = requested === 'work_completed' && !weekly ? 'productivity' : requested
    trend = {
      teamId: trendTeam,
      teamName: team.name,
      measure: metric,
      measureName: metric === 'work_completed' ? 'Work completed (contacts handled)' : measureName(metric as MeasureId),
      granularity: (weekly ? 'week' : 'quarter') as 'week' | 'quarter',
      suppressed,
      points: suppressed ? [] : weekly ? weekTrend(engine, trendTeam, (metric === 'work_completed' ? 'workCompleted' : metric) as 'absenteeism').slice(-26) : quarterTrend(engine, trendTeam, metric as MeasureId),
    }
  }

  let pb = null
  // A focus question's general answer gets the playbook, never an action's turn, whose restatement is the model's (F1).
  if (f.answer_type === 'playbook' || (f.answer_type === 'general' && !actionTurn && /focus|which item|work on/i.test(f.restatement))) {
    const withdrawn = await s.db.playbookWithdrawal.findMany()
    const outcome = f.playbook_outcome && f.playbook_outcome !== 'all' ? f.playbook_outcome : 'all'
    const cells = playbook(engine, outcome, withdrawn, await s.menuTypes())
    // While reviewers pause verdicts, no verdict counts are shown anywhere (FR-24).
    pb = { outcome, cells: modes.pauseVerdicts ? pausedCells(cells) : cells, minimumTeams: PLAYBOOK_MIN }
    if (modes.pauseVerdicts) notes.push(PAUSED_PLAYBOOK_NOTE)
  }

  let summary = null
  if (f.answer_type === 'summary') {
    if (user.role !== 'hrbp') notes.push('Leadership summaries are requested by HR business partners.')
    else if (modes.pauseVerdicts) notes.push(PAUSED_SUMMARY_NOTE)
    else {
      const latest = engine.panel.quarterIds[engine.panel.quarterIds.length - 1]
      // The quarter the summary tool read last, as of its end as the tool reads it; else the latest. Q3 2025's answer
      // came with Q3 2026's card (D198).
      const read = toolResults.findLast((r): r is { quarterId: string } => !!r && typeof r === 'object' && 'interventionsStartedByQuarterEnd' in r)?.quarterId
      // A quarter the tool found no data for shows no card, rather than the latest quarter's beside words about another.
      const noQuarter = !read && toolResults.some((r) => !!r && typeof r === 'object' && String((r as { error?: unknown }).error ?? '').startsWith(NO_SUMMARY_QUARTER))
      const quarter = read && read !== latest ? read : latest
      const approved = noQuarter ? null : await s.db.leadershipSummary.findFirst({ where: { status: 'Approved', quarterId: quarter }, orderBy: { approvedAt: 'desc' } })
      if (!noQuarter) summary = { facts: summaryFacts(quarter === latest ? engine : await s.data.engineAsOf(quarter), scope.unitIds, quarter, await s.menuTypes()), approvedId: approved?.id ?? null }
    }
  }

  const library = f.library_ids.length ? (await s.db.libraryEntry.findMany({ where: { id: { in: f.library_ids } }, orderBy: { id: 'asc' } })).map((e) => ({ id: e.id, title: e.title, body: e.body, source: e.source })) : []
  return { verdicts, matched: shownIds, trend, playbook: pb, summary, library, notes, privacyBreach, teamIds: [...new Set([...f.team_ids.filter((t) => scope.teamIds.has(t)), ...verdicts.map((v) => v.teamId)])] }
}

/**
 * A4: the newest turn of this conversation offered `pick` as a choice, and it is still in the asker's scope: the question
 * that tap sends, built by code. An "Other" entry is named by its id alone, since its name is someone's typed text (I2).
 */
async function pickedOption(s: Services, user: AuthUser, conversationId: string | null, pick: string, engine: Engine, scope: Scope) {
  if (!conversationId) return null
  const newest = await s.db.agentQuery.findFirst({ where: { conversationId, userId: user.id, retracted: false, deletedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
  const iv = newest && currentAnswer(newest).options?.some((o) => o.id === pick) ? engine.interventions.get(pick) : undefined
  if (!iv || !scope.teamIds.has(iv.teamId)) return null
  return { id: iv.id, teamId: iv.teamId, question: `${iv.type === 'Other' ? 'The Other entry' : iv.type} on ${engine.teams.get(iv.teamId)!.name} (${iv.id})` }
}

/**
 * A4: a clarifying question's choices: the in-scope ids the model listed that a tool returned this turn, in team-name
 * order (FR-13), labelled by code with no figures. More than four is no choice to tap.
 */
function choices(engine: Engine, scope: Scope, ids: string[], toolResults: unknown[]): AnswerOption[] {
  const returned = new Set(idsIn(JSON.stringify(toolResults)))
  const fit = [...new Set(ids)].filter((id) => returned.has(id) && scope.teamIds.has(engine.interventions.get(id)?.teamId ?? ''))
  if (fit.length > 4) return []
  return fit.sort(teamOrder(engine)).map((id) => {
    const iv = engine.interventions.get(id)!
    return { id, teamId: iv.teamId, label: `${iv.type === 'Other' ? 'Other entry' : iv.type} · ${engine.teams.get(iv.teamId)!.name} · started ${formatLongDate(iv.startDate)}` }
  })
}

/**
 * P3: the filtered views an answer covers, built by code (shared/links.ts) from its own fields and its tools' arguments:
 * Interventions when more entries matched than the four cards show, counted by the page's own filter rules over the
 * scope; the trend's team results; the playbook's function and outcome. A result filter only from the asker's own words,
 * when every entry matched has that label, and never while a reviewer mode is on (FR-24).
 */
function viewLinks(engine: Engine, user: AuthUser, scope: Scope, modes: Awaited<ReturnType<typeof modesOf>>, answerType: AnswerType, a: Awaited<ReturnType<typeof assemble>>, toolsCalled: { name: string; args: Record<string, unknown> }[], toolResults: unknown[], words: string): AnswerLink[] {
  const out: AnswerLink[] = []
  const modesOn = modes.pauseVerdicts || modes.limitToDescriptions
  if (['verdict', 'completion'].includes(answerType) && a.verdicts.length && a.matched.length > a.verdicts.length) {
    const rows = interventionList(engine, scope.teamIds)
    const hit = rows.filter((r) => a.matched.includes(r.id))
    const one = (xs: string[]) => (new Set(xs).size === 1 ? xs[0] : undefined)
    const said = labelsNamed(words)
    const f: ListFilters = {
      teamId: one(hit.map((r) => r.teamId)),
      type: one(hit.map((r) => (r.type === 'Other' ? (r.playbookCategory ?? 'Other') : r.type))),
      unit: user.role === 'hrbp' ? one(hit.map((r) => r.unitName)) : undefined,
      result: !modesOn && said.length === 1 && hit.every((r) => r.assessment.label === said[0]) ? said[0] : undefined,
    }
    if (f.teamId || f.type || f.unit) out.push(interventionsLink(f, modesOn, rows.filter((r) => listed(r, f)).length, f.teamId && teamName(f.teamId)))
  }
  if (a.trend) out.push(teamResultsLink(a.trend.teamId, a.trend.granularity))
  if (a.playbook) out.push(playbookLink(toolsCalled.find((t) => t.name === 'get_playbook')?.args.function, a.playbook.outcome))
  // G6: the saves list_rollouts gave, once the model has narrowed them to a few: code's line and count, in scope only.
  const saves = new Set(toolsCalled.flatMap((t, i) => (t.name === 'list_rollouts' ? ((toolResults[i] as { rollouts?: { rollout_id: string }[] }).rollouts ?? []).map((r) => r.rollout_id) : [])))
  if (saves.size <= 3) for (const r of rollouts(engine, scope.teamIds).filter((x) => saves.has(x.id))) out.push(rolloutLink(r.id, r.rows[0].type === 'Other' ? 'Other entry' : r.rows[0].type, r.rows[0].loggedDate, r.rows.length))
  return out
}

/** The tools whose results state figures or results an explanation can get wrong. */
const DATA_TOOLS = new Set(['compute_impact', 'get_metric_trend', 'get_playbook', 'get_leadership_summary'])

async function aiReview(s: Services, factsText: string, explanation: string): Promise<string[]> {
  try {
    const res = await s.llm.chat({
      messages: [
        { role: 'system', content: REVIEW_PROMPT },
        { role: 'user', content: `Facts: ${factsText}\n\nExplanation: ${explanation}` },
      ],
      jsonSchema: { name: 'review', schema: { type: 'object', properties: { pass: { type: 'boolean' }, issues: { type: 'array', items: { type: 'string' } } }, required: ['pass', 'issues'], additionalProperties: false } },
      maxTokens: 600,
      reasoningEffort: 'low',
      // A failed review passes the explanation as the fixed checks left it, so it is no outage (B17).
      bestEffort: true,
    })
    const v = JSON.parse(res.content ?? '{}') as { pass?: boolean; issues?: string[] }
    return v.pass === false ? (v.issues?.length ? v.issues : ['The AI review found the explanation overstated or contradicted the results.']) : []
  } catch {
    return []
  }
}

async function rewrite(s: Services, factsText: string, explanation: string, issues: string[]): Promise<string | null> {
  try {
    const res = await s.llm.chat({
      messages: [
        { role: 'system', content: REWRITE_PROMPT },
        { role: 'user', content: `Facts: ${factsText}\n\nExplanation: ${explanation}\n\nIssues: ${issues.join(' ')}` },
      ],
      maxTokens: 800,
      reasoningEffort: 'low',
      // A failed rewrite gives the rule-based explanation, so it is no outage (B17).
      bestEffort: true,
    })
    return res.content?.trim() || null
  } catch {
    return null
  }
}

/** The playbook question for an outcome (FR-11). */
const workedFor = (outcome: string) => `What has worked for similar teams to ${outcome === 'turnover' ? 'reduce turnover' : outcome === 'absenteeism' ? 'reduce absenteeism' : outcome === 'productivity' ? 'raise productivity' : 'raise customer satisfaction'}?`

/**
 * Questions about the intervention a page shows (P5): its completion, its result on its own outcome, what its own focus
 * item means (never which item to choose next, FR-04) and the playbook for its outcome. Rules only, with no figures; an
 * Other entry is named by its id, since its name is someone's typed text (I2).
 */
function interventionQuestions(engine: Engine, iv: RawIntervention) {
  const on = `${iv.type === 'Other' ? iv.id : `the ${iv.type.toLowerCase()}`} on ${engine.teams.get(iv.teamId)!.name}`
  return [`Was ${on} carried out as planned?`, `Did ${on} make a difference to ${measureName(iv.outcome as MeasureId).toLowerCase()}?`, `What does ${iv.focusItem} cover, and what are Gallup's discussion questions for it?`, workedFor(iv.outcome)]
}

/**
 * Three or four suggested questions from the user's role and teams (Ask panel). With `at`, the page in view (P5): an
 * intervention in scope gets its own questions, and a team in scope that meets the privacy minimum a trend question first.
 */
export async function suggestions(s: Services, user: AuthUser, at?: string) {
  const scope = await s.scope(user)
  const engine = await s.data.engine()
  const rows = [...engine.interventions.values()].filter((iv) => scope.teamIds.has(iv.teamId)).map((iv) => interventionSummary(engine, iv))
  const trendQuestion = (teamId: string) => `How has ${measureName(rows.find((r) => r.teamId === teamId)?.outcome ?? 'turnover').toLowerCase()} moved on ${engine.teams.get(teamId)!.name} over the past year?`
  const page = pageContext(engine, scope, at)
  if (page?.kind === 'intervention') return interventionQuestions(engine, page.iv)
  const out: string[] = page?.kind === 'team' && !engine.panel.belowMinimum(page.teamId) ? [trendQuestion(page.teamId)] : []
  // Never an Other entry: its name is someone's typed text, and a suggested question puts it in the asker's own words (I2).
  const onMenu = rows.filter((r) => r.type !== 'Other')
  const verdict = onMenu.filter((r) => r.assessment.state === 'verdict').sort((a, b) => b.startDate.localeCompare(a.startDate))
  // The PRD's flagship question (acceptance scenario 1) leads whenever Team C is in scope, as on Home's Start here card (R-08).
  const example = startHere(engine, scope.teamIds)
  const pick = example ? rows.find((r) => r.id === example.interventionId) : (verdict.find((r) => r.assessment.label === 'Meaningful improvement') ?? verdict[0])
  if (example) out.push(example.question)
  else if (pick) out.push(`Did ${pick.typeLabel.toLowerCase().replace(/^other: /, '')} on ${pick.teamName} make a difference to ${measureName(pick.assessment.lines.find((l) => l.role === 'Intended outcome')?.measure ?? pick.outcome).toLowerCase()}?`)
  const confounded = verdict.find((r) => r.assessment.matchedSimilarTeams && r !== pick)
  if (confounded) out.push(`${measureName(confounded.outcome)} changed on ${confounded.teamName} after ${confounded.typeLabel.toLowerCase().replace(/^other: /, '')}. Did that make the difference?`)
  const pending = onMenu.find((r) => ['descriptive', 'completion-unknown', 'not-reportable'].includes(r.assessment.state) && r.status === 'Active')
  if (pending) out.push(`How is ${pending.typeLabel.toLowerCase().replace(/^other: /, '')} on ${pending.teamName} going so far?`)
  const outcomes = rows.map((r) => r.outcome)
  const common = ['turnover', 'absenteeism', 'productivity', 'csat'].sort((a, b) => outcomes.filter((x) => x === b).length - outcomes.filter((x) => x === a).length)[0]
  out.push(workedFor(common))
  if (user.role === 'hrbp') out.push("Summarize last quarter's intervention results for the steering committee.")
  // Always offer at least three: a trend on a reportable team, then a general question for the library.
  const trendTeam = [...scope.teamIds].sort().find((t) => !engine.panel.belowMinimum(t))
  if (out.length < 3 && trendTeam) out.push(trendQuestion(trendTeam))
  if (out.length < 3) out.push('What is the difference between Tier 2 and Tier 3 evidence?')
  return [...new Set(out)].slice(0, 4)
}
