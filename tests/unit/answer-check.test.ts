// Automated answer check (FR-07, FR-21, PRD appendix banned phrases): the fixed checks every AI-written
// explanation passes before it is shown. No causal wording, only numbers from the analysis, only teams
// in the answer's scope, at most 80 words, and a label and confidence that match the facts.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkExplanation, collectNumbers, isPrivacyProblem, wordCount } from '../../server/agent/check'
import { impactFacts } from '../../server/agent/tools'
import { Engine } from '../../server/analysis/engine'
import { rawFromCsv } from '../../server/data/load'
import { BANNED_PHRASES } from '../../shared/domain'

type Facts = { labels?: string[]; confidences?: string[] }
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

  it('still checks whole numbers above 12 and every decimal', () => {
    expect(check('Turnover fell 13 points.', [])).toHaveLength(1)
    expect(check('Q05 rose 2.5 points.', [])).toHaveLength(1)
    expect(check('Turnover fell 13 points and Q05 rose 2.5 points.', [13, 2.5])).toEqual([])
  })
})

describe('FR-17 and FR-21 privacy recheck: teams outside the answer scope', () => {
  it('flags a team outside the scope as a privacy problem', () => {
    const problems = check('Team AA improved more than Team C.', [], ['C'])
    const privacy = problems.filter(isPrivacyProblem)
    expect(privacy).toHaveLength(1)
    expect(privacy[0]).toContain('AA')
  })

  it('checks both teams in "Teams C and G"', () => {
    const problems = check('Teams C and G improved.', [], ['C'])
    expect(problems.filter(isPrivacyProblem)).toHaveLength(1)
    expect(problems[0]).toContain('G')
    expect(check('Teams C and G improved.', [], ['C', 'G'])).toEqual([])
  })

  it('checks every team in a longer list (the PRD itself writes "Teams C, F, and H")', () => {
    for (const text of ['Teams C, F, and AA all started in January.', 'Teams C, F and AA all started in January.']) {
      const privacy = check(text, [], ['C', 'F']).filter(isPrivacyProblem)
      expect(privacy, text).toHaveLength(1)
      expect(privacy[0]).toContain('AA')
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
    for (const n of [0.46, 46, 0.23, 0.69, 60, 52, 77, 0.964, 96.4, -54.7, -7.1, 1, 2]) expect(hasNumber(set, n), String(n)).toBe(true)
    expect([...set].every(Number.isFinite)).toBe(true)
  })

  it('lets an explanation built from real tool results pass, and catches an invented number (Team C, IL-1042)', () => {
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
