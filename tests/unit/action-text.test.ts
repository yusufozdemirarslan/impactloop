// New server sentences never use causal wording (hard rule 5, contract section D).
import { describe, expect, it } from 'vitest'
import { BANNED_PHRASES } from '../../shared/domain'
import { ACTIONS } from '../../server/agent/actions'
import { ACTION_TEXT } from '../../server/agent/pending'

describe('Loopy action sentences', () => {
  it('use none of the banned phrases', () => {
    const sentences = [...Object.values(ACTION_TEXT), ...[...ACTIONS.values()].map((k) => k.nextStep)]
    expect(sentences.length).toBeGreaterThan(10)
    for (const text of sentences) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase(), text).not.toContain(phrase.toLowerCase())
  })
})
