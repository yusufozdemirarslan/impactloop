// Team search on Interventions, Team results and the Log team picker, and the screen a filtered link
// belongs to (Home checks access before linking to it).
import { describe, expect, it } from 'vitest'
import { screenForPath } from '../../shared/access'
import { teamMatches } from '../../src/lib/search'

const TEAMS = ['Team A', 'Team C', 'Team CC', 'Team G', 'Team T', 'Team TT', 'Team VV']
const found = (q: string) => TEAMS.filter((t) => teamMatches(t, q))

describe('team search', () => {
  it('finds a team by its letter or its full name, in any case', () => {
    expect(found('c')).toEqual(['Team C', 'Team CC'])
    expect(found('C')).toEqual(['Team C', 'Team CC'])
    expect(found('Team C')).toEqual(['Team C', 'Team CC'])
    expect(found('  team   cc ')).toEqual(['Team CC'])
    expect(found('t')).toEqual(['Team T', 'Team TT'])
  })

  it('keeps every team while the search is empty or "Team" is still being typed', () => {
    for (const q of ['', ' ', 'Te', 'tea', 'Team', 'team ']) expect(found(q), JSON.stringify(q)).toEqual(TEAMS)
  })

  it('only narrows the list, keeping its order', () => {
    expect(found('x')).toEqual([])
    expect(found('v')).toEqual(['Team VV'])
  })
})

describe('screen of a filtered link', () => {
  it('ignores the query string', () => {
    expect(screenForPath('/check-ins?intervention=IL-1050')).toBe('checkins')
    expect(screenForPath('/interventions?result=Meaningful%20improvement')).toBe('interventions')
    expect(screenForPath('/menu#other')).toBe('menu')
    expect(screenForPath('/nope?x=1')).toBeNull()
  })
})
