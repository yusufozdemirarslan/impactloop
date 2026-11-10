// F14: a team set named in the asker's words ("every customer service team in Ashford Center") is read by code and
// expanded with the organization within the asker's scope, in name order: never by results or likeness (FR-04, FR-06,
// D48), never over 30 teams (refused with the count, never cut), never for a manager, and Team C apart from Team CC.
import { describe, expect, it } from 'vitest'
import { resolveTeamSet, TEAM_SET_TEXT, teamSetSaid } from '../../server/agent/teamSets'
import { TEAMS } from '../../server/data/org'
import { BANNED_PHRASES } from '../../shared/domain'

const EVERY = new Set(TEAMS.map((t) => t.id))
/** The second HR business partner's sites, Carrow and Dunmore. */
const CARROW_DUNMORE = new Set(TEAMS.filter((t) => t.unitId === 'carrow' || t.unitId === 'dunmore').map((t) => t.id))
function teams(text: string, scope = EVERY, role: 'hrbp' | 'manager' = 'hrbp') {
  const said = teamSetSaid(text)
  if (!said || said === 'results') return said
  return resolveTeamSet(said.set, role, scope)
}
const ok = (teamIds: string[]) => ({ ok: true, teamIds })

describe('teamSetSaid and resolveTeamSet', () => {
  it('expands a site and a function, a site, a department and several sites, in name order', () => {
    expect(teams('Log a recognition routine for every customer service team in Ashford Center, starting Monday.')).toEqual(ok(['A', 'B', 'C', 'E', 'F', 'G', 'H', 'J', 'L', 'M']))
    expect(teams('Coaching for all teams in Ashford')).toEqual(ok(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M']))
    expect(teams('coaching for every team in ashford customer service')).toEqual(ok(['A', 'B', 'C', 'E', 'F', 'G', 'H', 'J', 'L', 'M']))
    expect(teams('Coaching for every card disputes and fraud team in Bellmont and Carrow Center')).toEqual(ok(['KK', 'LL', 'MM', 'N', 'U', 'Y', 'Z'].sort((a, b) => `Team ${a}`.localeCompare(`Team ${b}`, 'en', { numeric: true }))))
  })

  it('leaves out only the teams the asker names, and keeps Team C apart from Team CC', () => {
    expect(teams('Coaching for every team in Ashford Center except Team K and Team D')).toEqual(ok(['A', 'B', 'C', 'E', 'F', 'G', 'H', 'J', 'L', 'M']))
    // Team CC is in Carrow, so leaving it out takes nothing from Ashford, and Team C stays.
    expect(teams('Coaching for every team in Ashford Center except team cc')).toEqual(ok(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M']))
    expect((teams('Coaching for every team in Carrow except Team C') as { teamIds: string[] }).teamIds).toContain('CC')
    // A team it does not know, or a stray word, is never read as one to leave out.
    expect(teamSetSaid('Coaching for every team in Ashford except Team QZ')).toBeNull()
    expect(teamSetSaid('Coaching for every team in Ashford except Team K and a few more')).toBeNull()
  })

  it('stays inside the asker’s scope', () => {
    expect(teams('Coaching for every team in Ashford Center', CARROW_DUNMORE)).toEqual(ok([]))
    expect(teams('Coaching for every customer service team I cover', CARROW_DUNMORE)).toEqual(ok(['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG', 'HH', 'JJ', 'NN', 'PP', 'QQ', 'RR', 'SS', 'TT', 'UU', 'VV', 'WW']))
  })

  it('refuses a set over 30 teams with its count, never cutting it, and takes one of exactly 30', () => {
    expect(teams('Coaching for every customer service team I cover')).toEqual({ ok: false, error: TEAM_SET_TEXT.tooMany(36) })
    expect(teams('Coaching for every team')).toEqual({ ok: false, error: TEAM_SET_TEXT.tooMany(48) })
    const thirty = teams('Coaching for every team in Ashford, Bellmont and Carrow except Teams AA, BB, CC, DD, EE and FF') as { ok: true; teamIds: string[] }
    expect(thirty.teamIds).toHaveLength(30)
    expect(teams('Coaching for every team in Ashford, Bellmont and Carrow except Teams AA, BB, CC, DD and EE')).toEqual({ ok: false, error: TEAM_SET_TEXT.tooMany(31) })
  })

  it('never resolves a set for a manager', () => {
    expect(teams('Coaching for every team I cover', new Set(['C', 'G']), 'manager')).toEqual({ ok: false, error: 'Log one team at a time.' })
  })

  it('refuses a set chosen by results or likeness', () => {
    for (const text of ['Coaching for the teams whose Q04 fell.', 'Coaching for teams similar to Team C.', 'Log it for the best-scoring teams too.', 'Coaching for Team C and teams like it.', 'Coaching for the teams with the lowest engagement.', 'Coaching for every team with low scores.', 'Coaching for each customer service team whose engagement fell.'])
      expect(teamSetSaid(text), text).toBe('results')
  })

  it('reads no set in a sentence that names none', () => {
    for (const text of [
      'Weekly one-on-ones with every team member from Monday.',
      'Coaching for each team’s lead.',
      'Coaching for Team C and Team G.',
      'Coaching for every team in Springfield.',
      // "team" naming something else: every team meeting is no set of teams.
      'Log coaching for Team C, discussed at every team meeting, from Monday.',
      'Team G will share wins at every team meeting, starting Monday.',
      'Coaching for Team G in each team huddle.',
      'Coaching for Team C toward all team goals.',
      'Team C reviews it on every team call.',
      'Team C covers it in all team stand-ups.',
      // A team named by id and described is chosen by name, not by results.
      'Team G is a team with low morale; coaching starts Monday.',
      'Team C, a team with high turnover, starts workload rebalancing on Monday.',
      'Coaching for Team G, the team that wants better engagement.',
    ])
      expect(teamSetSaid(text), text).toBeNull()
  })

  it('reads no set whose teams left out or offered instead it cannot read whole', () => {
    for (const text of [
      'Log coaching for every team in Ashford, not Team K, from Monday.',
      'Log coaching for every team in Ashford without Team K from Monday.',
      'Log coaching for every team in Ashford but not Team K or Team D from Monday.',
      'Log coaching for every team in Ashford except the Team K from Monday.',
      'Log coaching for every team in Ashford from Monday, or Team P.',
    ])
      expect(teamSetSaid(text), text).toBeNull()
    // A set and its date, read whole.
    expect(teams('Log coaching for every team in Ashford except Team K from Monday, not Tuesday.')).toEqual(ok(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'L', 'M']))
    expect(teams('Coaching for every team from Monday')).toEqual({ ok: false, error: TEAM_SET_TEXT.tooMany(48) })
  })

  it('says its refusals without the banned phrases', () => {
    for (const text of [TEAM_SET_TEXT.byResults, TEAM_SET_TEXT.tooMany(36)]) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase()).not.toContain(phrase.toLowerCase())
  })
})
