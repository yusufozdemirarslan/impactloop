// Automated answer check (FR-07, FR-21, PRD appendix banned phrases): the fixed checks every AI-written
// explanation passes before it is shown. No causal wording, only numbers from the analysis, only teams
// in the answer's scope, at most 80 words, and a label and confidence that match the facts.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { answerFacts, checkExplanation, collectNumbers, directionProblems, isPrivacyProblem, numbersWritten, unlistedNumbers, wordCount, type CheckFacts } from '../../server/agent/check'
import { impactFacts } from '../../server/agent/tools'
import { Engine } from '../../server/analysis/engine'
import type { RawCheckIn, RawIntervention } from '../../server/analysis/types'
import { rawFromCsv } from '../../server/data/load'
import { addDays } from '../../shared/dates'
import { BANNED_PHRASES } from '../../shared/domain'

type Facts = CheckFacts
const check = (text: string, numbers: number[] = [], teams: string[] = [], facts?: Facts) => checkExplanation(text, numbers, teams, facts)
const hasNumber = (set: Set<number>, n: number) => [...set].some((x) => Math.abs(x - n) < 1e-9)
const words = (n: number) => Array.from({ length: n }, () => 'steady').join(' ')

describe('PRD appendix banned phrases (FR-07, FR-21)', () => {
  it('uses the one banned-phrase list from the PRD appendix', () => {
    expect(BANNED_PHRASES).toEqual(['caused', 'proved', 'because of', 'due to', 'led to', 'drove', 'resulted in'])
  })

  const sentences: Record<string, string> = {
    caused: 'The one-on-ones caused the drop in turnover.',
    proved: 'The data proved that the routine works.',
    'because of': 'Turnover fell because of the one-on-ones.',
    'due to': 'The rise in customer satisfaction was due to coaching.',
    'led to': 'Coaching led to higher customer satisfaction.',
    drove: 'The redesign drove absenteeism down.',
    'resulted in': 'The routine resulted in higher productivity.',
  }
  for (const phrase of BANNED_PHRASES) {
    it(`flags "${phrase}" as causal wording`, () => {
      const problems = check(sentences[phrase])
      expect(problems.length).toBeGreaterThan(0)
      expect(problems.some((p) => p.toLowerCase().includes(phrase))).toBe(true)
      expect(problems.some(isPrivacyProblem)).toBe(false)
    })
  }

  it('flags banned phrases in any case and next to punctuation', () => {
    const problems = check('CAUSED. Due to coaching, absenteeism fell; the routine (led to) more.')
    for (const phrase of ['caused', 'due to', 'led to']) expect(problems.some((p) => p.toLowerCase().includes(phrase)), phrase).toBe(true)
  })

  it('does not flag words that merely contain a banned phrase', () => {
    expect(check('Q05 improved after the plan was approved, and the team was called to a review.')).toEqual([])
    expect(check('Customer satisfaction improved; the disapproved plan was revised.')).toEqual([])
  })

  it('accepts the wording the PRD asks for ("coincided with", "consistent with")', () => {
    expect(check('The improvement coincided with the intervention, consistent with the one-on-ones contributing. This is not proof.')).toEqual([])
  })

  it('flags overstated certainty', () => {
    for (const text of ['This proves the routine works.', 'Coaching will definitely help.', 'The redesign certainly helped.', 'We guarantee the result.']) {
      const problems = check(text)
      expect(problems, text).toHaveLength(1)
      expect(isPrivacyProblem(problems[0])).toBe(false)
    }
  })

  it('keeps every rule-based explanation free of banned causal wording and within 80 words (original data and after four added quarters)', () => {
    for (const engine of [new Engine(rawFromCsv()), new Engine(rawFromCsv(['2026Q4', '2027Q1', '2027Q2', '2027Q3']))]) {
      expect(engine.interventions.size).toBeGreaterThan(80)
      for (const iv of engine.interventions.values()) {
        const text = engine.assess(iv.id).explanation
        expect(text.length, iv.id).toBeGreaterThan(0)
        for (const phrase of BANNED_PHRASES) expect(text, `${iv.id}: ${phrase}`).not.toMatch(new RegExp(`\\b${phrase}\\b`, 'i'))
        expect(wordCount(text), iv.id).toBeLessThanOrEqual(80)
      }
    }
  })
})

describe('FR-21 numbers match the analysis', () => {
  it('flags a number that is not in the analysis', () => {
    const problems = check('Turnover fell 54.7 points more than at similar teams.', [0.46, -7.1])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('54.7')
    expect(isPrivacyProblem(problems[0])).toBe(false)
  })

  it('allows analysis numbers rounded to the decimals shown, either sign, and shares as percentages', () => {
    const allowed = [...collectNumbers({ focus: 0.4567, outcome: -7.3612, onTimeShare: 0.9639, productivity: 104.62 })]
    const text = 'Q05 rose 0.46 points (about 0.5), turnover fell 7.4 points (−7.36 against similar teams), 96% of check-ins were on time, and productivity reached 104.6 (about 105).'
    expect(check(text, allowed)).toEqual([])
  })

  it('allows small counts, dates, quarter labels, item ids, intervention ids and tiers without listing them', () => {
    const text = "Over 3 after quarters and 7 similar teams, Q05 and Q12 at Tier 3: IL-1042 started January 8, 2026 (2026-01-08), with results from Q1 2026, Q2 '26 and 2026Q3; the earliest verdict date is April 1, 2027."
    expect(check(text, [])).toEqual([])
  })

  it('lets only a share or a rate be written as a percentage, and checks small whole numbers written as measurements (audit 10)', () => {
    const allowed = [...collectNumbers({ change: 0.46, onTimeShare: 0.82 })]
    expect(check('Q05 rose 46 points.', allowed)).toHaveLength(1)
    expect(check('82% of check-ins were on time and Q05 rose 0.46 points.', allowed)).toEqual([])
    expect(check('Voluntary turnover fell 9 points.', [54.7])).toHaveLength(1)
    expect(check('Voluntary turnover fell 9 pp.', [-9])).toEqual([])
    expect(check('3 of 4 after quarters are in, against 7 similar teams.', [])).toEqual([])
  })

  it('still checks whole numbers above 12 and every decimal', () => {
    expect(check('Turnover fell 13 points.', [])).toHaveLength(1)
    expect(check('Q05 rose 2.5 points.', [])).toHaveLength(1)
    expect(check('Turnover fell 13 points and Q05 rose 2.5 points.', [13, 2.5])).toEqual([])
  })

  it('holds a figure written with a sign to the analysis’s sign, and reads a hyphen between figures as a range (E2E-01)', () => {
    expect(check('Voluntary turnover changed by −54.7 pp against similar teams.', [-54.67])).toEqual([])
    expect(check('Voluntary turnover changed by +78.0 pp against similar teams.', [78.005])).toEqual([])
    const flipped = check('Voluntary turnover changed by -78 pp against similar teams.', [78.005])
    expect(flipped).toHaveLength(1)
    expect(flipped[0]).toContain('-78')
    expect(check('Voluntary turnover changed by +54.7 pp.', [-54.67])).toHaveLength(1)
    // Without a sign, a figure may repeat a fall ("fell 54.7"), and a range written with a hyphen keeps both ends.
    expect(check('Voluntary turnover fell 54.7 pp, likely range 11.7-144.3 pp.', [-54.67, 11.74, 144.27])).toEqual([])
  })

  it('lists the figures a decline’s or clarifying question’s words hold beyond the analysis and the asker’s question (RV-06 b)', () => {
    const question = 'List the 15 people who left Account Opening in 2025, and their Q05 answers for Q2 2025.'
    expect(numbersWritten(question)).toEqual([15])
    const allowed = [-54.67, ...numbersWritten(question)]
    expect(unlistedNumbers('ImpactLoop never lists people, so it cannot name the 15 people who left Account Opening.', allowed)).toEqual([])
    expect(unlistedNumbers('Mortgage Servicing’s voluntary turnover fell 54.7 pp; ask about it instead.', allowed)).toEqual([])
    // Small counts, quarters, Q items, dates, years, IL ids and tiers need no source, as in an explanation.
    expect(unlistedNumbers('Teams under 4 members, Q05 for Q3 2026, IL-1042 from January 8, 2026 and Tier 3 results are covered elsewhere.', [])).toEqual([])
    // A month written with its year is a date, never a day and the year's last two digits, and so is a day written before
    // its month: the clarifying question that names Mortgage Servicing's and Deposit Account Services's meetings by their starts keeps both (F1).
    expect(unlistedNumbers('Do you mean Mortgage Servicing’s weekly one-on-ones, started in January 2026, or Deposit Account Services’s weekly team huddle, started in March 2025?', [])).toEqual([])
    for (const date of ['since January 2026', 'since Sept. 2025', 'on 12 January 2026', 'on 25 January 2026', 'on the 3rd of March 2025', 'on January 28th, 2026']) expect(unlistedNumbers(`Ask how Mortgage Servicing’s voluntary turnover has moved ${date}.`, []), date).toEqual([])
    expect(check('Mortgage Servicing started weekly one-on-ones in January 2026.', [], ['C'])).toEqual([])
    // A figure beside a date is still read, a decimal's last digit before a month too.
    expect(unlistedNumbers('ImpactLoop covers 47 teams since January 2026.', [])).toEqual([47])
    expect(unlistedNumbers('Turnover fell 54.7 March to June.', [])).toEqual([54.7])
    // A figure from nowhere is listed, each time it appears, and one written with a sign must have the analysis's sign.
    expect(unlistedNumbers('ImpactLoop covers 47 teams; ask about any of the 47.', allowed)).toEqual([47, 47])
    expect(unlistedNumbers('Turnover changed by +54.7 pp.', allowed)).toEqual([54.7])
  })
})

describe('FR-21 direction: an explanation never says a change went the other way (E2E-01, B07)', () => {
  const engine = new Engine(rawFromCsv())
  const modes = { pauseVerdicts: false, limitToDescriptions: false }
  const teamOf = (id: string) => engine.interventions.get(id)!.teamId
  const factsOf = (id: string) => answerFacts('verdict', [{ teamId: teamOf(id), assessment: engine.assess(id) }])!
  /** The fixed checks with everything a real answer about the intervention passes them: its numbers, team and facts. */
  const checkFor = (id: string, text: string) => check(text, [...collectNumbers({ assessments: [impactFacts(engine, id, modes)] }), ...collectNumbers(engine.assess(id))], [teamOf(id)], factsOf(id))
  // The answer to "Did workload rebalancing on Card Fraud Detection work?" that a live run stored, and the parity screens once showed.
  const stored =
    'Card Fraud Detection’s workload rebalancing is assessed as a Decline. Q03 Do What I Do Best declined 0.4 points and voluntary turnover declined 78 pp compared with 5 similar teams, consistent with the intervention not helping. Tier: Compared with similar teams. Confidence is Moderate. It was partly carried out. Next step: adjust or discontinue, and discuss with the team.'

  it('flags an explanation that says voluntary turnover declined 78 pp on Card Fraud Detection, where it rose 78 pp (IL-0984)', () => {
    const [turnover] = engine.assess('IL-0984').lines.filter((l) => l.measure === 'turnover')
    expect(turnover.estimate).toBeGreaterThan(77)
    const problems = checkFor('IL-0984', stored)
    expect(problems).toEqual(['Says voluntary turnover fell, but the analysis shows it rose (+78.0 pp).'])
    // A wrong direction is rewritten, never withheld: it is not a privacy problem.
    expect(problems.some(isPrivacyProblem)).toBe(false)
    expect(checkFor('IL-0984', stored.replace('voluntary turnover declined 78 pp', 'voluntary turnover rose 78 pp'))).toEqual([])
    expect(checkFor('IL-0984', engine.assess('IL-0984').explanation)).toEqual([])
  })

  it('reads each measure’s own direction: lower turnover is an improvement, a lower item score is not (IL-1042)', () => {
    const good = "Mortgage Servicing's Q05 rose 0.46 points and voluntary turnover fell 54.7 points more than at 7 similar teams, consistent with the one-on-ones contributing. This is not proof. Confidence is Moderate."
    expect(checkFor('IL-1042', good)).toEqual([])
    expect(checkFor('IL-1042', 'Voluntary turnover improved by 54.7 pp, and Q05 Someone Cares About Me is up 0.46.')).toEqual([])
    expect(checkFor('IL-1042', 'Turnover was 54.7 pp lower than at similar teams.')).toEqual([])
    for (const wrong of ['Voluntary turnover rose 54.7 pp compared with 7 similar teams.', 'Voluntary turnover worsened by 54.7 pp.', 'Turnover was 54.7 pp higher than at similar teams.', 'Q05 fell 0.46 points.']) {
      expect(checkFor('IL-1042', wrong), wrong).toHaveLength(1)
    }
  })

  it('leaves negations, goals, questions and an adjective before a measure alone', () => {
    for (const text of [
      'Voluntary turnover did not rise.',
      'The intended outcome was lower voluntary turnover, and it fell 54.7 pp.',
      'Q05 and lower voluntary turnover coincided with the one-on-ones.',
      'You asked whether turnover rose on Mortgage Servicing.',
      'Turnover was meant to rise.',
    ]) {
      expect(checkFor('IL-1042', text), text).toEqual([])
    }
  })

  it('flags a wrong direction written as a noun before the measure, or with other common verbs (E2E-01)', () => {
    // Card Fraud Detection's voluntary turnover rose 78 pp against similar teams (IL-0984): each names that figure and says it fell.
    for (const wrong of [
      'Card Fraud Detection saw a 78 pp drop in voluntary turnover compared with 5 similar teams.',
      'There was a decline of 78 pp in voluntary turnover against 5 similar teams.',
      'Workload rebalancing coincided with a 78-point reduction in Card Fraud Detection’s voluntary turnover.',
      'Q03 Do What I Do Best declined 0.4 points, and a 78 pp drop in voluntary turnover followed.',
      'Voluntary turnover plunged 78 pp compared with 5 similar teams.',
      'Voluntary turnover eased by 78 pp.',
      'Voluntary turnover was cut by 78 pp.',
    ]) {
      expect(checkFor('IL-0984', wrong), wrong).toEqual(['Says voluntary turnover fell, but the analysis shows it rose (+78.0 pp).'])
    }
    // Mortgage Servicing's voluntary turnover fell 54.7 pp (IL-1042): each says it rose.
    for (const wrong of ['Mortgage Servicing saw a 54.7 pp rise in voluntary turnover.', 'There was an increase of 54.7 pp in voluntary turnover.', 'Voluntary turnover surged 54.7 pp.']) {
      expect(checkFor('IL-1042', wrong), wrong).toEqual(['Says voluntary turnover rose, but the analysis shows it fell (−54.7 pp).'])
    }
    // The same phrases the right way round pass, and so do measures listed with one, and a noun that is negated or a goal.
    for (const right of [
      'Mortgage Servicing saw a 54.7 pp drop in voluntary turnover compared with 7 similar teams.',
      'An improvement in Q05 and voluntary turnover coincided with the one-on-ones.',
      'The one-on-ones aimed at a drop in voluntary turnover, and it fell 54.7 pp.',
      'There was no rise in voluntary turnover.',
    ]) {
      expect(checkFor('IL-1042', right), right).toEqual([])
    }
    expect(checkFor('IL-0984', 'Card Fraud Detection saw a 78 pp rise in voluntary turnover and a drop of 0.4 points in Q03.')).toEqual([])
    // A claim noun that leads into a measure is the measure's, not the team's before it.
    expect(checkFor('IL-1043', 'Credit Card Services saw a decline of 0.6 pts in productivity.')).toEqual(['Says productivity fell, but the analysis shows it rose (+0.6 pts).'])
  })

  it('accepts the before/after or similar teams’ change an explanation names, not only the headline (IL-1044, Small Business Banking)', () => {
    const confounded = 'For Small Business Banking, the work-schedule redesign is assessed as No meaningful change. Absenteeism fell 2.4 pp before vs after, but it fell 2.3 pp at 22 similar teams too, so the difference was -0.1 pp.'
    expect(checkFor('IL-1044', confounded)).toEqual([])
    expect(checkFor('IL-1044', 'Absenteeism rose 2.4 pp before vs after.')).toHaveLength(1)
  })

  it('flags a team said to improve or decline against its verdict label, unless the sentence says by how little (B07)', () => {
    expect(checkFor('IL-1043', 'Credit Card Services improved.')).toEqual(['Says Credit Card Services improved, but its result is No meaningful change.'])
    expect(checkFor('IL-1043', 'Credit Card Services declined.')).toHaveLength(1)
    expect(checkFor('IL-0984', 'Card Fraud Detection improved.')).toEqual(['Says Card Fraud Detection improved, but its result is Decline.'])
    expect(checkFor('IL-1042', 'Mortgage Servicing declined.')).toHaveLength(1)
    for (const text of ['Credit Card Services improved slightly, but not meaningfully.', 'Credit Card Services improved, but no more than similar teams did.', 'Credit Card Services did not improve.', "Credit Card Services's recognition routine is No meaningful change."]) {
      expect(checkFor('IL-1043', text), text).toEqual([])
    }
    // Small Business Banking's absenteeism fell as much at similar teams (change matched similar teams).
    for (const text of ['Small Business Banking improved like similar teams did.', 'Small Business Banking improved on absenteeism, as similar teams did.']) {
      expect(checkFor('IL-1044', text), text).toEqual([])
    }
    expect(checkFor('IL-1042', 'Mortgage Servicing improved more than similar teams.')).toEqual([])
    expect(checkFor('IL-1008', "Consumer Lending's Q06 Encourages My Development improved while customer satisfaction declined, compared with similar teams.")).toEqual([])
  })

  it('keeps every rule-based explanation free of direction problems (original data and after four added quarters)', () => {
    for (const e of [engine, new Engine(rawFromCsv(['2026Q4', '2027Q1', '2027Q2', '2027Q3']))]) {
      for (const iv of e.interventions.values()) {
        const a = e.assess(iv.id)
        const facts = answerFacts('completion', [{ teamId: iv.teamId, assessment: a }])!
        expect(directionProblems(a.explanation, facts.verdicts!), `${iv.id}: ${a.explanation}`).toEqual([])
      }
    }
  })

  it('says a mixed result’s worse measure rose when lower is better, so the rule-based explanation never reads a rise as a fall', () => {
    // A made-up intervention, carried out, assessed as the false-start test assesses one (PRD Section 9): Merchant Services's Q05
    // improved while its voluntary turnover rose against similar teams. No intervention in the data has such a result yet.
    const start = '2025-07-28'
    const iv: RawIntervention = { id: 'IL-made-up', teamId: 'GG', type: 'Weekly one-on-ones', otherName: null, playbookCategory: null, focusItem: 'Q05', outcome: 'turnover', startDate: start, loggedDate: start, owner: 'Manager', checkInWeeks: 4, stoppedDate: null, assessedFocusItem: 'Q05', assessedOutcome: 'turnover', assessedStartDate: start, loggedDuringUse: true }
    const checkIns: RawCheckIn[] = []
    for (let k = 1, due = addDays(start, 28); due < engine.currentDate; k++, due = addDays(due, 28)) checkIns.push({ interventionId: iv.id, number: k, dueDate: due, recordedDate: due, response: 'Done as planned' })
    const a = engine.assessHypothetical(iv, checkIns)
    expect(a.label).toBe('Mixed result')
    expect(a.lines.find((l) => l.measure === 'turnover')!.estimate).toBeGreaterThan(0)
    expect(a.explanation).toContain("Merchant Services's Q05 Someone Cares About Me improved while voluntary turnover rose")
    expect(directionProblems(a.explanation, answerFacts('verdict', [{ teamId: 'GG', assessment: a }])!.verdicts!)).toEqual([])
  })

  it('passes every AI-written explanation stored in the parity fixture, which the Ask screens and the end-to-end tests show', () => {
    const turns: { question: string; answer: string }[] = JSON.parse(readFileSync('tests/parity/fixtures/ask-conversations.json', 'utf8'))
    const written = turns.map((t) => ({ q: t.question, a: JSON.parse(t.answer) })).filter(({ a }) => a.explanationSource === 'ai' && a.explanation)
    expect(written.length).toBeGreaterThan(5)
    for (const { q, a } of written) expect(checkExplanation(a.explanation, a.allowedNumbers, a.allowedTeams, answerFacts(a.answerType, a.verdicts)), q).toEqual([])
  })

  it('checks only verdict and completion answers against results', () => {
    expect(answerFacts('decline', [])).toBeUndefined()
    expect(answerFacts('general', [{ teamId: 'C', assessment: engine.assess('IL-1042') }])).toBeUndefined()
    expect(factsOf('IL-1043')).toMatchObject({ labels: ['No meaningful change'], confidences: ['Moderate'], tiers: [3], verdicts: [{ teamId: 'F', label: 'No meaningful change' }] })
  })
})

describe('FR-17 and FR-21 privacy recheck: teams outside the answer scope', () => {
  it('flags a team outside the scope as a privacy problem', () => {
    const problems = check('Commercial Banking improved more than Mortgage Servicing.', [], ['C'])
    const privacy = problems.filter(isPrivacyProblem)
    expect(privacy).toHaveLength(1)
    expect(privacy[0]).toContain('Commercial Banking')
  })

  it('checks both teams in "Mortgage Servicing and Deposit Account Services"', () => {
    const problems = check('Mortgage Servicing and Deposit Account Services improved.', [], ['C'])
    expect(problems.filter(isPrivacyProblem)).toHaveLength(1)
    expect(problems[0]).toContain('Deposit Account Services')
    expect(check('Mortgage Servicing and Deposit Account Services improved.', [], ['C', 'G'])).toEqual([])
  })

  it('checks every team in a longer list (the PRD itself writes "Mortgage Servicing, Credit Card Services, and Small Business Banking")', () => {
    for (const text of ['Mortgage Servicing, Credit Card Services, and Commercial Banking all started in January.', 'Mortgage Servicing, Credit Card Services and Commercial Banking all started in January.']) {
      const privacy = check(text, [], ['C', 'F']).filter(isPrivacyProblem)
      expect(privacy, text).toHaveLength(1)
      expect(privacy[0]).toContain('Commercial Banking')
    }
  })

  it('treats only team mentions as privacy problems', () => {
    const problems = check(`The routine drove a 54.7 point change. ${words(80)}`, [], ['C'])
    expect(problems.length).toBeGreaterThanOrEqual(3)
    expect(problems.some(isPrivacyProblem)).toBe(false)
  })
})

describe('FR-21 explanations stay within 80 words', () => {
  it('accepts 80 words and flags 81', () => {
    expect(wordCount(words(80))).toBe(80)
    expect(check(words(80))).toEqual([])
    const problems = check(words(81))
    expect(problems).toHaveLength(1)
    expect(isPrivacyProblem(problems[0])).toBe(false)
  })

  it('counts words separated by any whitespace', () => {
    expect(wordCount('  one\ttwo\nthree   four ')).toBe(4)
  })
})

describe('FR-07 and FR-21 label and confidence match the facts', () => {
  it('flags a confidence level the analysis does not give', () => {
    const problems = check('This result has High confidence.', [], [], { confidences: ['Moderate'] })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('High')
    expect(check('This result has Moderate confidence.', [], [], { confidences: ['Moderate'] })).toEqual([])
  })

  it('flags a contradicting confidence written as "Confidence is ..." (the order the rule-based explanations and prompt example use)', () => {
    const problems = check('Confidence is High.', [], [], { confidences: ['Moderate'] })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('High')
  })

  it('flags a verdict label the analysis does not give', () => {
    const facts = { labels: ['No meaningful change'] }
    expect(check('This was a meaningful improvement.', [], [], facts).some((p) => p.includes('Meaningful improvement'))).toBe(true)
    expect(check('This was a Mixed result.', [], [], facts).some((p) => p.includes('Mixed result'))).toBe(true)
    expect(check('Decline on both measures.', [], [], facts).some((p) => p.includes('Decline'))).toBe(true)
  })

  it('does not mistake the verb "declined" for the Decline label', () => {
    expect(check('Absenteeism declined slightly but no more than normal variation.', [], [], { labels: ['No meaningful change'] })).toEqual([])
  })

  it('accepts the label and confidence the analysis gives', () => {
    expect(check('Meaningful improvement at Tier 3, with Moderate confidence.', [], [], { labels: ['Meaningful improvement'], confidences: ['Moderate'] })).toEqual([])
  })

  it('flags any verdict label for a result that has none (below the evidence minimum)', () => {
    expect(check('A meaningful improvement so far.', [], [], { labels: [] }).some((p) => p.includes('Meaningful improvement'))).toBe(true)
  })
})

describe('FR-21 collectNumbers gathers every number an answer may repeat', () => {
  it('collects numbers at any depth, inside strings, array lengths and shares as percentages', () => {
    const set = collectNumbers({
      assessments: [
        {
          change: 0.46,
          likely_range: [0.23, 0.69],
          reasons: ['A survey quarter used had a response rate below 60% (Q1 2026: 52%)', 'Logged 77 days after the start'],
          share: 0.964,
          nested: { deeper: [{ change: -54.7 }, { text: 'fell -7.1 points' }] },
          missing: null,
          flag: true,
          bad: Number.NaN,
          infinite: Number.POSITIVE_INFINITY,
        },
      ],
    })
    for (const n of [0.46, 0.23, 0.69, 60, 52, 77, 0.964, 96.4, -54.7, -7.1, 1, 2]) expect(hasNumber(set, n), String(n)).toBe(true)
    // Only a share or a rate may be written as a percentage, not a change (audit 10).
    expect(hasNumber(set, 46)).toBe(false)
    expect([...set].every(Number.isFinite)).toBe(true)
  })

  it('lets an explanation built from real tool results pass, and catches an invented number (Mortgage Servicing, IL-1042)', () => {
    const truth = JSON.parse(readFileSync('data/ground_truth.json', 'utf8')).decisions.find((d: { decision: string }) => d.decision === 'IL-1042')
    const engine = new Engine(rawFromCsv())
    const facts = impactFacts(engine, 'IL-1042', { pauseVerdicts: false, limitToDescriptions: false })
    expect([facts.label, facts.tier, facts.confidence]).toEqual([truth.expected_verdict, truth.expected_tier, truth.expected_confidence])
    const [focus, outcome] = facts.result_lines
    const similar = engine.assess('IL-1042').comparison!.teams
    const allowed = [...collectNumbers({ assessments: [facts] })]
    const factsCheck = { labels: [facts.label!], confidences: [facts.confidence!] }
    const text = `${facts.team}'s Q05 rose ${focus.change} points and voluntary turnover fell ${Math.abs(outcome.change)} points more than at ${similar} similar teams, consistent with the one-on-ones contributing. This is not proof. Confidence is ${facts.confidence}.`
    expect(check(text, allowed, ['C'], factsCheck)).toEqual([])

    const invented = 41.2
    expect([...allowed].some((a) => Math.abs(Math.abs(a) - invented) < 1)).toBe(false)
    const wrong = text.replace(String(Math.abs(outcome.change)), String(invented))
    const problems = check(wrong, allowed, ['C'], factsCheck)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(String(invented))
  })
})
