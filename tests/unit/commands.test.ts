// P4: a plain request to go somewhere is answered by fixed rules with links, and nothing else is: every question the
// evaluations ask still reaches the model, so FR-04's routing stays as measured.
import { describe, expect, it } from 'vitest'
import { BAR_TEXT, barEntry, barLinks, entriesNamed, entryAsked, GO_TEXT, namedLinks, recognize } from '../../src/lib/commands'
import { TEAMS } from '../../server/data/org'
import { BANNED_PHRASES } from '../../shared/domain'
import { evalQuestions } from '../helpers/eval-questions'

// The manager's teams, as /api/meta lists them; an HR business partner of every site has all of them.
const SAM = TEAMS.filter((t) => t.id === 'C' || t.id === 'G')
// Entries in the role's own list (/api/interventions): Deposit Account Services's recognition routine.
const ENTRIES = ['IL-1050']
const go = (text: string, role: 'hrbp' | 'manager' | 'leader' = 'manager', teams = role === 'manager' ? SAM : TEAMS) => recognize(text, role, teams, ENTRIES)

describe('recognize (P4)', () => {
  it('offers a team’s pages, an entry or a screen for "open", "go to" and "take me to"', () => {
    expect(go('open Mortgage Servicing')).toEqual([
      { text: 'Open Team results for Mortgage Servicing', to: '/teams/C' },
      { text: 'Open Mortgage Servicing’s interventions', to: '/interventions?teamId=C' },
    ])
    expect(go('Go to team g.')).toEqual(go('open Deposit Account Services'))
    expect(go('interventions for Deposit Account Services')).toEqual([{ text: 'Open Deposit Account Services’s interventions', to: '/interventions?teamId=G' }])
    expect(go("Deposit Account Services's interventions")).toEqual(go('interventions for Deposit Account Services'))
    expect(go('open team results for team c')).toEqual([{ text: 'Open Team results for Mortgage Servicing', to: '/teams/C' }])
    expect(go('take me to IL-1050')).toEqual([{ text: 'Open IL-1050', to: '/interventions/IL-1050' }])
    expect(go('open check-ins')).toEqual([{ text: 'Open Check-ins', to: '/check-ins' }])
    expect(go('Please go to the playbook')).toEqual([{ text: 'Open Playbook', to: '/playbook' }])
    expect(go('open home')).toEqual([{ text: 'Open Home', to: '/app' }])
  })

  it('matches a team exactly: Mortgage Servicing is never Retirement Accounts, and Retail Lending Operations is never the article', () => {
    expect(go('open Retirement Accounts', 'hrbp')?.[0].to).toBe('/teams/CC')
    expect(go('open Mortgage Servicing', 'hrbp')?.[0].to).toBe('/teams/C')
    // Whatever order the list comes in.
    expect(recognize('open Mortgage Servicing', 'hrbp', [...TEAMS].reverse())?.[0].to).toBe('/teams/C')
    expect(go('open team a', 'hrbp')?.[0].to).toBe('/teams/A')
    expect(go('open a team', 'hrbp')).toBeNull()
  })

  it('offers only what the role may open: a team outside the scope or a screen it lacks goes to the model', () => {
    expect(go('open Retirement Accounts')).toBeNull()
    expect(go('open Card Fraud Detection')).toBeNull()
    expect(go('open the menu')).toBeNull()
    expect(go('open the menu', 'hrbp')).toEqual([{ text: 'Open Menu', to: '/menu' }])
    expect(go('open Mortgage Servicing', 'leader', [])).toBeNull()
    // An entry outside the role's own list, or none at all: the page would say Not available.
    expect(go('open IL-1001')).toBeNull()
    expect(go('go to IL-9999')).toBeNull()
    expect(recognize('take me to IL-1050', 'manager', SAM)).toBeNull()
    expect([entryAsked('Go to il-1050.'), entryAsked('open IL-1050’s results'), entryAsked('open Mortgage Servicing')]).toEqual(['IL-1050', null, null])
    expect(go('open leadership summary', 'leader', [])).toEqual([{ text: 'Open Leadership summary', to: '/summary' }])
  })

  it('takes no question, no "show", no measure or result words and nothing it cannot read whole', () => {
    for (const text of [
      'Show the engagement trend for Mortgage Servicing',
      'Show the engagement score trend for Mortgage Servicing.',
      'show Mortgage Servicing',
      'Mortgage Servicing',
      'open Mortgage Servicing and Deposit Account Services',
      'open Mortgage Servicing’s turnover',
      'open the best team',
      'Can you open Mortgage Servicing?',
      'open Mortgage Servicing?',
      'open IL-1050’s results',
      'What are Deposit Account Services’s interventions?',
      'open the worst teams',
      'interventions that worked for Deposit Account Services',
    ])
      expect(go(text, 'hrbp'), text).toBeNull()
  })

  it('takes none of the evaluations’ routing, decline and causal questions', () => {
    const questions = evalQuestions()
    expect(questions.length).toBeGreaterThan(80)
    for (const q of questions) for (const role of ['hrbp', 'manager'] as const) expect(go(q, role), q).toBeNull()
  })

  it('says its new sentences with no causal words', () => {
    for (const text of [...Object.values(GO_TEXT), ...Object.values(BAR_TEXT)]) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase(), text).not.toContain(phrase.toLowerCase())
  })
})

describe('the command bar’s reading (P4 phase 2)', () => {
  const bar = (text: string, role: 'hrbp' | 'manager' = 'manager') => barLinks(text, role, role === 'manager' ? SAM : TEAMS, ENTRIES)

  it('reads the same rules, with "open" understood when no verb is typed', () => {
    expect(bar('Mortgage Servicing')).toEqual(go('open Mortgage Servicing'))
    expect(bar('open Mortgage Servicing')).toEqual(go('open Mortgage Servicing'))
    expect(bar('team g’s interventions')).toEqual(go('interventions for Deposit Account Services'))
    expect(bar('IL-1050')).toEqual([{ text: 'Open IL-1050', to: '/interventions/IL-1050' }])
    expect(bar('check-ins')).toEqual([{ text: 'Open Check-ins', to: '/check-ins' }])
    expect([barEntry('il-1050'), barEntry('go to IL-1050'), barEntry('Mortgage Servicing'), barEntry('IL-10')]).toEqual(['IL-1050', 'IL-1050', null, null])
  })

  it('offers nothing outside the role’s screens, scope or own entries, and nothing for words that name no page', () => {
    for (const text of ['', ' ', 'Card Fraud Detection', 'Retirement Accounts', 'IL-9999', 'IL-1001', 'Leadership summary', 'menu', 'the best team', 'stop IL-1001', 'show Card Fraud Detection', 'logs of Card Fraud Detection'])
      expect(bar(text), text).toEqual([])
    expect(bar('menu', 'hrbp')).toEqual([{ text: 'Open Menu', to: '/menu' }])
    expect(barLinks('IL-1050', 'manager', SAM)).toEqual([])
  })

  it('reads past a verb it does not know: the pages the words name, and the Log page for "log ..." (X14)', () => {
    for (const text of ['open open Mortgage Servicing', 'show Mortgage Servicing', 'Mortgage Servicing?', 'Mortgage Servicing’s turnover']) expect(bar(text), text).toEqual(go('open Mortgage Servicing'))
    expect(bar('stop IL-1050')).toEqual([{ text: 'Open IL-1050', to: '/interventions/IL-1050' }])
    expect(barEntry('stop IL-1050')).toBe('IL-1050')
    expect(bar('log coaching for team c')).toEqual([{ text: 'Open Log intervention', to: '/log' }, ...go('open Mortgage Servicing')!])
    // Each page once, in the order named; a leader, who logs nothing, gets no Log page.
    expect(bar('Deposit Account Services and team g and IL-1050', 'hrbp')).toEqual([...go('open Deposit Account Services', 'hrbp')!, { text: 'Open IL-1050', to: '/interventions/IL-1050' }])
    expect(barLinks('log coaching', 'leader', [])).toEqual([])
  })
})

describe('the pages a question names (X12)', () => {
  it('links the teams and own entries a refused question names, and nothing else', () => {
    expect(namedLinks('Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?', 'manager', SAM, ENTRIES)).toEqual(go('open Mortgage Servicing'))
    expect(namedLinks('Is IL-1050 working, and IL-1001?', 'manager', SAM, ENTRIES)).toEqual([{ text: 'Open IL-1050', to: '/interventions/IL-1050' }])
    expect(namedLinks('Which team is best?', 'manager', SAM, ENTRIES)).toEqual([])
    expect(entriesNamed('il-1050 and IL-1042, not IL-10')).toEqual(['IL-1050', 'IL-1042'])
  })
})
