// New server sentences never use causal wording (hard rule 5, contract section D).
import { describe, expect, it } from 'vitest'
import { ACTION_KIND_LABELS, ACTION_KINDS, CANCEL_REASON_LABELS, CARD_FIELDS } from '../../shared/actions'
import { ASK_PAUSED, FILL_PAUSED } from '../../shared/ai'
import { BANNED_PHRASES } from '../../shared/domain'
import { ACTIONS } from '../../server/agent/actions'
import { ACTION_TEXT } from '../../server/agent/pending'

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
})
