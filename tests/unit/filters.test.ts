// Team search on Interventions, Team results and the Log team picker, and the screen a filtered link
// belongs to (Home checks access before linking to it).
import { describe, expect, it } from 'vitest'
import { screenForPath } from '../../shared/access'
import { teamMatches } from '../../src/lib/search'

const TEAMS = ['Retail Lending Operations', 'Mortgage Servicing', 'Retirement Accounts', 'Deposit Account Services', 'Bill Pay Support', 'Safe Deposit Services', 'Credit Limit Services']
const found = (q: string) => TEAMS.filter((t) => teamMatches(t, q))

describe('team search', () => {
  it('finds a team from the start of any word of its name, in any case', () => {
    expect(found('m')).toEqual(['Mortgage Servicing'])
    expect(found('SERV')).toEqual(['Mortgage Servicing', 'Deposit Account Services', 'Safe Deposit Services', 'Credit Limit Services'])
    expect(found('  deposit   account ')).toEqual(['Deposit Account Services'])
    expect(found('Mortgage Servicing')).toEqual(['Mortgage Servicing'])
    expect(found('ervicing')).toEqual([])
  })

  it('keeps every team while the search is empty', () => {
    for (const q of ['', ' ']) expect(found(q), JSON.stringify(q)).toEqual(TEAMS)
  })

  it('only narrows the list, keeping its order', () => {
    expect(found('x')).toEqual([])
    expect(found('deposit')).toEqual(['Deposit Account Services', 'Safe Deposit Services'])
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
