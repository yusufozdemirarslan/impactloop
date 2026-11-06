// Human review (FR-22, FR-23), the risk register and reviewer modes (FR-24), playbook withdrawals.
import { Router } from 'express'
import { z } from 'zod'
import { addDays, addWorkingDays, formatDate, isIsoDate } from '../../shared/dates'
import { riskDateProblems } from '../../shared/risks'
import { requireRole } from '../auth'
import { answerFacts, checkExplanation } from '../agent/check'
import { currentAnswer, directionNotes, rechecked } from '../agent/history'
import type { Services } from '../services'
import { userOf } from '../services'
import { onAppDate } from '../services/clock'

/** A review step's time on the app's clock (D23), so an item is never received after its due date (server/services/clock.ts). */
export { onAppDate }

export function reviewRoutes(s: Services) {
  const r = Router()
  const reviewer = requireRole('reviewer')

  // ---- Rate or flag an answer (FR-22): only the person who asked, while its conversation is not deleted (D171).
  r.post('/answers/:id/rate', requireRole('hrbp', 'manager'), async (req, res) => {
    const id = Number(req.params.id)
    const q = Number.isInteger(id) ? await s.db.agentQuery.findUnique({ where: { id } }) : null
    if (!q || q.userId !== userOf(req).id || q.deletedAt) return void res.status(404).json({ error: 'No answer with that id.' })
    const rating = req.body?.helpful === true ? 'helpful' : req.body?.helpful === false ? 'not-helpful' : null
    if (!rating) return void res.status(400).json({ error: 'Say whether the answer was helpful.' })
    await s.db.answerFeedback.upsert({ where: { queryId_userId: { queryId: id, userId: q.userId } }, update: { rating }, create: { queryId: id, userId: q.userId, rating } })
    res.json({ rating })
  })

  r.post('/answers/:id/flag', requireRole('hrbp', 'manager'), async (req, res) => {
    const id = Number(req.params.id)
    const q = Number.isInteger(id) ? await s.db.agentQuery.findUnique({ where: { id } }) : null
    if (!q || q.userId !== userOf(req).id || q.deletedAt) return void res.status(404).json({ error: 'No answer with that id.' })
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : ''
    if (reason.length < 3) return void res.status(400).json({ error: 'Give a short reason for the flag.' })
    await s.db.answerFeedback.upsert({ where: { queryId_userId: { queryId: id, userId: q.userId } }, update: { flagReason: reason }, create: { queryId: id, userId: q.userId, flagReason: reason } })
    const st = await s.data.state()
    const due = dueBy(st.currentDate)
    // Reviewers hear about a new flag in the app (R-16), once: only the flag that puts the answer in the queue as Flagged
    // notifies, so flagging an answer that already waits as Flagged, or two flags sent at once, adds no second notice.
    if (await flagForReview(s, id, due, onAppDate(st.currentDate))) await s.notify(await s.roleHolders('reviewer'), 'flag', `An answer was flagged for review, due ${formatDate(due)}: "${q.question.slice(0, 80)}"`, '/review')
    await s.audit(q.userId, 'flag answer', String(id), { reason })
    res.json({ flagged: true, message: 'Thanks. A reviewer will look at this answer within three working days, and you will see the outcome in your notices.' })
  })

  // ---- Review queue (FR-23).
  r.get('/review', reviewer, async (_req, res) => {
    const order = { Open: 0, Corrected: 1, Confirmed: 1, Retracted: 1 } as Record<string, number>
    const items = (await s.db.reviewItem.findMany({ include: { query: { include: { user: true, feedback: true } } } })).sort((a, b) => (order[a.status] ?? 1) - (order[b.status] ?? 1) || a.dueBy.localeCompare(b.dueBy) || a.id - b.id)
    res.json({
      items: items.map((i) => {
        // A retracted answer keeps its question, but its content (and any correction of it) never reaches the browser
        // again, here as on Ask (UX-01): the asking account may hold the Reviewer role too (D35).
        const retracted = i.query.retracted
        const answer = retracted ? {} : JSON.parse(i.query.answer)
        // An AI explanation that fails today's direction check reaches the reviewer as the asker now reads it: rule-based
        // only, with its results' rule-based explanation and what the check found in it.
        const failed = retracted ? [] : directionNotes(currentAnswer(i.query))
        return {
          id: i.id,
          reason: i.reason,
          status: i.status,
          receivedAt: i.receivedAt,
          dueBy: i.dueBy,
          reviewNote: i.reviewNote,
          reviewedAt: i.reviewedAt,
          query: {
            id: i.query.id,
            question: i.query.question,
            askerRole: i.query.user.role,
            answerType: i.query.answerType,
            checkStatus: failed.length ? 'rule-based-only' : i.query.checkStatus,
            checkNotes: [...(!retracted && i.query.checkNotes ? JSON.parse(i.query.checkNotes) : []), ...failed],
            explanation: retracted ? null : failed.length ? rechecked(currentAnswer(i.query), i.query.question).explanation : (i.query.correctedExplanation ?? answer.explanation ?? null),
            restatement: answer.restatement ?? null,
            verdicts: (answer.verdicts ?? []).map((v: { interventionId: string; teamName: string; typeLabel: string; assessment: { stateLabel: string; tier: number; confidence?: string } }) => ({ interventionId: v.interventionId, teamName: v.teamName, typeLabel: v.typeLabel, stateLabel: v.assessment.stateLabel, tier: v.assessment.tier, confidence: v.assessment.confidence ?? null })),
            flagReason: i.query.feedback.find((f) => f.flagReason)?.flagReason ?? null,
            model: i.query.model,
            retracted: i.query.retracted,
          },
        }
      }),
    })
  })

  r.post('/review/:id', reviewer, async (req, res) => {
    const id = Number(req.params.id)
    const item = Number.isInteger(id) ? await s.db.reviewItem.findUnique({ where: { id }, include: { query: true } }) : null
    if (!item) return void res.status(404).json({ error: 'No review item with that id.' })
    const parsed = z.object({ action: z.enum(['confirm', 'correct', 'retract']), explanation: z.string().trim().max(700).optional(), note: z.string().trim().max(400).optional() }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Choose confirm, correct or retract.' })
    const { action, explanation, note } = parsed.data
    // A repeated question is served from a stored copy, which keeps its source's answer text verbatim (agent.ts), so a
    // review applies to the original and every copy (FR-19), and never to a fresh answer to the same question that no
    // reviewer read, as one written once the original's conversation was deleted (D171).
    const sameAnswer = item.query.cacheKey ? { cacheKey: item.query.cacheKey, answer: item.query.answer } : { id: item.queryId }
    if (action === 'correct') {
      if (!explanation || explanation.length < 10) return void res.status(400).json({ error: 'Write the corrected explanation.' })
      const answer = JSON.parse(item.query.answer)
      // The same fixed checks as an AI-written explanation (FR-21), so a correction never contradicts the results it
      // explains: their label, tier, confidence and the direction of each change.
      const problems = checkExplanation(explanation, answer.allowedNumbers ?? [], answer.allowedTeams ?? [], answerFacts(answer.answerType, answer.verdicts ?? []))
      if (problems.length) return void res.status(400).json({ error: `The correction did not pass the answer check: ${problems.join(' ')}` })
      await s.db.agentQuery.updateMany({ where: sameAnswer, data: { correctedExplanation: explanation } })
    }
    if (action === 'retract') await s.db.agentQuery.updateMany({ where: sameAnswer, data: { retracted: true } })
    const status = action === 'confirm' ? 'Confirmed' : action === 'correct' ? 'Corrected' : 'Retracted'
    const st = await s.data.state()
    await s.db.reviewItem.update({ where: { id }, data: { status, reviewerId: userOf(req).id, reviewNote: note ?? null, reviewedAt: await reviewStamp(s, st.currentDate, item.receivedAt) } })
    const outcome = action === 'confirm' ? 'confirmed it' : action === 'correct' ? 'corrected its explanation' : 'retracted it'
    // The notice opens the asker's conversation, where the outcome shows (FR-22). It names a turn and quotes its question,
    // so the bell lists it only in a role that may reopen that turn (R-16). When the asker deleted the reviewed turn's
    // conversation (D171), it names their newest turn elsewhere that holds the same answer, a copy the outcome reached
    // too; with none, no notice is sent, since it would lead nowhere.
    const turn = !item.query.deletedAt ? item.query : await s.db.agentQuery.findFirst({ where: { ...sameAnswer, userId: item.query.userId, deletedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, conversationId: true, question: true } })
    if (turn) {
      const link = `/ask?c=${turn.conversationId}&turn=${turn.id}`
      await s.notify([item.query.userId], 'review', `A reviewer ${outcome}: "${turn.question.slice(0, 80)}"${note ? ` Note: ${note}` : ''}`, link)
      // One deleted while this review was made loses it too: the notice is sent first and the deletion looked for after,
      // while the delete marks the turns first and then removes their notices (routes/ask.ts), so one of the two sees the other.
      if ((await s.db.agentQuery.findUnique({ where: { id: turn.id }, select: { deletedAt: true } }))?.deletedAt) await s.db.notification.deleteMany({ where: { userId: item.query.userId, kind: 'review', link } })
    }
    await s.audit(userOf(req).id, `review ${action}`, String(item.queryId), { note })
    res.json({ status })
  })

  // ---- Risk register (FR-24).
  r.get('/risks', reviewer, async (_req, res) => {
    res.json({ risks: await s.db.risk.findMany({ orderBy: { id: 'asc' } }) })
  })

  r.patch('/risks/:id', reviewer, async (req, res) => {
    const risk = await s.db.risk.findUnique({ where: { id: String(req.params.id) } })
    if (!risk) return void res.status(404).json({ error: 'No risk with that id.' })
    const level = z.enum(['Low', 'Medium', 'High'])
    const date = z.string().refine(isIsoDate)
    const parsed = z
      .object({
        likelihood: level.optional(),
        harm: level.optional(),
        status: z.enum(['Monitored', 'Correction active', 'Closed']).optional(),
        correction: z.string().trim().min(5).max(300).optional(),
        signal: z.string().trim().min(5).max(300).optional(),
        lastTest: date.optional(),
        reviewDate: date.optional(),
      })
      .safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Check the risk fields.' })
    // A correction test that has happened by the app's date, and a review no earlier than it, by the rule the risk editor
    // shows at its fields (B11).
    const dates = riskDateProblems({ lastTest: parsed.data.lastTest ?? risk.lastTest, reviewDate: parsed.data.reviewDate ?? risk.reviewDate }, risk, (await s.data.state()).currentDate)
    const problem = dates.lastTest ?? dates.reviewDate
    if (problem) return void res.status(400).json({ error: problem })
    const updated = await s.db.risk.update({ where: { id: risk.id }, data: { ...parsed.data, updatedById: userOf(req).id } })
    await s.audit(userOf(req).id, 'update risk', risk.id, parsed.data)
    res.json(updated)
  })

  // ---- Reviewer modes (FR-24): limit answers to descriptions, pause verdicts.
  r.patch('/reviewer-modes', reviewer, async (req, res) => {
    const parsed = z.object({ limitToDescriptions: z.boolean().optional(), pauseVerdicts: z.boolean().optional() }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Check the modes.' })
    const st = await s.db.appState.update({ where: { id: 1 }, data: { ...parsed.data, dataRevision: { increment: 1 } } })
    await s.audit(userOf(req).id, 'set reviewer modes', undefined, parsed.data)
    res.json({ limitToDescriptions: st.limitToDescriptions, pauseVerdicts: st.pauseVerdicts })
  })

  // ---- Withdraw a playbook entry (FR-24).
  r.post('/playbook/withdrawals', reviewer, async (req, res) => {
    const parsed = z.object({ type: z.string().min(2).max(60), function: z.enum(['Customer service', 'Card disputes and fraud']), reason: z.string().trim().min(3).max(300) }).safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Choose an entry and give a reason.' })
    const w = await s.db.playbookWithdrawal.upsert({
      where: { type_function: { type: parsed.data.type, function: parsed.data.function } },
      update: { reason: parsed.data.reason },
      create: { ...parsed.data, withdrawnById: userOf(req).id },
    })
    await s.data.bump()
    await s.audit(userOf(req).id, 'withdraw playbook entry', `${w.type} / ${w.function}`, { reason: w.reason })
    res.status(201).json(w)
  })

  r.delete('/playbook/withdrawals/:id', reviewer, async (req, res) => {
    const id = Number(req.params.id)
    const w = Number.isInteger(id) ? await s.db.playbookWithdrawal.findUnique({ where: { id } }) : null
    if (!w) return void res.status(404).json({ error: 'No withdrawal with that id.' })
    await s.db.playbookWithdrawal.delete({ where: { id } })
    await s.data.bump()
    await s.audit(userOf(req).id, 'restore playbook entry', `${w.type} / ${w.function}`)
    res.status(204).end()
  })

  return r
}

/** Three working days after a date (FR-23). */
export const dueBy = (from: string) => addWorkingDays(from, 3)

/**
 * Puts an answer in the review queue as Flagged and Open, due on `due`, and says whether this call did so: false when the
 * answer already waits as Flagged, which keeps the due date its reviewers were told. One write decides it, never a read
 * followed by a write, so of two flags sent at once only one finds the answer not yet flagged (UX-12): the item is
 * created, or else an item that is reviewed or waits for another reason (a spot-check, a withheld answer) is moved, by
 * a write whose condition is that it is not already Open and Flagged.
 */
async function flagForReview(s: Services, queryId: number, due: string, receivedAt: Date) {
  try {
    await s.db.reviewItem.create({ data: { queryId, reason: 'Flagged', dueBy: due, receivedAt } })
    return true
  } catch (e) {
    // The answer has an item already, perhaps one the other flag has just added.
    if ((e as { code?: string }).code !== 'P2002') throw e
  }
  const moved = await s.db.reviewItem.updateMany({
    where: { queryId, OR: [{ status: { not: 'Open' } }, { reason: { not: 'Flagged' } }] },
    data: { reason: 'Flagged', status: 'Open', dueBy: due },
  })
  return moved.count === 1
}

/**
 * When a review is made, on the app's clock (D23): after the item's receipt and after every review already made on the
 * same app day, whatever the real time of day, so "Reviewed answers" (newest first) keeps the order reviews were made
 * in. It stays within the app day, so the date shown is the app date.
 */
async function reviewStamp(s: Services, date: string, receivedAt: Date) {
  const start = new Date(`${date}T00:00:00.000Z`)
  const end = new Date(`${addDays(date, 1)}T00:00:00.000Z`)
  const last = await s.db.reviewItem.findFirst({ where: { reviewedAt: { gte: start, lt: end } }, orderBy: { reviewedAt: 'desc' }, select: { reviewedAt: true } })
  const after = Math.max(last?.reviewedAt?.getTime() ?? 0, receivedAt >= start && receivedAt < end ? receivedAt.getTime() : 0) + 1
  return new Date(Math.min(Math.max(onAppDate(date).getTime(), after), end.getTime() - 1))
}
