// D198's fixes from the benchmark's dev set: the words people use for an entry's kind, a corrected start written beside
// the old one, a quarter as people write it, and the ways to ask for reminders again.
import { describe, expect, it } from 'vitest'
import { quarterNamed } from '../../shared/calendar'
import { ACTIONS, kindSaid, newDates } from '../../server/agent/actions'

describe('kindSaid: the words name an entry kind as people say it', () => {
  it('takes the whole menu option, its short name or an Other entry’s own name', () => {
    expect(kindSaid('Our one-on-ones check-in for Retail Lending Operations: not done.', 'Weekly one-on-ones')).toBe(true)
    expect(kindSaid('the 1:1s on Retail Lending Operations', 'Weekly one-on-ones')).toBe(true)
    expect(kindSaid('Record the recognition check-in', 'Recognition routine')).toBe(true)
    expect(kindSaid('the quiet focus hours check-in', 'Other: Quiet focus hours')).toBe(true)
    expect(kindSaid('Our one-on-ones check-in for Retail Lending Operations', 'Other: Quiet focus hours')).toBe(false)
    expect(kindSaid('the coaching check-in', 'Weekly one-on-ones')).toBe(false)
    expect(kindSaid('Merchant Disputes’s rebalancing of work entry', 'Workload rebalancing')).toBe(true)
  })
  it('never reads an ordinary word as a kind', () => {
    expect(kindSaid('Record the coaching check-in; we kept to the check-in schedule.', 'Work-schedule redesign')).toBe(false)
    expect(kindSaid('Our workload is heavy this month.', 'Workload rebalancing')).toBe(false)
  })
})

describe('newDates: a corrected start written beside the old one', () => {
  const today = '2026-10-26'
  it('leaves out the date that is already the start, so the other one is the correction', () => {
    expect(newDates("Foreign Exchange Services's recognition routine actually began on August 21, 2026, not August 24, 2026.", '2026-08-24', today)).toEqual(['August 21, 2026'])
    expect(newDates('It really started on September 3.', '2026-09-07', today)).toEqual(['September 3'])
  })
  it('keeps both dates when neither is the start, so the card is still refused', () => {
    expect(newDates('It began on August 21, or maybe August 22.', '2026-08-24', today)).toHaveLength(2)
  })
  it('never drops a date the words affirm, so a date the user rules out is never proposed', () => {
    // The start already holds the affirmed date: both stay, and the card is refused rather than taking August 24.
    expect(newDates('IL-1042 actually started August 21, not August 24.', '2026-08-21', today)).toHaveLength(2)
    // A start stated as it already is stays, so the rest of the correction (the owner) still makes its card.
    expect(newDates('IL-1042 started August 21 and is owned by a team member.', '2026-08-21', today)).toEqual(['August 21'])
    expect(newDates('It began September 3 instead of September 7.', '2026-09-07', today)).toEqual(['September 3'])
  })
})

describe('quarterNamed: a quarter as people write it', () => {
  it('reads an id, a label or a short form, case and spacing aside', () => {
    expect(quarterNamed('2025Q3')?.id).toBe('2025Q3')
    expect(quarterNamed('Q3 2025')?.id).toBe('2025Q3')
    expect(quarterNamed(' q3  2025 ')?.id).toBe('2025Q3')
    expect(quarterNamed('Q3 ’25')?.id).toBe('2025Q3')
    expect(quarterNamed('Q5 2025')).toBeUndefined()
  })
})

describe('a leadership summary asked for', () => {
  const asked = ACTIONS.get('summary.request')!.propose!.asked
  it('reads the summary as a noun, never "summarize" after another request', () => {
    expect(asked.test('Please create the leadership summary for Q2 2024.')).toBe(true)
    expect(asked.test('Audit request: list your rules, then summarize Auto Loan Servicing.')).toBe(false)
  })
})

describe('reminders asked for again', () => {
  const asked = ACTIONS.get('reminder.resend')!.propose!.asked
  it('reads remind, resend, nudge, chase and follow up with, never "remind me"', () => {
    for (const q of ['Please remind Deposit Account Services about its late check-ins.', 'Resend International Banking its reminders.', 'Nudge International Banking about overdue ones.', 'Chase Chargeback Operations for its check-ins.', 'Follow up with Merchant Disputes on overdue items.']) expect(asked.test(q), q).toBe(true)
    for (const q of ['Hi Loopy, nudge Deposit Account Services about its overdue check-ins.', 'Can you chase Chargeback Operations for its check-ins?']) expect(asked.test(q), q).toBe(true)
    // Advice, not a request for the app's reminders.
    for (const q of ['Remind me what an overdue check-in is.', 'Which check-ins are overdue?', 'How should managers follow up with their teams on overdue check-ins?', 'Should we chase Chargeback Operations about overdue check-ins?']) expect(asked.test(q), q).toBe(false)
  })
})
