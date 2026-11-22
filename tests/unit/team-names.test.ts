// D201: the teams have bank team names, and every reader of a team in words reads a name as it reads "Team <id>".
import { describe, expect, it } from 'vitest'
import { teamsNamed, teamsSaid, withTeamIds } from '../../server/agent/check'
import { TEAMS } from '../../server/data/org'
import { causalPhrasesIn } from '../../shared/domain'

const names = TEAMS.map((t) => t.name)

describe('team names', () => {
  it('are unique, short enough for charts and free of causal words', () => {
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(48)
    for (const n of names) {
      expect(n.length, n).toBeLessThan(30)
      // Longer than "Team XX", so withTeamIds can keep each name's length.
      expect(n.length, n).toBeGreaterThan(7)
      expect(causalPhrasesIn(n), n).toEqual([])
      expect(n, n).not.toMatch(/^Team\b|[&,'’]|\b(?:and|or)\b/i)
    }
  })

  it('never hold another team name, so one is never read for another', () => {
    for (const a of names) for (const b of names) if (a !== b) expect(` ${a.toLowerCase()} `.includes(` ${b.toLowerCase()} `), `${a} holds ${b}`).toBe(false)
  })

  it('are read as their ids, as written or in any case with "team" after them, with each length kept', () => {
    const text = "How are Mortgage Servicing and the wealth advisory team's one-on-ones going?"
    expect(withTeamIds(text)).toHaveLength(text.length)
    expect(teamsSaid(text)).toEqual(['C', 'L'])
    expect(teamsNamed('Mortgage Servicing improved, and Retirement Accounts did not.')).toEqual(['C', 'CC'])
  })

  it('never read everyday words as a team: a bare name only as written', () => {
    expect(teamsSaid('Did one-on-ones on my team improve complaint resolution or account opening?')).toEqual([])
    expect(teamsNamed('Fraud prevention and dispute resolution teams were steady.')).toEqual([])
    expect(teamsSaid('How is the complaint resolution team doing?')).toEqual(['WW'])
  })

  it('read "the" before a name with it, so "the X team" reads as "Team <id>" does', () => {
    expect(withTeamIds("Prepare the Mortgage Servicing team's review").replace(/\s+/g, ' ')).toBe("Prepare Team C's review")
  })

  it('leave "Team <id>" read as before', () => {
    expect(teamsNamed('Team C and Teams F and AA')).toEqual(['C', 'F', 'AA'])
    expect(teamsSaid('team cc and team d')).toEqual(['CC', 'D'])
  })
})
