// Stored answers as they read now (FR-19): what a reopened turn may show in the asker's current role (PRD Section 4,
// D35), reviewers' corrections (FR-23), the reviewer modes in force (FR-24), and today's direction check and figure check
// (FR-21). Ask's conversation list, a reopened conversation and the AI's follow-up context all go through these checks
// (R-13).
import type { AnswerDto, ShownAssessment } from '../../shared/api'
import type { AuthUser } from '../auth'
import type { Engine } from '../analysis/engine'
import type { PlaybookCell } from '../analysis/reports'
import { applyModes } from '../routes/read'
import type { Scope } from '../scope'
import type { Services } from '../services'
import { answerFacts, collectNumbers, directionProblems, labelsNamed, numbersWritten, teamsNamed, unlistedNumbers } from './check'

/** An answer as the query log stores it: the public answer plus the answer check's internal lists. */
export type StoredAnswer = Omit<AnswerDto, 'id' | 'conversationId' | 'question' | 'fromCache' | 'latencyMs' | 'retracted' | 'rating' | 'flagged' | 'review'> & { allowedNumbers?: number[]; allowedTeams?: string[] }

export type Modes = { pauseVerdicts: boolean; limitToDescriptions: boolean }

export const LIMITED_NOTE = 'Reviewers have limited answers to descriptions: changes are shown with their ranges and no verdict.'
export const PAUSED_PLAYBOOK_NOTE = 'Reviewers have paused verdicts, so the playbook shows no counts for now.'
export const PAUSED_SUMMARY_NOTE = 'Reviewers have paused verdicts, so leadership summaries wait until they resume.'
/** Said wherever the rule-based explanation stands in for an AI-written one that failed the answer check (FR-21). */
export const RULE_BASED_NOTE = 'The AI explanation did not pass the answer check, so the rule-based explanation is shown. A reviewer will look at it.'
/** A decline's words when the model gives none, or gives ones that fail the answer check (RV-06 b). */
export const DECLINE_DEFAULTS = { reason: 'ImpactLoop cannot answer that.', alternative: 'Ask about an intervention on one of your teams.' }
/** A clarifying question when neither the model's question nor its explanation can be shown (RV-06 b). */
export const CLARIFY_DEFAULT = 'Which team and intervention do you mean?'

/** A result under the reviewer modes (FR-24): paused, or limited to descriptions, it has no label, tier or confidence. */
export function moded(a: ShownAssessment, modes: Modes): ShownAssessment {
  const shown = applyModes(a, { pauseVerdicts: modes.pauseVerdicts || modes.limitToDescriptions })
  return modes.limitToDescriptions && a.state === 'verdict' ? { ...shown, stateLabel: 'Descriptive only: reviewers limited answers to descriptions' } : shown
}

/** Playbook cells with every count hidden: while reviewers pause verdicts, no verdict counts show anywhere (FR-24). */
export const pausedCells = (cells: PlaybookCell[]) =>
  cells.map((c) => ({ ...c, suppressed: true, teams: 0, counts: Object.fromEntries(Object.keys(c.counts).map((k) => [k, 0])) as typeof c.counts, tier3: 0, tier2: 0, overlaps: 0 }))

/** What a stored answer may show the asker now: the active role's current teams and units (PRD Section 4). */
export interface AskerView {
  teamIds: Set<string>
  unitNames: Set<string>
  /** Leadership summaries are for HR business partners, as when they are asked. */
  summaries: boolean
}

export function askerView(engine: Engine, user: AuthUser, scope: Scope): AskerView {
  return {
    teamIds: scope.teamIds,
    unitNames: new Set([...engine.teams.values()].filter((t) => scope.unitIds.has(t.unitId)).map((t) => t.unitName)),
    summaries: user.role === 'hrbp',
  }
}

/**
 * Whether a stored turn may be shown again: every team it shows results for or names, in the question or the answer, is
 * in the active role's scope now (in a decline, teams the asker named are their own words), and a leadership summary only
 * for a role that requests them, covering units still in scope. Checked on every read, so a role switch (D35) or changed
 * team links never reopen results outside the scope, for the asker or the AI. `earlier` holds the questions asked before
 * this one in its conversation (earlierQuestions).
 */
export function visibleTurn(question: string, a: StoredAnswer, view: AskerView, earlier: readonly string[] = []) {
  const named = teamsNamed(question)
  // A decline shows nothing about the teams the asker named, in this question or an earlier one of the conversation, as
  // when "Why not?" follows a decline about Team CC and names it back (D129); any other answer may describe a team named
  // while it was in scope, even with no result card (a general answer), so those teams must still be in scope.
  const own = new Set(a.answerType === 'decline' ? [...named, ...earlier.flatMap(teamsNamed)] : [])
  const text = [a.restatement, a.explanation, a.clarifyingQuestion, a.decline?.reason, a.decline?.alternative, ...(a.notes ?? [])].filter(Boolean).join(' ')
  const teams = [...(a.verdicts ?? []).map((v) => v.teamId), ...(a.trend ? [a.trend.teamId] : []), ...[...named, ...teamsNamed(text)].filter((t) => !own.has(t))]
  if (teams.some((t) => !view.teamIds.has(t))) return false
  return !a.summary || (view.summaries && a.summary.facts.units.every((u) => view.unitNames.has(u)))
}

/** Each turn's earlier questions in its own conversation, by the time asked, for visibleTurn; rows may come in any order. */
export function earlierQuestions(rows: readonly { id: number; conversationId: string; question: string; createdAt: Date }[]) {
  const asked = new Map<string, string[]>()
  const before = new Map<number, string[]>()
  for (const r of [...rows].sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime() || x.id - y.id)) {
    const so = asked.get(r.conversationId) ?? []
    before.set(r.id, so)
    asked.set(r.conversationId, [...so, r.question])
  }
  return before
}

/**
 * One stored answer and the copies served from it (FR-19): a copy keeps its source's question key and answer text
 * verbatim (agent.ts), while a fresh answer the AI wrote to the same question has its own words under that key, as once
 * the source's conversation is deleted (D171).
 */
export const sameAnswerKey = (row: { cacheKey: string; answer: string }) => `${row.cacheKey}\n${row.answer}`

/**
 * Reviewers' corrections by stored answer (sameAnswerKey): one applies to the original and every copy served from
 * storage, later copies included, in any conversation, deleted or not (FR-19, FR-23), and never to a fresh answer to
 * the same question, which no reviewer read (D171). A correction on an answer since retracted was withdrawn with it, so
 * not even a fresh answer in the same words gets it (UX-01).
 */
export async function correctionsFor(s: Services, rows: { cacheKey: string; answer: string }[]) {
  const keys = [...new Set(rows.map((r) => r.cacheKey))]
  if (!keys.length) return new Map<string, string>()
  const corrected = await s.db.agentQuery.findMany({ where: { cacheKey: { in: keys }, correctedExplanation: { not: null }, retracted: false }, select: { cacheKey: true, answer: true, correctedExplanation: true } })
  return new Map(corrected.map((r) => [sameAnswerKey(r), r.correctedExplanation!]))
}

/**
 * A stored answer in its current state: a reviewer's correction, of this row or of the same stored answer elsewhere
 * (correctionsFor), replaces the explanation, and says so (FR-23).
 */
export function currentAnswer(row: { answer: string; cacheKey: string; correctedExplanation: string | null }, corrections?: Map<string, string>): StoredAnswer {
  const a = JSON.parse(row.answer) as StoredAnswer
  const correction = row.correctedExplanation ?? corrections?.get(sameAnswerKey(row))
  if (correction) {
    a.explanation = correction
    a.explanationSource = 'reviewer'
  }
  return a
}

/**
 * Where a stored AI-written explanation says a result moved against the answer's own results, by today's direction check
 * (FR-21, D82, D123), as the check's notes. Answers with no results, and explanations a reviewer or the rules wrote, have
 * none to fail.
 */
export function directionNotes(a: StoredAnswer) {
  const facts = a.explanationSource === 'ai' && a.explanation ? answerFacts(a.answerType, a.verdicts ?? []) : undefined
  return facts?.verdicts?.length ? directionProblems(a.explanation!, facts.verdicts) : []
}

/** Whether a stored AI-written explanation fails today's direction check (directionNotes). */
export const directionFails = (a: StoredAnswer) => directionNotes(a).length > 0

/**
 * The figures a stored decline's or clarifying question's words may hold, as when the answer was made (D133): the
 * analysis's and the tools', as stored with it, its results', and those in the asker's own questions, this one (`question`)
 * and the ones asked before it in its conversation (`earlier`).
 */
const figuresFor = (a: StoredAnswer, question: string, earlier: readonly string[]) => [...(a.allowedNumbers ?? []), ...collectNumbers((a.verdicts ?? []).map((v) => v.assessment)), ...[...earlier, question].flatMap(numbersWritten)]

/** Whether a stored decline's reason or alternative, or a clarifying question, holds a figure from none of those (D133). */
export function wordsFail(a: StoredAnswer, question: string, earlier: readonly string[] = []) {
  const figures = figuresFor(a, question, earlier)
  return [a.decline?.reason, a.decline?.alternative, a.clarifyingQuestion].some((t) => !!t && unlistedNumbers(t, figures).length > 0)
}

/**
 * A stored answer as it reopens, checked again: an AI-written explanation that fails today's direction check shows as its
 * results' rule-based explanation, with the note a new answer gets when the check drops its explanation, and words that
 * fail today's figure check (wordsFail, with the turn's `question` and `earlier` ones) show as a new answer's would: a
 * decline's reason or alternative as that field's default wording, and a clarifying question as the explanation where it
 * passed the check, else the general question. Only what is read changes; the stored answer does not.
 */
export function rechecked(a: StoredAnswer, question: string, earlier: readonly string[] = []): StoredAnswer {
  const figures = figuresFor(a, question, earlier)
  const passes = (text: string | null | undefined) => !text || !unlistedNumbers(text, figures).length
  let shown = a
  if (directionFails(a)) shown = { ...shown, explanation: a.verdicts.map((v) => v.assessment.explanation).join(' '), explanationSource: 'rule-based', checkStatus: 'rule-based-only', notes: [...new Set([...(a.notes ?? []), RULE_BASED_NOTE])] }
  if (a.decline && !(passes(a.decline.reason) && passes(a.decline.alternative))) {
    shown = { ...shown, decline: { reason: passes(a.decline.reason) ? a.decline.reason : DECLINE_DEFAULTS.reason, alternative: passes(a.decline.alternative) ? a.decline.alternative : DECLINE_DEFAULTS.alternative } }
  }
  if (!passes(a.clarifyingQuestion)) {
    const explained = a.checkStatus !== 'rule-based-only' && !!a.explanation && passes(a.explanation)
    shown = { ...shown, clarifyingQuestion: explained ? a.explanation : CLARIFY_DEFAULT }
  }
  return shown
}

/**
 * A turn a reviewer retracted (FR-23), as it reopens: its question and type with no content, so neither the browser nor
 * the AI's follow-up context ever gets the withdrawn answer again. Ask shows the retraction notice in its place.
 */
export function retractedTurn(q: { answerType: string; checkStatus: string }): StoredAnswer {
  return {
    answerType: q.answerType as AnswerDto['answerType'],
    restatement: '',
    explanation: null,
    explanationSource: 'rule-based',
    verdicts: [],
    trend: null,
    playbook: null,
    summary: null,
    library: [],
    decline: null,
    clarifyingQuestion: null,
    notes: [],
    checkStatus: q.checkStatus as AnswerDto['checkStatus'],
    model: '',
    synthetic: true,
  }
}

/**
 * A stored answer under the reviewer modes in force now, as a new answer would show it (FR-24): results without a
 * label, tier or confidence, no explanation written before the mode that may state a verdict (one beside a verdict, a
 * playbook or a summary, or any other that names a verdict label), and no playbook counts or summary while verdicts are
 * paused. With no mode on, the answer is as stored.
 */
export function withModes(a: StoredAnswer, modes: Modes): StoredAnswer {
  if (!modes.pauseVerdicts && !modes.limitToDescriptions) return a
  const verdicts = a.verdicts ?? []
  const pausePlaybook = modes.pauseVerdicts && !!a.playbook
  const pauseSummary = modes.pauseVerdicts && !!a.summary
  // A general or trend answer written before the mode can state a verdict in words alone. A decline names no result.
  const labelled = a.answerType !== 'decline' && labelsNamed(a.explanation ?? '').length > 0
  const restate = verdicts.some((v) => v.assessment.state === 'verdict' && !v.assessment.paused) || pausePlaybook || pauseSummary || labelled
  const notes = [...(a.notes ?? [])]
  if (modes.limitToDescriptions && verdicts.length) notes.push(LIMITED_NOTE)
  if (pausePlaybook) notes.push(PAUSED_PLAYBOOK_NOTE)
  if (pauseSummary) notes.push(PAUSED_SUMMARY_NOTE)
  return {
    ...a,
    verdicts: verdicts.map((v) => ({ ...v, assessment: moded(v.assessment, modes) })),
    explanation: restate ? null : a.explanation,
    explanationSource: restate ? 'rule-based' : a.explanationSource,
    playbook: pausePlaybook && a.playbook ? { ...a.playbook, cells: pausedCells(a.playbook.cells) } : a.playbook,
    summary: pauseSummary ? null : a.summary,
    notes: [...new Set(notes)],
  }
}
