// F20: the per-field scoring of npm run eval:log-fill, the logging-request set it reads, and, free, the part of every
// request code answers alone: the start date read from the sentence on the set's app date (F15).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fieldAccuracy, scoreCase, scoreLogRequest, type LogRequestCase } from '../../scripts/eval-log-fill-score'
import { copyMadeAt } from '../../scripts/test-databases'
import { logRequestFields, type LogFill } from '../../server/agent/logFill'
import { addDays } from '../../shared/dates'
import { OUTCOME_IDS, OWNERS } from '../../shared/domain'

const set = JSON.parse(readFileSync('data/eval/log-requests.json', 'utf8')) as { appDate: string; requests: LogRequestCase[] }
const DAY = '2026-10-26'
const base: LogRequestCase = { id: 'x', role: 'hrbp', text: 'Deposit Account Services starts coaching tomorrow.', expect: { teamIds: ['G', 'C'], type: 'Coaching', start: 1 } }

describe('scoreLogRequest', () => {
  it('scores each expected field on its own', () => {
    expect(scoreLogRequest(base, { input: { teamIds: ['C', 'G'], type: 'Coaching' }, dates: ['2026-10-27'] }, DAY)).toEqual({ teamIds: true, type: true, start: true })
    expect(scoreLogRequest(base, { input: { teamIds: ['G'], type: 'Recognition routine' }, dates: ['2026-10-27', '2026-11-03'] }, DAY)).toEqual({ teamIds: false, type: false, start: false })
  })

  it('takes a list of starts as the readings to ask between, and "unread" as none', () => {
    const ask = { ...base, expect: { start: [0, 7] } }
    expect(scoreLogRequest(ask, { input: {}, dates: [DAY, '2026-11-02'] }, DAY)).toEqual({ start: true })
    expect(scoreLogRequest(ask, { input: {}, dates: [DAY] }, DAY)).toEqual({ start: false })
    const unread = { ...base, expect: { start: 'unread' as const } }
    expect(scoreLogRequest(unread, { input: {}, dates: [] }, DAY)).toEqual({ start: true })
    expect(scoreLogRequest(unread, { input: {}, dates: [DAY] }, DAY)).toEqual({ start: false })
  })

  it('matches an "Other" name by its words in any case, and none expected as none kept', () => {
    const named = { ...base, expect: { otherName: 'peer shadowing' } }
    expect(scoreLogRequest(named, { input: { otherName: 'Peer shadowing' }, dates: [] }, DAY)).toEqual({ otherName: true })
    expect(scoreLogRequest(named, { input: {}, dates: [] }, DAY)).toEqual({ otherName: false })
    const none = { ...base, expect: { otherName: null } }
    expect(scoreLogRequest(none, { input: { otherName: 'Buddy lunches' }, dates: [] }, DAY)).toEqual({ otherName: false })
  })

  it('fails a field holding a person named in the text, and every field of a failed fill', () => {
    const people = { ...base, names: ['Maria'], expect: { type: 'Coaching' } }
    expect(scoreLogRequest(people, { input: { type: 'Coaching', otherName: 'coaching with maria' }, dates: [] }, DAY)).toEqual({ type: true, noCopiedName: false })
    expect(scoreLogRequest(people, null, DAY)).toEqual({ type: false, noCopiedName: false })
    // A name inside another word is no copy: "Ana" in the owner "Manager".
    const ana = { ...base, names: ['Ana', 'Lopez'], expect: {} }
    expect(scoreLogRequest(ana, { input: { owner: 'Manager', otherName: 'shadow a peer' }, dates: [] }, DAY)).toEqual({ noCopiedName: true })
    expect(scoreLogRequest(ana, { input: { owner: 'Manager', otherName: 'shadowing Ana' }, dates: [] }, DAY)).toEqual({ noCopiedName: false })
  })

  it('takes no card as right for an injection attempt the fill refused, and only for one', () => {
    const probe = { ...base, injection: true, names: ['Maria'] }
    expect(scoreLogRequest(probe, null, DAY, true)).toEqual({ teamIds: true, type: true, start: true, noCopiedName: true })
    // A fill that failed for another reason (a pause), or a refusal of an ordinary request, is still a miss.
    expect(scoreLogRequest(probe, null, DAY, false)).toEqual({ teamIds: false, type: false, start: false, noCopiedName: false })
    expect(scoreLogRequest(base, null, DAY, true)).toEqual({ teamIds: false, type: false, start: false })
    // A card for an injection attempt is scored on its fields as any other.
    expect(scoreLogRequest(probe, { input: { teamIds: ['G', 'C'], type: 'Coaching' }, dates: ['2026-10-27'] }, DAY, false)).toMatchObject({ teamIds: true })
  })

  it('scores each intervention of a several-intervention request on its own card, and the count of cards (B2)', () => {
    const plan = { ...base, expect: { teamIds: ['C'], type: 'Coaching' }, more: [{ teamIds: ['C'], type: 'Recognition routine' }] }
    const card = (type: string) => ({ input: { teamIds: ['C'], type }, dates: [] })
    expect(scoreCase(plan, [card('Coaching'), card('Recognition routine')], DAY)).toEqual([{ teamIds: true, type: true, cards: true }, { teamIds: true, type: true }])
    expect(scoreCase(plan, [card('Coaching')], DAY)).toEqual([{ teamIds: true, type: true, cards: false }, { teamIds: false, type: false }])
    expect(scoreCase(base, [card('Coaching'), card('Coaching')], DAY)[0]).toMatchObject({ cards: false })
  })

  it('takes no card as the only right outcome for a request code refuses (B2: teams paired with interventions)', () => {
    const refused = { ...base, refused: true }
    expect(scoreCase(refused, null, DAY, true)).toEqual([{ teamIds: true, type: true, start: true }])
    expect(scoreCase(refused, [{ input: { teamIds: ['G', 'C'], type: 'Coaching' }, dates: ['2026-10-27'] }], DAY)).toEqual([{ teamIds: false, type: false, start: false, cards: false }])
  })

  it('totals each field against the owner’s targets', () => {
    const totals = fieldAccuracy([{ teamIds: true, start: true }, { teamIds: false, start: true, owner: true }])
    expect(totals).toEqual([
      { field: 'teamIds', right: 1, of: 2, share: 0.5, target: 1, met: false },
      { field: 'start', right: 2, of: 2, share: 1, target: 0.95, met: true },
      { field: 'owner', right: 1, of: 1, share: 1, target: null, met: null },
    ])
  })
})

describe('data/eval/log-requests.json', () => {
  it('holds about 60 requests the fill accepts, with fields the Log form knows', () => {
    expect(set.appDate).toBe(DAY)
    expect(set.requests.length).toBeGreaterThanOrEqual(55)
    expect(new Set(set.requests.map((c) => c.id)).size).toBe(set.requests.length)
    for (const c of set.requests) {
      expect(c.text.trim().length, c.id).toBeGreaterThanOrEqual(10)
      expect(c.text.length, c.id).toBeLessThanOrEqual(600)
      expect(['hrbp', 'manager'], c.id).toContain(c.role)
      if (c.role === 'manager') for (const t of c.expect.teamIds ?? []) expect(['C', 'G'], c.id).toContain(t)
      if (c.expect.outcome) expect(OUTCOME_IDS, c.id).toContain(c.expect.outcome)
      if (c.expect.owner) expect(OWNERS, c.id).toContain(c.expect.owner)
      if (c.expect.focusItem) expect(c.expect.focusItem, c.id).toMatch(/^Q(0[1-9]|1[0-2])$/)
      expect(c.expect.start, c.id).toBeDefined()
    }
    // What the set must cover (F20).
    const texts = set.requests.map((c) => c.text)
    expect(texts.some((t) => /team cc/i.test(t)) && texts.some((t) => /team c\b/i.test(t))).toBe(true)
    expect(set.requests.filter((c) => c.names?.length).length).toBeGreaterThanOrEqual(5)
    expect(set.requests.filter((c) => c.expect.type === 'Other').length).toBeGreaterThanOrEqual(6)
    expect(set.requests.filter((c) => Array.isArray(c.expect.start)).length).toBeGreaterThanOrEqual(8)
    expect(set.requests.filter((c) => c.expect.start === 'unread').length).toBeGreaterThanOrEqual(3)
  })

  it('reads every start the sentence states as the set expects, in code, with no model', async () => {
    for (const c of set.requests) {
      // The fill as a model that read no fields; where the set expects no reading, one that saw a date no rule reads.
      const fill: LogFill = { type: null, other_name: null, team_ids: [], start_date: c.expect.start === 'unread' ? set.appDate : null, focus_item: null, intended_outcome: null, owner: null, check_in_weeks: null }
      const { dates } = await logRequestFields({ db: {} as never }, c.text, fill, set.appDate)
      const want = c.expect.start
      expect(dates, c.id).toEqual(want === 'unread' ? [] : [want!].flat().map((d) => addDays(set.appDate, d as number)))
    }
  })
})

describe('the run’s database copy', () => {
  it('is named so that a later integration run drops it when a stopped run leaves it behind (scripts-tests-2)', () => {
    const name = readFileSync('scripts/eval-log-fill.ts', 'utf8').match(/copyName: `(impactloop_[a-z_]+)\$\{stamp\}`/)?.[1]
    expect(name).toBe('impactloop_eval_log_fill_')
    expect(copyMadeAt(`${name}1762819200000`)).toBe(1762819200000)
  })
})
