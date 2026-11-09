// Ask (FR-04): questions, suggestions, earlier conversations and their history; plus the plain-language logging
// fill (FR-02), whose description is used once and never stored, and whether the AI is paused before either is tried.
import { Router, type Response } from 'express'
import rateLimit from 'express-rate-limit'
import { z } from 'zod'
import { FILL_PAUSED } from '../../shared/ai'
import type { AgendaDto, AiStatusDto, AskStreamEvent, DeletedConversationDto, ReviewOutcome } from '../../shared/api'
import { ITEM_IDS, OUTCOME_IDS, OWNERS } from '../../shared/domain'
import { requireRole } from '../auth'
import { agenda } from '../analysis/briefing'
import { AskError, ask, publicAnswer, suggestions } from '../agent/agent'
import { askerView, correctionsFor, currentAnswer, directionFails, earlierQuestions, rechecked, resultChanged, retractedTurn, visibleTurn, withModes } from '../agent/history'
import { aiDeadline, LlmError } from '../agent/llm'
import { MeteredLlm } from '../agent/metered'
import { cancelAction, cardOutcomes, confirmAction, createAction, listActions, undoAction } from '../agent/pending'
import { STORED_TEXT_RULE } from '../agent/prompt'
import { aiRateLimits, dayLimitReached } from '../ratelimit'
import type { Services } from '../services'
import { userOf } from '../services'
import { changeSession, recordMetric, verdictView } from '../services/metrics'
import { dueCheckIns, modesOf } from './read'
import { dueBy, onAppDate } from './review'
import { summaryDue } from './summaries'

export function askRoutes(s: Services) {
  const r = Router()
  const askers = requireRole('hrbp', 'manager')
  // Caps AI use per signed-in account, per minute and per day, counted in the database so every server instance shares
  // the count (PRD Section 11 spending limit; server/ratelimit.ts). Ask and the AI fill share one count, and the deadline
  // keeps a slow model inside the deployment's time limit (server/agent/llm.ts).
  const perUser = [...aiRateLimits(s.db, s.cfg, 'refuse'), aiDeadline(s.cfg.aiRequestDeadlineMs)]
  // Reads (suggestions, the conversation list, one conversation) share at most 120 a minute per session, so a page stuck
  // in a loop cannot keep the server reading the query log (UX-22). Demo viewers share one account (D35), so the key is
  // the session, as for events (routes/metrics.ts), never the user.
  const readsOf = (name: string) => rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: (req) => `${name}-${req.sessionID}`, message: { error: 'Too many requests in a minute. Wait a moment and try again.', code: 'RATE_LIMITED' } })
  const reads = readsOf('ask-reads')
  // The AI's status is read on the same terms, from a budget of its own, so opening Ask or the Log form takes nothing
  // from Ask's reads (B17).
  const statusReads = readsOf('ai-status')
  // Deleting conversations (D171) on the same terms, from a budget of its own.
  const deletes = readsOf('ask-deletes')
  // Loopy's cards (contract section A), on the same terms, from a budget of their own.
  const actions = readsOf('ask-actions')
  const send = (res: Response, r: { status: number; body: unknown }) => void res.status(r.status).json(r.body)

  r.post('/ask/actions', askers, actions, async (req, res) => send(res, await createAction(s, req, req.body)))
  r.get('/ask/actions', askers, actions, async (req, res) => void res.json({ actions: await listActions(s, req) }))
  r.post('/ask/actions/:id/confirm', askers, actions, async (req, res) => send(res, await confirmAction(s, req, String(req.params.id))))
  r.post('/ask/actions/:id/cancel', askers, actions, async (req, res) => send(res, await cancelAction(s, req, String(req.params.id))))
  r.post('/ask/actions/:id/undo', askers, actions, async (req, res) => send(res, await undoAction(s, req, String(req.params.id))))

  r.post('/ask', askers, ...perUser, async (req, res, next) => {
    const question = typeof req.body?.question === 'string' ? req.body.question : ''
    const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : undefined
    // One line per event for a client that asks for it (S3); anything else keeps the JSON answer. The first line sends the
    // headers, so a failure before it keeps its status and JSON. A disconnected reader changes nothing: the turn is stored.
    const streaming = req.accepts(['json', 'application/x-ndjson']) === 'application/x-ndjson'
    let opened = false
    const emit = (event: AskStreamEvent) => {
      if (!opened) {
        opened = true
        res.status(200).type('application/x-ndjson').set('X-Accel-Buffering', 'no').flushHeaders()
      }
      res.write(`${JSON.stringify(event)}\n`)
    }
    try {
      const answer = await ask(s, userOf(req), question, conversationId, streaming ? emit : undefined)
      // R-11: an answer that shows a result card counts as a verdict view (its first labeled card, else its first card).
      // Only verdict and completion answers show cards (src/components/ask/AskChat.tsx); answers reopened from history are not counted.
      const cards = answer.answerType === 'verdict' || answer.answerType === 'completion' ? (answer.verdicts ?? []) : []
      const card = cards.find((v) => v.assessment.label) ?? cards[0]
      if (card) await recordMetric(s, req, 'verdict_viewed', verdictView(req, 'ask', card.assessment))
      if (!streaming) return void res.json(answer)
      emit({ type: 'done', answer })
      res.end()
    } catch (e) {
      const known = e instanceof AskError
      if (!opened) {
        if (known) return void res.status(e.status).json({ error: e.message, code: e.code })
        return next(e)
      }
      // After the first line the status is sent, and app.ts's handler would leave the response hanging, so the last line says it.
      if (!known) console.error(`[${new Date().toISOString()}] ${req.method} ${req.path}: ${(e as Error).message}`)
      emit({ type: 'error', status: known ? e.status : 500, error: known ? e.message : 'Something went wrong on the server. Try again.', code: known ? e.code : 'SERVER_ERROR' })
      res.end()
    }
  })

  // Suggested questions, for the page in view when `at` names one in the asker's scope (P5).
  r.get('/ask/suggestions', askers, reads, async (req, res) => {
    res.json({ suggestions: await suggestions(s, userOf(req), typeof req.query.at === 'string' ? req.query.at : undefined) })
  })

  // What needs the asker as Loopy opens (C1, F7): rules only, so no model call, spending or query-log row, and it answers
  // while Ask is paused. Scope, role and reviewer modes come from the server, as on Home and Check-ins.
  r.get('/ask/agenda', askers, reads, async (req, res) => {
    const user = userOf(req)
    const checkIns = await dueCheckIns(s, user)
    const body: AgendaDto = {
      ...agenda(await s.data.engine(), (await s.scope(user)).teamIds, user.role, checkIns.due),
      reviewQuestions: checkIns.reviewQuestions,
      answerInLoopy: checkIns.answerInLoopy,
      summary: await summaryDue(s, user),
    }
    res.json(body)
  })

  // The asker's earlier conversations, newest first, counting only the turns the active role may see (PRD Section 4) and
  // leaving out the ones they deleted (D171). The newest 300 questions are enough for the 20 conversations listed (R-13).
  r.get('/ask/conversations', askers, reads, async (req, res) => {
    const user = userOf(req)
    const view = askerView(await s.data.engine(), user, await s.scope(user))
    const rows = await s.db.agentQuery.findMany({ where: { userId: user.id, deletedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 300, select: { id: true, conversationId: true, question: true, answer: true, cacheKey: true, correctedExplanation: true, createdAt: true } })
    const corrections = await correctionsFor(s, rows)
    const earlier = earlierQuestions(rows)
    const byId = new Map<string, { id: string; title: string; questions: number }>()
    for (const q of rows) {
      if (!visibleTurn(q.question, rechecked(currentAnswer(q, corrections), q.question, earlier.get(q.id)), view, earlier.get(q.id))) continue
      const c = byId.get(q.conversationId) ?? { id: q.conversationId, title: q.question, questions: 0 }
      // Newest first, so the title ends as the first question the role may see.
      c.title = q.question
      c.questions += 1
      byId.set(q.conversationId, c)
    }
    res.json({ conversations: [...byId.values()].slice(0, 20) })
  })

  // Deletes one of the asker's conversations (D171): every turn of it leaves their list, their history, Loopy's context
  // and the stored answers Ask serves again (FR-19), and its review notices leave the bell, since they would lead
  // nowhere (FR-22). The query log keeps the turns for reviewers (FR-23): deletedAt marks them.
  r.delete('/ask/conversations/:id', askers, deletes, async (req, res) => {
    const user = userOf(req)
    const conversationId = String(req.params.id)
    if (!/^[a-f0-9-]{36}$/.test(conversationId)) return void res.status(400).json({ error: 'That is not a conversation id.' })
    const turns = { userId: user.id, conversationId, deletedAt: null }
    const deletedAt = new Date()
    const { count } = await s.db.agentQuery.updateMany({ where: turns, data: { deletedAt } })
    if (!count) return void res.status(404).json({ error: 'No conversation with that id.' })
    // Once more, for a turn an answer stored while that ran: the answer looks for the deletion only after storing its
    // turn (agent.ts), so between the two every turn of the conversation is deleted.
    const late = await s.db.agentQuery.updateMany({ where: turns, data: { deletedAt } })
    // After the turns, so a review outcome sent meanwhile is removed here or finds its turn deleted (routes/review.ts).
    await s.db.notification.deleteMany({ where: { userId: user.id, kind: 'review', link: { startsWith: `/ask?c=${conversationId}` } } })
    await s.audit(user.id, 'delete conversation', conversationId, { turns: count + late.count })
    const body: DeletedConversationDto = { conversationId, deleted: count + late.count }
    res.json(body)
  })

  // One conversation, oldest turn first, as the asker may see it now: the active role's scope (PRD Section 4), reviewer
  // corrections and retractions (FR-23), the reviewer modes in force (FR-24), today's direction and figure checks (FR-21),
  // and the asker's own rating and flag (FR-22). A retracted turn keeps its question and loses its answer, so the
  // withdrawn answer never reaches the browser again.
  r.get('/ask/history', askers, reads, async (req, res) => {
    const user = userOf(req)
    const conversationId = String(req.query.conversationId ?? '')
    const engine = await s.data.engine()
    const view = askerView(engine, user, await s.scope(user))
    const modes = await modesOf(s)
    const rows = (await s.db.agentQuery.findMany({ where: { userId: user.id, conversationId, deletedAt: null }, include: { feedback: { where: { userId: user.id } }, review: { select: { status: true, reviewNote: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20 })).reverse()
    const corrections = await correctionsFor(s, rows)
    const earlier = earlierQuestions(rows)
    const shown = rows.map((q) => ({ q, a: rechecked(currentAnswer(q, corrections), q.question, earlier.get(q.id)) })).filter(({ q, a }) => visibleTurn(q.question, a, view, earlier.get(q.id)))
    // A turn whose AI explanation fails today's direction check reopens rule-based only, saying a reviewer will look at
    // it, so it goes to review as a new rule-based-only answer does (FR-23): once, while no review covers its stored
    // answer, which a copy served from storage shares. Only that answer's reviews count: a fresh answer that merely shares
    // its key, as one written after the original's conversation was deleted, gets a review of its own (D171).
    for (const { q } of shown.filter(({ q }) => !q.retracted && !q.review && directionFails(currentAnswer(q, corrections)))) {
      if (await s.db.reviewItem.count({ where: { query: { cacheKey: q.cacheKey, answer: q.answer } } })) continue
      await s.db.reviewItem.upsert({ where: { queryId: q.id }, update: {}, create: { queryId: q.id, reason: 'Rule-based only', dueBy: dueBy(engine.currentDate), receivedAt: onAppDate(engine.currentDate) } })
    }
    const outcomes = await cardOutcomes(s, user.id, shown.flatMap(({ a }) => (a.proposal ? [a.proposal.actionId] : [])))
    // Cards whose result the rules have moved on since (A5), read live against today's results, never stored.
    const changed = new Map(shown.map(({ q, a }) => [q.id, q.retracted ? [] : resultChanged(withModes(a, modes), engine, modes)]))
    res.json({
      conversationId,
      turns: shown.map(({ q, a }) => ({
        ...(q.retracted ? retractedTurn(q) : publicAnswer(withModes(a, modes))),
        ...(changed.get(q.id)!.length ? { resultChanged: changed.get(q.id) } : {}),
        // A reopened card is inert (F18): it says how it ended, and a row that is gone reads as expired.
        ...(a.proposal && !q.retracted ? { proposal: { ...withModes(a, modes).proposal!, outcome: outcomes.get(a.proposal.actionId) ?? { status: 'expired' as const, message: null } } } : {}),
        id: q.id,
        conversationId: q.conversationId,
        question: q.question,
        fromCache: q.fromCache,
        latencyMs: q.latencyMs,
        retracted: q.retracted,
        rating: q.feedback[0]?.rating ?? null,
        flagged: !!q.feedback[0]?.flagReason,
        // A flagged answer shows the review's outcome and note once a reviewer has made it, where the notice leads (FR-22).
        review: q.feedback[0]?.flagReason && q.review && q.review.status !== 'Open' ? { status: q.review.status as ReviewOutcome, note: q.review.reviewNote } : null,
      })),
      hidden: rows.length - shown.length,
    })
  })

  // Whether the AI is paused, and why, so Ask and the Log form can say so as they open (B17): what the meter knows without
  // calling the model, and nothing else, so no spending figure. Every signed-in role may read it.
  r.get('/ai/status', requireRole(), statusReads, async (req, res) => {
    // Every app meters its calls (server/app.ts); a client with no meter knows only whether it is configured.
    const status: AiStatusDto = s.llm instanceof MeteredLlm ? await s.llm.pause() : { paused: !s.llm.available(), reason: s.llm.available() ? null : 'config' }
    // This account's day of AI requests used up refuses every question until it ends, stored answers too, as the month's
    // spending limit does, so it comes after that limit and before the causes a stored answer survives (N2, D140).
    if (status.reason !== 'limit' && (await dayLimitReached(s.db, s.cfg, userOf(req).id))) return void res.json({ paused: true, reason: 'day' } satisfies AiStatusDto)
    res.json(status)
  })

  // Plain-language logging (FR-02): the AI fills the form for confirmation; the text is discarded.
  r.post('/interventions/parse', askers, ...perUser, async (req, res) => {
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : ''
    if (description.length < 10 || description.length > 600) return void res.status(400).json({ error: 'Describe the intervention in a sentence or two.' })
    // This month's spending limit before the configuration, in the order the AI's status gives them, as Ask meets them (B17).
    if (s.llm instanceof MeteredLlm && (await s.llm.status()).paused) return void res.status(503).json({ error: FILL_PAUSED.limit, code: 'AI_UNAVAILABLE' })
    if (!s.llm.available()) return void res.status(503).json({ error: FILL_PAUSED.config, code: 'AI_UNAVAILABLE' })
    const user = userOf(req)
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
          { role: 'system', content: `Fill an intervention-logging form from a manager's description. Today is ${st.currentDate}. Menu: ${JSON.stringify(menu.map((m) => ({ stored_name: m.type, focus: m.focusItem, outcome: m.outcome })))}. Use null when the description does not say. Never copy people's names. ${STORED_TEXT_RULE}` },
          { role: 'user', content: description },
        ],
        jsonSchema: { name: 'log_form', schema },
        maxTokens: 800,
        reasoningEffort: 'low',
      })
      // A check-in interval the form does not offer (2 to 8 weeks), as "weekly" or "every 10 weeks" gives, is left unfilled,
      // so the form keeps its default, as a Log link ignores any value it cannot use (D48); only a reply that is not the
      // form fails the fill (D85, log-1).
      const parsed = z
        .object({ type: z.string().nullable(), other_name: z.string().nullable(), team_ids: z.array(z.string()), start_date: z.string().nullable(), focus_item: z.string().nullable(), intended_outcome: z.string().nullable(), owner: z.string().nullable(), check_in_weeks: z.number().int().min(2).max(8).nullable().catch(null) })
        .safeParse(JSON.parse(out.content ?? '{}'))
      if (!parsed.success) return void res.status(502).json({ error: 'The AI could not fill the form. Fill it in directly.' })
      await s.audit(user.id, 'ai form fill', undefined, { fields: Object.entries(parsed.data).filter(([, v]) => v !== null).map(([k]) => k) })
      // R-11: the save that follows counts as filled from a description.
      await changeSession(req, () => {
        if (req.session.logForm) req.session.logForm.aiFill = true
      })
      res.json({ fields: { ...parsed.data, team_ids: parsed.data.team_ids.filter((t) => scope.teamIds.has(t)) }, note: 'Check each field before saving. Your description was not stored.' })
    } catch (e) {
      // The service's safety filter, or a reply that is not the form, is this description's problem, not an outage.
      if (!(e instanceof LlmError) || e.kind === 'filtered') return void res.status(502).json({ error: 'The AI could not fill the form. Fill it in directly.' })
      res.status(503).json({ error: e.kind === 'limit' ? FILL_PAUSED.limit : e.kind === 'auth' ? FILL_PAUSED.auth : e.kind === 'config' ? FILL_PAUSED.config : FILL_PAUSED.down, code: 'AI_UNAVAILABLE' })
    }
  })

  return r
}
