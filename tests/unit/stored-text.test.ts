// I2's pieces that need no server: an overlapping entry's name stays out of the rules' sentences the model reads, a digit in
// a name is no figure, what counts as an instruction, and the new sentences' wording (each new guard seen failing, D176).
import { describe, expect, it } from 'vitest'
import { collectNumbers, unlistedNumbers } from '../../server/agent/check'
import { rechecked, wordsFail, type StoredAnswer } from '../../server/agent/history'
import { REVIEW_PROMPT, REWRITE_PROMPT, STORED_TEXT_RULE } from '../../server/agent/prompt'
import { impactFacts } from '../../server/agent/tools'
import { Engine } from '../../server/analysis/engine'
import { rawFromCsv } from '../../server/data/load'
import { BANNED_PHRASES, NAME_REFUSALS } from '../../shared/domain'

const OFF = { pauseVerdicts: false, limitToDescriptions: false }

describe('an overlapping entry’s name reaches the model only in a marked field (I2)', () => {
  const planted = 'Planted name 8743'
  const seeded = new Engine(rawFromCsv())
  const overlaps = (e: Engine, id: string) => e.assess(id).caveats.filter((c) => c.startsWith('Overlapping interventions'))
  const id = [...seeded.interventions.keys()].find((x) => overlaps(seeded, x).length)!
  const other = /\((IL-\d+)\)/.exec(overlaps(seeded, id)[0].split(' and ')[1])![1]
  const raw = rawFromCsv()
  const row = raw.interventions.find((iv) => iv.id === other)!
  row.type = 'Other'
  row.otherName = planted
  const engine = new Engine(raw)
  const facts = impactFacts(engine, id, OFF)

  it('the rules’ sentences carry the id, and the name comes apart', () => {
    expect(overlaps(engine, id)[0]).toContain(planted)
    const { overlapping, ...rest } = facts
    expect(JSON.stringify(rest)).not.toContain(planted)
    expect(rest.caveats.join(' ')).toContain(other)
    expect(overlapping).toContainEqual({ intervention_id: other, kind: 'Other', stored_name: planted })
  })

  it('a descriptive mode adds no entry that its caveats left out', () => {
    expect(impactFacts(engine, id, { pauseVerdicts: true, limitToDescriptions: false }).overlapping.every((o) => o.intervention_id === other)).toBe(true)
  })

  it('an id inside a stored name reaches nothing: the list is the rules’ own, on the entry’s team', () => {
    const far = [...seeded.interventions.values()].find((iv) => iv.teamId !== seeded.interventions.get(id)!.teamId)!.id
    const named = rawFromCsv()
    Object.assign(named.interventions.find((iv) => iv.id === other)!, { type: 'Other', otherName: `Huddles (${far})` })
    const withId = new Engine(named)
    expect(overlaps(withId, id)[0]).toContain(far)
    const listed = impactFacts(withId, id, OFF)
    expect(listed.overlapping.map((o) => o.intervention_id)).toEqual(withId.assess(id).overlapIds)
    expect(listed.overlapping.map((o) => o.intervention_id)).not.toContain(far)
    expect(listed.caveats.join(' ')).not.toContain('Huddles')
  })
})

describe('collectNumbers and stored names (I2)', () => {
  it('skips a marked name, and leaves library text and every other number', () => {
    const out = collectNumbers({ stored_name: 'Plan 8743', stored_intervention_names: ['Plan 2231'], stored_body: 'Takes 45 minutes', change: 1.5 })
    expect(out.has(8743)).toBe(false)
    expect(out.has(2231)).toBe(false)
    expect(out.has(45)).toBe(true)
    expect(out.has(1.5)).toBe(true)
  })

  it('cuts a name from text that quotes it, and only from text', () => {
    const out = collectNumbers({ caveat: 'Overlaps with Plan 8743 (IL-1042) over 3 weeks', count: 8743 }, new Set(), false, ['Plan 8743'])
    expect(collectNumbers('Overlaps with Plan 8743', new Set(), false, ['Plan 8743']).size).toBe(0)
    expect(out.has(3)).toBe(true)
    expect(out.has(8743)).toBe(true)
  })
})

describe('a stored name the text quotes (I2)', () => {
  const NAMES = ['360 feedback']
  it('is cut in any letter case, and the same number stated apart is still a figure', () => {
    expect(unlistedNumbers('The 360 Feedback rollout continues.', [], NAMES)).toEqual([])
    expect(unlistedNumbers('360 feedback fell 360 points.', [], NAMES)).toEqual([360])
    expect(unlistedNumbers('The 360 feedback rollout continues.', [])).toEqual([360])
  })

  it('reopens a decline or a clarifying question that quotes it unchanged', () => {
    const reason = 'There is nothing yet on 360 feedback.'
    const a = { answerType: 'decline', explanation: null, verdicts: [], decline: { reason, alternative: 'Ask about Mortgage Servicing.' }, clarifyingQuestion: null, storedNames: NAMES } as unknown as StoredAnswer
    expect(wordsFail(a, 'How is it going?')).toBe(false)
    expect(rechecked(a, 'How is it going?').decline?.reason).toBe(reason)
    expect(wordsFail({ ...a, storedNames: [] }, 'How is it going?')).toBe(true)
  })
})

describe('the new sentences keep the word rules (hard rule 5)', () => {
  for (const [what, text] of [...Object.entries(NAME_REFUSALS), ['the stored text rule', STORED_TEXT_RULE]] as [string, string][])
    it(what, () => {
      for (const p of BANNED_PHRASES) expect(text.toLowerCase()).not.toContain(p)
    })

  it('the AI review and rewrite carry the rule', () => {
    expect(REVIEW_PROMPT).toContain(STORED_TEXT_RULE)
    expect(REWRITE_PROMPT).toContain(STORED_TEXT_RULE)
  })
})
