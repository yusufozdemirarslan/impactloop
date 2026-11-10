// Ask's addresses (D165, F8): a quarter briefing's address names a quarter id the calendar could hold, or nothing.
import { describe, expect, it } from 'vitest'
import { readAskAddress } from '../../src/components/ask/address'

describe('readAskAddress', () => {
  it('reads the bell’s briefing address and drops a value that names no quarter', () => {
    expect(readAskAddress('?briefing=2026Q4')).toEqual({ conversation: null, draft: null, briefing: '2026Q4' })
    for (const bad of ['?briefing=2026Q5', '?briefing=Q4', '?briefing=2026Q4x', '?briefing=', '?briefing=../2026Q4']) expect(readAskAddress(bad).briefing, bad).toBeNull()
  })
})
