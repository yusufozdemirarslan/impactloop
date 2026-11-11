// Ask (FR-04): questions, suggestions, earlier conversations and their history; plus the plain-language logging
// fill (FR-02), whose description is used once and never stored, and whether the AI is paused before either is tried.
import { Router, type NextFunction, type Request, type Response } from 'express'
import rateLimit, { type Store } from 'express-rate-limit'
import type { AgendaDto, AiStatusDto, AskStreamEvent, BriefingDto, CapabilitiesDto, DeletedConversationDto, PortfolioDto, ReviewOutcome, TeamBriefDto } from '../../shared/api'
import { quarterById } from '../../shared/calendar'
import { requireRole } from '../auth'
import { agenda, annualKickoff, cameDue, checkInStarters, nextQuarterForecast, portfolio, quarterResults, teamBrief, whatMoved } from '../analysis/briefing'
import { capabilities } from '../agent/actions'
import { AskError, ask, publicAnswer, suggestions } from '../agent/agent'
import { askerView, correctionsFor, currentAnswer, directionFails, earlierQuestions, recounted, rechecked, resultChanged, retractedTurn, visibleTurn, withModes } from '../agent/history'
import { aiDeadline } from '../agent/llm'
import { FILL_NOTE, fillLogForm, formWeeks, logRequest, logRequestByRules } from '../agent/logFill'
import { MeteredLlm } from '../agent/metered'
import { actorOf, cancelAction, cardOutcomes, confirmAction, createAction, listActions, tellReviewers, undoAction } from '../agent/pending'
import { aiRateLimits, dayLimitReached, DbRateLimitStore, sessionHashOf } from '../ratelimit'
import type { Services } from '../services'
import { userOf } from '../services'
import { changeSession, recordMetric, verdictView } from '../services/metrics'
import { nextPreparedQuarter } from '../services/quarters'
import { briefingReminders } from '../services/reminders'
import { dueCheckIns, modesOf } from './read'
import { dueBy, onAppDate } from './review'
import { summaryDue } from './summaries'

export function askRoutes(s: Services) {
  const r = Router()
  const askers = requireRole('hrbp', 'manager')
  // Caps AI use per signed-in session (Q11b), per minute and per day, counted in the database so every server instance
  // shares the count (PRD Section 11 spending limit; server/ratelimit.ts). Ask and the AI fill share one count, and the
  // deadline keeps a slow model inside the deployment's time limit (server/agent/llm.ts).
  const perUser = [...aiRateLimits(s.db, s.cfg, 'refuse'), aiDeadline(s.cfg.aiRequestDeadlineMs)]
  // Reads (suggestions, the conversation list, one conversation) share at most 120 a minute per session, so a page stuck
  // in a loop cannot keep the server reading the query log (UX-22). Demo viewers share one account (D35), so the key is
  // the session, as for events (routes/metrics.ts), never the user. `store`: counted in the database, for every instance.
  const readsOf = (name: string, store?: Store) => rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: (req) => `${name}-${req.sessionID}`, ...(store ? { store } : {}), message: { error: 'Too many requests in a minute. Wait a moment and try again.', code: 'RATE_LIMITED' } })
  const reads = readsOf('ask-reads')
  // The AI's status is read on the same terms, from a budget of its own, so opening Ask or the Log form takes nothing
  // from Ask's reads (B17).
  const statusReads = readsOf('ai-status')
  // Deleting conversations (D171) on the same terms, from a budget of its own.
  const deletes = readsOf('ask-deletes')
  // Loopy's cards (contract section A), on the same terms, from a budget of their own, counted per session in the
  // database (Q11b), as the AI limits are, so a visitor cannot reach past it through another server instance.
  const actions = readsOf('ask-actions', new DbRateLimitStore(s.db, 'ask-actions'))
  const send = (res: Response, r: { status: number; body: unknown }) => void res.status(r.status).json(r.body)
  /** The menu options a Log link may offer (A2): the active ones. */
  const activeTypes = async () => new Set((await s.db.menuOption.findMany({ where: { status: 'Active' }, select: { type: true } })).map((m) => m.type))

  r.post('/ask/actions', askers, actions, async (req, res) => send(res, await createAction(s, req, req.body)))
  r.get('/ask/actions', askers, actions, async (req, res) => void res.json({ actions: await listActions(s, req) }))
  r.post('/ask/actions/:id/confirm', askers, actions, async (req, res) => send(res, await confirmAction(s, req, String(req.params.id))))
  r.post('/ask/actions/:id/cancel', askers, actions, async (req, res) => send(res, await cancelAction(s, req, String(req.params.id))))
  r.post('/ask/actions/:id/undo', askers, actions, async (req, res) => send(res, await undoAction(s, req, String(req.params.id))))
  r.post('/ask/actions/:id/tell', askers, actions, async (req, res) => send(res, await tellReviewers(s, req, String(req.params.id))))

  r.post('/ask', askers, ...perUser, async (req, res, next) => {
    const question = typeof req.body?.question === 'string' ? req.body.question : ''
    const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : undefined
    // S7a: the page in view (P2) and a tapped choice (A4), both untrusted: ask() keeps only what code resolves from them.
    const at = typeof req.body?.at === 'string' ? req.body.at.slice(0, 200) : undefined
    const pick = typeof req.body?.pick === 'string' ? req.body.pick.slice(0, 20) : undefined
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
      // The session lets a model's proposal become a card the asker confirms (contract section A).
      const answer = await ask(s, userOf(req), question, conversationId, streaming ? emit : undefined, actorOf(req), { at, pick })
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
    const engine = await s.data.engine()
    const { teamIds } = await s.scope(user)
    const next = await nextPreparedQuarter(s)
    const body: AgendaDto = {
      ...agenda(engine, teamIds, user.role, checkIns.due),
      reviewQuestions: checkIns.reviewQuestions,
      answerInLoopy: checkIns.answerInLoopy,
      summary: await summaryDue(s, user),
      // Only a quarter with a bundle can be added (Administration's Add needs it), so none prepared means nothing closes.
      closes: nextQuarterForecast(engine, teamIds, next?.prepared ? { id: next.id, label: next.label, arrives: next.arrives } : null, checkIns.due, user.role),
    }
    res.json(body)
  })

  // The newest quarter's briefing (C2, C5, G5, F7), which the bell's notice opens after an add (F8): rules only, live
  // from the engine with no snapshot, so no model call, spending or query-log row, and it answers while Ask is paused.
  // Scope, role and reviewer modes come from the server; an older quarter's link says a newer briefing replaced it.
  r.get('/ask/briefing', askers, reads, async (req, res) => {
    const user = userOf(req)
    const engine = await s.data.engine()
    const { loadedThrough } = await s.data.state()
    const quarterId = typeof req.query.quarter === 'string' ? req.query.quarter : loadedThrough
    if (!engine.loaded.has(quarterId)) return void res.status(400).json({ error: 'Choose a quarter whose data has arrived.' })
    const head = { quarterId, label: quarterById(quarterId)!.label }
    if (quarterId !== loadedThrough) return void res.json({ ...head, replaced: true, results: [], due: [], reviewQuestions: [], answerInLoopy: false, summary: null, kickoff: null, moved: [], reminders: [] } satisfies BriefingDto)
    const { teamIds } = await s.scope(user)
    const checkIns = await dueCheckIns(s, user)
    const summary = await summaryDue(s, user)
    const modes = await modesOf(s)
    const body: BriefingDto = {
      ...head,
      replaced: false,
      results: quarterResults(engine, teamIds, quarterId, modes, user.role, await activeTypes()),
      due: cameDue(engine, quarterId, checkIns.due),
      reviewQuestions: checkIns.reviewQuestions,
      answerInLoopy: checkIns.answerInLoopy,
      summary: summary && { ...summary, request: { kind: 'summary.request', input: { quarterId } } },
      kickoff: annualKickoff(engine, teamIds, user.role, quarterId),
      moved: whatMoved(engine, teamIds, await s.db.resultSnapshot.findMany({ where: { quarterId } }), modes),
      reminders: briefingReminders(engine, teamIds, user.role),
    }
    res.json(body)
  })

  // One team's review brief (E1, F7): rules only, with no model call, spending or query-log row, a view and never a stored
  // turn. The team must be in the asker's scope, as on Team results; the pause (as on the entry's page) and the privacy minimum apply.
  // ?in=loopy is P6's scene card in Loopy, where both reviewer modes apply, as to Loopy's answers.
  r.get('/ask/team-brief/:teamId', askers, reads, async (req, res) => {
    const user = userOf(req)
    const teamId = String(req.params.teamId)
    const engine = await s.data.engine()
    if (!engine.teams.has(teamId)) return void res.status(404).json({ error: 'No team with that id.' })
    const { teamIds } = await s.scope(user)
    if (!teamIds.has(teamId)) return void res.status(403).json({ error: 'This team is outside your scope.' })
    const checkIns = await dueCheckIns(s, user)
    const items = new Map((await s.db.gallupItem.findMany()).map((i) => [i.id, i]))
    const gallup = JSON.parse((await s.db.referenceDoc.findUniqueOrThrow({ where: { key: 'gallup' } })).content)
    // FR-14: the first three of Gallup's paragraphs for the focus item, in order and unaltered, with Gallup's notice.
    const discussionOf = (id: string) => {
      const i = items.get(id)
      return i ? { item: { id: i.id, name: i.name, wording: i.wording }, paragraphs: (JSON.parse(i.discussion) as string[]).slice(0, 3) } : null
    }
    const body: TeamBriefDto = {
      ...teamBrief(engine, teamId, await modesOf(s), user.role, await activeTypes(), teamIds.size, checkIns.due, discussionOf, req.query.in === 'loopy'),
      reviewQuestions: checkIns.reviewQuestions,
      answerInLoopy: checkIns.answerInLoopy,
      gallupNotice: gallup.notice,
    }
    res.json(body)
  })

  // The HR business partner's decision view (G1, F7): rules only, so no model call, spending or query-log row; nothing
  // is grouped while a reviewer mode is on.
  r.get('/ask/portfolio', requireRole('hrbp'), reads, async (req, res) => {
    const { teamIds, unitIds } = await s.scope(userOf(req))
    const { loadedThrough } = await s.data.state()
    res.json(portfolio(await s.data.engine(), teamIds, unitIds, loadedThrough, await modesOf(s), await activeTypes(), await s.menuTypes()) satisfies PortfolioDto)
  })

  // What the active role may ask Loopy to change, from the table Confirm enforces, and, for managers, who answer check-ins
  // in Loopy (Q15b), up to three starters the fixed rules read (N3 a). Nothing while reviewers pause Loopy's actions (I5).
  r.get('/ask/capabilities', askers, reads, async (req, res) => {
    const user = userOf(req)
    const engine = await s.data.engine()
    const menu = (await s.db.menuOption.findMany({ select: { type: true } })).map((m) => m.type)
    const starters = user.role === 'manager' ? checkInStarters(engine, agenda(engine, (await s.scope(user)).teamIds, user.role, []).attention, menu) : []
    const paused = (await s.data.state()).pauseActions
    res.json({ actions: paused ? [] : capabilities(user.role, await modesOf(s)), starters: paused ? [] : starters, paused } satisfies CapabilitiesDto)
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
        ...(q.retracted ? retractedTurn(q) : publicAnswer(recounted(withModes(a, modes), engine, view.teamIds))),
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
    if (status.reason !== 'limit' && (await dayLimitReached(s.db, s.cfg, sessionHashOf(req)))) return void res.json({ paused: true, reason: 'day' } satisfies AiStatusDto)
    res.json(status)
  })

  // Plain-language logging (FR-02): the AI fills the form for confirmation; the text is discarded. `current`: the form's
  // values now, for a follow-up sentence typed in Loopy beside it (B3), checked like the fill's own reply.
  r.post('/interventions/parse', askers, ...perUser, async (req, res) => {
    const user = userOf(req)
    const fill = await fillLogForm(s, user, req.body?.description, false, req.body?.current)
    if (!fill.ok) return void res.status(fill.status).json(fill.body)
    const fields = { ...fill.fields[0], check_in_weeks: formWeeks(fill.fields[0].check_in_weeks) }
    await s.audit(user.id, 'ai form fill', undefined, { fields: Object.entries(fields).filter(([, v]) => v !== null).map(([k]) => k) })
    // R-11: the save that follows counts as filled from a description.
    await changeSession(req, () => {
      if (req.session.logForm) req.session.logForm.aiFill = true
    })
    res.json({ fields, note: FILL_NOTE })
  })

  // Logging by telling Loopy (B1, N1): a date pick or a sentence fixed rules read whole is answered first, with no model
  // call, so it is not counted and works while Ask is paused; any other sentence goes to the fill, with its limits,
  // counted with Ask's, and its deadline. Nothing of the sentence is stored (FR-02); only Confirm saves a card (contract
  // section A). Cards come from the cards' own budget of reads.
  const byRules = async (req: Request, res: Response, next: NextFunction) => {
    const r = await logRequestByRules(s, req)
    if (r) return send(res, r)
    next()
  }
  r.post('/ask/log-request', askers, actions, byRules, ...perUser, async (req, res) => send(res, await logRequest(s, req)))

  return r
}
