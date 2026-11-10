// N1: plainly worded logging requests read by fixed rules, with no model call. Every word must be read, or the sentence
// goes to the AI fill: a half reading is never used. Over F20's set, every request the rules read gives the expected
// fields, and none naming a person is read at all.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { LogRequestCase } from '../../scripts/eval-log-fill-score'
import { readCheckIn, readLogRequest } from '../../server/agent/readRequest'
import { resolveTeamSet } from '../../server/agent/teamSets'
import { TEAMS } from '../../server/data/org'
import { checkInStarter } from '../../shared/briefing'
import { addDays, datePhrasesIn, resolveRelativeDate } from '../../shared/dates'
import { MENU_TYPES } from '../../shared/domain'

const MENU = [...MENU_TYPES]
const read = (text: string) => readLogRequest(text, MENU)

describe('readLogRequest', () => {
  it('reads a plain request whole: option, team, date, interval, owner, focus item and outcome', () => {
    expect(read('Log weekly one-on-ones for Team G from next Monday.')).toEqual({ types: ['Weekly one-on-ones'], teamIds: ['G'], set: null })
    expect(read('Team G starts workload rebalancing tomorrow, check-ins every two weeks, owned by a team member.')).toEqual({ types: ['Workload rebalancing'], teamIds: ['G'], set: null, checkInWeeks: 2, owner: 'Team member' })
    expect(read('Coaching for Team C from tomorrow with a focus on Q04, aimed at productivity.')).toEqual({ types: ['Coaching'], teamIds: ['C'], set: null, focusItem: 'Q04', outcome: 'productivity' })
    expect(read('Log work schedule redesign for teams c and g starting November 2.')).toEqual({ types: ['Work-schedule redesign'], teamIds: ['C', 'G'], set: null })
  })

  it('keeps Team C apart from Team CC, in any letter case', () => {
    expect(read('Coaching for team cc tomorrow.')).toMatchObject({ teamIds: ['CC'] })
    expect(read('Coaching for Team C tomorrow.')).toMatchObject({ teamIds: ['C'] })
  })

  it('reads the article "a" after a team as a word, never as Team A', () => {
    expect(read('Log coaching for Team C and a focus on Q04 from Monday.')).toEqual({ types: ['Coaching'], teamIds: ['C'], set: null, focusItem: 'Q04' })
    expect(read('Log coaching for Team G and a check-in every 3 weeks from Monday.')).toEqual({ types: ['Coaching'], teamIds: ['G'], set: null, checkInWeeks: 3 })
    expect(read('Log coaching for Team G, and a focus on Q04, from tomorrow.')).toMatchObject({ teamIds: ['G'] })
    expect(read('Log coaching for Team A and Team C from tomorrow.')).toMatchObject({ teamIds: ['A', 'C'] })
  })

  it('reads several options for one team and one date phrase, in the order named (B2)', () => {
    expect(read('Log coaching and a recognition routine for Team C from tomorrow.')).toMatchObject({ types: ['Coaching', 'Recognition routine'], teamIds: ['C'] })
    // Which team or date goes with which option is not read.
    expect(read('Coaching for Team C and a recognition routine for Team G.')).toBeNull()
    expect(read('Coaching for Team C from tomorrow and a recognition routine from November 2.')).toBeNull()
  })

  it('reads a team set (F14), and says so of a set chosen by results', () => {
    const r = read('Log a recognition routine for every customer service team in Ashford Center, starting Monday, November 2.')
    expect(r).toMatchObject({ types: ['Recognition routine'], teamIds: [], set: { units: ['ashford'], functions: ['Customer service'], except: [] } })
    expect(read('Coaching for the teams whose Q04 fell, from tomorrow.')).toBe('results')
  })

  it('never guesses: a word it does not read sends the sentence to the fill', () => {
    for (const text of [
      'Coaching for my team tomorrow.',
      'Team G starts coaching after the holidays.',
      'Team G starts peer shadowing tomorrow.',
      'Coaching for Team G with Priya from tomorrow.',
      'Team G starts coaching tomorrow, monthly check-ins.',
      'Coaching for Team C or Team D from tomorrow.',
      'Coaching for Team QZ from tomorrow.',
      'Should Team G start coaching tomorrow?',
      'Coaching for Team G from tomorrow?',
      'Coaching for team c only, not team cc, from tomorrow.',
      'Team G stops coaching tomorrow.',
      'Coaching for every team in Springfield from tomorrow.',
      // A lone lower-case "a" after "team" is the article, and "team Q&A" is no team.
      'Log for team a recognition routine from Monday.',
      'Log coaching and a team Q&A for Team C from Monday.',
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
    expect(checkIn("Team G's recognition routine was done as planned this week")).toEqual({ teamId: 'G', type: 'Recognition routine' })
    expect(checkIn('Record the check-in for Recognition routine on Team G')).toEqual({ teamId: 'G', type: 'Recognition routine' })
    expect(checkIn('coaching on team cc was partly done today.')).toEqual({ teamId: 'CC', type: 'Coaching' })
    expect(checkIn('Team C’s weekly one-on-ones: not done this week')).toEqual({ teamId: 'C', type: 'Weekly one-on-ones' })
    // Its own starter sentence (N3 a).
    expect(checkIn(checkInStarter('Workload rebalancing', 'Team D'))).toEqual({ teamId: 'D', type: 'Workload rebalancing' })
    // An option whose name holds a check-in's own words (menu names are free text) is read whole, starter and all.
    const pulse = [...MENU, 'Pulse check-in']
    expect(readCheckIn(checkInStarter('Pulse check-in', 'Team G'), pulse)).toEqual({ teamId: 'G', type: 'Pulse check-in' })
    expect(readCheckIn("Team G's pulse check-in was done as planned", pulse)).toEqual({ teamId: 'G', type: 'Pulse check-in' })
    expect(readCheckIn('Team G pulse check-in this week', pulse)).toBeNull()
  })

  it('never guesses: no check-in words, two answers, two teams or options, a question or any other word reads nothing', () => {
    for (const text of [
      'Log coaching for Team G from next Monday.',
      'Team G recognition routine was done as planned but coaching was not done',
      'Team G recognition routine done as planned, not done',
      'Team C and Team G recognition routine was done as planned',
      'Was Team G recognition routine done as planned?',
      'Team G recognition routine was done as planned by Priya',
      'Log coaching for Team G, done as planned',
      'Team OO coaching was done as planned',
      'the recognition routine was done as planned',
      'Team G recognition routine this week',
    ])
      expect(checkIn(text), text).toBeNull()
  })

  it('reads none of F20’s logging requests as a check-in', () => {
    const set = JSON.parse(readFileSync('data/eval/log-requests.json', 'utf8')) as { requests: LogRequestCase[] }
    for (const c of set.requests) expect(checkIn(c.text), c.id).toBeNull()
  })
})
