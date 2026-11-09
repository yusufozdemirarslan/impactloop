// Links into Log intervention carry their context (R-12): the builder writes the query, and the form keeps only the
// values this user could log, falling back to the usual defaults without a message. An "Other" entry's short name
// travels in router state rather than the address, and older links' ?name= still works (UX-23).
import { describe, expect, it } from 'vitest'
import { logLink, logPrefill, logStatePrefill } from '../../src/lib/logLink'

const MENU = [
  { type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', status: 'Active' },
  { type: 'Coaching', focusItem: 'Q06', outcome: 'csat', status: 'Active' },
  // Retired: still on the menu (the form lists what was logged with it), but no longer loggable.
  { type: 'Daily stand-up', focusItem: 'Q01', outcome: 'productivity', status: 'Retired' },
]
const ids = (...xs: string[]) => xs.map((id) => ({ id }))
const HRBP = { teams: ids('C', 'G', 'K'), menu: MENU, items: ids('Q01', 'Q05', 'Q06', 'Q10', 'Q12'), outcomes: ids('turnover', 'absenteeism', 'productivity', 'csat'), multi: true }
const MANAGER = { ...HRBP, teams: ids('C', 'G'), multi: false }
const ONE_TEAM = { ...MANAGER, teams: ids('D') }
const BLANK = { type: '', otherName: '', teamIds: [], focus: '', outcome: '' }

const read = (query: string, choices = HRBP, state?: unknown) => logPrefill(new URLSearchParams(query), choices, state)

describe('logLink', () => {
  it('builds the Log path with only the fields given', () => {
    expect(logLink({})).toBe('/log')
    expect(logLink({ team: 'C' })).toBe('/log?team=C')
    expect(logLink({ type: 'Weekly one-on-ones', focus: 'Q05', outcome: 'turnover' })).toBe('/log?type=Weekly+one-on-ones&focus=Q05&outcome=turnover')
    expect(logLink({ type: 'Other', focus: 'Q10', outcome: 'turnover' })).toBe('/log?type=Other&focus=Q10&outcome=turnover')
  })

  it('reads back exactly what it wrote, punctuation included, with an "Other" name from router state', () => {
    const url = new URL(logLink({ team: 'C', type: 'Other', focus: 'Q10', outcome: 'turnover' }), 'https://impactloop.example')
    expect(url.pathname).toBe('/log')
    expect(['team', 'type', 'focus', 'outcome', 'name'].map((k) => url.searchParams.get(k))).toEqual(['C', 'Other', 'Q10', 'turnover', null])
    expect(logPrefill(url.searchParams, HRBP, { name: 'Q&A huddles (weekly)' })).toEqual({ type: 'Other', otherName: 'Q&A huddles (weekly)', teamIds: ['C'], focus: 'Q10', outcome: 'turnover' })
    const verdict = new URL(logLink({ type: 'Weekly one-on-ones', focus: 'Q05', outcome: 'turnover' }), 'https://impactloop.example')
    expect(logPrefill(verdict.searchParams, HRBP)).toEqual({ ...BLANK, type: 'Weekly one-on-ones', focus: 'Q05', outcome: 'turnover' })
  })
})

describe('logPrefill', () => {
  it('starts as the form always has without a query: nothing chosen, or the only team', () => {
    expect(read('')).toEqual(BLANK)
    expect(read('', MANAGER)).toEqual(BLANK)
    expect(read('', ONE_TEAM)).toEqual({ ...BLANK, teamIds: ['D'] })
  })

  it('chooses linked teams in the user’s scope once each, and only the first for a manager', () => {
    expect(read('team=C')).toEqual({ ...BLANK, teamIds: ['C'] })
    expect(read('team=C&team=G&team=C').teamIds).toEqual(['C', 'G'])
    expect(read('team=G&team=C', MANAGER).teamIds).toEqual(['G'])
    // Teams outside the scope are dropped before a manager's first team is taken.
    expect(read('team=K&team=G', MANAGER).teamIds).toEqual(['G'])
    expect(read('team=K', MANAGER).teamIds).toEqual([])
    expect(read('team=ZZ').teamIds).toEqual([])
    expect(read('team=ZZ', ONE_TEAM).teamIds).toEqual(['D'])
    // A team id, matched exactly (the Interventions search matches names, R-03).
    expect(read('team=c').teamIds).toEqual([])
  })

  it('fills a linked menu option with its focus item and outcome, which linked values can replace', () => {
    expect(read('type=Coaching')).toEqual({ ...BLANK, type: 'Coaching', focus: 'Q06', outcome: 'csat' })
    expect(read('type=Coaching&focus=Q10&outcome=turnover')).toEqual({ ...BLANK, type: 'Coaching', focus: 'Q10', outcome: 'turnover' })
  })

  it('ignores a type that is not an active menu option or Other, matching names exactly', () => {
    // A retired option is on the menu it is given, and still ignored, with its focus item and outcome.
    expect(read('type=Daily+stand-up')).toEqual(BLANK)
    expect(read('type=Daily+stand-up&focus=Q10')).toEqual({ ...BLANK, focus: 'Q10' })
    for (const type of ['coaching', 'other', 'Nope', '']) expect(read(`type=${type}`), type).toEqual(BLANK)
  })

  it('checks a focus item and outcome on their own, falling back to the menu defaults', () => {
    expect(read('type=Coaching&focus=Q00&outcome=engagement')).toEqual({ ...BLANK, type: 'Coaching', focus: 'Q06', outcome: 'csat' })
    expect(read('focus=Q00&outcome=engagement')).toEqual(BLANK)
    expect(read('focus=Q13&outcome=TURNOVER')).toEqual(BLANK)
    expect(read('focus=Q10&outcome=turnover')).toEqual({ ...BLANK, focus: 'Q10', outcome: 'turnover' })
  })

  it('keeps an "Other" name only under the server’s rule: trimmed, 2 to 60 characters, simple punctuation', () => {
    expect(read('type=Other&name=+Peer+buddy+program+')).toEqual({ ...BLANK, type: 'Other', otherName: 'Peer buddy program' })
    expect(read('type=Other&name=Hi').otherName).toBe('Hi')
    expect(read(`type=Other&name=${'x'.repeat(60)}`).otherName).toBe('x'.repeat(60))
    for (const name of ['x', ' x ', 'x'.repeat(61), '<b>x</b>', 'Huddle!', 'a"b']) {
      expect(read(`type=Other&name=${encodeURIComponent(name)}`).otherName, name).toBe('')
      expect(read('type=Other', HRBP, { name }).otherName, `state: ${name}`).toBe('')
    }
    // The type stays: the user names the entry in the form.
    expect(read('type=Other&name=%3Cb%3Ex%3C%2Fb%3E')).toEqual({ ...BLANK, type: 'Other' })
  })

  it('takes an "Other" name from the link’s router state first, then from an older link’s ?name=', () => {
    expect(read('type=Other', HRBP, { name: ' Peer buddy program ' })).toEqual({ ...BLANK, type: 'Other', otherName: 'Peer buddy program' })
    expect(read('type=Other&name=Huddle', HRBP, { name: 'Peer buddy program' }).otherName).toBe('Peer buddy program')
    // State without a name (another page's, or none) leaves ?name= to decide.
    for (const state of [null, undefined, 'Peer buddy program', { name: 7 }, {}]) expect(read('type=Other&name=Huddle', HRBP, state).otherName, JSON.stringify(state)).toBe('Huddle')
    expect(read('type=Other', HRBP, { other: 'Huddle' }).otherName).toBe('')
  })

  it('ignores a name unless the type is Other', () => {
    expect(read('type=Coaching&name=Huddle')).toEqual({ ...BLANK, type: 'Coaching', focus: 'Q06', outcome: 'csat' })
    expect(read('type=Coaching', HRBP, { name: 'Huddle' })).toEqual({ ...BLANK, type: 'Coaching', focus: 'Q06', outcome: 'csat' })
    expect(read('name=Huddle')).toEqual(BLANK)
  })
})

describe('logStatePrefill', () => {
  it('takes a start date, an owner and an interval from router state only as the form offers them (F9)', () => {
    expect(logStatePrefill({ startDate: '2026-11-02', owner: 'Team member', checkInWeeks: 2, name: 'Huddle' })).toEqual({ start: '2026-11-02', owner: 'Team member', weeks: 2 })
    expect(logStatePrefill({ name: 'Huddle' })).toEqual({ start: null, owner: null, weeks: null })
    for (const state of [null, undefined, 'x', { startDate: '2026-02-30', owner: 'Priya', checkInWeeks: 9 }, { startDate: 20261102, owner: 'manager', checkInWeeks: 2.5 }, { checkInWeeks: 1 }])
      expect(logStatePrefill(state), JSON.stringify(state)).toEqual({ start: null, owner: null, weeks: null })
  })
})
