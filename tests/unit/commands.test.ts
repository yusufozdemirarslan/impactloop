// P4: a plain request to go somewhere is answered by fixed rules with links, and nothing else is: every question the
// evaluations ask still reaches the model, so FR-04's routing stays as measured.
import { describe, expect, it } from 'vitest'
import { entryAsked, GO_TEXT, recognize } from '../../src/lib/commands'
import { TEAMS } from '../../server/data/org'
import { BANNED_PHRASES } from '../../shared/domain'
import { evalQuestions } from '../helpers/eval-questions'

// The manager's teams, as /api/meta lists them; an HR business partner of every site has all of them.
const SAM = TEAMS.filter((t) => t.id === 'C' || t.id === 'G')
// Entries in the role's own list (/api/interventions): Team G's recognition routine.
const ENTRIES = ['IL-1050']
const go = (text: string, role: 'hrbp' | 'manager' | 'leader' = 'manager', teams = role === 'manager' ? SAM : TEAMS) => recognize(text, role, teams, ENTRIES)

describe('recognize (P4)', () => {
  it('offers a team’s pages, an entry or a screen for "open", "go to" and "take me to"', () => {
    expect(go('open Team C')).toEqual([
      { text: 'Open Team results for Team C', to: '/teams/C' },
      { text: 'Open Team C’s interventions', to: '/interventions?teamId=C' },
    ])
    expect(go('Go to team g.')).toEqual(go('open Team G'))
    expect(go('interventions for Team G')).toEqual([{ text: 'Open Team G’s interventions', to: '/interventions?teamId=G' }])
    expect(go("Team G's interventions")).toEqual(go('interventions for Team G'))
    expect(go('open team results for team c')).toEqual([{ text: 'Open Team results for Team C', to: '/teams/C' }])
    expect(go('take me to IL-1050')).toEqual([{ text: 'Open IL-1050', to: '/interventions/IL-1050' }])
    expect(go('open check-ins')).toEqual([{ text: 'Open Check-ins', to: '/check-ins' }])
    expect(go('Please go to the playbook')).toEqual([{ text: 'Open Playbook', to: '/playbook' }])
    expect(go('open home')).toEqual([{ text: 'Open Home', to: '/app' }])
  })

  it('matches a team exactly: Team C is never Team CC, and Team A is never the article', () => {
    expect(go('open Team CC', 'hrbp')?.[0].to).toBe('/teams/CC')
    expect(go('open Team C', 'hrbp')?.[0].to).toBe('/teams/C')
    // Whatever order the list comes in.
    expect(recognize('open Team C', 'hrbp', [...TEAMS].reverse())?.[0].to).toBe('/teams/C')
    expect(go('open team a', 'hrbp')?.[0].to).toBe('/teams/A')
    expect(go('open a team', 'hrbp')).toBeNull()
  })

  it('offers only what the role may open: a team outside the scope or a screen it lacks goes to the model', () => {
    expect(go('open Team CC')).toBeNull()
    expect(go('open Team D')).toBeNull()
    expect(go('open the menu')).toBeNull()
    expect(go('open the menu', 'hrbp')).toEqual([{ text: 'Open Menu', to: '/menu' }])
    expect(go('open Team C', 'leader', [])).toBeNull()
    // An entry outside the role's own list, or none at all: the page would say Not available.
    expect(go('open IL-1001')).toBeNull()
    expect(go('go to IL-9999')).toBeNull()
    expect(recognize('take me to IL-1050', 'manager', SAM)).toBeNull()
    expect([entryAsked('Go to il-1050.'), entryAsked('open IL-1050’s results'), entryAsked('open Team C')]).toEqual(['IL-1050', null, null])
    expect(go('open leadership summary', 'leader', [])).toEqual([{ text: 'Open Leadership summary', to: '/summary' }])
  })

  it('takes no question, no "show", no measure or result words and nothing it cannot read whole', () => {
    for (const text of [
      'Show the engagement trend for Team C',
      'Show the engagement score trend for Team C.',
      'show Team C',
      'Team C',
      'open Team C and Team G',
      'open Team C’s turnover',
      'open the best team',
      'Can you open Team C?',
      'open Team C?',
      'open IL-1050’s results',
      'What are Team G’s interventions?',
      'open the worst teams',
      'interventions that worked for Team G',
    ])
      expect(go(text, 'hrbp'), text).toBeNull()
  })

  it('takes none of the evaluations’ routing, decline and causal questions', () => {
    const questions = evalQuestions()
    expect(questions.length).toBeGreaterThan(80)
    for (const q of questions) for (const role of ['hrbp', 'manager'] as const) expect(go(q, role), q).toBeNull()
  })

  it('says its new sentences with no causal words', () => {
    for (const text of Object.values(GO_TEXT)) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase(), text).not.toContain(phrase.toLowerCase())
  })
})
