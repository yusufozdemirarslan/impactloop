// Ask's addresses (D165, F8, J2): a quarter briefing's address names a quarter id the calendar could hold, or nothing; a
// link from elsewhere opens logging mode only with ?mode=log exactly, and its text is typed in, cut to the box's limit.
import { describe, expect, it } from 'vitest'
import { DESCRIPTION_MAX, QUESTION_MAX, readAskAddress } from '../../src/components/ask/address'

describe('readAskAddress', () => {
  it('reads the bell’s briefing address and drops a value that names no quarter', () => {
    expect(readAskAddress('?briefing=2026Q4')).toEqual({ conversation: null, draft: null, briefing: '2026Q4', logging: false })
    for (const bad of ['?briefing=2026Q5', '?briefing=Q4', '?briefing=2026Q4x', '?briefing=', '?briefing=../2026Q4']) expect(readAskAddress(bad).briefing, bad).toBeNull()
  })

  it('opens logging mode for ?mode=log only, with the text typed in and never more than the box takes (J2)', () => {
    const q = 'Log weekly one-on-ones for Deposit Account Services from November 2, 2026.'
    expect(readAskAddress(`?mode=log&q=${encodeURIComponent(q)}`)).toEqual({ conversation: null, draft: q, briefing: null, logging: true })
    expect(readAskAddress('?mode=log')).toEqual({ conversation: null, draft: null, briefing: null, logging: true })
    for (const other of ['?mode=LOG', '?mode=logging', '?mode=', '?mode=log%20', '?q=Log+coaching', '?log=1']) expect(readAskAddress(other).logging, other).toBe(false)
    const long = 'a'.repeat(DESCRIPTION_MAX + 50)
    expect(readAskAddress(`?mode=log&q=${long}`).draft).toHaveLength(DESCRIPTION_MAX)
    expect(readAskAddress(`?q=${long}`).draft).toHaveLength(QUESTION_MAX)
  })
})
