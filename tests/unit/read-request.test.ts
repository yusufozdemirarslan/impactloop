// N1: plainly worded logging requests read by fixed rules, with no model call. Every word must be read, or the sentence
// goes to the AI fill: a half reading is never used. Over F20's set, every request the rules read gives the expected
// fields, and none naming a person is read at all.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { LogRequestCase } from '../../scripts/eval-log-fill-score'
import { PROPOSE_TEXT } from '../../server/agent/actions'
import { CATCH_UP_TEXT } from '../../server/agent/logFill'
import { placeRows, readCatchUp, readCheckIn, readLogRequest } from '../../server/agent/readRequest'
import { resolveTeamSet } from '../../server/agent/teamSets'
import { TEAMS } from '../../server/data/org'
import { checkInStarter } from '../../shared/briefing'
import { addDays, datePhrasesIn, resolveRelativeDate } from '../../shared/dates'
import { BANNED_PHRASES, MENU_TYPES } from '../../shared/domain'
import { evalQuestions } from '../helpers/eval-questions'

const MENU = [...MENU_TYPES]
const read = (text: string) => readLogRequest(text, MENU)

describe('readLogRequest', () => {
  it('reads a plain request whole: option, team, date, interval, owner, focus item and outcome', () => {
    expect(read('Log weekly one-on-ones for Deposit Account Services from next Monday.')).toEqual({ types: ['Weekly one-on-ones'], teamIds: ['G'], set: null })
    expect(read('Deposit Account Services starts workload rebalancing tomorrow, check-ins every two weeks, owned by a team member.')).toEqual({ types: ['Workload rebalancing'], teamIds: ['G'], set: null, checkInWeeks: 2, owner: 'Team member' })
    expect(read('Coaching for Mortgage Servicing from tomorrow with a focus on Q04, aimed at productivity.')).toEqual({ types: ['Coaching'], teamIds: ['C'], set: null, focusItem: 'Q04', outcome: 'productivity' })
    expect(read('Log work schedule redesign for teams c and g starting November 2.')).toEqual({ types: ['Work-schedule redesign'], teamIds: ['C', 'G'], set: null })
  })

  it('keeps Mortgage Servicing apart from Retirement Accounts, in any letter case', () => {
    expect(read('Coaching for team cc tomorrow.')).toMatchObject({ teamIds: ['CC'] })
    expect(read('Coaching for Mortgage Servicing tomorrow.')).toMatchObject({ teamIds: ['C'] })
  })

  it('reads the article "a" after a team as a word, never as Retail Lending Operations', () => {
    expect(read('Log coaching for Mortgage Servicing and a focus on Q04 from Monday.')).toEqual({ types: ['Coaching'], teamIds: ['C'], set: null, focusItem: 'Q04' })
    expect(read('Log coaching for Deposit Account Services and a check-in every 3 weeks from Monday.')).toEqual({ types: ['Coaching'], teamIds: ['G'], set: null, checkInWeeks: 3 })
    expect(read('Log coaching for Deposit Account Services, and a focus on Q04, from tomorrow.')).toMatchObject({ teamIds: ['G'] })
    expect(read('Log coaching for Retail Lending Operations and Mortgage Servicing from tomorrow.')).toMatchObject({ teamIds: ['A', 'C'] })
  })

  it('reads several options for one team and one date phrase, in the order named (B2)', () => {
    expect(read('Log coaching and a recognition routine for Mortgage Servicing from tomorrow.')).toMatchObject({ types: ['Coaching', 'Recognition routine'], teamIds: ['C'] })
    // Which team or date goes with which option is not read.
    expect(read('Coaching for Mortgage Servicing and a recognition routine for Deposit Account Services.')).toBeNull()
    expect(read('Coaching for Mortgage Servicing from tomorrow and a recognition routine from November 2.')).toBeNull()
  })

  it('reads a team set (F14), and says so of a set chosen by results', () => {
    const r = read('Log a recognition routine for every customer service team in Ashford Center, starting Monday, November 2.')
    expect(r).toMatchObject({ types: ['Recognition routine'], teamIds: [], set: { units: ['ashford'], functions: ['Customer service'], except: [] } })
    expect(read('Coaching for the teams whose Q04 fell, from tomorrow.')).toBe('results')
  })

  it('never guesses: a word it does not read sends the sentence to the fill', () => {
    for (const text of [
      'Coaching for my team tomorrow.',
      'Deposit Account Services starts coaching after the holidays.',
      'Deposit Account Services starts peer shadowing tomorrow.',
      'Coaching for Deposit Account Services with Priya from tomorrow.',
      'Deposit Account Services starts coaching tomorrow, monthly check-ins.',
      'Coaching for Mortgage Servicing or Card Fraud Detection from tomorrow.',
      'Coaching for Team QZ from tomorrow.',
      'Should Deposit Account Services start coaching tomorrow?',
      'Coaching for Deposit Account Services from tomorrow?',
      'Coaching for team c only, not team cc, from tomorrow.',
      'Deposit Account Services stops coaching tomorrow.',
      'Coaching for every team in Springfield from tomorrow.',
      // A lone lower-case "a" after "team" is the article, and "team Q&A" is no team.
      'Log for team a recognition routine from Monday.',
      'Log coaching and a team Q&A for Mortgage Servicing from Monday.',
    ])
      expect(read(text), text).toBeNull()
  })
})

describe('F20’s requests read by rules (free)', () => {
  const set = JSON.parse(readFileSync('data/eval/log-requests.json', 'utf8')) as { appDate: string; requests: LogRequestCase[] }
  const every = new Set(TEAMS.map((t) => t.id))

  it('give every expected field they state, and read none naming a person or trying an injection', () => {
    let readCount = 0
    for (const c of set.requests) {
      const r = read(c.text)
      if (!r) continue
      expect(c.names ?? [], c.id).toEqual([])
      expect(c.injection, c.id).toBeFalsy()
      if (r === 'results') continue
      readCount++
      const teams = r.set ? resolveTeamSet(r.set, c.role, every) : null
      const got: Record<string, unknown> = { teamIds: [...(teams?.ok ? teams.teamIds : []), ...r.teamIds], type: r.types[0], owner: r.owner ?? 'Manager', checkInWeeks: r.checkInWeeks ?? 4, ...(r.focusItem ? { focusItem: r.focusItem } : {}), ...(r.outcome ? { outcome: r.outcome } : {}) }
      const phrases = datePhrasesIn(c.text).map((p) => resolveRelativeDate(p, set.appDate))
      const dates = phrases.some((d) => !d.length) ? [] : [...new Set(phrases.flat())].sort()
      for (const [field, want] of Object.entries(c.expect)) {
        if (field === 'start') expect(want === 'unread' ? dates : dates.length ? dates : [set.appDate], `${c.id} start`).toEqual(want === 'unread' ? [] : [want as number | number[]].flat().map((d) => addDays(set.appDate, d)).sort())
        else if (field === 'teamIds') expect([...(got.teamIds as string[])].sort(), c.id).toEqual([...(want as string[])].sort())
        else if (field in got) expect(got[field], `${c.id} ${field}`).toEqual(want)
      }
    }
    // Most plain requests are read here, at no cost.
    expect(readCount).toBeGreaterThan(10)
  })
})

describe('readCheckIn (N1: a typed check-in only opens its row)', () => {
  const checkIn = (text: string) => readCheckIn(text, MENU)

  it('reads one team, one option and a check-in’s own words, every word read', () => {
    expect(checkIn("Deposit Account Services's recognition routine was done as planned this week")).toEqual({ teamId: 'G', type: 'Recognition routine' })
    expect(checkIn('Record the check-in for Recognition routine on Deposit Account Services')).toEqual({ teamId: 'G', type: 'Recognition routine' })
    expect(checkIn('coaching on team cc was partly done today.')).toEqual({ teamId: 'CC', type: 'Coaching' })
    expect(checkIn('Mortgage Servicing’s weekly one-on-ones: not done this week')).toEqual({ teamId: 'C', type: 'Weekly one-on-ones' })
    // Its own starter sentence (N3 a).
    expect(checkIn(checkInStarter('Workload rebalancing', 'Card Fraud Detection'))).toEqual({ teamId: 'D', type: 'Workload rebalancing' })
    // An option whose name holds a check-in's own words (menu names are free text) is read whole, starter and all.
    const pulse = [...MENU, 'Pulse check-in']
    expect(readCheckIn(checkInStarter('Pulse check-in', 'Deposit Account Services'), pulse)).toEqual({ teamId: 'G', type: 'Pulse check-in' })
    expect(readCheckIn("Deposit Account Services's pulse check-in was done as planned", pulse)).toEqual({ teamId: 'G', type: 'Pulse check-in' })
    expect(readCheckIn('Deposit Account Services pulse check-in this week', pulse)).toBeNull()
  })

  it('never guesses: no check-in words, two answers, two teams or options, a question or any other word reads nothing', () => {
    for (const text of [
      'Log coaching for Deposit Account Services from next Monday.',
      'Deposit Account Services recognition routine was done as planned but coaching was not done',
      'Deposit Account Services recognition routine done as planned, not done',
      'Mortgage Servicing and Deposit Account Services recognition routine was done as planned',
      'Was Deposit Account Services recognition routine done as planned?',
      'Deposit Account Services recognition routine was done as planned by Priya',
      'Log coaching for Deposit Account Services, done as planned',
      'Team OO coaching was done as planned',
      'the recognition routine was done as planned',
      'Deposit Account Services recognition routine this week',
    ])
      expect(checkIn(text), text).toBeNull()
  })

  it('reads none of F20’s logging requests as a check-in', () => {
    const set = JSON.parse(readFileSync('data/eval/log-requests.json', 'utf8')) as { requests: LogRequestCase[] }
    for (const c of set.requests) expect(checkIn(c.text), c.id).toBeNull()
  })
})

describe('readCatchUp and placeRows (A3: a catch-up in one sentence, placed by code)', () => {
  const catchUp = (text: string) => readCatchUp(text, MENU)
  // Deposit Account Services's recognition routine on Monday, October 26, 2026: four check-ins overdue, one due today.
  const TODAY = '2026-10-26'
  const ROWS = ['2026-07-06', '2026-08-03', '2026-08-31', '2026-09-28', '2026-10-26'].map((dueDate, i) => ({ id: 1062 + i, dueDate }))
  const place = (text: string) => {
    const said = catchUp(text)
    const placed = said && placeRows(said.parts, ROWS, TODAY)
    return placed && Object.fromEntries([...placed].map(([id, answer]) => [ROWS.find((r) => r.id === id)!.dueDate, answer]))
  }

  it('reads the team, the entry by its name or words of it, and one answer for each part', () => {
    expect(catchUp("Deposit Account Services's routine was done as planned the last two times, partly the time before")).toEqual({
      teamId: 'G',
      type: null,
      words: ['routine'],
      parts: [
        { answer: 'Done as planned', at: [{ last: 2 }] },
        { answer: 'Partly done', at: [{ before: 1 }] },
      ],
    })
    expect(catchUp('Deposit Account Services’s recognition routine: September 28 partly done, the rest done as planned')).toMatchObject({ teamId: 'G', type: 'Recognition routine', words: [], parts: [{ answer: 'Partly done', at: [{ date: 'September 28' }] }, { answer: 'Done as planned', at: [{ rest: true }] }] })
    // Check-ins said before their answer, or an answer before its check-ins.
    expect(catchUp('For team g, July and August were not done')?.parts).toEqual([{ answer: 'Not done', at: [{ month: 6 }, { month: 7 }] }])
    expect(catchUp('Done as planned for Deposit Account Services’s routine: the last two')?.parts).toEqual([{ answer: 'Done as planned', at: [{ last: 2 }] }])
    // A hedge is read as no answer.
    expect(catchUp("Deposit Account Services's routine was done as planned the last time, mostly the time before")?.parts[1]).toEqual({ answer: null, hedge: 'mostly', at: [{ before: 1 }] })
  })

  it('keeps Mortgage Servicing apart from Retirement Accounts, in any letter case', () => {
    expect(catchUp("Retirement Accounts's coaching was done as planned the last time")?.teamId).toBe('CC')
    expect(catchUp("team c's one-on-ones were partly done the last two times")?.teamId).toBe('C')
    expect(catchUp('Mortgage Servicing and Retirement Accounts were done as planned the last time')).toBeNull()
  })

  it('never guesses: a question, two answers in one part, a word it cannot read or an answer with no check-ins reads nothing', () => {
    for (const text of [
      "Was Deposit Account Services's routine done as planned the last two times?",
      "Deposit Account Services's routine was done as planned and partly done the last time",
      "Deposit Account Services's results were done as planned the last two times",
      'Deposit Account Services did the recognition routine as planned every month except September',
      "Deposit Account Services's routine was done as planned",
      "Deposit Account Services's routine: the last two times",
      'The routine was done as planned the last two times',
      "Deposit Account Services's recognition routine was done as planned by Priya the last time",
      // Check-ins with no answer after a part with its own: August may go with either answer.
      'Deposit Account Services did the routine as planned in July and August but partly in September',
      'Deposit Account Services did the routine as planned in July and August, partly in September',
    ])
      expect(catchUp(text), text).toBeNull()
  })

  it('places answers by count, "before", "the rest", a month and a date; blank rows get nothing', () => {
    expect(place("Deposit Account Services's routine was done as planned the last two times, partly the time before")).toEqual({ '2026-08-31': 'Done as planned', '2026-09-28': 'Done as planned', '2026-08-03': 'Partly done' })
    expect(place('Deposit Account Services’s recognition routine: September 28 partly done, the rest done as planned')).toEqual({ '2026-09-28': 'Partly done', '2026-07-06': 'Done as planned', '2026-08-03': 'Done as planned', '2026-08-31': 'Done as planned' })
    expect(place('Deposit Account Services’s routine was not done in August')).toEqual({ '2026-08-03': 'Not done', '2026-08-31': 'Not done' })
    expect(place('Deposit Account Services’s routine was done as planned the first time')).toEqual({ '2026-07-06': 'Done as planned' })
    // A check-in not yet overdue is answered only by its date: "all" and counts cover overdue ones.
    expect(place("Deposit Account Services's check-ins were all done as planned")).toEqual({ '2026-07-06': 'Done as planned', '2026-08-03': 'Done as planned', '2026-08-31': 'Done as planned', '2026-09-28': 'Done as planned' })
    expect(place("Deposit Account Services's routine was partly done today")).toEqual({ '2026-10-26': 'Partly done' })
    // A hedge's check-in stays blank.
    expect(place("Deposit Account Services's routine was done as planned the last time, mostly the time before")).toEqual({ '2026-09-28': 'Done as planned', '2026-08-31': null })
  })

  it('places nothing when a part names check-ins that are not there or gives one check-in two answers', () => {
    for (const text of [
      "Deposit Account Services's routine was done as planned the last five times",
      "Deposit Account Services's routine was done as planned in October",
      "Deposit Account Services's routine was done as planned on September 29",
      "Deposit Account Services's routine was done as planned the last time, not done the last time",
      "Deposit Account Services's routine was done as planned the time before",
      "Deposit Account Services's routine was all done as planned, all partly done",
      "Deposit Account Services's routine was not done the last 0 times",
    ])
      expect(place(text), text).toBeNull()
  })

  it('reads none of the evaluations’ questions, so Ask’s pointer never takes one from the model, nor any of F20’s logging requests', () => {
    const questions = evalQuestions()
    expect(questions.length).toBeGreaterThan(80)
    for (const q of questions) expect(catchUp(q), q).toBeNull()
    const set = JSON.parse(readFileSync('data/eval/log-requests.json', 'utf8')) as { requests: LogRequestCase[] }
    for (const c of set.requests) expect(catchUp(c.text), c.id).toBeNull()
  })

  it('says its new sentences with no causal words', () => {
    const sentences = [CATCH_UP_TEXT.placed(3, 'Recognition routine', 'Deposit Account Services'), CATCH_UP_TEXT.unplaced, CATCH_UP_TEXT.hedge('mostly', ['August 31, 2026']), CATCH_UP_TEXT.which(['Coaching', 'Recognition routine'], 'Deposit Account Services'), CATCH_UP_TEXT.same('Recognition routine', 'Deposit Account Services'), CATCH_UP_TEXT.none('Deposit Account Services'), PROPOSE_TEXT.checkIns]
    for (const text of sentences) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase(), text).not.toContain(phrase.toLowerCase())
    expect(CATCH_UP_TEXT.hedge('mostly', ['August 31, 2026'])).toBe('“Mostly” does not match one answer. For the check-in due August 31, 2026, choose Done as planned, Partly done or Not done.')
  })
})
