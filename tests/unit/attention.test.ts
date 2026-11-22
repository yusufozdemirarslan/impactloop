// "Needs attention" (FR-13, UX-13): Home's list and the Interventions page's tab share one rule (shared/attention.ts), so
// for every seeded scope Home's items name exactly the interventions the tab lists.
import { describe, expect, it } from 'vitest'
import { Engine } from '../../server/analysis/engine'
import { dashboard, interventionList } from '../../server/analysis/reports'
import { rawFromCsv } from '../../server/data/load'
import { attentionReasons, needsAttention, type AttentionFacts } from '../../shared/attention'
import { INTERVENTION_VIEWS } from '../../shared/metrics'
import { inView } from '../../src/lib/interventionViews'

const facts = (over: Partial<AttentionFacts> = {}): AttentionFacts => ({ overdue: 0, checkInsOpen: true, type: 'Weekly one-on-ones', categorized: true, assessment: { state: 'verdict' }, ...over })

describe('the Needs attention rule', () => {
  it('names each reason in Home’s order: overdue, else not carried out, else completion unknown, and an uncategorized "Other" besides', () => {
    expect(attentionReasons(facts())).toEqual([])
    expect(needsAttention(facts())).toBe(false)
    expect(attentionReasons(facts({ overdue: 2 }))).toEqual(['overdue'])
    // Overdue check-ins come first: an overdue intervention is not listed again as not carried out or completion unknown.
    expect(attentionReasons(facts({ overdue: 1, assessment: { state: 'completion-unknown' } }))).toEqual(['overdue'])
    expect(attentionReasons(facts({ overdue: 1, assessment: { state: 'not-carried-out' } }))).toEqual(['overdue'])
    expect(attentionReasons(facts({ assessment: { state: 'not-carried-out' } }))).toEqual(['not-carried-out'])
    expect(attentionReasons(facts({ assessment: { state: 'not-carried-out' }, checkInsOpen: false }))).toEqual(['not-carried-out'])
    expect(attentionReasons(facts({ assessment: { state: 'completion-unknown' } }))).toEqual(['completion-unknown'])
    expect(attentionReasons(facts({ type: 'Other', categorized: false }))).toEqual(['uncategorized'])
    expect(attentionReasons(facts({ type: 'Other', categorized: false, overdue: 3 }))).toEqual(['overdue', 'uncategorized'])
    expect(attentionReasons(facts({ type: 'Other', categorized: true }))).toEqual([])
    for (const state of ['descriptive', 'not-reportable', 'unreliable', 'stopped'] as const) expect(needsAttention(facts({ assessment: { state } })), state).toBe(false)
  })

  it('leaves out completion unknown once check-ins have closed, since the missing one can no longer be recorded (FR-03)', () => {
    expect(attentionReasons(facts({ assessment: { state: 'completion-unknown' }, checkInsOpen: false }))).toEqual([])
    expect(needsAttention(facts({ assessment: { state: 'completion-unknown' }, checkInsOpen: false }))).toBe(false)
  })
})

describe('Home and the Interventions tab', () => {
  const engine = new Engine(rawFromCsv())
  const teams = [...engine.teams.values()]
  const inUnits = (...units: string[]) => new Set(teams.filter((t) => units.includes(t.unitId)).map((t) => t.id))
  // The scopes of the seeded accounts (server/services/accounts.ts): the demo account's HR business partner and manager
  // roles, and the test-only HR business partner and managers.
  const SCOPES: [string, Set<string>][] = [
    ['HR business partner of all four sites', inUnits('ashford', 'bellmont', 'carrow', 'dunmore')],
    ['HR business partner of Carrow and Dunmore', inUnits('carrow', 'dunmore')],
    ['manager of Mortgage Servicing and Deposit Account Services', new Set(['C', 'G'])],
    ['manager of Card Fraud Detection', new Set(['D'])],
    ['manager of Digital Wallet Support', new Set(['QQ'])],
  ]

  it.each(SCOPES)('name the same interventions for the %s, Home with one item for each reason', (_, teamIds) => {
    const rows = interventionList(engine, teamIds)
    const notices = dashboard(engine, teamIds).notices
    const tab = rows.filter(needsAttention)
    expect([...new Set(notices.map((n) => n.interventionId))].sort()).toEqual(tab.map((r) => r.id).sort())
    for (const r of tab) expect(notices.filter((n) => n.interventionId === r.id).map((n) => n.kind), r.id).toEqual(attentionReasons(r))
  })

  it('keep the counts the screens show: 13 for the HR business partner of all four sites (1 among the improvements), 2 for the manager of Mortgage Servicing and Deposit Account Services', () => {
    const all = interventionList(engine, SCOPES[0][1])
    expect(all.filter(needsAttention)).toHaveLength(13)
    expect(all.filter((r) => r.assessment.label === 'Meaningful improvement' && needsAttention(r))).toHaveLength(1)
    // The tab's earlier rule counted only the overdue IL-1050 here; Home also lists IL-0995, an uncategorized "Other" entry.
    expect(interventionList(engine, SCOPES[2][1]).filter(needsAttention).map((r) => r.id).sort()).toEqual(['IL-0995', 'IL-1050'])
    // Completion unknown with check-ins closed: the tab used to list these, and Home never did.
    for (const id of ['IL-0902', 'IL-0908', 'IL-0910', 'IL-0922']) {
      const r = all.find((x) => x.id === id)!
      expect([r.assessment.state, r.checkInsOpen, needsAttention(r)], id).toEqual(['completion-unknown', false, false])
    }
  })

  // K13: an intervention in no tab but All would leave the tabs' empty texts untrue in a scope that holds only such ones.
  it.each(SCOPES)('put every intervention for the %s in a tab besides All', (_, teamIds) => {
    for (const r of interventionList(engine, teamIds)) expect(INTERVENTION_VIEWS.filter((v) => v !== 'all' && inView(r, v)), r.id).not.toEqual([])
  })

  it('list completion unknown with check-ins closed under No verdict yet, and with check-ins open under Needs attention (K13)', () => {
    const all = interventionList(engine, SCOPES[0][1])
    const tabs = (id: string) => INTERVENTION_VIEWS.filter((v) => v !== 'all' && inView(all.find((x) => x.id === id)!, v))
    for (const id of ['IL-0902', 'IL-0908', 'IL-0910', 'IL-0922']) expect(tabs(id), id).toEqual(['waiting'])
    // IL-1050 still has overdue check-ins to record.
    expect(tabs('IL-1050')).toEqual(['attention'])
    expect(all.filter((r) => inView(r, 'waiting')).map((r) => r.assessment.state).filter((s) => s === 'completion-unknown')).toHaveLength(4)
  })

  it('say completion stays unknown only for an overdue intervention whose completion is unknown (B01)', () => {
    const rows = interventionList(engine, SCOPES[0][1])
    const overdue = dashboard(engine, SCOPES[0][1]).notices.filter((n) => n.kind === 'overdue')
    expect(overdue.length).toBeGreaterThan(2)
    for (const n of overdue) {
      const r = rows.find((x) => x.id === n.interventionId)!
      expect(n.text.endsWith('Completion stays unknown until it is recorded.'), `${n.interventionId}: ${r.assessment.completion}`).toBe(r.assessment.completion === 'Completion unknown')
    }
    // International Banking's work-schedule redesign was carried out and has its verdict; Deposit Account Services's recognition routine waits on its check-ins.
    expect(overdue.find((n) => n.interventionId === 'IL-0985')!.text).toBe('Work-schedule redesign on International Banking, started Feb 2, 2026.')
    expect(overdue.find((n) => n.interventionId === 'IL-1050')!.text).toBe('Recognition routine on Deposit Account Services, started Feb 16, 2026. Completion stays unknown until it is recorded.')
  })
})
