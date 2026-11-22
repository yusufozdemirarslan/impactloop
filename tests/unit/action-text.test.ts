// New server sentences never use causal wording (hard rule 5, contract section D).
import { describe, expect, it } from 'vitest'
import { ACTION_KIND_LABELS, ACTION_KINDS, CANCEL_REASON_LABELS, CARD_FIELDS } from '../../shared/actions'
import { ASK_PAUSED, FILL_PAUSED } from '../../shared/ai'
import { BANNED_PHRASES } from '../../shared/domain'
import { COMPARE_TEXT, COUNT_LABEL, previousApproved, WORDING_PARTS } from '../../shared/summaries'
import { ACTIONS, PROPOSE_TOOLS } from '../../server/agent/actions'
import { ACTION_TEXT } from '../../server/agent/pending'
import { seesSummary, visibleTurn, type StoredAnswer } from '../../server/agent/history'
import { partsSaid, WORDING_TEXT } from '../../server/routes/summaries'
import { REMINDER_TEXT } from '../../server/services/reminders'
import { HANDOFF_TEXT, MENU_TEXT } from '../../server/agent/actions'
import { BRIEFING_TEXT } from '../../shared/briefing'
import { rolloutLink } from '../../shared/links'

describe('Loopy action sentences', () => {
  it('use none of the banned phrases', () => {
    // S8: I4's and I6's fixed labels, and Q11b's session wording, too.
    const sentences = [...Object.values(ACTION_TEXT), ...[...ACTIONS.values()].map((k) => k.nextStep), ...Object.values(ACTION_KIND_LABELS), ...Object.values(CARD_FIELDS), ...Object.values(CANCEL_REASON_LABELS), ASK_PAUSED.day, FILL_PAUSED.day]
    expect(sentences.length).toBeGreaterThan(10)
    for (const text of sentences) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase(), text).not.toContain(phrase.toLowerCase())
  })

  it('name exactly the registry’s kinds in the shared list events and the reviewers’ view use (I4, I6)', () => {
    expect([...ACTION_KINDS].sort()).toEqual([...ACTIONS.keys()].sort())
  })

  it('S9: the reminders’ words and the wording card’s and comparison’s use none of the banned phrases, and a reminder names no sender', () => {
    const fns = (o: Record<string, unknown>) => Object.values(o).map((v) => (typeof v === 'function' ? (v as (...a: string[]) => string)('IL-1050', 'Deposit Account Services') : String(v)))
    const sentences = [...fns(REMINDER_TEXT), ...fns(WORDING_TEXT), ...fns(MENU_TEXT), HANDOFF_TEXT.page, ...Object.values(COMPARE_TEXT), ...Object.values(WORDING_PARTS), ...Object.values(COUNT_LABEL), BRIEFING_TEXT.reminders, rolloutLink('IL-1100', 'Recognition routine', '2026-10-26', 10).line!]
    for (const text of sentences) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase(), text).not.toContain(phrase.toLowerCase())
    // The app's own words, the same for every team: no HR business partner, no person, no count (G2).
    expect(REMINDER_TEXT.notice('Recognition routine', 'Deposit Account Services')).toBe('Recognition routine on Deposit Account Services has overdue check-ins. Open Check-ins to record them.')
  })

  it('S9: no kind approves a leadership summary; approval stays the page’s two steps (G4)', () => {
    expect([...ACTIONS.keys()].filter((k) => /approv/i.test(k))).toEqual([])
    expect(PROPOSE_TOOLS.map((t) => t.function.name).filter((n) => /approv/i.test(n))).toEqual([])
    expect(ACTIONS.get('summary.wording')!.roles).toEqual(['hrbp'])
    expect(ACTIONS.get('reminder.resend')!.roles).toEqual(['hrbp'])
  })
})

describe('S9 rules that read words and pair summaries (G2, G4)', () => {
  it('read which parts of the wording the words name, and which words ask for a change', () => {
    expect(partsSaid('Make the introduction one sentence, and make the results sound stronger.')).toEqual(['intro', 'results'])
    expect(partsSaid('Shorten the closing')).toEqual(['closing'])
    const wording = ACTIONS.get('summary.wording')!.propose!.asked
    const remind = ACTIONS.get('reminder.resend')!.propose!.asked
    for (const q of ['Make the introduction one sentence.', 'Rewrite the summary in plainer words', 'Change the caveats of my draft', 'Make the results paragraph one sentence.', 'Shorten the results part']) expect(wording.test(q), q).toBe(true)
    for (const q of ['How did the results change for Mortgage Servicing?', 'Show me the Q3 2026 summary', 'Make sense of the results for Mortgage Servicing']) expect(wording.test(q), q).toBe(false)
    const menu = ACTIONS.get('menu.add')!.propose!.asked
    for (const q of ["Make Online Banking Support's Peer buddy program a menu option.", 'Add IL-1068 to the menu']) expect(menu.test(q), q).toBe(true)
    for (const q of ['What is a menu option?', 'Which menu options are retired?']) expect(menu.test(q), q).toBe(false)
    for (const q of ['Remind the managers about overdue check-ins in my units.', 'Resend the reminders']) expect(remind.test(q), q).toBe(true)
    for (const q of ['Remind me what Q12 measures about check-ins', 'Do managers get reminders?', 'Were they reminded about check-ins?']) expect(remind.test(q), q).toBe(false)
  })

  it('pair a draft only with an approved summary of an earlier quarter for exactly the same units (D179)', () => {
    const s = (id: number, quarterId: string, units: string[], status = 'Approved') => ({ id, quarterId, units, status })
    const draft = s(9, '2026Q4', ['Carrow', 'Dunmore'], 'Draft')
    expect(previousApproved(draft, [s(1, '2026Q3', ['Carrow']), s(2, '2026Q3', ['Carrow', 'Dunmore', 'Eastgate']), s(3, '2026Q4', ['Dunmore', 'Carrow']), s(4, '2026Q3', ['Carrow', 'Dunmore'], 'Draft')])).toBeNull()
    expect(previousApproved(draft, [s(5, '2026Q2', ['Carrow', 'Dunmore']), s(6, '2026Q3', ['Dunmore', 'Carrow']), s(7, '2026Q3', ['Carrow'])])).toMatchObject({ id: 6 })
  })

  it('show a summary’s card only to a role that requests summaries, while its units stay in scope; other kinds as before (G4)', () => {
    const view = (summaries: boolean, units: string[]) => ({ teamIds: new Set(['C']), unitNames: new Set(units), summaries })
    expect(seesSummary('summary.wording', ['Carrow', 'Dunmore'], view(true, ['Carrow', 'Dunmore', 'Eastgate']))).toBe(true)
    expect(seesSummary('summary.wording', ['Carrow', 'Dunmore'], view(true, ['Carrow']))).toBe(false)
    expect(seesSummary('summary.request', ['Carrow'], view(false, ['Carrow']))).toBe(false)
    expect(seesSummary('log', undefined, view(false, []))).toBe(true)
    // A reopened turn reads the same rule.
    const turn = { answerType: 'general', restatement: '', explanation: 'Check the card.', verdicts: [], notes: [], proposal: { actionId: 'a', kind: 'summary.wording', targetTeams: [], preview: { title: 'Q3 2026 leadership summary draft', question: 'Save this wording?', form: '/summary', rows: [], notes: [], units: ['Carrow'] } } } as unknown as StoredAnswer
    expect(visibleTurn('Change request: Q3 2026 leadership summary draft', turn, view(true, ['Carrow']))).toBe(true)
    expect(visibleTurn('Change request: Q3 2026 leadership summary draft', turn, view(true, ['Dunmore']))).toBe(false)
  })
})
