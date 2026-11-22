// QA fixes owned by reports (November 6, 2026): Leader Home's units without verdict counts (api-1), the playbook's
// row types for withdrawals (api-9), started totals that would reveal a hidden unit (api-10), the summary wording check
// in every letter case and currency (govern-4) and curly quotes in Home's notice (home-8).
import { describe, expect, it } from 'vitest'
import { Engine } from '../../server/analysis/engine'
import { dashboard, leaderDashboard, playbook, playbookTypes, readSummaryFacts, storeSummaryFacts, summaryFacts, type SummaryFacts } from '../../server/analysis/reports'
import { rawFromCsv } from '../../server/data/load'
import { checkWording, renderSummaryHtml, summaryTeamsNamed, templateWording } from '../../server/routes/summaries'
import { quarterById } from '../../shared/calendar'
import { MENU_TYPES, PLAYBOOK_MIN } from '../../shared/domain'

const FOUR = new Set(['ashford', 'bellmont', 'carrow', 'dunmore'])
const engine = new Engine(rawFromCsv())
const later = new Engine(rawFromCsv(['2026Q4', '2027Q1']))
const SCOPES: [string, string[]][] = [
  ['all four units', [...FOUR]],
  ['Ashford and Bellmont', ['ashford', 'bellmont']],
  ['Carrow and Dunmore', ['carrow', 'dunmore']],
  ['Ashford', ['ashford']],
  ['Bellmont', ['bellmont']],
  ['Carrow', ['carrow']],
  ['Dunmore', ['dunmore']],
]
const shownRows = (f: SummaryFacts) => f.followThrough.reduce((n, u) => n + (u.teams ?? 0), 0)
/** Teams with an intervention started by the quarter's end in these units, leaving out those logged during use. */
function teamsStarted(e: Engine, units: string[], quarterId: string) {
  const { lastDay } = quarterById(quarterId)!
  return new Set([...e.interventions.values()].filter((iv) => units.includes(e.teams.get(iv.teamId)!.unitId) && !iv.loggedDuringUse && iv.startDate <= lastDay).map((iv) => iv.teamId)).size
}
const doc = (f: SummaryFacts) => ({ quarterLabel: f.quarterLabel, units: f.units, status: 'Approved', facts: f, wording: templateWording(f), approvedAt: new Date('2026-10-26T12:00:00Z'), approvedBy: 'Jordan Ellery', createdAt: new Date('2026-10-26T12:00:00Z') })
const lede = (html: string) => /<p class="lede">([^<]*)<\/p>/.exec(html)?.[1]

describe('api-1 Leader Home gives units follow-through only', () => {
  it('sends no verdict count per unit, so no summary headline gives one back by subtraction', () => {
    for (const e of [engine, later]) {
      const home = leaderDashboard(e, FOUR)
      expect(home.units).toHaveLength(4)
      for (const u of home.units) expect(Object.keys(u).sort(), u.unitName).toEqual(['carriedOutShare', 'onTimeShare', 'teams', 'teamsWithInterventions', 'unitId', 'unitName'])
    }
  })
})

describe('api-9 the playbook’s row types', () => {
  it('lists the rows the playbook shows: menu types in order, retired ones included, then other categories', () => {
    expect(playbookTypes(engine)).toEqual([...new Set(playbook(engine, 'all', []).map((c) => c.type))])
    expect(playbookTypes(engine).slice(0, MENU_TYPES.length)).toEqual([...MENU_TYPES])
    expect(playbookTypes(engine)).not.toContain('No such option')
    // A type off today's menu still has its row while the playbook shows one for it.
    const menu = MENU_TYPES.filter((t) => t !== 'Coaching')
    expect(playbookTypes(engine, menu)).toEqual([...new Set(playbook(engine, 'all', [], menu).map((c) => c.type))])
    expect(playbookTypes(engine, menu)).toContain('Coaching')
  })
})

describe('api-10 started totals never reveal a hidden unit (PRD Section 9)', () => {
  it('shows the totals only where, less the shown units, they leave no team or at least 4, in every quarter and scope', () => {
    const problems: string[] = []
    let hidden = 0
    for (const [name, e] of [['original data', engine], ['two quarters added', later]] as const) {
      for (const quarterId of e.panel.quarterIds) {
        for (const [scope, units] of SCOPES) {
          const f = summaryFacts(e, new Set(units), quarterId)
          const all = teamsStarted(e, units, quarterId)
          const where = `${name}, ${quarterId}, ${scope}`
          const rest = all - shownRows(f)
          if (f.startedTeams !== null) {
            if (rest > 0 && rest < PLAYBOOK_MIN) problems.push(`${where}: ${f.startedTeams} teams less the shown units leaves ${rest}`)
            if (f.startedTeams !== all) problems.push(`${where}: ${f.startedTeams} teams shown, ${all} started`)
          } else {
            if (f.started !== null) problems.push(`${where}: interventions shown without their teams`)
            // Hidden only when it must be: fewer than 4 teams in all, or a rest of 1 to 3.
            if (all >= PLAYBOOK_MIN && !(rest > 0 && rest < PLAYBOOK_MIN)) problems.push(`${where}: ${all} teams hidden with a rest of ${rest}`)
            if (all >= PLAYBOOK_MIN) hidden++
          }
        }
      }
    }
    expect(problems).toEqual([])
    expect(hidden).toBeGreaterThan(0)
  })

  it('hides Q3 2025’s totals for the four units, beside Ashford’s hidden row, and keeps Q3 2026’s', () => {
    const q3 = summaryFacts(engine, FOUR, '2025Q3')
    expect(q3.followThrough.map((u) => u.teams)).toEqual([null, 6, 9, 10])
    expect([q3.started, q3.startedTeams]).toEqual([null, null])
    const now = summaryFacts(engine, FOUR, '2026Q3')
    expect([now.started, now.startedTeams]).toEqual([85, 47])
  })

  it('hides the totals in facts stored before the fix, as they are read back, whatever rule they were counted under', () => {
    const q3 = summaryFacts(engine, FOUR, '2025Q3')
    const before = { ...q3, started: 37, startedTeams: 28 }
    expect(28 - shownRows(before)).toBe(3)
    for (const stored of [storeSummaryFacts(before), JSON.stringify(before)]) {
      const read = readSummaryFacts(stored)
      expect([read.started, read.startedTeams]).toEqual([null, null])
      expect(read.followThrough).toEqual(q3.followThrough)
    }
    const now = summaryFacts(engine, FOUR, '2026Q3')
    for (const stored of [storeSummaryFacts(now), JSON.stringify(now)]) expect([readSummaryFacts(stored).started, readSummaryFacts(stored).startedTeams]).toEqual([85, 47])
  })

  it('gives the download a lede that says the totals are hidden, and keeps the other two', () => {
    const q3 = renderSummaryHtml(doc(summaryFacts(engine, FOUR, '2025Q3')))
    expect(lede(q3)).toBe('Ashford Center, Bellmont Center, Carrow Center and Dunmore Center · 48 teams · Interventions started by the end of Q3 2025 (totals hidden to protect small groups), with verdicts as of that quarter')
    expect(q3).not.toMatch(/started on \d+ teams/)
    expect(lede(renderSummaryHtml(doc(summaryFacts(engine, FOUR, '2026Q3'))))).toBe('Ashford Center, Bellmont Center, Carrow Center and Dunmore Center · 48 teams · 85 interventions started on 47 teams by the end of Q3 2026, with verdicts as of that quarter')
    const none = summaryFacts(engine, FOUR, '2026Q3')
    const fewer = { ...none, started: null, startedTeams: null, followThrough: none.followThrough.map((u) => ({ ...u, teams: null, onTimeShare: null, carriedOutShare: null })) }
    expect(lede(renderSummaryHtml(doc(fewer)))).toContain(' · Fewer than 4 teams started an intervention by the end of Q3 2026, with verdicts as of that quarter')
  })
})

describe('govern-4 the summary wording check reads names and money in any form', () => {
  const people = [{ name: 'Priya Raman' }, { name: 'Jordan Ellery' }]
  const s = { db: { user: { findMany: async () => people } } } as unknown as Parameters<typeof checkWording>[0]
  const facts = summaryFacts(engine, FOUR, '2026Q3')
  const problems = (results: string) => checkWording(s, { ...templateWording(facts), results }, facts)

  it('finds a team named in any letter case, joined by a hyphen, or before the word team', () => {
    for (const [text, ids] of [
      ['Retirement Accounts improved.', ['CC']],
      ['team cc improved.', ['CC']],
      ['TEAM CC improved.', ['CC']],
      ['Team-CC improved.', ['CC']],
      ['The CC team improved.', ['CC']],
      ['Teams cc and dd improved.', ['CC', 'DD']],
      ['the A team improved.', ['A']],
      ['team A improved.', ['A']],
      ['TEAM A improved.', ['A']],
      ['cc team improved.', ['CC']],
      ['the uu-team improved.', ['UU']],
    ] as const)
      expect(summaryTeamsNamed(text).sort(), text).toEqual([...ids])
  })

  it('reads ordinary English about teams as naming none', () => {
    for (const text of [
      'Each team chose its own focus this quarter.',
      'Teams and managers decide what to do next, as a team.',
      'A team that logged an intervention saw results.',
      'Each figure covers at least 4 teams and names no team or person.',
      'Every team a manager leads is shown.',
      'The team as a whole improved; no team is named.',
      'Results for 48 teams in four centers.',
      'One team in each unit, per team, my team, US team.',
      'Each team a chance to try it.',
    ])
      expect(summaryTeamsNamed(text), text).toEqual([])
  })

  it('refuses team and person names in other letter cases, and money in euros, pounds or GBP', async () => {
    for (const [results, problem] of [
      ['Recognition routine on team cc coincided with fewer absences.', 'Results: summaries never name a team.'],
      ['Recognition routine on TEAM CC coincided with fewer absences.', 'Results: summaries never name a team.'],
      ['Recognition routine on Team-CC coincided with fewer absences.', 'Results: summaries never name a team.'],
      ['The CC team coincided with fewer absences.', 'Results: summaries never name a team.'],
      ['Teams cc and dd coincided with fewer absences.', 'Results: summaries never name a team.'],
      ['priya raman asked for this summary of the quarter.', 'Results: summaries never name a person.'],
      ['PRIYA RAMAN asked for this summary of the quarter.', 'Results: summaries never name a person.'],
      ['Coaching costs about 7 euros per team.', 'Results: summaries show no money figures.'],
      ['Coaching takes about 8 pounds per team.', 'Results: summaries show no money figures.'],
      ['Coaching takes GBP 8 a team.', 'Results: summaries show no money figures.'],
      ['Coaching takes ¥800 a team.', 'Results: summaries show no money figures.'],
    ])
      expect(await problems(results), results).toContain(problem)
  })

  it('still passes the template’s wording and plain sentences about teams', async () => {
    expect(await checkWording(s, templateWording(facts), facts)).toEqual([])
    for (const results of ['Each team chose its own focus this quarter, and no single result stood out.', 'A team that logged an intervention had its check-ins counted here.']) expect(await problems(results), results).toEqual([])
  })
})

describe('home-8 Home’s notice for an uncategorized entry', () => {
  it('puts Other in curly quotes, as the screen’s own text does (CNT-03, D45)', () => {
    const notices = dashboard(engine, new Set(engine.teams.keys())).notices.filter((n) => n.kind === 'uncategorized')
    expect(notices.length).toBeGreaterThan(0)
    for (const n of notices) expect(n.title).toBe('Uncategorized “Other” entry')
  })
})
