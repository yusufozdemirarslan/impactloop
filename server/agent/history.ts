// Stored answers as they read now (FR-19): what a reopened turn may show in the asker's current role (PRD Section 4,
// D35), reviewers' corrections (FR-23), the reviewer modes in force (FR-24), and today's direction check and figure check
// (FR-21). Ask's conversation list, a reopened conversation and the AI's follow-up context all go through these checks
// (R-13).
import type { ActionPreview, AnswerDto, ShownAssessment } from '../../shared/api'
import { formatChange } from '../../shared/format'
import { WORDING_PARTS } from '../../shared/summaries'
import type { AuthUser } from '../auth'
import { typeLabel, type Engine } from '../analysis/engine'
import { interventionList, type PlaybookCell } from '../analysis/reports'
import { listed } from '../../shared/links'
import { applyModes, PAUSED_STATE_LABEL } from '../routes/read'
import type { Scope } from '../scope'
import type { Services } from '../services'
import { answerFacts, answersYesOrNo, collectNumbers, directionProblems, labelsNamed, numbersWritten, teamsNamed, unlistedNumbers, wordCount, YES_OR_NO } from './check'
import type { SummaryCounts } from './check'

/**
 * An answer as the query log stores it: the public answer plus the answer check's internal lists, including the started
 * counts of the leadership summaries the answer read, which a reviewer's correction is checked against too (review-2).
 */
export type StoredAnswer = Omit<AnswerDto, 'id' | 'conversationId' | 'question' | 'fromCache' | 'latencyMs' | 'retracted' | 'rating' | 'flagged' | 'review'> & { allowedNumbers?: number[]; allowedTeams?: string[]; summaryCounts?: SummaryCounts[]; storedNames?: string[]; scopeTeams?: string[] }

export type Modes = { pauseVerdicts: boolean; limitToDescriptions: boolean }

/** Rows of a stored card that would state a result, which no card may show while a reviewer mode is on (contract section A). */
const RESULT_ROWS = new Set(['State', 'Label', 'Tier'])
/** A summary's wording may give its verdict counts, so a wording card shows none of it while summaries wait (FR-24, G4). */
const WORDING_ROWS = new Set<string>(Object.values(WORDING_PARTS))
export const modedPreview = (p: ActionPreview, modes: Modes): ActionPreview =>
  modes.pauseVerdicts || modes.limitToDescriptions ? { ...p, rows: p.rows.filter((r) => !RESULT_ROWS.has(r.label) && !(modes.pauseVerdicts && p.summary && WORDING_ROWS.has(r.label))) } : p

export const LIMITED_NOTE = 'Reviewers have limited answers to descriptions: changes are shown with their ranges and no verdict.'
export const PAUSED_PLAYBOOK_NOTE = 'Reviewers have paused verdicts, so the playbook shows no counts for now.'
export const PAUSED_SUMMARY_NOTE = 'Reviewers have paused verdicts, so leadership summaries wait until they resume.'
/**
 * In place of a mode's note on an answer given while it was on, once it is off (govern-6). The answer keeps what it showed
 * then; asked again, it is answered afresh, since setting a mode moves the data revision (FR-19).
 */
export const LIMITED_ENDED_NOTE = 'Reviewers had limited answers to descriptions when this answer was given. Ask again for the current result.'
export const PAUSED_ENDED_NOTE = 'Reviewers had paused verdicts when this answer was given. Ask again for the current result.'
/** Said wherever the rule-based explanation stands in for an AI-written one that failed the answer check (FR-21). */
export const RULE_BASED_NOTE = 'The AI explanation did not pass the answer check, so the rule-based explanation is shown. A reviewer will look at it.'
/** A decline's words when the model gives none, or gives ones that fail the answer check (RV-06 b). */
export const DECLINE_DEFAULTS = { reason: 'ImpactLoop cannot answer that.', alternative: 'Ask about an intervention on one of your teams.' }
/** A clarifying question when neither the model's question nor its explanation can be shown (RV-06 b). */
export const CLARIFY_DEFAULT = 'Which team and intervention do you mean?'

/** A verdict's words while reviewers limit answers to descriptions and verdicts are not paused (govern-5). */
const LIMITED_WORDS = {
  stateLabel: 'Descriptive only: reviewers limited answers to descriptions',
  nextStep: 'Continue; reviewers limited answers to descriptions',
  nextStepReason: 'Reviewers limited answers to descriptions while they check answers. Changes are shown with their ranges only.',
  explanation: 'Reviewers have limited answers to descriptions. Here is what has changed so far, shown with likely ranges and no label.',
}

/**
 * A result under the reviewer modes (FR-24): paused, or limited to descriptions, it has no label, tier or confidence, and
 * its words name the mode in force (govern-5). With both on, the limit's state label goes with the pause's wording.
 */
export function moded(a: ShownAssessment, modes: Modes): ShownAssessment {
  const shown = applyModes(a, { pauseVerdicts: modes.pauseVerdicts || modes.limitToDescriptions })
  if (!modes.limitToDescriptions || a.state !== 'verdict') return shown
  return modes.pauseVerdicts ? { ...shown, stateLabel: LIMITED_WORDS.stateLabel } : { ...shown, ...LIMITED_WORDS }
}

/** A result kept as history (E4) under moded()'s rule: a verdict loses its label, tier, confidence and flags, and its state names the mode. */
export function modedResult<T extends { state: string; stateLabel: string; label: string | null; tier: number; confidence: string | null; flags: string[] }>(r: T, modes: Modes): T {
  if (!(modes.pauseVerdicts || modes.limitToDescriptions) || r.state !== 'verdict') return r
  return { ...r, stateLabel: modes.limitToDescriptions ? LIMITED_WORDS.stateLabel : PAUSED_STATE_LABEL, label: null, tier: 1, confidence: null, flags: [] }
}

/** The rules' own explanation in the fixed format's order (S3): the result, its numbers, a caveat, the next step, within 80 words each; the caveat gives way first. */
export const ruleBasedExplanation = (verdicts: { assessment: ShownAssessment }[]) =>
  verdicts
    .map(({ assessment: a }) => {
      const result = [a.explanation, a.lines.length ? `${a.lines.map((l) => `${l.measureName} ${formatChange(l.estimate, l.decimals, l.unit)}`).join('; ')}.` : ''].filter(Boolean).join(' ')
      const next = `Next step: ${a.nextStep}.`
      const caveat = a.caveats[0] ?? ''
      return [result, wordCount(`${result} ${caveat} ${next}`) <= 80 ? caveat : '', next].filter(Boolean).join(' ')
    })
    .join(' ')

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

/** G4: a leadership summary's card (its wording names the units' verdict counts) only for a role that requests summaries, while its units stay in scope. */
export const seesSummary = (kind: string, units: string[] | undefined, view: AskerView) => !kind.startsWith('summary.') || (view.summaries && (units ?? []).every((u) => view.unitNames.has(u)))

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
  // S7a: the record on the screen (P2), a clarifying question's choices (A4) and a panel's hand-off (P1) name their teams
  // too, as do S11's review set (P6), check-in rows (A3) and planned dates (E3).
  const s11 = [...(a.scene ? [a.scene.teamId] : []), ...(a.checkIns ? [a.checkIns.teamId] : []), ...(a.timeline?.rows ?? []).map((r) => r.teamId)]
  const teams = [...(a.verdicts ?? []).map((v) => v.teamId), ...(a.trend ? [a.trend.teamId] : []), ...(a.proposal?.targetTeams ?? []), ...(a.page ? [a.page.teamId] : []), ...(a.options ?? []).map((o) => o.teamId), ...(a.handoff?.teamId ? [a.handoff.teamId] : []), ...s11, ...[...named, ...teamsNamed(text)].filter((t) => !own.has(t))]
  if (teams.some((t) => !view.teamIds.has(t))) return false
  // G4: a summary's card or its draft's link, as a summary itself (below).
  if ((a.proposal && !seesSummary(a.proposal.kind, a.proposal.preview.units, view)) || (a.handoff?.panel === 'summary' && !view.summaries)) return false
  // An answer read from the data under a wider scope may state results across teams it never names ("21 of your 24
  // teams"), and since every request carries the scope summary, any answer type may cite another entry's IL id and label
  // (audit 14, S4). Rows stored before scopeTeams existed keep the checks above.
  if (a.scopeTeams?.some((t) => !view.teamIds.has(t))) return false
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
 * (FR-21, D82, D123), or a verdict's explanation opens with a yes or a no (loopy-3), as the check's notes. Answers with no
 * results, and explanations a reviewer or the rules wrote, have none to fail.
 */
export function directionNotes(a: StoredAnswer) {
  const facts = a.explanationSource === 'ai' && a.explanation ? answerFacts(a.answerType, a.verdicts ?? []) : undefined
  if (!facts?.verdicts?.length) return []
  const notes = directionProblems(a.explanation!, facts.verdicts)
  // One stored before the check read a yes or a no is never served again, and reopens rule-based (loopy-3).
  return facts.verdictAnswer && answersYesOrNo(a.explanation!) ? [...notes, YES_OR_NO] : notes
}

/** Whether a stored AI-written explanation fails today's direction check, or opens a verdict with a yes or a no (directionNotes). */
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
  return [a.decline?.reason, a.decline?.alternative, a.clarifyingQuestion].some((t) => !!t && unlistedNumbers(t, figures, a.storedNames).length > 0)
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
  const passes = (text: string | null | undefined) => !text || !unlistedNumbers(text, figures, a.storedNames).length
  let shown = a
  if (directionFails(a)) shown = { ...shown, explanation: ruleBasedExplanation(a.verdicts), explanationSource: 'rule-based', checkStatus: 'rule-based-only', notes: [...new Set([...(a.notes ?? []), RULE_BASED_NOTE])] }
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
 * A stored answer given under a reviewer mode that is off now: the mode's notes, which say it is on, give way to one note
 * saying it was on when the answer was given (govern-6). Everything else stays as stored, as the rules' results without
 * the mode are not stored; asking again gives them, since setting a mode moves the data revision (FR-19).
 */
function endedModes(a: StoredAnswer, modes: Modes): StoredAnswer {
  const notes = a.notes ?? []
  const limitEnded = !modes.limitToDescriptions && notes.includes(LIMITED_NOTE)
  const isPausedNote = (n: string) => n === PAUSED_PLAYBOOK_NOTE || n === PAUSED_SUMMARY_NOTE
  // A result given while only the pause was on has no note, only the pause's state label on its card (agent.ts assemble).
  // Only the pause alone gives that label, now and before this release: an answer given under the limit, alone or with
  // the pause, has the pause's next step too, and says only that the limit has ended (agent-2).
  const pausedCard = (a.verdicts ?? []).some((v) => v.assessment.stateLabel === PAUSED_STATE_LABEL)
  const pauseEnded = !modes.pauseVerdicts && (notes.some(isPausedNote) || pausedCard)
  if (!limitEnded && !pauseEnded) return a
  const shown = notes.map((n) => (limitEnded && n === LIMITED_NOTE ? LIMITED_ENDED_NOTE : pauseEnded && isPausedNote(n) ? PAUSED_ENDED_NOTE : n))
  return { ...a, notes: [...new Set(pauseEnded ? [...shown, PAUSED_ENDED_NOTE] : shown)] }
}

/** The rules' fields a result card is compared on (A5); a field an older answer lacks reads as empty. */
const resultKey = (x: ShownAssessment) => JSON.stringify([x.state, x.label ?? null, x.tier ?? null, x.confidence ?? null, x.completion ?? null, !!x.isFinal, x.earliestVerdictDate ?? null, x.plan?.after ?? []])

/**
 * The result cards of a reopened verdict or completion answer, as withModes shows it, whose rules-based result has moved
 * on since (A5): their intervention ids, worked out on every read and never stored. A card whose id is gone, or now
 * names another team or type, is listed without reading the entry the id names now. Otherwise state, label, tier,
 * confidence, completion, finality, earliest verdict date and the after quarters arrived are compared, today's result
 * under the modes in force as the card is, so a pause never reads as a change. An answer that already says a mode has
 * ended asks again in that note, so it gets none.
 */
export function resultChanged(a: StoredAnswer, engine: Engine, modes: Modes): string[] {
  if ((a.answerType !== 'verdict' && a.answerType !== 'completion') || a.notes?.some((n) => n === LIMITED_ENDED_NOTE || n === PAUSED_ENDED_NOTE)) return []
  return (a.verdicts ?? [])
    .filter((v) => {
      const iv = engine.interventions.get(v.interventionId)
      if (!iv || iv.teamId !== v.teamId || typeLabel(iv) !== v.typeLabel) return true
      return resultKey(v.assessment) !== resultKey(moded(engine.assess(iv.id), modes))
    })
    .map((v) => v.interventionId)
}

/**
 * A stored answer under the reviewer modes in force now, as a new answer would show it (FR-24): results without a
 * label, tier or confidence, no explanation written before the mode that may state a verdict (one beside a verdict, a
 * playbook or a summary, or any other that names a verdict label), and no playbook counts or summary while verdicts are
 * paused. An answer given under a mode that is off now says so (endedModes); with no mode on, it is otherwise as stored.
 */
export function withModes(stored: StoredAnswer, modes: Modes): StoredAnswer {
  const a = endedModes(stored, modes)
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
    ...(a.proposal ? { proposal: { ...a.proposal, preview: modedPreview(a.proposal.preview, modes) } } : {}),
    // P3: a link filtered by a result, and its count, from before the mode goes: no result filter under a mode (FR-24).
    ...(a.links ? { links: a.links.filter((l) => !new URLSearchParams(l.to.split('?')[1]).has('result')) } : {}),
  }
}

/** P3: a reopened turn's "Showing 4 of N", counted again over the asker's teams now, so N is what the Interventions page lists. */
export function recounted(a: StoredAnswer, engine: Engine, teamIds: Set<string>): StoredAnswer {
  if (!a.links?.some((l) => l.of !== undefined)) return a
  const rows = interventionList(engine, teamIds)
  return { ...a, links: a.links.map((l) => (l.of === undefined ? l : { ...l, of: rows.filter((r) => listed(r, Object.fromEntries(new URLSearchParams(l.to.split('?')[1])))).length })) }
}
