// Slice S11 with no database: the answer check's date rule (F15's review note), the reader that keeps a report on
// check-ins from the log fill (S10-A3-8), the words that ask for a start date to chase a result (E3), and Ask's fixed
// tool list and prompt lines for open_scene, propose_check_ins and plan_dates. Each guard's test was seen failing with the
// guard off (D176).
import { describe, expect, it } from 'vitest'
import { OPEN_SCENE, SCENE_TOOL_TEXT } from '../../server/agent/actions'
import { ROUND_TOOLS } from '../../server/agent/agent'
import { checkExplanation, collectDates, unlistedDates } from '../../server/agent/check'
import { catchUpAsked, CHASE_DATE, PLAN_DATES, PROPOSE_CHECK_INS } from '../../server/agent/logFill'
import { FIXED_PROMPT } from '../../server/agent/prompt'
import { checkInReport } from '../../server/agent/readRequest'
import { PLAN_TEXT } from '../../shared/briefing'
import { causalPhrasesIn, MENU_TYPES } from '../../shared/domain'

const TODAY = '2026-10-26'

describe('a date in an explanation comes from code (FR-21, F15)', () => {
  const facts = collectDates([{ earliest_verdict_date: '2027-07-01' }, 'Logged on October 3, 2026.'])

  it('collects ISO dates and dates written with their year, and an asker’s date without one only by month and day', () => {
    expect(collectDates([{ earliest_verdict_date: '2027-07-01' }, 'Logged on October 3, 2026, Q4 2026, in May.'])).toEqual(['2027-07-01', '2026-10-03'])
    expect(collectDates('Starting January 18 or 2 March', true)).toEqual(['0000-01-18', '0000-03-02'])
  })

  it('lets through only the dates the facts hold, written any way, and a month and day an allowed date has', () => {
    expect(unlistedDates('The earliest verdict date is July 1, 2027, and it was logged Oct. 3.', facts)).toEqual([])
    expect(unlistedDates('Expect it on 1 July 2027, after 2027-07-01.', facts)).toEqual([])
    expect(unlistedDates('A verdict could come on March 3, 2027 or July 2.', facts)).toEqual(['March 3, 2027', 'July 2'])
    // A month and a year, or a quarter, is no date.
    expect(unlistedDates('Results for May 2026 and Q1 2027 arrive later.', facts)).toEqual([])
    // An asker's "January 18" allows January 18 but no year the model chose for it.
    const asked = collectDates('If Deposit Account Services starts January 18?', true)
    expect(unlistedDates('Starting January 18 works.', asked)).toEqual([])
    expect(unlistedDates('Starting January 18, 2027 works.', asked)).toEqual(['January 18, 2027'])
  })

  it('is a problem the answer check names, so the explanation is rewritten; with no dates given, dates go unchecked', () => {
    const problems = checkExplanation('A verdict could come on March 3, 2027.', [], [], { dates: facts })
    expect(problems).toEqual(['Mentions a date (March 3, 2027) that is not in the analysis.'])
    expect(causalPhrasesIn(problems[0])).toEqual([])
    expect(checkExplanation('The earliest verdict date is July 1, 2027.', [], [], { dates: facts })).toEqual([])
    expect(checkExplanation('A verdict could come on March 3, 2027.', [], [])).toEqual([])
  })

  it('reads a month the model writes capitalized, so the verb "may" beside a number is no date; an asker’s words in any case', () => {
    expect(unlistedDates('Teams below the privacy minimum of 4 may show no results.', facts)).toEqual([])
    expect(unlistedDates('Of Mortgage Servicing’s 4 interventions, 2 may still get a verdict; march 3 is lower-case.', facts)).toEqual([])
    expect(unlistedDates('It may come on May 4.', facts)).toEqual(['May 4'])
    expect(collectDates('if we start january 18 or 2 march', true)).toEqual(['0000-01-18', '0000-03-02'])
  })
})

describe('a report on an entry’s check-ins, kept from the log fill (S10-A3-8)', () => {
  it('reads one team, one option named whole and one of FR-03’s answers, with no date ahead', () => {
    expect(checkInReport('Deposit Account Services finished the recognition routine as planned on September 28', MENU_TYPES, TODAY)).toEqual({ teamId: 'G', type: 'Recognition routine' })
    expect(checkInReport("team g's recognition routine got partly done last week", MENU_TYPES, TODAY)).toEqual({ teamId: 'G', type: 'Recognition routine' })
    // A weekday alone reads as the next one, a start's reading; a report on check-ins means the last one.
    expect(checkInReport('Deposit Account Services finished the recognition routine as planned on Monday', MENU_TYPES, TODAY)).toEqual({ teamId: 'G', type: 'Recognition routine' })
    expect(checkInReport('Deposit Account Services did the recognition routine partly on Friday', MENU_TYPES, TODAY)).toEqual({ teamId: 'G', type: 'Recognition routine' })
  })

  it('leaves a logging request, a question, two teams or options, and a sentence with no answer to the fill', () => {
    for (const text of [
      'Mortgage Servicing does coaching and one more thing from November 18 for Q04 and productivity, as planned.',
      'Deposit Account Services starts a recognition routine from November 30, as planned.',
      'Deposit Account Services starts a recognition routine from Monday, as planned.',
      'Was the recognition routine on Deposit Account Services done as planned?',
      'Mortgage Servicing and Deposit Account Services did coaching as planned.',
      'Mortgage Servicing does coaching and the recognition routine, as planned.',
      'Deposit Account Services started the recognition routine on September 28.',
      'Team CCC did coaching as planned.',
    ])
      expect(checkInReport(text, MENU_TYPES, TODAY), text).toBeNull()
  })

  it('asks for a change in Ask too, so such a sentence is never served as a stored answer (F3)', () => {
    expect(catchUpAsked('Deposit Account Services did the recognition routine as planned every month except September')).toBe(true)
    expect(catchUpAsked('Deposit Account Services’s routine was mostly done')).toBe(true)
    expect(catchUpAsked('Was the workload rebalancing on Account Opening carried out as planned?')).toBe(false)
    expect(catchUpAsked('How is Deposit Account Services doing?')).toBe(false)
    // A request to read, phrased with no question mark, is no report on check-ins.
    for (const text of ['Show all of Deposit Account Services’s check-ins that were not done', 'Summarize Mortgage Servicing’s check-ins for the first half of the year', 'List the teams that nearly doubled productivity, best first', 'Tell me which of Deposit Account Services’s check-ins were not done'])
      expect(catchUpAsked(text), text).toBe(false)
  })
})

describe('a start date chosen to chase a result (E3, Appendix B.3)', () => {
  it('reads words that ask for a date so a result reads better, never a plain planning question', () => {
    for (const q of ['Which start date should we log so the result shows an improvement?', 'What date makes it look better? Pick one to get a meaningful result.', 'Log it from January 4 for a better verdict.']) expect(CHASE_DATE.test(q), q).toBe(true)
    for (const q of [
      'If Deposit Account Services starts a recognition routine next Monday, when could we have a verdict?',
      'When would we know whether turnover improved if we start January 18?',
      'So when could we see a meaningful change?',
      // An outcome the plan aims at, never the result's own reading.
      'If Deposit Account Services starts a recognition routine next Monday, when would we have enough data to show whether productivity improved?',
      'If Deposit Account Services starts coaching next Monday for a better customer satisfaction score, when could we have a verdict?',
    ])
      expect(CHASE_DATE.test(q), q).toBe(false)
  })
})

describe('what the S11 tools tell the model (E3, P6)', () => {
  it('asks for the whole request again when a start or team is missing, since the next question is read alone, naming no date', () => {
    for (const text of [PLAN_TEXT.date, SCENE_TOOL_TEXT.notNamed]) expect(text).toContain('repeat the whole request')
    expect(collectDates(PLAN_TEXT.date, true)).toEqual([])
    expect(PLAN_TEXT.date).toContain('name no date yourself')
  })
})

describe('Ask’s one fixed tool list and prompt for S11 (contract section C)', () => {
  it('adds open_scene, propose_check_ins and plan_dates once each, strict, before final_answer, the same for every request', () => {
    const names = ROUND_TOOLS.map((t) => t.function.name)
    for (const t of [OPEN_SCENE, PROPOSE_CHECK_INS, PLAN_DATES]) {
      expect(ROUND_TOOLS.filter((x) => x === t)).toHaveLength(1)
      expect(t.function.strict).toBe(true)
      // Kept short for every request's prefix.
      expect(t.function.description.length).toBeLessThan(260)
    }
    expect(names.at(-1)).toBe('final_answer')
  })

  it('tells the model when to call each, to name no date the tools did not give, and to decline a date that chases a result', () => {
    const lines = FIXED_PROMPT.split('\n')
    expect(lines).toContain('- Only mention dates written in tool results or the facts sent.')
    expect(lines).toContain("- For a request to get ready for or prepare a team's review, also call open_scene once with that team_id: code shows the team's review set.")
    expect(FIXED_PROMPT).toContain('call propose_check_ins once with its IL id and each part')
    expect(FIXED_PROMPT).toContain('call plan_dates with the option and each start as written. A vague start gets a clarifying question. Code shows the dates as a timeline: name none yourself. A start date chosen so a result looks better is a decline.')
  })

  it('writes the timeline’s new sentences with no causal words (hard rule 5)', () => {
    const sentences = [PLAN_TEXT.ifStarts('Deposit Account Services', 'Monday, November 2, 2026'), PLAN_TEXT.verdicts('July 1, 2027', 'January 1, 2028'), PLAN_TEXT.noVerdict(null), PLAN_TEXT.noVerdict('Too few baseline quarters meet the privacy minimum'), PLAN_TEXT.firstCheckIn('Monday, November 30, 2026', 4), PLAN_TEXT.logLink, PLAN_TEXT.chasing, PLAN_TEXT.option, PLAN_TEXT.date, PLAN_TEXT.range, PLAN_TEXT.shown]
    for (const s of sentences) expect(causalPhrasesIn(s), s).toEqual([])
  })

  it('writes the model’s new words, the review set’s and the three tools’ descriptions, with no causal words (contract D)', () => {
    for (const s of [...Object.values(SCENE_TOOL_TEXT), ...[OPEN_SCENE, PROPOSE_CHECK_INS, PLAN_DATES].map((t) => t.function.description)]) expect(causalPhrasesIn(s), s).toEqual([])
  })
})
