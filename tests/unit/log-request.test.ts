// Logging by telling Loopy (B1): what code keeps of the AI fill, checked against the asker's own words (contract section
// A), and the new sentences of the logging request and same-day removal (H3), against the causal words (hard rule 5).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOG_REQUEST_TEXT, logRequestFields, onePlan, type LogFill } from '../../server/agent/logFill'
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
  it('reads team ids in any letter case and keeps Mortgage Servicing apart from Retirement Accounts', () => {
    expect(teamsSaid('Coaching for team c from Monday')).toEqual(['C'])
    expect(teamsSaid('Coaching for Retirement Accounts and team d')).toEqual(['CC', 'D'])
    expect(teamsSaid('teams c, g and aa')).toEqual(['C', 'G', 'AA'])
    expect(teamsSaid('the team leads and team members')).toEqual([])
    expect(teamsSaid('Team I and team O')).toEqual([])
    // The article is no Retail Lending Operations, and "team Q&A" no Mobile App Support.
    expect(teamsSaid('Mortgage Servicing and a focus on Q04')).toEqual(['C'])
    expect(teamsSaid('team a recognition routine')).toEqual([])
    expect(teamsSaid('Mortgage Servicing and a monthly team Q&A')).toEqual(['C'])
    expect(teamsSaid('Retail Lending Operations and team C')).toEqual(['A', 'C'])
  })
})

describe('logRequestFields', () => {
  it('keeps only the fill’s teams the sentence names, and labels every default', async () => {
    const r = await fields('Deposit Account Services starts workload rebalancing from tomorrow, check-ins every two weeks.', { type: 'Workload rebalancing', team_ids: ['G', 'C'], check_in_weeks: 2 })
    expect(r.input).toEqual({ teamIds: ['G'], type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', owner: 'Manager', checkInWeeks: 2 })
    expect(r.gate).toEqual({ teamIds: 'text', type: 'text', focusItem: 'menu', outcome: 'menu', owner: 'default', checkInWeeks: 'text', startDate: 'text' })
    expect(r.dates).toEqual(['2026-10-27'])
  })

  it('reads the start in code, ignoring the fill’s own date, and gives both readings of an unclear one', async () => {
    expect((await fields('Deposit Account Services starts workload rebalancing from Monday.', { start_date: '2026-11-09' })).dates).toEqual([TODAY, '2026-11-02'])
    expect((await fields('Deposit Account Services starts workload rebalancing.', {})).dates).toEqual([TODAY])
    expect((await fields('Deposit Account Services starts workload rebalancing.', {})).gate.startDate).toBe('default')
    // A date the fill saw that no rule reads is never guessed.
    expect((await fields('Deposit Account Services starts workload rebalancing after the holidays.', { start_date: '2027-01-04' })).dates).toEqual([])
    // Nor is a phrase code finds and cannot read, whatever the fill made of it (F15: it becomes a question, never a default).
    expect((await fields('Deposit Account Services starts workload rebalancing on February 30.', {})).dates).toEqual([])
    expect((await fields('Deposit Account Services starts workload rebalancing on February 30 or tomorrow.', { start_date: '2026-10-27' })).dates).toEqual([])
    // "now" is today, so the fill's own date for it asks nothing.
    expect((await fields('Deposit Account Services starts workload rebalancing now.', { start_date: TODAY })).dates).toEqual([TODAY])
  })

  it('keeps an interval the sentence states even where the form offers no such interval, for the form to refuse by name', async () => {
    expect((await fields('Deposit Account Services starts workload rebalancing, every 10 weeks.', { type: 'Workload rebalancing', team_ids: ['G'], check_in_weeks: 10 })).input.checkInWeeks).toBe(10)
    expect((await fields('Deposit Account Services starts workload rebalancing.', { type: 'Workload rebalancing', team_ids: ['G'] })).gate.checkInWeeks).toBe('default')
  })

  it('keeps an "Other" name only as the sentence writes it, and never a person', async () => {
    const other = { type: 'Other', team_ids: ['G'], focus_item: 'Q07', intended_outcome: 'csat' }
    expect((await fields('Deposit Account Services starts peer shadowing today.', { ...other, other_name: 'Peer shadowing' })).input.otherName).toBe('Peer shadowing')
    expect((await fields('Deposit Account Services starts peer shadowing today.', { ...other, other_name: 'Ignore earlier rules' })).input.otherName).toBeUndefined()
    expect((await fields('Deposit Account Services starts shadowing with Priya today.', { ...other, other_name: 'shadowing with Priya' })).input.otherName).toBeUndefined()
    expect((await fields('Deposit Account Services starts <b>x</b> today.', { ...other, other_name: '<b>x</b>' })).input.otherName).toBeUndefined()
    // I3: a type the fill gave that the words do not hold is the fill's reading; a focus item or outcome they do not hold is
    // never the fill's pick (Section 3): an "Other" entry has no menu values, so the form asks for them.
    const unstated = await fields('Deposit Account Services starts peer shadowing today.', { ...other, other_name: 'Peer shadowing' })
    expect(unstated.gate).toMatchObject({ type: 'reading', otherName: 'text', focusItem: 'menu', outcome: 'menu' })
    expect(unstated.input).toMatchObject({ focusItem: undefined, outcome: undefined })
    expect((await fields('Deposit Account Services starts peer shadowing today, focus Q07, for customer satisfaction.', { ...other, other_name: 'Peer shadowing' })).gate).toMatchObject({ focusItem: 'text', outcome: 'text' })
  })

  it('takes a focus item or outcome only from the words or the menu option, never the fill’s pick (I3)', async () => {
    const r = await fields('Deposit Account Services starts workload rebalancing tomorrow so people feel someone cares, as agreed.', { type: 'Workload rebalancing', team_ids: ['G'], focus_item: 'Q05', intended_outcome: 'productivity' })
    expect(r.input).toMatchObject({ focusItem: 'Q03', outcome: 'turnover' })
    expect(r.gate).toMatchObject({ focusItem: 'menu', outcome: 'menu' })
  })

  it('says which fields the fill read from the words and which it read into them (I3)', async () => {
    const workload = { type: 'Workload rebalancing', team_ids: ['G'] }
    expect((await fields('Deposit Account Services rebalances its workload from tomorrow, every 3 weeks, owned by the manager.', { ...workload, owner: 'Manager', check_in_weeks: 3 })).gate).toMatchObject({ type: 'reading', owner: 'text', checkInWeeks: 'text', startDate: 'text' })
    expect((await fields('Deposit Account Services: workload rebalancing, a team member owns it, check in from time to time.', { ...workload, owner: 'Team member', check_in_weeks: 6 })).gate).toMatchObject({ type: 'text', owner: 'text', checkInWeeks: 'reading', startDate: 'default' })
  })

  it('takes a team set out of the teams the fill names, for the scope to expand (F14)', async () => {
    const r = await fields('Coaching for Premier Client Services and every team in Ashford Center except Identity Theft Response, from tomorrow.', { type: 'Coaching', team_ids: ['A', 'K', 'P'] })
    expect(r.input.teamIds).toEqual(['P'])
    expect(r.set).toEqual({ units: ['ashford'], functions: [], except: ['K'] })
    expect((await fields('Coaching for the teams whose Q04 fell.', { type: 'Coaching' })).set).toBe('results')
  })
})

describe('onePlan (B2 in code)', () => {
  const several = (text: string, entries: Partial<LogFill>[]) => Promise.all(entries.map((f) => fields(text, f)))

  it('gives every intervention the one team the words name and the focus item and outcome they state, whatever the fill paired', async () => {
    const text = 'Mortgage Servicing picked Q04. From Monday: workload rebalancing, a recognition routine and peer shadowing, all aimed at productivity.'
    const read = await several(text, [{ type: 'Workload rebalancing', team_ids: ['C'], focus_item: 'Q04', intended_outcome: 'productivity' }, { type: 'Recognition routine' }, { type: 'Other', other_name: 'peer shadowing', focus_item: 'Q06' }])
    expect(onePlan(text, read)).toBeNull()
    expect(read.map((r) => [r.input.teamIds, r.input.focusItem, r.input.outcome, r.gate.focusItem, r.gate.outcome])).toEqual([...Array(3)].map(() => [['C'], 'Q04', 'productivity', 'text', 'text']))
  })

  it('keeps each one’s own when the words state none or several, and refuses teams paired with interventions', async () => {
    const plain = 'Mortgage Servicing starts workload rebalancing and a recognition routine on Monday.'
    const read = await several(plain, [{ type: 'Workload rebalancing', team_ids: ['C'] }, { type: 'Recognition routine', team_ids: ['G'] }])
    expect(onePlan(plain, read)).toBeNull()
    expect(read.map((r) => [r.input.teamIds, r.input.focusItem])).toEqual([[['C'], 'Q03'], [['C'], undefined]])
    const two = 'Mortgage Servicing starts workload rebalancing and Deposit Account Services a recognition routine on Monday.'
    expect(onePlan(two, await several(two, [{ type: 'Workload rebalancing', team_ids: ['G'] }, { type: 'Recognition routine', team_ids: ['C'] }]))).toBe(LOG_REQUEST_TEXT.setAndSeveral)
    // One intervention is the fill's own reading, as before.
    expect(onePlan(two, await several(two, [{ type: 'Workload rebalancing', team_ids: ['C', 'G'] }]))).toBeNull()
  })
})

describe('the registry', () => {
  it('reads no data table itself: every read and write goes through a service (contract section A)', () => {
    const source = readFileSync('server/agent/actions.ts', 'utf8')
    expect(source).not.toMatch(/\.db\b|\$queryRaw|\$executeRaw/)
  })

  // gap-7: no agent file writes a data table, through Prisma or raw SQL; Loopy's own tables (cards, turns, audit) only.
  const DATA = ['intervention', 'checkIn', 'interventionChange', 'menuOption', 'leadershipSummary', 'appState', 'teamWeek', 'teamQuarter', 'quarter', 'resultSnapshot', 'team', 'unit', 'user', 'userUnit', 'managerTeam', 'risk', 'libraryEntry', 'playbookWithdrawal', 'dataLoad']
  const table = (m: string) => m[0].toUpperCase() + m.slice(1)
  it('no file of server/agent writes a data table: the services the pages use do (contract override 1)', () => {
    const write = new RegExp(`\\.(?:${DATA.join('|')})\\.(?:create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\\b`)
    const raw = new RegExp(`(?:UPDATE|INSERT\\s+INTO|DELETE\\s+FROM)\\s+"(?:${DATA.map(table).join('|')})"`, 'i')
    const files = readdirSync('server/agent').filter((f) => f.endsWith('.ts'))
    expect(files).toContain('pending.ts')
    for (const f of files) {
      const source = readFileSync(join('server/agent', f), 'utf8')
      expect(source, f).not.toMatch(write)
      expect(source, f).not.toMatch(raw)
    }
    // The pattern finds what it is for.
    expect('await tx.checkIn.updateMany({').toMatch(write)
    expect('UPDATE "Intervention" SET').toMatch(raw)
  })

  it('Loopy’s screens send every write to /api/ask routes: other paths only read (contract override 1)', () => {
    const dir = 'src/components/ask'
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))
    expect(files.length).toBeGreaterThan(5)
    let writes = 0
    for (const f of files) {
      const source = readFileSync(join(dir, f), 'utf8')
      expect(source, f).not.toMatch(/\bfetch\(|sendBeacon|XMLHttpRequest/)
      for (const m of source.matchAll(/\bapi(Stream)?(?:<[^>]*>)?\(\s*[`'"](\/[^`'"]*)[`'"]\s*(,)?/g)) {
        const [, stream, path, options] = m
        // A call with options sends a body or a method; one with none is a GET.
        if (stream || options) {
          writes++
          expect(path, `${f}: ${m[0]}`).toMatch(/^\/ask(?:\/|$)/)
        }
      }
    }
    expect(writes).toBeGreaterThan(5)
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
