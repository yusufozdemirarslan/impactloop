// Ask (FR-04): questions, suggestions and conversation history; plus the plain-language logging
// fill (FR-02), whose description is used once and never stored.
import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { z } from 'zod'
import { ITEM_IDS, OUTCOME_IDS, OWNERS } from '../../shared/domain'
import { requireRole } from '../auth'
import { AskError, ask, publicAnswer, suggestions } from '../agent/agent'
import { LlmError } from '../agent/llm'
import type { Services } from '../services'
import { userOf } from '../services'
import { changeSession, recordMetric, verdictView } from '../services/metrics'

export function askRoutes(s: Services) {
  const r = Router()
  const askers = requireRole('hrbp', 'manager')
  // Caps AI use per signed-in user (PRD Section 11 spending limit).
  const perUser = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: (req) => `user-${req.user?.id ?? 0}`, message: { error: 'Too many questions in a minute. Wait a moment and ask again.', code: 'RATE_LIMITED' } })

  r.post('/ask', askers, perUser, async (req, res, next) => {
    const question = typeof req.body?.question === 'string' ? req.body.question : ''
    const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : undefined
    try {
      const answer = await ask(s, userOf(req), question, conversationId)
      // R-11: an answer that shows a result card counts as a verdict view (its first labeled card, else its first card).
      // Only verdict and completion answers show cards (src/pages/AskPage.tsx); answers reopened from history are not counted.
      const cards = answer.answerType === 'verdict' || answer.answerType === 'completion' ? (answer.verdicts ?? []) : []
      const card = cards.find((v) => v.assessment.label) ?? cards[0]
      if (card) await recordMetric(s, req, 'verdict_viewed', verdictView(req, 'ask', card.assessment))
      res.json(answer)
    } catch (e) {
      if (e instanceof AskError) return void res.status(e.status).json({ error: e.message, code: e.code })
      next(e)
    }
  })

  r.get('/ask/suggestions', askers, async (req, res) => {
    res.json({ suggestions: await suggestions(s, userOf(req)) })
  })

  r.get('/ask/history', askers, async (req, res) => {
    const conversationId = String(req.query.conversationId ?? '')
    const rows = (await s.db.agentQuery.findMany({ where: { userId: userOf(req).id, conversationId }, orderBy: { createdAt: 'desc' }, take: 20 })).reverse()
    res.json({
      turns: rows.map((q) => {
        const a = JSON.parse(q.answer)
        if (q.correctedExplanation) a.explanation = q.correctedExplanation
        return { ...publicAnswer(a), id: q.id, conversationId: q.conversationId, question: q.question, fromCache: q.fromCache, latencyMs: q.latencyMs, retracted: q.retracted }
      }),
    })
  })

  // Plain-language logging (FR-02): the AI fills the form for confirmation; the text is discarded.
  r.post('/interventions/parse', askers, perUser, async (req, res) => {
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : ''
    if (description.length < 10 || description.length > 600) return void res.status(400).json({ error: 'Describe the intervention in a sentence or two.' })
    if (!s.llm.available()) return void res.status(503).json({ error: 'The AI fill is unavailable; fill in the form instead.' })
    const user = userOf(req)
    const scope = await s.scope(user)
    const menu = await s.db.menuOption.findMany({ where: { status: 'Active' } })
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
          { role: 'system', content: `Fill an intervention-logging form from a manager's description. Today is ${st.currentDate}. Menu: ${menu.map((m) => `${m.type} (focus ${m.focusItem}, outcome ${m.outcome})`).join('; ')}. Use null when the description does not say. Never copy people's names.` },
          { role: 'user', content: description },
        ],
        jsonSchema: { name: 'log_form', schema },
        maxTokens: 800,
        reasoningEffort: 'low',
      })
      const parsed = z
        .object({ type: z.string().nullable(), other_name: z.string().nullable(), team_ids: z.array(z.string()), start_date: z.string().nullable(), focus_item: z.string().nullable(), intended_outcome: z.string().nullable(), owner: z.string().nullable(), check_in_weeks: z.number().int().min(2).max(8).nullable() })
        .safeParse(JSON.parse(out.content ?? '{}'))
      if (!parsed.success) return void res.status(502).json({ error: 'The AI could not fill the form. Fill it in directly.' })
      await s.audit(user.id, 'ai form fill', undefined, { fields: Object.entries(parsed.data).filter(([, v]) => v !== null).map(([k]) => k) })
      // R-11: the save that follows counts as filled from a description.
      await changeSession(req, () => {
        if (req.session.logForm) req.session.logForm.aiFill = true
      })
      res.json({ fields: { ...parsed.data, team_ids: parsed.data.team_ids.filter((t) => scope.teamIds.has(t)) }, note: 'Check each field before saving. Your description was not stored.' })
    } catch (e) {
      const limit = e instanceof LlmError && e.kind === 'limit'
      res.status(503).json({ error: limit ? "This month's AI spending limit is reached, so the AI fill is paused; fill in the form instead." : 'The AI fill is unavailable right now; fill in the form instead.' })
    }
  })

  return r
}
