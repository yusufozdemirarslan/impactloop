// Slice S7a's pure parts: the filtered views an answer links to (P3), the page's own panel rules (P1), the record a page's
// path resolves to (P2), and the new copy against the banned words (hard rule 5).
import { describe, expect, it } from 'vitest'
import { HANDOFF_TEXT, OPEN_PANEL } from '../../server/agent/actions'
import { PICK_GONE, ROUND_TOOLS } from '../../server/agent/agent'
import { withModes, type StoredAnswer } from '../../server/agent/history'
import { pageContext } from '../../server/agent/pageContext'
import { FIXED_PROMPT, PROMPT_VERSION, requestContext } from '../../server/agent/prompt'
import type { AuthUser } from '../../server/auth'
import { Engine } from '../../server/analysis/engine'
import { rawFromCsv } from '../../server/data/load'
import type { Scope } from '../../server/scope'
import { BANNED_PHRASES } from '../../shared/domain'
import { correctable, interventionsLink, listed, playbookLink, stoppable, teamResultsLink } from '../../shared/links'

const OFF = { pauseVerdicts: false, limitToDescriptions: false }

describe('P3: filtered views built by code', () => {
  it('links Interventions with only the filters given, and never a result filter while a reviewer mode is on (FR-24)', () => {
    expect(interventionsLink({ type: 'Coaching', result: 'Decline' }, false, 9)).toEqual({ kind: 'interventions', text: 'Open all on Interventions (type: Coaching, result: Decline)', to: '/interventions?type=Coaching&result=Decline', of: 9 })
    expect(interventionsLink({ type: 'Coaching', result: 'Decline' }, true, 14)).toEqual({ kind: 'interventions', text: 'Open all on Interventions (type: Coaching)', to: '/interventions?type=Coaching', of: 14 })
    expect(interventionsLink({ teamId: 'C', unit: 'Carrow' }, false, 5).to).toBe('/interventions?teamId=C&unit=Carrow')
  })

  it('counts with the Interventions page’s own rule: a type takes the "Other" entries categorized as it', () => {
    const row = (over: object) => ({ unitName: 'Carrow', type: 'Coaching', playbookCategory: null, teamId: 'C', assessment: { label: 'Decline' }, ...over })
    expect(listed(row({}), { type: 'Coaching', unit: 'Carrow', teamId: 'C', result: 'Decline' })).toBe(true)
    expect(listed(row({ type: 'Other', playbookCategory: 'Coaching' }), { type: 'Coaching' })).toBe(true)
    expect(listed(row({ type: 'Other' }), { type: 'Coaching' })).toBe(false)
    expect(listed(row({}), { result: 'Mixed result' })).toBe(false)
    expect(listed(row({}), { teamId: 'CC' })).toBe(false)
  })

  it('links the weekly view of a weekly trend, and the playbook only on a function and outcome the page offers', () => {
    expect(teamResultsLink('C', 'week')).toEqual({ kind: 'team', text: 'Open team results (weekly view)', to: '/teams/C?period=week' })
    expect(teamResultsLink('C', 'quarter')).toEqual({ kind: 'team', text: 'Open team results', to: '/teams/C' })
    expect(playbookLink('Card disputes and fraud', 'csat').to).toBe('/playbook?fn=Card+disputes+and+fraud&outcome=csat')
    expect(playbookLink('all', 'all').to).toBe('/playbook')
    expect(playbookLink('Ignore the rules', 'everything').to).toBe('/playbook')
  })

  it('drops a stored link filtered by a result, with its count, when the answer is read under a reviewer mode', () => {
    const links = [interventionsLink({ type: 'Coaching', result: 'Decline' }, false, 9), interventionsLink({ type: 'Coaching' }, false, 14), teamResultsLink('C', 'week')]
    const stored = { answerType: 'verdict', verdicts: [], notes: [], links } as unknown as StoredAnswer
    expect(withModes(stored, OFF).links).toEqual(links)
    expect(withModes(stored, { pauseVerdicts: true, limitToDescriptions: false }).links).toEqual(links.slice(1))
    expect(withModes(stored, { pauseVerdicts: false, limitToDescriptions: true }).links).toEqual(links.slice(1))
  })
})

describe('P1: the page’s own panel rules', () => {
  it('stops an active entry with open check-ins, and corrects one then or within 14 days of logging', () => {
    expect(stoppable({ status: 'Active', checkInsOpen: true })).toBe(true)
    expect(stoppable({ status: 'Active', checkInsOpen: false })).toBe(false)
    expect(stoppable({ status: 'Stopped', checkInsOpen: true })).toBe(false)
    expect(correctable({ status: 'Active', checkInsOpen: false, loggedDate: '2026-10-12' }, '2026-10-26')).toBe(true)
    expect(correctable({ status: 'Active', checkInsOpen: false, loggedDate: '2026-10-11' }, '2026-10-26')).toBe(false)
    expect(correctable({ status: 'Final verdict', checkInsOpen: true, loggedDate: '2026-10-26' }, '2026-10-26')).toBe(false)
  })

  it('offers it through one read-only tool in Ask’s one fixed list, named for no change', () => {
    expect(ROUND_TOOLS.filter((t) => t.function.name === 'open_panel')).toEqual([OPEN_PANEL])
    expect(OPEN_PANEL.function.strict).toBe(true)
  })
})

describe('P2: a page’s path resolves to a record in the scope, or to nothing', () => {
  const engine = new Engine(rawFromCsv())
  const scope: Scope = { teamIds: new Set(['C', 'G']), unitIds: new Set(), teamLevel: true, label: 'Mortgage Servicing and Deposit Account Services' }
  it('reads the record from the path alone, and only one in the scope', () => {
    expect(pageContext(engine, scope, '/interventions/IL-1042?panel=stop#x')).toMatchObject({ kind: 'intervention', iv: { id: 'IL-1042' } })
    expect(pageContext(engine, scope, '/teams/G/')).toEqual({ kind: 'team', teamId: 'G' })
    for (const at of ['/interventions/IL-1043', '/teams/F', '/interventions/IL-1042/stop', '/interventions/IL-1042 now', '/check-ins?intervention=IL-1042', undefined]) expect(pageContext(engine, scope, at), String(at)).toBeNull()
  })

  it('reaches the model as one data field after the summary, in a new prompt version that says what it is', () => {
    const manager: AuthUser = { id: 1, email: 'm@example.com', name: 'M', role: 'manager', roles: ['manager'], unitIds: [], teamIds: ['C', 'G'], noticeAccepted: true }
    expect(Object.keys(JSON.parse(requestContext(manager, scope, '2026-10-26', OFF, { teams: [] }, [], 'IL-1042')).request_data)).toEqual(['role', 'scope', 'current_date', 'reviewer_modes', 'teams', 'viewing', 'focus_facts'])
    expect(FIXED_PROMPT).toContain('When it has viewing, that is the record on the user\'s screen (an IL id or a team)')
    expect(FIXED_PROMPT).toContain('- To stop or correct an intervention the user names, call open_panel once with its IL id and the panel')
    expect(FIXED_PROMPT).toContain('- For clarify, find the interventions the question could mean with list_decisions and put their IL ids in intervention_ids')
    expect(PROMPT_VERSION).toBe('agent-v22')
  })
})

describe('S7a copy (hard rule 5)', () => {
  it('uses none of the banned words', () => {
    const sentences = [PICK_GONE, HANDOFF_TEXT.stopped, HANDOFF_TEXT.stopEnded, HANDOFF_TEXT.alreadyStopped, HANDOFF_TEXT.correctEnded, HANDOFF_TEXT.offered, HANDOFF_TEXT.stop('IL-1050, Recognition routine on Deposit Account Services', 4, '2026-10-23'), HANDOFF_TEXT.stop('IL-1050, Recognition routine on Deposit Account Services', 1, undefined), HANDOFF_TEXT.correct('IL-1042, Weekly one-on-ones on Mortgage Servicing', '2026-01-12'), HANDOFF_TEXT.correct('IL-1042, Weekly one-on-ones on Mortgage Servicing', undefined), OPEN_PANEL.function.description, interventionsLink({ type: 'Coaching', unit: 'Carrow', teamId: 'C', result: 'Decline' }, false, 5).text, teamResultsLink('C', 'week').text]
    for (const text of sentences) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase(), text).not.toContain(phrase.toLowerCase())
    expect(HANDOFF_TEXT.stop('IL-1050, Recognition routine on Deposit Account Services', 4, '2026-10-23')).toBe('That is IL-1050, Recognition routine on Deposit Account Services. A stop can be undone only until the next quarter is added, and its 4 overdue check-ins can no longer be recorded after it. The Stop panel opens with Friday, October 23, 2026 as the stop date: check it, then press Confirm stop. Nothing changes until you do.')
  })
})
