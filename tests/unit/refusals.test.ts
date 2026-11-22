// F19: every refusal a Loopy card can get ends in one next step.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/lib/api'
import { refusalOf, type NextStep } from '../../src/lib/refusals'
import { ROLE_LABELS } from '../../shared/domain'

const refused = (status: number, error: string, code?: string, extra: object = {}) => refusalOf(new ApiError(status, error, { error, ...(code ? { code } : {}), ...extra }), 'manager')

// The server's sentence for each code (server/agent/pending.ts) and the step each must end in.
const CASES: [string, number, string, Pick<NextStep, 'text' | 'action'>][] = [
  ['ACTION_NOT_FOUND', 404, 'No pending action with that id.', { text: 'Ask again to get a new one.', action: 'again' }],
  ['ACTION_EXPIRED', 410, 'This card expired. Ask again to get a new one.', { text: 'Ask again to get a new one.', action: 'again' }],
  ['ACTION_CHANGED', 409, 'This record changed after the card was made. Check the new values and ask again.', { text: 'Check the new values and ask again.', action: 'open' }],
  ['ACTION_REFUSED', 409, 'This check-in is already recorded.', { text: 'Open the record to see it as it is now.', action: 'open' }],
  ['ACTION_NOT_LATEST', 409, 'Only the last confirmed change to this record can be undone.', { text: 'Undo the newest change to this record first.', action: null }],
  ['ACTION_NO_UNDO', 409, 'This cannot be undone.', { text: 'Change it on its own page.', action: 'open' }],
  ['ACTION_UNDO_CLOSED', 410, 'A new quarter was added since this change, so Loopy can no longer undo it.', { text: 'Change it on its own page.', action: 'open' }],
  ['ACTION_RESET', 410, 'Reset demo data removed this change.', { text: 'Nothing more to do on this card.', action: null }],
  ['ACTION_ALREADY_DECIDED', 409, 'This card was already decided.', { text: 'Nothing more to do on this card.', action: null }],
  ['ACTION_RUNNING', 409, 'This change is already being saved.', { text: 'Wait a moment, then try again.', action: 'retry' }],
  ['ACTION_FAILED', 500, 'That could not be saved, and nothing changed. Try again.', { text: 'Try again.', action: 'again' }],
  ['ACTION_UNKNOWN', 500, 'May have saved. Open the record to check.', { text: 'Open the record to check.', action: 'open' }],
  ['ACTION_CAP', 429, 'Too many open cards. Confirm or cancel one first.', { text: 'Confirm or cancel one first.', action: 'retry' }],
  ['ACTION_NO_CHANGE', 400, 'Nothing to change: the record already holds these values.', { text: 'There is nothing to confirm.', action: null }],
  ['ACTION_UNKNOWN_KIND', 400, 'That is not a change Loopy can offer.', { text: 'Ask again, or make the change on its own page.', action: 'again' }],
  ['ACTION_BAD_INPUT', 400, 'Send a known change with its listed fields.', { text: 'Ask again, or make the change on its own page.', action: 'again' }],
  ['RATE_LIMITED', 429, 'Too many requests in a minute. Wait a moment and try again.', { text: 'Wait a moment, then try again.', action: 'retry' }],
  ['ACTION_PAUSED', 409, 'Reviewers have paused Loopy’s actions, so Loopy cannot prepare or save changes for now. Every page still works.', { text: 'Make the change on its own page.', action: 'open' }],
]

describe('refusalOf', () => {
  it.each(CASES)('%s has its own next step', (code, status, sentence, want) => {
    const { step } = refused(status, sentence, code)
    expect({ text: step.text, action: step.action }).toEqual(want)
  })

  it('lists every code the actions server can send', () => {
    const source = readFileSync(new URL('../../server/agent/pending.ts', import.meta.url), 'utf8')
    const codes = [...new Set([...source.matchAll(/'(ACTION_[A-Z_]+)'/g)].map((m) => m[1]))]
    expect(codes.length).toBeGreaterThan(10)
    // ACTION_ROLE names a role, so its step depends on the tab's role: it has a test of its own below.
    expect(codes.filter((c) => c !== 'ACTION_ROLE' && !CASES.some(([code]) => code === c))).toEqual([])
  })

  it('drops a page’s "Reload the page" from a refusal whose step links to the record, and keeps it where nothing links (X6)', () => {
    const changed = 'This answer was already undone or changed. Reload the page to see the check-in as it is now.'
    expect(refused(409, changed, 'ACTION_CHANGED', { nextStep: 'Open the check-in to see it as it is now.' }).message).toBe('This answer was already undone or changed.')
    expect(refused(409, 'This entry changed meanwhile. Reload the page to see it as it is now.', 'ACTION_CHANGED').message).toBe('This entry changed meanwhile.')
    expect(refused(409, changed, 'ACTION_RUNNING').message).toBe(changed)
  })

  it('takes a step the sentence already ends with out of the sentence', () => {
    expect(refused(410, 'This card expired. Ask again to get a new one.', 'ACTION_EXPIRED').message).toBe('This card expired.')
    expect(refused(500, 'May have saved. Open the record to check.', 'ACTION_UNKNOWN').message).toBe('May have saved.')
    expect(refused(409, 'Only the last confirmed change to this record can be undone.', 'ACTION_NOT_LATEST').message).toBe('Only the last confirmed change to this record can be undone.')
  })

  it('offers Try again after a dropped connection, thrown by fetch or by an unreadable reply', () => {
    for (const e of [new TypeError('Failed to fetch'), new ApiError(0, 'The server could not be reached. Check your connection and try again.')]) {
      expect(refusalOf(e, 'manager')).toEqual({ message: 'The server could not be reached.', step: { text: 'Check your connection, then try again.', action: 'retry' } })
    }
  })

  it('names the role a card was made in when the role has moved', () => {
    expect(refused(403, 'This card was made in another role. Switch back to act on it.', 'ACTION_ROLE').step).toEqual({ text: `The ${ROLE_LABELS.manager} role can act on it.`, action: null })
    expect(refusalOf(new ApiError(403, 'x', { code: 'ACTION_ROLE' }), 'hrbp').step.text).toBe(`The ${ROLE_LABELS.hrbp} role can act on it.`)
  })

  it('names who may act on a 403 outside the team', () => {
    const { message, step } = refused(403, 'This check-in is outside your teams.')
    expect(message).toBe('This check-in is outside your teams.')
    expect(step.text).toBe(`An ${ROLE_LABELS.hrbp} or ${ROLE_LABELS.manager.toLowerCase()} who covers this team can act on it.`)
  })

  it('ends a card whose Confirm the service refused with a 403, and leaves one refused for its role open', () => {
    expect(refused(403, 'This check-in is outside your teams.', 'ACTION_REFUSED').step.ended).toBe('failed')
    expect(refused(403, 'This check-in is outside your teams.').step.ended).toBeUndefined()
    expect(refused(403, 'This card was made in another role. Switch back to act on it.', 'ACTION_ROLE').step.ended).toBeUndefined()
  })

  it('takes the kind\'s own next step when the server sends one, linked', () => {
    const { step } = refused(409, 'This check-in is already recorded.', 'ACTION_REFUSED', { nextStep: 'Open the check-in to see it as it is now.' })
    expect(step).toMatchObject({ text: 'Open the check-in to see it as it is now.', action: 'open' })
  })

  it('ends a card the service refused at Confirm with a code of its own, as a log card’s duplicate (B1)', () => {
    const nextStep = 'Open the Log form to check the fields and save from there.'
    expect(refused(409, 'Deposit Account Services already has this intervention starting October 26, 2026 (IL-1101). Open it to correct it instead.', 'DUPLICATE', { nextStep }).step).toMatchObject({ text: nextStep, action: 'open', ended: 'failed' })
    expect(refused(400, 'Coaching was retired, so teams can no longer log it. Choose another option or Other.', 'OPTION_INACTIVE', { nextStep }).step.ended).toBe('failed')
  })

  it('names the entry a refusal points at, which the card opens instead of the form (F19)', () => {
    const nextStep = 'Open the Log form to check the fields and save from there.'
    expect(refused(409, 'Deposit Account Services already has this intervention starting October 26, 2026 (IL-1101). Open it to correct it instead.', 'DUPLICATE', { nextStep, interventionId: 'IL-1101' }).record).toBe('IL-1101')
    expect(refused(409, 'This entry has a recorded check-in, so it can no longer be removed.', 'ACTION_CHANGED', { nextStep: 'Open the entry to see it as it is now.', interventionId: 'IL-1102' })).toMatchObject({ record: 'IL-1102', step: { action: 'open' } })
    expect(refused(409, 'x', 'ACTION_CHANGED').record).toBeUndefined()
  })

  it('leaves a card that was being decided in the status the server left it', () => {
    expect(refused(410, 'x', 'ACTION_EXPIRED').step.ended).toBe('expired')
    expect(refused(409, 'x', 'ACTION_CHANGED').step.ended).toBe('failed')
    expect(refused(409, 'x', 'ACTION_REFUSED').step.ended).toBe('failed')
    expect(refused(500, 'x', 'ACTION_FAILED').step.ended).toBe('failed')
    expect(refused(500, 'x', 'ACTION_UNKNOWN').step.ended).toBe('unknown')
    expect(refused(409, 'x', 'ACTION_RUNNING').step.ended).toBeUndefined()
    expect(refused(409, 'x', 'ACTION_NOT_LATEST').step.ended).toBeUndefined()
  })

  it('still gives a step for a code it does not know', () => {
    expect(refused(500, 'Boom.').step).toEqual({ text: 'Wait a moment, then try again.', action: 'retry' })
    expect(refused(409, 'Taken.').step).toEqual({ text: 'Open the record to see it as it is now.', action: 'open' })
  })
})
