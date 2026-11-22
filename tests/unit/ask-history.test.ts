// Stored answers as they read now (R-13): which reopened turns the asker's current role may see (PRD Section 4, D35),
// reviewers' corrections (FR-23) and the reviewer modes in force (FR-24). Pure checks, without a database.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CLARIFY_DEFAULT, currentAnswer, DECLINE_DEFAULTS, directionFails, earlierQuestions, rechecked, retractedTurn, RULE_BASED_NOTE, ruleBasedExplanation, sameAnswerKey, visibleTurn, withModes, wordsFail, type AskerView, type StoredAnswer } from '../../server/agent/history'
import { Engine } from '../../server/analysis/engine'
import { interventionSummary } from '../../server/analysis/reports'
import { rawFromCsv } from '../../server/data/load'
import type { AnswerVerdict, PlaybookCell, SummaryFacts } from '../../shared/api'

const engine = new Engine(rawFromCsv())

/** A result card as Ask shows it: IL-1042 is Mortgage Servicing's verdict, IL-0984 Card Fraud Detection's (a Decline), IL-1051 Identity Theft Response's (below the privacy minimum). */
function card(id: 'IL-1042' | 'IL-0984' | 'IL-1051'): AnswerVerdict {
  const s = interventionSummary(engine, engine.interventions.get(id)!)
  return { interventionId: id, teamId: s.teamId, teamName: s.teamName, typeLabel: s.typeLabel, status: s.status, assessment: s.assessment, charts: [], discussion: null }
}

/** A stored answer with nothing to show beyond what a test sets. */
const answer = (over: Partial<StoredAnswer> = {}): StoredAnswer => ({
  answerType: 'general',
  restatement: 'You asked a question.',
  explanation: 'An AI-written explanation.',
  explanationSource: 'ai',
  verdicts: [],
  trend: null,
  playbook: null,
  summary: null,
  library: [],
  decline: null,
  clarifyingQuestion: null,
  notes: [],
  checkStatus: 'passed',
  model: 'fake-model',
  synthetic: true,
  ...over,
})

/** A leadership summary covering the given units (only its unit names matter here). */
const summaryFor = (...units: string[]) => ({ facts: { units } as SummaryFacts, approvedId: null })

const C = 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?'
/** A manager of Mortgage Servicing and Deposit Account Services (Ashford Center): the active role's scope. */
const VIEW: AskerView = { teamIds: new Set(['C', 'G']), unitNames: new Set(['Ashford Center']), summaries: false }
const OFF = { pauseVerdicts: false, limitToDescriptions: false }

const RESULT_LABELS = ['Answer', 'State', 'Label', 'Tier']
const proposal = (targetTeams: string[]): NonNullable<StoredAnswer['proposal']> => ({ actionId: 'a1', kind: 'check-in.record', targetTeams, preview: { title: 'A card', question: 'A card?', form: null, rows: RESULT_LABELS.map((label) => ({ label, before: 'x', after: 'y' })), notes: [] } })

describe('visibleTurn', () => {
  it('reads a card’s target teams, which no words in the turn may name, and leaves an answer stored before cards alone', () => {
    expect(visibleTurn('Record it.', answer({ proposal: proposal(['C']) }), VIEW)).toBe(true)
    expect(visibleTurn('Record it.', answer({ proposal: proposal(['C', 'K']) }), VIEW)).toBe(false)
    expect(visibleTurn('Record it.', answer(), VIEW)).toBe(true)
  })

  it('reads the teams of the page in view, a clarifying question’s choices and a panel’s hand-off (S7a), though no words name them', () => {
    const q = 'How is this going?'
    const page = (teamId: string): StoredAnswer['page'] => ({ kind: 'intervention', id: teamId === 'C' ? 'IL-1042' : 'IL-1043', teamId })
    const options = (teamId: string): StoredAnswer['options'] => [{ id: 'IL-1042', teamId: 'C', label: 'Weekly one-on-ones' }, { id: 'IL-1043', teamId, label: 'Recognition routine' }]
    const handoff = (teamId: string): StoredAnswer['handoff'] => ({ interventionId: 'IL-1050', teamId, panel: 'stop', links: [] })
    for (const [name, over] of [['page', (t: string) => ({ page: page(t) })], ['options', (t: string) => ({ options: options(t) })], ['handoff', (t: string) => ({ handoff: handoff(t) })]] as const) {
      expect(visibleTurn(q, answer(over('C')), VIEW), name).toBe(true)
      expect(visibleTurn(q, answer(over('F')), VIEW), name).toBe(false)
    }
  })

  it('shows a turn whose results are all for the active role’s teams', () => {
    expect(visibleTurn(C, answer({ answerType: 'verdict', verdicts: [card('IL-1042')] }), VIEW)).toBe(true)
  })

  it('hides any answer read from the data under a wider scope, even one that names no team (audit 14, S4)', () => {
    const general = answer({ answerType: 'general', explanation: '21 of your 24 teams have logged an intervention.', scopeTeams: ['C', 'D', 'G'] })
    expect(visibleTurn('How many of my teams logged interventions?', general, VIEW)).toBe(false)
    expect(visibleTurn('How many of my teams logged interventions?', { ...general, scopeTeams: ['C', 'G'] }, VIEW)).toBe(true)
    // Every request carries the scope summary, so a trend, a playbook, a decline or a verdict on a Mortgage Servicing card may cite
    // another team's entry by IL id and label in its words: each is hidden from a narrower role too.
    const trend = { teamId: 'C', teamName: 'Mortgage Servicing', measure: 'engagement', measureName: 'Engagement', granularity: 'quarter' as const, suppressed: false, points: [] }
    expect(visibleTurn('How is Mortgage Servicing doing?', answer({ answerType: 'trend', trend, explanation: 'IL-0984 was a Decline.', scopeTeams: ['C', 'D', 'G'] }), VIEW)).toBe(false)
    expect(visibleTurn('What works for turnover?', answer({ answerType: 'playbook', scopeTeams: ['C', 'D', 'G'] }), VIEW)).toBe(false)
    expect(visibleTurn('Rank my teams.', answer({ answerType: 'decline', scopeTeams: ['C', 'D', 'G'] }), VIEW)).toBe(false)
    expect(visibleTurn(C, answer({ answerType: 'verdict', verdicts: [card('IL-1042')], scopeTeams: ['C', 'D', 'G'] }), VIEW)).toBe(false)
    expect(visibleTurn(C, answer({ answerType: 'verdict', verdicts: [card('IL-1042')], scopeTeams: ['C', 'G'] }), VIEW)).toBe(true)
    // Rows stored before the field existed keep the other checks.
    expect(visibleTurn('How many of my teams logged interventions?', { ...general, scopeTeams: undefined }, VIEW)).toBe(true)
  })

  it('hides a turn with a result or a trend for a team outside them', () => {
    // The questions name no team, so the result card or the trend alone decides.
    expect(visibleTurn('How are the newest one-on-ones doing?', answer({ answerType: 'verdict', verdicts: [card('IL-1051')] }), VIEW)).toBe(false)
    const trend = { teamId: 'K', teamName: 'Identity Theft Response', measure: 'engagement', measureName: 'Engagement', granularity: 'quarter' as const, suppressed: true, points: [] }
    expect(visibleTurn('How is engagement moving?', answer({ answerType: 'trend', trend }), VIEW)).toBe(false)
    expect(visibleTurn('How is Mortgage Servicing doing?', answer({ answerType: 'trend', trend: { ...trend, teamId: 'C', teamName: 'Mortgage Servicing', suppressed: false } }), VIEW)).toBe(true)
  })

  it('treats a team named in a declined question as the asker’s own words, and hides a team the answer names unasked', () => {
    const decline = answer({ answerType: 'decline', explanation: 'Digital Wallet Support is outside your teams.', decline: { reason: 'That team is outside your scope.', alternative: 'Ask about one of your own teams.' } })
    expect(visibleTurn('How did the flexible hours pilot on Digital Wallet Support go?', decline, VIEW)).toBe(true)
    expect(visibleTurn('How did the flexible hours pilot go?', answer({ restatement: 'You asked how the flexible hours pilot on Digital Wallet Support went.' }), VIEW)).toBe(false)
    // A decline's result cards are still checked: Identity Theft Response's not-reportable card hides the turn, its words alone do not.
    const k = answer({ answerType: 'decline', explanation: 'Identity Theft Response is below the privacy minimum, so its numbers are not shown.', decline: { reason: 'Identity Theft Response has fewer than 4 members.', alternative: 'Ask how its one-on-ones are going.' } })
    expect(visibleTurn('Show the turnover numbers for Identity Theft Response.', k, VIEW)).toBe(true)
    expect(visibleTurn('Show the turnover numbers for Identity Theft Response.', { ...k, verdicts: [card('IL-1051')] }, VIEW)).toBe(false)
  })

  it('treats a team the asker named earlier in the conversation as their own words in a decline, and only there (D129)', () => {
    const why = answer({ answerType: 'decline', restatement: 'You asked why ImpactLoop shows nothing about Digital Wallet Support.', explanation: 'Digital Wallet Support is outside your teams.', decline: { reason: 'Digital Wallet Support is not one of your teams.', alternative: 'Ask about Mortgage Servicing or Deposit Account Services.' } })
    const earlier = ['How did the flexible hours pilot on Digital Wallet Support go?']
    expect(visibleTurn('Why not?', why, VIEW)).toBe(false)
    expect(visibleTurn('Why not?', why, VIEW, earlier)).toBe(true)
    // Any other answer still needs every team it names in the scope (D73), and a team nobody named stays hidden.
    expect(visibleTurn('Why not?', { ...why, answerType: 'general', decline: null }, VIEW, earlier)).toBe(false)
    expect(visibleTurn('Why not?', { ...why, restatement: 'You asked about Digital Wallet Support and Commercial Banking.' }, VIEW, earlier)).toBe(false)
  })

  it('lists each turn’s earlier questions in its own conversation, by the time asked', () => {
    const at = (s: number) => new Date(Date.UTC(2026, 9, 26, 12, 0, s))
    const rows = [
      { id: 4, conversationId: 'b', question: 'B two', createdAt: at(4) },
      { id: 1, conversationId: 'a', question: 'A one', createdAt: at(1) },
      { id: 3, conversationId: 'a', question: 'A two', createdAt: at(3) },
      { id: 2, conversationId: 'b', question: 'B one', createdAt: at(2) },
      { id: 5, conversationId: 'a', question: 'A three', createdAt: at(3) },
    ]
    expect(Object.fromEntries(earlierQuestions(rows))).toEqual({ 1: [], 2: [], 3: ['A one'], 4: ['B one'], 5: ['A one', 'A two'] })
  })

  it('hides any other answer about a team the question named once that team is outside the scope, even with no result card', () => {
    // Asked as an HR business partner, reopened as a manager of Mortgage Servicing and Deposit Account Services: the answer describes Credit Card Services without naming it.
    const general = answer({ restatement: 'You asked what this team has logged.', explanation: 'It logged a recognition routine in March, and its check-ins show it was carried out.' })
    expect(visibleTurn('What has Credit Card Services logged?', general, VIEW)).toBe(false)
    expect(visibleTurn('What has Credit Card Services logged?', general, { ...VIEW, teamIds: new Set(['C', 'F', 'G']) })).toBe(true)
  })

  it('shows a leadership summary only to a role that requests them, for units still in its scope', () => {
    const summary = answer({ answerType: 'summary', summary: summaryFor('Ashford Center') })
    expect(visibleTurn('Summarize last quarter.', summary, VIEW)).toBe(false)
    expect(visibleTurn('Summarize last quarter.', summary, { ...VIEW, summaries: true })).toBe(true)
    expect(visibleTurn('Summarize last quarter.', summary, { ...VIEW, unitNames: new Set(['Bellmont Center']), summaries: true })).toBe(false)
  })
})

describe('currentAnswer', () => {
  const fixed = "Mortgage Servicing's Q05 and voluntary turnover improved more than at similar teams. Confidence is Moderate."
  const row = { answer: JSON.stringify(answer()), cacheKey: 'key-1', correctedExplanation: null }

  it('keeps the stored explanation when no reviewer corrected it', () => {
    expect(currentAnswer(row, new Map([[sameAnswerKey({ ...row, cacheKey: 'key-2' }), fixed]]))).toMatchObject({ explanation: 'An AI-written explanation.', explanationSource: 'ai' })
  })

  it('shows a reviewer’s correction, made on this row or on another copy of the same stored answer', () => {
    expect(currentAnswer({ ...row, correctedExplanation: fixed })).toMatchObject({ explanation: fixed, explanationSource: 'reviewer' })
    expect(currentAnswer(row, new Map([[sameAnswerKey(row), fixed]]))).toMatchObject({ explanation: fixed, explanationSource: 'reviewer' })
  })

  it('never shows the correction of a different answer that only shares the cache key, as a fresh one written after its conversation was deleted (D171)', () => {
    const other = { ...row, answer: JSON.stringify(answer({ explanation: 'Another AI-written explanation.' })) }
    expect(currentAnswer(row, new Map([[sameAnswerKey(other), fixed]]))).toMatchObject({ explanation: 'An AI-written explanation.', explanationSource: 'ai' })
  })
})

describe('rechecked', () => {
  // As a live run once stored it: Card Fraud Detection's voluntary turnover rose 78 pp against similar teams (IL-0984, E2E-01).
  const wrong = 'Card Fraud Detection’s workload rebalancing is assessed as a Decline. Q03 Do What I Do Best declined 0.4 points and voluntary turnover declined 78 pp compared with 5 similar teams.'
  const teamD = answer({ answerType: 'verdict', explanation: wrong, verdicts: [card('IL-0984')] })
  const D = 'Did workload rebalancing on Card Fraud Detection work?'

  it('reopens an AI-written explanation that fails today’s direction check as its results’ rule-based explanation, with the answer check’s note', () => {
    expect(directionFails(teamD)).toBe(true)
    expect(rechecked(teamD, D)).toEqual({ ...teamD, explanation: ruleBasedExplanation([card('IL-0984')]), explanationSource: 'rule-based', checkStatus: 'rule-based-only', notes: [RULE_BASED_NOTE] })
    expect(RULE_BASED_NOTE).toBe('The AI explanation did not pass the answer check, so the rule-based explanation is shown. A reviewer will look at it.')
    // Several results show their rule-based explanations one after another, and a note already there is not repeated.
    const two = 'Card Fraud Detection’s voluntary turnover declined 78 pp compared with 5 similar teams. Mortgage Servicing’s voluntary turnover fell 54.7 pp compared with 7 similar teams.'
    const both = answer({ answerType: 'verdict', explanation: two, verdicts: [card('IL-0984'), card('IL-1042')], notes: [RULE_BASED_NOTE] })
    expect(rechecked(both, D)).toMatchObject({ explanation: `${ruleBasedExplanation([card('IL-0984'), card('IL-1042')])}`, notes: [RULE_BASED_NOTE] })
    // Only what is read changes.
    expect(teamD).toMatchObject({ explanation: wrong, explanationSource: 'ai', checkStatus: 'passed', notes: [] })
  })

  it('keeps an explanation that passes, one a reviewer or the rules wrote, and answers with no results', () => {
    const right = answer({ answerType: 'verdict', explanation: wrong.replace('voluntary turnover declined 78 pp', 'voluntary turnover rose 78 pp'), verdicts: [card('IL-0984')] })
    expect(directionFails(right)).toBe(false)
    expect(rechecked(right, D)).toBe(right)
    for (const kept of [{ ...teamD, explanationSource: 'reviewer' as const }, { ...teamD, explanationSource: 'rule-based' as const }, { ...teamD, answerType: 'decline' as const, verdicts: [] }, { ...teamD, explanation: null }]) {
      expect(directionFails(kept), JSON.stringify(kept.explanationSource)).toBe(false)
      expect(rechecked(kept, D)).toBe(kept)
    }
  })

  it('reopens a decline’s or a clarifying question’s words that hold a figure from neither the analysis nor the asker’s questions as a new answer shows them (D133)', () => {
    const asked = 'List the 15 people who left Account Opening in 2025.'
    const decline = answer({ answerType: 'decline', explanation: 'ImpactLoop never lists people.', decline: { reason: 'ImpactLoop covers 47 teams; ask about any of the 47.', alternative: 'Ask how Mortgage Servicing’s voluntary turnover fell 54.7 pp.' }, allowedNumbers: [-54.67] })
    expect(wordsFail(decline, asked)).toBe(true)
    // The reason takes its default wording; the alternative repeats a figure the tools gave, so it stays.
    expect(rechecked(decline, asked)).toEqual({ ...decline, decline: { reason: DECLINE_DEFAULTS.reason, alternative: decline.decline!.alternative } })
    expect(DECLINE_DEFAULTS).toEqual({ reason: 'ImpactLoop cannot answer that.', alternative: 'Ask about an intervention on one of your teams.' })
    expect(rechecked({ ...decline, decline: { reason: 'ImpactLoop never lists people.', alternative: 'Ask about Mortgage Servicing’s 54 interventions.' } }, asked).decline).toEqual({ reason: 'ImpactLoop never lists people.', alternative: DECLINE_DEFAULTS.alternative })
    // A figure from the asker's own questions, this one or one asked before it in the conversation, may be repeated.
    const fifteen = { ...decline, decline: { reason: 'ImpactLoop never names the 15 people who left Account Opening.', alternative: DECLINE_DEFAULTS.alternative } }
    expect(wordsFail(fifteen, asked)).toBe(false)
    expect(rechecked(fifteen, asked)).toBe(fifteen)
    expect(rechecked(fifteen, 'Why not?', [asked])).toBe(fifteen)
    expect(rechecked(fifteen, 'Why not?').decline).toEqual(DECLINE_DEFAULTS)
    // A clarifying question shows the explanation where that passed the check, else the general question.
    const meetings = 'Did our new meetings make a difference?'
    const clarify = answer({ answerType: 'clarify', explanation: 'Do you mean Mortgage Servicing’s weekly one-on-ones or Deposit Account Services’s weekly team huddle?', clarifyingQuestion: 'Which of the 47 teams do you mean?' })
    expect(rechecked(clarify, meetings)).toEqual({ ...clarify, clarifyingQuestion: clarify.explanation })
    expect(rechecked({ ...clarify, checkStatus: 'rule-based-only' }, meetings).clarifyingQuestion).toBe(CLARIFY_DEFAULT)
    expect(rechecked({ ...clarify, explanation: 'Mortgage Servicing has 23 members.' }, meetings).clarifyingQuestion).toBe(CLARIFY_DEFAULT)
    expect(CLARIFY_DEFAULT).toBe('Which team and intervention do you mean?')
    // Dates, years and small counts need no source, as when the answer was made.
    const dated = { ...clarify, clarifyingQuestion: 'Do you mean Mortgage Servicing’s weekly one-on-ones, started in January 2026, or Deposit Account Services’s weekly team huddle, started in March 2025?' }
    expect(rechecked(dated, meetings)).toBe(dated)
    // Only what is read changes.
    expect(decline.decline!.reason).toBe('ImpactLoop covers 47 teams; ask about any of the 47.')
  })

  it('leaves every answer stored in the parity fixture as it is, so no screen changes', () => {
    const turns: { id: number; conversationId: string; question: string; answer: string; createdAt: string }[] = JSON.parse(readFileSync('tests/parity/fixtures/ask-conversations.json', 'utf8'))
    expect(turns).toHaveLength(8)
    const earlier = earlierQuestions(turns.map((t) => ({ ...t, createdAt: new Date(t.createdAt) })))
    for (const t of turns) {
      const a = JSON.parse(t.answer) as StoredAnswer
      expect(directionFails(a), t.question).toBe(false)
      expect(wordsFail(a, t.question, earlier.get(t.id)), t.question).toBe(false)
      expect(rechecked(a, t.question, earlier.get(t.id)), t.question).toBe(a)
    }
  })
})

describe('withModes', () => {
  const verdict = answer({ answerType: 'verdict', explanation: "Mortgage Servicing's result is Meaningful improvement.", verdicts: [card('IL-1042')] })

  it('takes a card’s state, label and tier rows out under either mode, and adds nothing to an answer stored before cards', () => {
    const stored = answer({ proposal: proposal(['C']) })
    const labels = (modes: typeof OFF) => withModes(stored, modes).proposal!.preview.rows.map((r) => r.label)
    expect(labels(OFF)).toEqual(RESULT_LABELS)
    expect(labels({ ...OFF, pauseVerdicts: true })).toEqual(['Answer'])
    expect(labels({ ...OFF, limitToDescriptions: true })).toEqual(['Answer'])
    expect(withModes(answer(), { ...OFF, pauseVerdicts: true })).not.toHaveProperty('proposal')
  })

  it('returns the stored answer unchanged when no reviewer mode is on', () => {
    expect(withModes(verdict, OFF)).toBe(verdict)
  })

  it('pauses a stored verdict: no label, tier 1, and the rule-based wording instead of an explanation that states it', () => {
    const paused = withModes(verdict, { ...OFF, pauseVerdicts: true })
    expect(paused.verdicts[0].assessment).toMatchObject({ paused: true, tier: 1, stateLabel: 'Verdicts paused by reviewers' })
    expect(paused.verdicts[0].assessment.label).toBeUndefined()
    expect(paused.verdicts[0].assessment.confidence).toBeUndefined()
    expect(paused).toMatchObject({ explanation: null, explanationSource: 'rule-based' })
    expect(JSON.stringify(paused)).not.toMatch(/Meaningful improvement|Expand to similar teams/)
    // The stored answer itself is untouched.
    expect(verdict.verdicts[0].assessment.label).toBe('Meaningful improvement')
  })

  it('limits a stored verdict to a description, with the note new answers carry', () => {
    const limited = withModes(verdict, { ...OFF, limitToDescriptions: true })
    expect(limited.verdicts[0].assessment).toMatchObject({ paused: true, tier: 1, stateLabel: 'Descriptive only: reviewers limited answers to descriptions' })
    expect(limited.verdicts[0].assessment.label).toBeUndefined()
    expect(limited.notes).toContain('Reviewers have limited answers to descriptions: changes are shown with their ranges and no verdict.')
  })

  it('keeps an explanation with no verdict to restate, and hides playbook counts and summaries while verdicts are paused', () => {
    const k = answer({ answerType: 'verdict', explanation: "Identity Theft Response's results are not reportable.", verdicts: [card('IL-1051')] })
    expect(withModes(k, { ...OFF, pauseVerdicts: true })).toMatchObject({ explanation: k.explanation, explanationSource: 'ai', verdicts: [{ assessment: { state: 'not-reportable' } }] })

    const cell: PlaybookCell = { type: 'Coaching', function: 'Customer service', teams: 6, suppressed: false, withdrawn: false, counts: { 'Meaningful improvement': 3, 'No meaningful change': 2, 'Mixed result': 1, Decline: 0 }, tier3: 4, tier2: 2, overlaps: 0 }
    const playbook = withModes(answer({ answerType: 'playbook', playbook: { outcome: 'csat', cells: [cell], minimumTeams: 4 } }), { ...OFF, pauseVerdicts: true })
    expect(playbook.playbook!.cells).toEqual([{ ...cell, suppressed: true, teams: 0, counts: { 'Meaningful improvement': 0, 'No meaningful change': 0, 'Mixed result': 0, Decline: 0 }, tier3: 0, tier2: 0, overlaps: 0 }])
    expect(playbook).toMatchObject({ explanation: null, notes: ['Reviewers have paused verdicts, so the playbook shows no counts for now.'] })

    const summary = withModes(answer({ answerType: 'summary', summary: summaryFor('Ashford Center') }), { ...OFF, pauseVerdicts: true })
    expect(summary).toMatchObject({ summary: null, explanation: null, notes: ['Reviewers have paused verdicts, so leadership summaries wait until they resume.'] })
  })

  it('leaves out a general or trend explanation that names a verdict label, as it may state a verdict in words alone (UX-01)', () => {
    const paused = { ...OFF, pauseVerdicts: true }
    expect(withModes(answer({ explanation: 'Coaching on Mortgage Servicing was a Meaningful improvement.' }), paused)).toMatchObject({ explanation: null, explanationSource: 'rule-based' })
    expect(withModes(answer({ answerType: 'trend', explanation: 'Engagement on Mortgage Servicing shows a Decline since March.' }), { ...OFF, limitToDescriptions: true })).toMatchObject({ explanation: null, explanationSource: 'rule-based' })
    // Only the explanation decides: the restatement repeats the question in the asker's own words, and stays.
    const asked = answer({ restatement: 'You asked whether coaching brought a meaningful improvement on Mortgage Servicing.', explanation: 'Coaching was logged for Mortgage Servicing in March.' })
    expect(withModes(asked, paused)).toMatchObject({ restatement: asked.restatement, explanation: asked.explanation, explanationSource: 'ai' })
    // The verb "decline" is not the label, and a declined question states no result.
    expect(withModes(answer({ explanation: 'Absence tends to decline in summer.' }), paused).explanation).toBe('Absence tends to decline in summer.')
    const declined = answer({ answerType: 'decline', explanation: 'ImpactLoop does not list each Meaningful improvement by manager.', decline: { reason: 'Rankings are not part of ImpactLoop.', alternative: 'Ask about one intervention.' } })
    expect(withModes(declined, paused).explanation).toBe(declined.explanation)
  })
})

describe('retractedTurn', () => {
  it('keeps a retracted turn’s type and check status, with none of its answer (UX-01)', () => {
    expect(retractedTurn({ answerType: 'verdict', checkStatus: 'passed' })).toEqual({
      answerType: 'verdict',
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
      checkStatus: 'passed',
      model: '',
      synthetic: true,
    })
  })
})
