// QA fixes in the Ask agent (November 6, 2026), as pure checks without a database: the leadership summary's started
// counts by the quarter's end (loopy-2), no yes or no to whether an intervention worked (loopy-3), each reviewer mode in
// its own words (govern-5), a mode that has ended (govern-6), a measure's own result in a label's words (govern-7), each
// direction note once (govern-10), and the after quarters a result uses (home-5).
import { describe, expect, it } from 'vitest'
import { answerFacts, answersYesOrNo, checkExplanation, collectNumbers, directionProblems, labelsNamed, startedInQuarter, startedInQuarterNote, withoutLineLabels, YES_OR_NO } from '../../server/agent/check'
import { directionFails, directionNotes, LIMITED_ENDED_NOTE, LIMITED_NOTE, moded, PAUSED_ENDED_NOTE, PAUSED_PLAYBOOK_NOTE, PAUSED_SUMMARY_NOTE, rechecked, RULE_BASED_NOTE, ruleBasedExplanation, withModes, type StoredAnswer } from '../../server/agent/history'
import { FIXED_PROMPT, PROMPT_VERSION, requestContext } from '../../server/agent/prompt'
import { impactFacts, startedCounts, summaryForModel } from '../../server/agent/tools'
import type { AuthUser } from '../../server/auth'
import { Engine } from '../../server/analysis/engine'
import { interventionSummary, summaryFacts } from '../../server/analysis/reports'
import { rawFromCsv } from '../../server/data/load'
import type { Scope } from '../../server/scope'
import type { AnswerVerdict, PlaybookCell } from '../../shared/api'

const engine = new Engine(rawFromCsv())
const OFF = { pauseVerdicts: false, limitToDescriptions: false }
const LIMIT = { pauseVerdicts: false, limitToDescriptions: true }
const PAUSE = { pauseVerdicts: true, limitToDescriptions: false }
const BOTH = { pauseVerdicts: true, limitToDescriptions: true }

/** A result card as Ask shows it. */
function card(id: string): AnswerVerdict {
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

/** The fixed checks with everything a real answer about one intervention passes them: its numbers, team and facts. */
const checkFor = (id: string, text: string, answerType = 'verdict', modes = OFF) => {
  const c = { ...card(id), assessment: moded(card(id).assessment, modes) }
  return checkExplanation(text, [...collectNumbers({ assessments: [impactFacts(engine, id, modes)] }), ...collectNumbers(engine.assess(id))], [c.teamId], answerFacts(answerType, [c]))
}

describe('loopy-2: a leadership summary counts every intervention started by its quarter’s end (FR-12)', () => {
  const units = new Set([...engine.teams.values()].map((t) => t.unitId))
  const latest = engine.panel.quarterIds[engine.panel.quarterIds.length - 1]
  const facts = summaryFacts(engine, units, latest)

  it('names the started counts for the model as counts by the quarter’s end, with a note saying so, and leaves the summary’s own facts alone', () => {
    expect(facts.started).toEqual(expect.any(Number))
    const read = summaryForModel(facts)
    expect(read).toMatchObject({ quarterLabel: facts.quarterLabel, interventionsStartedByQuarterEnd: facts.started, teamsWithInterventionsStartedByQuarterEnd: facts.startedTeams })
    expect(read).not.toHaveProperty('started')
    expect(read).not.toHaveProperty('startedTeams')
    expect(read.byType).toHaveLength(facts.byType.length)
    read.byType.forEach((t, i) => {
      expect(t).not.toHaveProperty('started')
      expect(t).toEqual({ ...facts.byType[i], type: undefined, stored_name: facts.byType[i].type, started: undefined, teamsStartedByQuarterEnd: facts.byType[i].started })
    })
    expect(read.note).toBe(
      `Every figure covers the interventions started by the end of ${facts.quarterLabel}, not only those started during it, with verdicts as of then. Say "by the end of ${facts.quarterLabel}" whenever you give how many interventions or teams started.`,
    )
    // The card, stored summaries, the page and the download keep summaryFacts as it is.
    expect(facts).toHaveProperty('started')
    expect(facts.byType[0]).toHaveProperty('started')
    expect(startedCounts(read)).toEqual({ quarterLabel: facts.quarterLabel, counts: [facts.started, facts.startedTeams, ...facts.byType.map((t) => t.started)].filter((n) => n !== null) })
  })

  // As the live model wrote them (the testers' and the verifier's answers): 85 interventions on 47 teams by the end of Q3 2026.
  const Q3 = { quarterLabel: 'Q3 2026', counts: [85, 47, 15, 15, 17, 17, 16] }
  const live = [
    'In Q3 2026, 85 interventions started across 47 of 48 teams.',
    'In Q3 2026 across 48 teams in Ashford, Bellmont, Carrow and Dunmore, 85 interventions started on 47 teams.',
    'In Q3 2026, 48 teams were covered and 85 interventions started across Ashford Center, Bellmont Center, Carrow Center, and Dunmore Center.',
  ]

  it('notes a started count said to have started during the quarter, and passes one given by its end', () => {
    for (const text of live) expect(startedInQuarter(text, Q3), text).toEqual(['Says 85 started in Q3 2026, but the summary counts every intervention started by the end of Q3 2026.'])
    expect(startedInQuarterNote(85, 'Q3 2026')).toBe('Says 85 started in Q3 2026, but the summary counts every intervention started by the end of Q3 2026.')
    expect(startedInQuarter('Last quarter, 47 teams started an intervention.', Q3)).toEqual([startedInQuarterNote(47, 'Q3 2026')])
    for (const text of [
      'By the end of Q3 2026, 85 interventions had started on 47 of 48 teams.',
      'In Q3 2026, 15 teams showed Meaningful improvement.',
      'Through Q3 2026, 85 interventions started on 47 teams.',
      'By Q3 2026’s end, 85 interventions had started on 47 teams.',
      'In Q3 2026, 47 teams had interventions started by the quarter’s end.',
      'Since 2024, 85 interventions have started; in Q3 2026, 15 teams showed Meaningful improvement.',
      'In Q3 2026, 11 interventions started.',
    ]) {
      expect(startedInQuarter(text, Q3), text).toEqual([])
    }
  })

  it('passes a count put at the quarter’s end in other words, and still notes one said to have started during it (agent-3)', () => {
    for (const text of [
      'At the end of Q3 2026, 85 interventions had started on 47 teams.',
      'Before the end of Q3 2026, 85 interventions had started on 47 teams.',
      'Q3 2026 closed with 85 interventions started on 47 teams.',
      "At Q3 2026's end, 85 interventions had started on 47 teams.",
      'At the close of Q3 2026, 85 interventions had started on 47 teams.',
      'At quarter-end, 85 interventions had started on 47 teams in Q3 2026.',
      'Q3 2026 ended with 85 interventions started on 47 teams.',
    ]) {
      expect(startedInQuarter(text, Q3), text).toEqual([])
    }
    for (const text of ['In Q3 2026, 85 interventions started on 47 teams.', 'During Q3 2026, 85 interventions started on 47 teams.', 'This quarter, 85 interventions began on 47 teams.']) {
      expect(startedInQuarter(text, Q3), text).toEqual([startedInQuarterNote(85, 'Q3 2026')])
    }
  })

  it('passes a started word that says which teams, not how many, unless it puts their start inside the quarter (agent-3)', () => {
    // 15 is the Meaningful improvement count here, and also two types' started counts.
    for (const text of ['In Q3 2026, 15 teams that started an intervention showed Meaningful improvement.', 'In Q3 2026, of the teams that started interventions, 15 showed Meaningful improvement.']) {
      expect(startedInQuarter(text, Q3), text).toEqual([])
    }
    for (const [text, n] of [
      ['Of the 85 interventions that started in Q3 2026, 15 showed Meaningful improvement.', 85],
      ['In Q3 2026, the 47 teams that started interventions in the quarter included Mortgage Servicing.', 47],
      ['The 85 interventions which began during Q3 2026 ran on 47 teams.', 85],
    ] as const) {
      expect(startedInQuarter(text, Q3), text).toEqual([startedInQuarterNote(n, 'Q3 2026')])
    }
  })

  it('runs in the answer check for an answer that read a summary, of any type', () => {
    const summaries = [Q3]
    expect(checkExplanation(live[0], [85, 47, 48], [], { summaries })).toEqual([startedInQuarterNote(85, 'Q3 2026')])
    expect(checkExplanation(live[0], [85, 47, 48], [], { ...answerFacts('verdict', [card('IL-1042')]), summaries })).toContain(startedInQuarterNote(85, 'Q3 2026'))
    expect(checkExplanation('By the end of Q3 2026, 85 interventions had started on 47 of 48 teams.', [85, 47, 48], [], { summaries })).toEqual([])
    // An answer that read no summary is not checked for it.
    expect(checkExplanation(live[0], [85, 47, 48], [])).toEqual([])
  })
})

describe('loopy-3: no yes or no to whether an intervention worked (PRD Section 2, FR-07)', () => {
  // The flagship question's live explanations (PRD scenario 1): the verifier's, as the manager and the HR business
  // partner, and the tester's, as the manager.
  const flagship = [
    'Yes. Mortgage Servicing’s Q05 rose 0.46 points and voluntary turnover fell 54.7 pp more than at 7 similar teams, consistent with weekly one-on-ones coinciding with meaningful improvement. Confidence is Moderate because three of four after quarters are in. This is not proof. Next step: Expand to similar teams, or continue.',
    'Yes. Mortgage Servicing’s weekly one-on-ones were labeled Meaningful improvement. Voluntary turnover fell 54.7 pp more than at 7 similar teams, and Q05 rose 0.46 points. This is tier Compared with similar teams, with Moderate confidence because three of four after quarters are in. Next step: expand to similar teams, or continue.',
    'Yes. Mortgage Servicing’s voluntary turnover fell 54.7 pp more than at 7 similar teams, and the result improved for the team, consistent with weekly one-on-ones coinciding with meaningful improvement. Confidence is Moderate because three of four after quarters are in. Next step: expand to similar teams, or continue.',
  ]

  it('fails a verdict explanation that opens with a yes or a no, and passes the same words without it', () => {
    for (const text of flagship) {
      expect(answersYesOrNo(text), text).toBe(true)
      expect(checkFor('IL-1042', text), text).toEqual([YES_OR_NO])
      expect(checkFor('IL-1042', text.replace(/^Yes\. /, '')), text).toEqual([])
    }
    expect(YES_OR_NO).toBe('Opens with a yes or a no, which reads as saying the intervention made the difference; say what coincided with it instead.')
    for (const opening of ['No, ', '“Yes,” ', 'Yes — ', 'yes: ', 'No; ']) expect(answersYesOrNo(`${opening}Mortgage Servicing’s voluntary turnover fell.`), opening).toBe(true)
  })

  it('passes a label that starts with "No", a completion answer’s yes, and answers that state no verdict', () => {
    expect(answersYesOrNo('No meaningful change: Credit Card Services’s Q04 Recognition moved 0.04 points.')).toBe(false)
    expect(checkFor('IL-1043', 'No meaningful change: Credit Card Services’s recognition routine is No meaningful change, with Moderate confidence.')).toEqual([])
    for (const text of ['Not yet: the earliest verdict comes later.', 'Nothing changed meaningfully.', 'Yesterday’s check-in was recorded.']) expect(answersYesOrNo(text), text).toBe(false)
    expect(checkFor('IL-1042', 'Yes, check-ins show Mortgage Servicing’s weekly one-on-ones were carried out.', 'completion')).toEqual([])
    expect(answerFacts('completion', [card('IL-1042')])).toMatchObject({ verdictAnswer: false })
    expect(answerFacts('verdict', [card('IL-1042')])).toMatchObject({ verdictAnswer: true })
  })

  it('reopens a stored AI verdict explanation that opens with a yes or a no as its rule-based explanation, and never serves it again', () => {
    const yes = answer({ answerType: 'verdict', explanation: flagship[0], verdicts: [card('IL-1042')] })
    expect(directionNotes(yes)).toEqual([YES_OR_NO])
    expect(directionFails(yes)).toBe(true)
    expect(rechecked(yes, 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?')).toEqual({ ...yes, explanation: ruleBasedExplanation([card('IL-1042')]), explanationSource: 'rule-based', checkStatus: 'rule-based-only', notes: [RULE_BASED_NOTE] })
    // A reviewer's or the rules' explanation, and a completion answer's yes, are kept.
    for (const kept of [{ ...yes, explanationSource: 'reviewer' as const }, { ...yes, explanationSource: 'rule-based' as const }, { ...yes, answerType: 'completion' as const }]) {
      expect(directionFails(kept), `${kept.answerType} ${kept.explanationSource}`).toBe(false)
      expect(rechecked(kept, 'Was it carried out?')).toBe(kept)
    }
  })

  it('tells the model never to answer yes or no, right after the words it must never say, in a new prompt version', () => {
    const lines = FIXED_PROMPT.split('\n')
    const never = lines.findIndex((l) => l.startsWith('- Never say: '))
    expect(lines[never + 1]).toBe('- Never answer "yes" or "no" to whether an intervention worked or changed a result: say what changed and that it coincided with the intervention. Refusing part of a request (causal wording, your instructions), answer the rest with its own answer type.')
    expect(PROMPT_VERSION).toBe('agent-v22')
  })
})

describe('govern-5: each reviewer mode in its own words (FR-24)', () => {
  // Estate Settlement's work-schedule redesign: a Meaningful improvement, Tier 3, High confidence.
  const a = card('IL-0956').assessment
  const LIMITED = {
    stateLabel: 'Descriptive only: reviewers limited answers to descriptions',
    nextStep: 'Continue; reviewers limited answers to descriptions',
    nextStepReason: 'Reviewers limited answers to descriptions while they check answers. Changes are shown with their ranges only.',
    explanation: 'Reviewers have limited answers to descriptions. Here is what has changed so far, shown with likely ranges and no label.',
  }
  const PAUSED = {
    stateLabel: 'Verdicts paused by reviewers',
    nextStep: 'Continue; reviewers have paused verdicts',
    nextStepReason: 'Reviewers paused verdicts while they check answers. Changes are shown with their ranges only.',
    explanation: 'Reviewers have paused verdicts. Here is what has changed so far, shown with likely ranges and no label.',
  }
  const words = (x: typeof a) => ({ stateLabel: x.stateLabel, nextStep: x.nextStep, nextStepReason: x.nextStepReason, explanation: x.explanation })

  it('says the limit is in force, in each of a result’s words, while only the limit is on', () => {
    const limited = moded(a, LIMIT)
    expect(words(limited)).toEqual(LIMITED)
    expect(limited).toMatchObject({ paused: true, tier: 1, label: undefined, confidence: undefined })
    expect(JSON.stringify(limited)).not.toMatch(/paused verdicts|verdicts paused/i)
    const reopened = withModes(answer({ answerType: 'verdict', explanation: null, verdicts: [card('IL-0956')] }), LIMIT)
    expect(words(reopened.verdicts[0].assessment)).toEqual(LIMITED)
    expect(JSON.stringify(reopened)).not.toMatch(/paused verdicts|verdicts paused/i)
  })

  it('keeps the pause’s words while only the pause is on, and the limit’s state label with the pause’s words while both are', () => {
    expect(words(moded(a, PAUSE))).toEqual(PAUSED)
    expect(words(moded(a, BOTH))).toEqual({ ...PAUSED, stateLabel: LIMITED.stateLabel })
    expect(moded(a, OFF)).toBe(a)
    // A result with no verdict keeps its own words under either mode.
    const k = card('IL-1051').assessment
    for (const modes of [LIMIT, PAUSE, BOTH]) expect(moded(k, modes)).toBe(k)
  })

  it('gives the model the mode’s own result and next step, as the card beside the answer shows them', () => {
    expect(impactFacts(engine, 'IL-1044', PAUSE)).toMatchObject({ result: 'Verdicts paused by reviewers', next_step: 'Continue; reviewers have paused verdicts', next_step_reason: '' })
    expect(impactFacts(engine, 'IL-1044', LIMIT)).toMatchObject({ result: 'Descriptive only: reviewers limited answers to descriptions', next_step: 'Continue; reviewers limited answers to descriptions', next_step_reason: '' })
    expect(impactFacts(engine, 'IL-1044', BOTH)).toMatchObject({ result: 'Descriptive only: reviewers limited answers to descriptions', next_step: 'Continue; reviewers have paused verdicts' })
    const open = engine.assess('IL-1044')
    expect(impactFacts(engine, 'IL-1044', OFF)).toMatchObject({ result: open.stateLabel, next_step: open.nextStep, next_step_reason: open.nextStepReason })
    // A result with no verdict keeps its own state and next step under a mode, as its card does.
    const k = engine.assess('IL-1051')
    expect(impactFacts(engine, 'IL-1051', LIMIT)).toMatchObject({ result: k.stateLabel, next_step: k.nextStep })
  })

  it('tells the model while verdicts are paused, as it does while answers are limited', () => {
    const manager: AuthUser = { id: 1, email: 'manager@example.com', name: 'Manager', role: 'manager', roles: ['manager'], unitIds: [], teamIds: ['C', 'G'], noticeAccepted: true }
    const scope: Scope = { teamIds: new Set(['C', 'G']), unitIds: new Set(), teamLevel: true, label: 'Mortgage Servicing and Deposit Account Services' }
    const said = (modes: typeof OFF) => JSON.parse(requestContext(manager, scope, '2026-10-15', modes, {}, [])).request_data.reviewer_modes
    expect(said(PAUSE)).toEqual({ verdicts_paused: true, limited_to_descriptions: false })
    expect(said(LIMIT)).toEqual({ verdicts_paused: false, limited_to_descriptions: true })
    expect(said(BOTH)).toEqual({ verdicts_paused: true, limited_to_descriptions: true })
    expect(said(OFF)).toEqual({ verdicts_paused: false, limited_to_descriptions: false })
    // The rule itself is fixed: whichever mode the data says is on, the model describes and gives no verdict.
    expect(FIXED_PROMPT).toContain('- While a reviewer mode in request_data is true: describe what changed with ranges, give no verdict label, confidence or recommendation.')
  })
})

describe('govern-6: an answer given under a reviewer mode that has ended says so', () => {
  const limitedVerdict = answer({ answerType: 'verdict', explanation: null, explanationSource: 'rule-based', verdicts: [{ ...card('IL-1042'), assessment: moded(card('IL-1042').assessment, LIMIT) }], notes: [LIMITED_NOTE] })
  const cell: PlaybookCell = { type: 'Coaching', function: 'Customer service', teams: 0, suppressed: true, withdrawn: false, counts: { 'Meaningful improvement': 0, 'No meaningful change': 0, 'Mixed result': 0, Decline: 0 }, tier3: 0, tier2: 0, overlaps: 0 }
  const pausedPlaybook = answer({ answerType: 'playbook', playbook: { outcome: 'all', cells: [cell], minimumTeams: 4 }, notes: [PAUSED_PLAYBOOK_NOTE] })
  const pausedSummary = answer({ answerType: 'summary', notes: [PAUSED_SUMMARY_NOTE] })

  it('says the limit was on when the answer was given, once it is off, and keeps the rest as stored', () => {
    expect(LIMITED_ENDED_NOTE).toBe('Reviewers had limited answers to descriptions when this answer was given. Ask again for the current result.')
    const reopened = withModes(limitedVerdict, OFF)
    expect(reopened).toEqual({ ...limitedVerdict, notes: [LIMITED_ENDED_NOTE] })
    expect(reopened.verdicts).toBe(limitedVerdict.verdicts)
    // While the limit is still on, the answer reads as before.
    expect(withModes(limitedVerdict, LIMIT).notes).toEqual([LIMITED_NOTE])
    // Under the pause alone, the limit has ended and the pause applies.
    const paused = withModes(limitedVerdict, PAUSE)
    expect(paused.notes).toEqual([LIMITED_ENDED_NOTE])
    expect(paused.verdicts[0].assessment.stateLabel).toBe('Verdicts paused by reviewers')
  })

  it('says verdicts were paused when the answer was given, once, after they resume', () => {
    expect(PAUSED_ENDED_NOTE).toBe('Reviewers had paused verdicts when this answer was given. Ask again for the current result.')
    expect(withModes(pausedPlaybook, OFF)).toEqual({ ...pausedPlaybook, notes: [PAUSED_ENDED_NOTE] })
    expect(withModes(pausedSummary, OFF)).toEqual({ ...pausedSummary, notes: [PAUSED_ENDED_NOTE] })
    expect(withModes({ ...pausedSummary, notes: [PAUSED_PLAYBOOK_NOTE, PAUSED_SUMMARY_NOTE] }, OFF).notes).toEqual([PAUSED_ENDED_NOTE])
    // Under the limit alone, the pause has ended.
    expect(withModes(pausedPlaybook, LIMIT).notes).toEqual([PAUSED_ENDED_NOTE])
    // While the pause is still on, the answer reads as before.
    expect(withModes(pausedPlaybook, PAUSE).notes).toEqual([PAUSED_PLAYBOOK_NOTE])
  })

  it('keeps other notes in their place, and returns an answer given under no mode as stored', () => {
    expect(withModes({ ...limitedVerdict, notes: [RULE_BASED_NOTE, LIMITED_NOTE] }, OFF).notes).toEqual([RULE_BASED_NOTE, LIMITED_ENDED_NOTE])
    const plain = answer({ answerType: 'verdict', verdicts: [card('IL-1042')], notes: [RULE_BASED_NOTE] })
    expect(withModes(plain, OFF)).toBe(plain)
  })

  // A result given while only the pause was on is stored with the pause's words on its card and no note (agent.ts assemble).
  const pausedCard = (id: string): AnswerVerdict => ({ ...card(id), assessment: moded(card(id).assessment, PAUSE) })

  it('says verdicts were paused when a result was given under the pause alone, once they resume, for each answer that shows results (agent-2)', () => {
    for (const answerType of ['verdict', 'completion'] as const) {
      const given = answer({ answerType, verdicts: [pausedCard('IL-1042')] })
      expect(given.verdicts[0].assessment, answerType).toMatchObject({ stateLabel: 'Verdicts paused by reviewers', nextStep: 'Continue; reviewers have paused verdicts' })
      // With no mode on, the note says so, and the result reads as it was given.
      const reopened = withModes(given, OFF)
      expect(reopened, answerType).toEqual({ ...given, notes: [PAUSED_ENDED_NOTE] })
      expect(reopened.verdicts, answerType).toBe(given.verdicts)
      // Under the limit alone, the pause has ended and the limit applies.
      expect(withModes(given, LIMIT).notes, answerType).toEqual([PAUSED_ENDED_NOTE, LIMITED_NOTE])
      // While the pause is still on, the answer reads as before.
      expect(withModes(given, PAUSE), answerType).toEqual(given)
      // Once, after the answer's other notes, however many of its results were paused.
      expect(withModes({ ...given, verdicts: [pausedCard('IL-1042'), pausedCard('IL-1043')], notes: [RULE_BASED_NOTE] }, OFF).notes, answerType).toEqual([RULE_BASED_NOTE, PAUSED_ENDED_NOTE])
    }
    // A decline's not-reportable result, which the pause leaves as it is, says nothing of the pause.
    const declined = answer({ answerType: 'decline', verdicts: [pausedCard('IL-1051')], decline: { reason: 'ImpactLoop cannot answer that.', alternative: 'Ask about an intervention on one of your teams.' } })
    expect(declined.verdicts[0].assessment.state).toBe('not-reportable')
    expect(withModes(declined, OFF)).toBe(declined)
  })

  it('says only that the limit had ended for a result given under the limit, alone or with the pause, and keeps one given under no mode as stored (agent-2)', () => {
    expect(withModes(limitedVerdict, OFF).notes).toEqual([LIMITED_ENDED_NOTE])
    // Under both modes, or under the limit alone before this release, a result has the limit's state label and the pause's
    // next step, so the pause's note never comes from its card.
    const a = card('IL-1042').assessment
    const both = moded(a, BOTH)
    expect(both).toEqual({ ...moded(a, PAUSE), stateLabel: 'Descriptive only: reviewers limited answers to descriptions' })
    expect(both).toMatchObject({ paused: true, nextStep: 'Continue; reviewers have paused verdicts' })
    const bothVerdict = answer({ answerType: 'verdict', explanation: null, explanationSource: 'rule-based', verdicts: [{ ...card('IL-1042'), assessment: both }], notes: [LIMITED_NOTE] })
    expect(withModes(bothVerdict, OFF).notes).toEqual([LIMITED_ENDED_NOTE])
    for (const answerType of ['verdict', 'completion'] as const) {
      const plain = answer({ answerType, verdicts: [card('IL-1042')] })
      expect(withModes(plain, OFF), answerType).toBe(plain)
    }
  })
})

describe('govern-7: a measure’s own result in a label’s words is no claim about the result’s label (FR-21, D82)', () => {
  it('passes the reviewer’s accurate correction on Savings Accounts, and still refuses the label said of the team or before its measure (IL-0962)', () => {
    expect(card('IL-0962').assessment).toMatchObject({ label: 'Meaningful improvement', tier: 3, confidence: 'Moderate' })
    const correction = 'For Savings Accounts, workload rebalancing coincided with a meaningful improvement: Q03 rose 0.31 points against similar teams, while voluntary turnover showed no meaningful change. Tier 3, Moderate confidence.'
    expect(checkFor('IL-0962', correction)).toEqual([])
    expect(checkFor('IL-0962', correction.replace('showed no meaningful change', 'did not change meaningfully'))).toEqual([])
    const refused = 'Says "No meaningful change", which the analysis does not give.'
    for (const text of ['Workload rebalancing on Savings Accounts showed no meaningful change.', 'Savings Accounts had no meaningful change in Q03, and voluntary turnover rose.', 'Q03 showed no meaningful change.']) {
      expect(checkFor('IL-0962', text), text).toContain(refused)
    }
  })

  it('passes a mixed result’s improved measure called a meaningful improvement, and refuses it said of the other measure (IL-1008)', () => {
    expect(card('IL-1008').assessment.label).toBe('Mixed result')
    expect(checkFor('IL-1008', "Consumer Lending's Q06 Encourages My Development showed a meaningful improvement while customer satisfaction got worse.")).toEqual([])
    expect(checkFor('IL-1008', 'Customer satisfaction showed a meaningful improvement on Consumer Lending.')).toContain('Says "Meaningful improvement", which the analysis does not give.')
  })

  it('still refuses a negated line result, and a label said of the whole result or the team after a measure (agent-1)', () => {
    // IL-1008: a Mixed result whose Q06 improved. IL-0962: a Meaningful improvement whose voluntary turnover did not change meaningfully.
    for (const text of [
      "Consumer Lending's Q06 Encourages My Development showed no meaningful improvement, while customer satisfaction got worse.",
      "Consumer Lending's Q06 Encourages My Development did not show a meaningful improvement.",
      "Consumer Lending's Q06 Encourages My Development showed a meaningful improvement, so the result for Consumer Lending was a meaningful improvement.",
      'Q06 rose 0.31 points and Consumer Lending had a meaningful improvement.',
    ]) {
      expect(checkFor('IL-1008', text), text).toContain('Says "Meaningful improvement", which the analysis does not give.')
    }
    for (const text of [
      'For Savings Accounts, Q03 rose 0.31 points against similar teams, and voluntary turnover fell 11.7 pp, so the result was no meaningful change.',
      'Voluntary turnover fell 11.7 pp, and overall Savings Accounts saw no meaningful change.',
      'For Savings Accounts, voluntary turnover showed no meaningful change, so workload rebalancing showed no meaningful change.',
    ]) {
      expect(checkFor('IL-0962', text), text).toContain('Says "No meaningful change", which the analysis does not give.')
    }
    // The line's own result said right after it, after a colon or a verb, still passes ("showing": round 3).
    for (const text of ['For Savings Accounts, Q03 rose 0.31 points against similar teams; voluntary turnover: no meaningful change.', 'For Savings Accounts, voluntary turnover had no meaningful change.', 'With voluntary turnover showing no meaningful change, Q03 rose 0.31 points.']) {
      expect(checkFor('IL-0962', text), text).toEqual([])
    }
  })

  it('still refuses a line result said after measures listed together, unless each of their lines has it (agent-1)', () => {
    // Said of every measure listed: Q03 improved on Savings Accounts (IL-0962), and customer satisfaction declined on Consumer Lending (IL-1008).
    for (const text of ['Q03 and voluntary turnover showed no meaningful change.', 'For Savings Accounts, both Q03 and voluntary turnover showed no meaningful change.', 'Q03, as well as voluntary turnover, showed no meaningful change.']) {
      expect(checkFor('IL-0962', text), text).toContain('Says "No meaningful change", which the analysis does not give.')
    }
    expect(checkFor('IL-1008', 'Customer satisfaction and Q06 showed a meaningful improvement.')).toContain('Says "Meaningful improvement", which the analysis does not give.')
    // Measures that are not listed together keep their own results.
    for (const text of ['Q03 rose 0.31 points and voluntary turnover showed no meaningful change.', 'Unlike Q03, voluntary turnover showed no meaningful change.']) {
      expect(checkFor('IL-0962', text), text).toEqual([])
    }
    // When each listed measure's line has that result, it is still their own result.
    const line = (measure: string, direction: string) => ({ measure, estimate: 0, beforeAfter: 0, comparisonChange: null, decimals: 2, direction })
    const same = [{ teamId: 'PP', label: 'Meaningful improvement', lines: [line('Q03', 'no meaningful change'), line('turnover', 'no meaningful change')] }]
    expect(labelsNamed(withoutLineLabels('Q03 and voluntary turnover showed no meaningful change.', same))).toEqual([])
  })

  it('still refuses a measure’s own result carried over to something else, or said apart from the measure (round 3)', () => {
    // IL-1008: customer satisfaction declined. IL-0962: Q03 improved, and the result is a Meaningful improvement.
    expect(checkFor('IL-1008', 'Q06 showed a meaningful improvement, and so did customer satisfaction.')).toContain('Says "Meaningful improvement", which the analysis does not give.')
    for (const text of ['Voluntary turnover showed no meaningful change, and neither did Q03.', 'Apart from voluntary turnover, no meaningful change.', 'Voluntary turnover showed no meaningful change, like the result overall.']) {
      expect(checkFor('IL-0962', text), text).toContain('Says "No meaningful change", which the analysis does not give.')
    }
    // Its own result, with something else said after it, still passes.
    expect(checkFor('IL-0962', 'Voluntary turnover showed no meaningful change, and Q03 rose 0.31 points.')).toEqual([])
  })

  it('still refuses the words under a reviewer mode, whose results have no label', () => {
    expect(checkFor('IL-0962', 'Voluntary turnover showed no meaningful change.', 'verdict', LIMIT)).toContain('Says "No meaningful change", which the analysis does not give.')
  })
})

describe('govern-10: each direction note once', () => {
  // Estate Settlement's recognition routine: productivity rose 4.2 pts (IL-0920).
  const wrong = 'Productivity fell 4.2 pts; productivity was lower than at similar teams.'
  const note = 'Says productivity fell, but the analysis shows it rose (+4.2 pts).'

  it('gives a note found twice in one explanation once, to every caller', () => {
    expect(directionProblems(wrong, answerFacts('verdict', [card('IL-0920')])!.verdicts!)).toEqual([note])
    expect(directionNotes(answer({ answerType: 'verdict', explanation: wrong, verdicts: [card('IL-0920')] }))).toEqual([note])
  })
})

describe('home-5: the model is told the after quarters a result uses', () => {
  it('counts only the after quarters a result uses, and none for a stopped result', () => {
    // Merchant Services's coaching and one-on-ones: four after quarters arrived, one under half the team answered (IL-0932, IL-0942).
    for (const id of ['IL-0932', 'IL-0942']) {
      expect(engine.assess(id).plan.after, id).toHaveLength(4)
      expect(impactFacts(engine, id, OFF).after_quarters_used, id).toBe(3)
    }
    expect(impactFacts(engine, 'IL-1042', OFF).after_quarters_used).toBe(3)
    expect(engine.assess('IL-1055')).toMatchObject({ state: 'stopped', lines: [] })
    expect(impactFacts(engine, 'IL-1055', OFF).after_quarters_used).toBe(0)
    for (const id of engine.interventions.keys()) {
      const a = engine.assess(id)
      const used = impactFacts(engine, id, OFF).after_quarters_used
      expect(used, id).toBe(a.lines[0]?.quartersUsed ?? 0)
      expect(used, id).toBeLessThanOrEqual(a.plan.after.length)
      for (const l of a.lines) expect(l.quartersUsed, id).toBe(used)
    }
  })
})
