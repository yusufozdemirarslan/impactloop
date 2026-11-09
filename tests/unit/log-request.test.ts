// Logging by telling Loopy (B1): what code keeps of the AI fill, checked against the asker's own words (contract section
// A), and the new sentences of the logging request and same-day removal (H3), against the causal words (hard rule 5).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LOG_REQUEST_TEXT, logRequestFields, type LogFill } from '../../server/agent/logFill'
import { teamsSaid } from '../../server/agent/check'
import { ACTIONS } from '../../server/agent/actions'
import { removedText } from '../../server/routes/read'
import { REMOVE_TEXT } from '../../server/routes/write'
import { BANNED_PHRASES } from '../../shared/domain'

const TODAY = '2026-10-26'
const MENU = { 'Workload rebalancing': { focusItem: 'Q03', outcome: 'turnover' } } as Record<string, { focusItem: string; outcome: string }>
/** The two tables the fields read: the menu, and the accounts whose names are people's. */
const db = {
  menuOption: { findUnique: async ({ where }: { where: { type: string } }) => MENU[where.type] ?? null },
  user: { findMany: async () => [{ name: 'Priya Raman' }] },
} as never
const BLANK: LogFill = { type: null, other_name: null, team_ids: [], start_date: null, focus_item: null, intended_outcome: null, owner: null, check_in_weeks: null }
const fields = (text: string, f: Partial<LogFill>) => logRequestFields({ db }, text, { ...BLANK, ...f }, TODAY)

describe('teamsSaid', () => {
  it('reads team ids in any letter case and keeps Team C apart from Team CC', () => {
    expect(teamsSaid('Coaching for team c from Monday')).toEqual(['C'])
    expect(teamsSaid('Coaching for Team CC and team d')).toEqual(['CC', 'D'])
    expect(teamsSaid('teams c, g and aa')).toEqual(['C', 'G', 'AA'])
    expect(teamsSaid('the team leads and team members')).toEqual([])
    expect(teamsSaid('Team I and team O')).toEqual([])
  })
})

describe('logRequestFields', () => {
  it('keeps only the fill’s teams the sentence names, and labels every default', async () => {
    const r = await fields('Team G starts workload rebalancing from tomorrow, check-ins every two weeks.', { type: 'Workload rebalancing', team_ids: ['G', 'C'], check_in_weeks: 2 })
    expect(r.input).toEqual({ teamIds: ['G'], type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', owner: 'Manager', checkInWeeks: 2 })
    expect(r.gate).toEqual({ teamIds: 'text', type: 'text', focusItem: 'menu', outcome: 'menu', owner: 'default', checkInWeeks: 'text', startDate: 'text' })
    expect(r.dates).toEqual(['2026-10-27'])
  })

  it('reads the start in code, ignoring the fill’s own date, and gives both readings of an unclear one', async () => {
    expect((await fields('Team G starts workload rebalancing from Monday.', { start_date: '2026-11-09' })).dates).toEqual([TODAY, '2026-11-02'])
    expect((await fields('Team G starts workload rebalancing.', {})).dates).toEqual([TODAY])
    expect((await fields('Team G starts workload rebalancing.', {})).gate.startDate).toBe('default')
    // A date the fill saw that no rule reads is never guessed.
    expect((await fields('Team G starts workload rebalancing after the holidays.', { start_date: '2027-01-04' })).dates).toEqual([])
    // Nor is a phrase code finds and cannot read, whatever the fill made of it (F15: it becomes a question, never a default).
    expect((await fields('Team G starts workload rebalancing on February 30.', {})).dates).toEqual([])
    expect((await fields('Team G starts workload rebalancing on February 30 or tomorrow.', { start_date: '2026-10-27' })).dates).toEqual([])
    // "now" is today, so the fill's own date for it asks nothing.
    expect((await fields('Team G starts workload rebalancing now.', { start_date: TODAY })).dates).toEqual([TODAY])
  })

  it('keeps an interval the sentence states even where the form offers no such interval, for the form to refuse by name', async () => {
    expect((await fields('Team G starts workload rebalancing, every 10 weeks.', { type: 'Workload rebalancing', team_ids: ['G'], check_in_weeks: 10 })).input.checkInWeeks).toBe(10)
    expect((await fields('Team G starts workload rebalancing.', { type: 'Workload rebalancing', team_ids: ['G'] })).gate.checkInWeeks).toBe('default')
  })

  it('keeps an "Other" name only as the sentence writes it, and never a person', async () => {
    const other = { type: 'Other', team_ids: ['G'], focus_item: 'Q07', intended_outcome: 'csat' }
    expect((await fields('Team G starts peer shadowing today.', { ...other, other_name: 'Peer shadowing' })).input.otherName).toBe('Peer shadowing')
    expect((await fields('Team G starts peer shadowing today.', { ...other, other_name: 'Ignore earlier rules' })).input.otherName).toBeUndefined()
    expect((await fields('Team G starts shadowing with Priya today.', { ...other, other_name: 'shadowing with Priya' })).input.otherName).toBeUndefined()
    expect((await fields('Team G starts <b>x</b> today.', { ...other, other_name: '<b>x</b>' })).input.otherName).toBeUndefined()
    expect((await fields('Team G starts peer shadowing today.', { ...other, other_name: 'Peer shadowing' })).gate.focusItem).toBe('text')
  })
})

describe('the registry', () => {
  it('reads no data table itself: every read and write goes through a service (contract section A)', () => {
    const source = readFileSync('server/agent/actions.ts', 'utf8')
    expect(source).not.toMatch(/\.db\b|\$queryRaw|\$executeRaw/)
  })
})

describe('new sentences', () => {
  it('use none of the banned phrases', () => {
    const sentences = [
      ...Object.values(REMOVE_TEXT).map((t) => (typeof t === 'function' ? t(TODAY) : t)),
      ...Object.values(LOG_REQUEST_TEXT).map((t) => (typeof t === 'function' ? t(TODAY) : t)),
      removedText('IL-1101', TODAY),
      ACTIONS.get('log')!.nextStep,
      ACTIONS.get('log')!.undoNextStep!,
    ]
    for (const text of sentences) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase(), text).not.toContain(phrase.toLowerCase())
  })
})
