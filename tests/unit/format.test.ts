// Signed figures (B14): a change or a likely range end takes its sign from the figure as shown, so one that rounds to
// zero reads "0.0", never "−0.0" or "+0.0", on the screens, in the answer check's notes and in the downloaded summary.
import { describe, expect, it } from 'vitest'
import { formatChange, signedFixed } from '../../shared/format'
import { formatNumber, formatRange, resultLine } from '../../src/lib/format'

describe('signed figures', () => {
  it('never show a signed zero', () => {
    expect(formatChange(-0.04, 1, 'pp')).toBe('0.0 pp')
    expect(formatChange(0.04, 1, 'pts')).toBe('0.0 pts')
    expect(formatChange(-0.004, 2, '')).toBe('0.00')
    // IL-1043's productivity range and IL-0952's satisfaction range, as the intervention pages showed them.
    expect(formatRange(-0.04, 1.2, 1)).toBe('0.0 to +1.2')
    expect(formatRange(-0.8, -0.04, 1)).toBe('−0.8 to 0.0')
    expect(formatNumber(-0.004, 2)).toBe('0.00')
  })

  it('keep the sign of anything that rounds away from zero', () => {
    expect(formatChange(0, 1, '')).toBe('0.0')
    expect(formatChange(-0.06, 1, 'pp')).toBe('−0.1 pp')
    expect(formatChange(23.44, 1, 'pp')).toBe('+23.4 pp')
    expect(formatRange(-0.3, 0.3, 1)).toBe('−0.3 to +0.3')
    expect(formatNumber(-1234.5, 1)).toBe('−1,234.5')
    expect(formatNumber(4405, 0)).toBe('4,405')
    expect(signedFixed(-2.5, 1, false)).toBe('−2.5')
    expect(signedFixed(2.5, 1, false)).toBe('2.5')
  })
})

// One line for a rules result on Loopy's cards, the review brief and earlier results (S6b): a verdict's label, tier and
// confidence, or the state alone when there is no verdict (below the privacy minimum, or while verdicts are paused).
describe('a result in one line', () => {
  it('names a verdict by label, tier and confidence, and anything else by its state', () => {
    expect(resultLine({ label: 'Decline', tier: 2, confidence: 'High', stateLabel: 'Decline' })).toBe('Decline · Tier 2 · High confidence')
    expect(resultLine({ label: 'Mixed result', tier: 3, confidence: null, stateLabel: 'Mixed result' })).toBe('Mixed result · Tier 3')
    expect(resultLine({ label: null, tier: 1, confidence: 'Moderate', stateLabel: 'Not reportable' })).toBe('Not reportable')
  })
})
