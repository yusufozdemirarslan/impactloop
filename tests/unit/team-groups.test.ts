// B4: the Log form's group buttons, built by code from the teams in scope and their unit and function.
import { describe, expect, it } from 'vitest'
import { MAX_LOG_TEAMS } from '../../shared/domain'
import { TEAMS, teamName, UNITS } from '../../server/data/org'
import { teamGroups } from '../../src/lib/teamGroups'

const byName = (ids: string[]) => [...ids].sort((a, b) => teamName(a).localeCompare(teamName(b), 'en', { numeric: true }))
const teams = TEAMS.map((t) => ({ id: t.id, name: t.name, unitId: t.unitId, function: t.function }))

describe('teamGroups (B4)', () => {
  it('makes one group per unit and function, by unit name then function, with its teams in name order', () => {
    const groups = teamGroups(teams, UNITS)
    expect(groups.map((g) => g.label)).toEqual(UNITS.flatMap((u) => [`${u.name} · Card disputes and fraud`, `${u.name} · Customer service`]))
    expect(groups.find((g) => g.label === 'Ashford Center · Customer service')!.teamIds).toEqual(byName(['A', 'B', 'C', 'E', 'F', 'G', 'H', 'J', 'L', 'M']))
    expect(groups.find((g) => g.label === 'Ashford Center · Card disputes and fraud')!.teamIds).toEqual(['D', 'K'])
    expect(groups.find((g) => g.label === 'Carrow Center · Customer service')!.teamIds).toEqual(byName(['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG', 'HH', 'JJ']))
    expect(byName(['C', 'B'])).toEqual(['B', 'C'])
  })

  it('stays within the teams given: a scope of one unit gets only its groups', () => {
    const ashford = teams.filter((t) => t.unitId === 'ashford')
    expect(teamGroups(ashford, UNITS).flatMap((g) => g.teamIds).sort()).toEqual(ashford.map((t) => t.id).sort())
  })

  it('leaves out a group of one team and one larger than a save can log, never cutting it', () => {
    const one = teams.filter((t) => t.id === 'C')
    expect(teamGroups(one, UNITS)).toEqual([])
    const many = Array.from({ length: MAX_LOG_TEAMS + 1 }, (_, i) => ({ id: `T${i}`, name: `Bill Pay Support${i}`, unitId: 'ashford', function: 'Customer service' as const }))
    expect(teamGroups(many, UNITS)).toEqual([])
    expect(teamGroups(many.slice(0, MAX_LOG_TEAMS), UNITS)[0].teamIds).toHaveLength(MAX_LOG_TEAMS)
  })
})
