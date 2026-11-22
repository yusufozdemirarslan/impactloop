// Rules-only Loopy (S4: F7, C1, F13, A5, P5, N2; S6: C2, C6, A2, N3 a) as pure functions over the engine built from the seed data, with no
// database and no model: its sentences, the agenda, the rules' predicted flags, the result-changed check and the page a
// path names. Routes and roles are in tests/integration/rules-loopy.test.ts.
import { describe, expect, it, vi } from 'vitest'
import { ASK_PAUSED, FILL_PAUSED } from '../../shared/ai'
import { ATTENTION_KINDS } from '../../shared/attention'
import { BRIEF_TEXT, BRIEFING_TEXT, briefingNotice, capabilityText, categorizeText, checkInStarter, CLOSES_TEXT, followUps, isCapabilityQuestion, KICKOFF_TEXT, loggingText, MOVED_TEXT, noCheckInText, PORTFOLIO_TEXT, RESULT_CHANGED_NOTE, summaryMissingText } from '../../shared/briefing'
import { nextStepLinks, type NextStepEntry, type NextStepResult } from '../../shared/links'
import { correctionWarnings, lockNote, loggedLateNote, START_TOO_EARLY } from '../../shared/corrections'
import { causalPhrasesIn, MENU_TYPES, type Role, type VerdictLabel } from '../../shared/domain'
import type { AnswerDto, AnswerVerdict, CheckInRowDto } from '../../shared/api'
import { quarterOf } from '../../shared/dates'
import { agenda, cameDue, checkInStarters, NEXT_STEP_ORDER, nextQuarterForecast, portfolio, quarterResults, teamBrief, whatMoved } from '../../server/analysis/briefing'
import { ACTIONS, capabilities, SUMMARY_NOTE } from '../../server/agent/actions'
import { CHECK_IN_NOTE } from '../../server/agent/logFill'
import { cautionFlag, Engine, NO_VERDICT_DATE, PREDICTED_FLAGS } from '../../server/analysis/engine'
import { interventionList, interventionSummary } from '../../server/analysis/reports'
import type { RawIntervention } from '../../server/analysis/types'
import { moded, PAUSED_ENDED_NOTE, resultChanged, withModes, type StoredAnswer } from '../../server/agent/history'
import { pageContext } from '../../server/agent/pageContext'
import { rawFromCsv } from '../../server/data/load'
import type { Scope } from '../../server/scope'
import { teamsNamed } from '../../server/agent/check'

const engine = new Engine(rawFromCsv())
const OFF = { pauseVerdicts: false, limitToDescriptions: false }
const PAUSE = { pauseVerdicts: true, limitToDescriptions: false }
const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

describe('rules-only Loopy sentences', () => {
  it('use no causal words (hard rule 5); the content check reads only src/', () => {
    const sentences = [
      loggingText(36, 48, 'Q4 2025'),
      summaryMissingText('Q3 2026'),
      RESULT_CHANGED_NOTE,
      lockNote(['start date', 'Turnover'], true),
      START_TOO_EARLY,
      loggedLateNote('2026-10-12', '2026-10-26')!,
      PREDICTED_FLAGS.overlap('Weekly one-on-ones (IL-1042)', 'intended outcome'),
      PREDICTED_FLAGS.overlap('Weekly one-on-ones (IL-1042)', 'focus item'),
      PREDICTED_FLAGS.q12,
      ASK_PAUSED.day,
      FILL_PAUSED.day,
    ]
    for (const s of sentences) expect(causalPhrasesIn(s), s).toEqual([])
  })
})

describe('agenda (C1)', () => {
  const MANAGER = new Set(['C', 'G'])
  const ALL = new Set(engine.teams.keys())

  it('lists Home’s own items in Home’s order, by reason then team name, and only for the scope', () => {
    for (const [role, teams] of [['manager', MANAGER], ['hrbp', ALL]] as const) {
      const { attention } = agenda(engine, teams, role, [])
      expect(attention.length, role).toBeGreaterThan(0)
      // Every item names an intervention on a team in the scope.
      for (const n of attention) expect(teams.has(engine.interventions.get(n.interventionId)!.teamId), n.interventionId).toBe(true)
      for (const [i, n] of attention.entries()) {
        if (!i) continue
        const prev = attention[i - 1]
        const order = ATTENTION_KINDS.indexOf(prev.kind) - ATTENTION_KINDS.indexOf(n.kind)
        expect(order, `${prev.interventionId} before ${n.interventionId}`).toBeLessThanOrEqual(0)
        if (!order) expect(byName(engine.teams.get(engine.interventions.get(prev.interventionId)!.teamId)!.name, engine.teams.get(engine.interventions.get(n.interventionId)!.teamId)!.name)).toBeLessThanOrEqual(0)
      }
    }
    // Deposit Account Services's "Other" entry comes after its overdue check-ins, as on Home, though the dashboard lists it first.
    expect(agenda(engine, MANAGER, 'manager', []).attention.map((n) => [n.kind, n.interventionId])).toEqual([
      ['overdue', 'IL-1050'],
      ['uncategorized', 'IL-0995'],
    ])
  })

  it('gives HR business partners Home’s logging count only, never a list of teams', () => {
    expect(agenda(engine, MANAGER, 'manager', []).logging).toBeNull()
    expect(agenda(engine, ALL, 'hrbp', []).logging).toEqual({ text: '36 / 48 teams with an intervention logged since the Q4 2025 survey', link: '/app#intervention-dashboard' })
  })

  it('lists due check-ins overdue first, then by team name and due date', () => {
    const row = (id: number, teamName: string, dueDate: string, overdue: boolean) => ({ id, number: 1, dueDate, recordedDate: null, response: null, late: false, lateIfNow: false, overdue, intervention: { id: 'IL-1', typeLabel: 'Coaching', teamId: teamName.slice(5), teamName, status: 'Active' } }) as CheckInRowDto
    const due = [row(1, 'Deposit Account Services', '2026-10-30', false), row(2, 'Deposit Account Services', '2026-10-01', true), row(3, 'Mortgage Servicing', '2026-11-01', false), row(4, 'Mortgage Servicing', '2026-10-05', true), row(5, 'Mortgage Servicing', '2026-10-28', false)]
    expect(agenda(engine, MANAGER, 'manager', due).due.map((r) => r.id)).toEqual([2, 4, 1, 5, 3])
  })
})

describe('Engine.predictedFlags (F13)', () => {
  /** An entry not saved yet, logged today, as the Log form's preview assesses it. */
  const entry = (teamId: string, focus: string, outcome: string, startDate: string): RawIntervention => ({
    id: 'IL-preview',
    teamId,
    type: 'Preview',
    otherName: null,
    playbookCategory: null,
    focusItem: focus as RawIntervention['focusItem'],
    outcome,
    startDate,
    loggedDate: engine.currentDate,
    owner: 'Manager',
    checkInWeeks: 4,
    stoppedDate: null,
    assessedFocusItem: focus as RawIntervention['focusItem'],
    assessedOutcome: outcome,
    assessedStartDate: startDate,
    loggedDuringUse: true,
  })

  it('names a predicted overlap on the team, worded with "if"', () => {
    // Mortgage Servicing's weekly one-on-ones (IL-1042: Q05, turnover) run until January 1, 2027, into this entry's after quarters.
    expect(engine.predictedFlags(entry('C', 'Q01', 'turnover', '2026-10-12'))).toEqual([PREDICTED_FLAGS.overlap('Weekly one-on-ones (IL-1042)', 'intended outcome')])
    expect(engine.predictedFlags(entry('C', 'Q05', 'csat', '2026-10-19'))).toEqual([PREDICTED_FLAGS.overlap('Weekly one-on-ones (IL-1042)', 'focus item')])
    // Started today, its first after quarter begins as IL-1042 ends.
    expect(engine.predictedFlags(entry('C', 'Q05', 'csat', engine.currentDate))).toEqual([])
    expect(PREDICTED_FLAGS.overlap('X', 'focus item')).toMatch(/^If /)
    // Logged 14 days after the start, nothing is said before Save: that line comes after it (H1); nor on another team.
    expect(engine.predictedFlags(entry('C', 'Q01', 'productivity', '2026-10-12'))).toEqual([])
  })

  it('names Q12’s four after quarters, with or without a team', () => {
    expect(engine.predictedFlags(entry('', 'Q12', 'csat', engine.currentDate))).toEqual([PREDICTED_FLAGS.q12])
    expect(engine.predictedFlags(entry('', 'Q12', 'csat', '2026-10-12'))).toEqual([PREDICTED_FLAGS.q12])
  })

  it('gives a team below the privacy minimum only that reason, never its other entries', () => {
    // Identity Theft Response has IL-1051 (Q05, turnover), which would otherwise overlap.
    expect(engine.panel.belowMinimum('K')).toBe(true)
    expect(engine.predictedFlags(entry('K', 'Q05', 'turnover', '2026-10-12'))).toEqual([NO_VERDICT_DATE.privacy])
  })

  it('says nothing more past LOG_LIMIT_DAYS, where no verdict comes at all', () => {
    expect(engine.predictedFlags(entry('C', 'Q12', 'turnover', '2026-09-03'))).toEqual([])
  })
})

describe('the rules’ lines on an entry’s dates (H1)', () => {
  it('says after Save that logging more than a week after the start lowers a verdict’s confidence, until no verdict comes', () => {
    expect(loggedLateNote('2026-10-19', '2026-10-26')).toBeNull()
    expect(loggedLateNote('2026-10-18', '2026-10-26')).toBe('Logged 8 days after the start: if a verdict comes, its confidence is one level lower.')
    expect(loggedLateNote('2026-09-26', '2026-10-26')).toMatch(/^Logged 30 days /)
    expect(loggedLateNote('2026-09-25', '2026-10-26')).toBeNull()
  })

  it('warns on the Correct panel when a new start before the lock leaves the result descriptive for good', () => {
    const fresh = { loggedDate: '2026-10-20', startDate: '2026-10-12' }
    expect(correctionWarnings(fresh, '2026-09-01', '2026-10-26')).toEqual([START_TOO_EARLY])
    // Within 30 days of the logged date, unchanged, or after the lock (the assessment keeps its start): nothing.
    expect(correctionWarnings(fresh, '2026-09-20', '2026-10-26')).toEqual([])
    expect(correctionWarnings({ ...fresh, startDate: '2026-09-01' }, '2026-09-01', '2026-10-26')).toEqual([])
    expect(correctionWarnings(fresh, '2026-09-01', '2026-11-04')).toEqual([])
  })

  it('builds the correction route’s lock note', () => {
    expect(lockNote(['start date'], false)).toBe('Logged more than 14 days ago, so the assessment still uses the original start date.')
    expect(lockNote(['Turnover', 'start date'], true)).toBe('Logged more than 14 days ago, so the assessment still uses the original Turnover and start date; the new measures appear as exploratory.')
  })
})

describe('resultChanged (A5)', () => {
  const card = (id: string): AnswerVerdict => {
    const s = interventionSummary(engine, engine.interventions.get(id)!)
    return { interventionId: id, teamId: s.teamId, teamName: s.teamName, typeLabel: s.typeLabel, status: s.status, assessment: s.assessment, charts: [], discussion: null }
  }
  const answer = (verdicts: AnswerVerdict[], over: Partial<StoredAnswer> = {}): StoredAnswer => ({ answerType: 'verdict', restatement: '', explanation: null, explanationSource: 'rule-based', verdicts, trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'passed', model: '', synthetic: true, ...over })

  it('lists only the cards whose rules-based result differs from today’s', () => {
    expect(resultChanged(answer([card('IL-1042'), card('IL-1050')]), engine, OFF)).toEqual([])
    const old = card('IL-1050')
    const changes: Partial<AnswerVerdict['assessment']>[] = [{ state: 'descriptive' }, { tier: 2 }, { completion: 'Carried out' }, { isFinal: true }, { earliestVerdictDate: '2027-01-01' }, { plan: { ...old.assessment.plan, after: ['2026Q2'] } }]
    for (const changed of changes) {
      expect(resultChanged(answer([card('IL-1042'), { ...old, assessment: { ...old.assessment, ...changed } }]), engine, OFF), JSON.stringify(changed)).toEqual(['IL-1050'])
    }
    const verdict = card('IL-1042')
    expect(resultChanged(answer([{ ...verdict, assessment: { ...verdict.assessment, label: 'Decline' } }]), engine, OFF)).toEqual(['IL-1042'])
    expect(resultChanged(answer([{ ...verdict, assessment: { ...verdict.assessment, confidence: 'High' } }]), engine, OFF)).toEqual(['IL-1042'])
    // Fields an older answer lacks read as empty.
    const { isFinal: _final, earliestVerdictDate: _date, ...older } = verdict.assessment
    expect(resultChanged(answer([{ ...verdict, assessment: older as typeof verdict.assessment }]), engine, OFF)).toEqual([])
    expect(resultChanged(answer([], { answerType: 'completion', verdicts: [{ ...old, assessment: { ...old.assessment, tier: 2 } }] }), engine, OFF)).toEqual(['IL-1050'])
  })

  it('marks a card whose id is gone or now names another team or type without reading the entry it names now', () => {
    const c = card('IL-1042')
    const assess = vi.spyOn(engine, 'assess')
    try {
      expect(resultChanged(answer([{ ...c, interventionId: 'IL-9999' }]), engine, OFF)).toEqual(['IL-9999'])
      expect(resultChanged(answer([{ ...c, teamId: 'D' }]), engine, OFF)).toEqual(['IL-1042'])
      expect(resultChanged(answer([{ ...c, typeLabel: 'Coaching' }]), engine, OFF)).toEqual(['IL-1042'])
      expect(assess).not.toHaveBeenCalled()
    } finally {
      assess.mockRestore()
    }
  })

  it('reads a reviewer pause as no change, and leaves an answer that already says a mode ended to that note', () => {
    expect(resultChanged(withModes(answer([card('IL-1042')]), PAUSE), engine, PAUSE)).toEqual([])
    const old = card('IL-1050')
    expect(resultChanged(answer([{ ...old, assessment: { ...old.assessment, tier: 2 } }], { notes: [PAUSED_ENDED_NOTE] }), engine, OFF)).toEqual([])
    // Only verdict and completion answers carry result cards to compare.
    expect(resultChanged(answer([{ ...old, assessment: { ...old.assessment, tier: 2 } }], { answerType: 'decline' }), engine, OFF)).toEqual([])
  })
})

describe('pageContext (P5)', () => {
  const scope = { teamIds: new Set(['C', 'G']), unitIds: new Set(['ashford']), teamLevel: true, label: 'Mortgage Servicing and Deposit Account Services' } as Scope

  it('reads an intervention or a team in the scope from the page’s address alone', () => {
    expect(pageContext(engine, scope, '/interventions/IL-1050')).toMatchObject({ kind: 'intervention', iv: { id: 'IL-1050' } })
    expect(pageContext(engine, scope, '/interventions/IL-1050/?tab=x#check-ins')).toMatchObject({ kind: 'intervention', iv: { id: 'IL-1050' } })
    expect(pageContext(engine, scope, '/teams/G')).toEqual({ kind: 'team', teamId: 'G' })
  })

  it('is no page for anything else: outside the scope, unknown, another screen or none', () => {
    for (const at of ['/interventions/IL-0984', '/teams/D', '/teams/ZZ', '/interventions/IL-9999', '/check-ins?intervention=IL-1050', '/app', '', undefined]) expect(pageContext(engine, scope, at), String(at)).toBeNull()
  })
})

const ENTRY: NextStepEntry = { id: 'IL-1042', type: 'Weekly one-on-ones', otherName: null, focusItem: 'Q05', outcome: 'turnover', teamFunction: 'Customer service', open: true }

describe('S6 rules-only sentences (C2, C5, C6, G5, N1, N3, A2)', () => {
  it('use no causal words (hard rule 5)', () => {
    const link = (a: Partial<NextStepResult>, role: Role = 'manager') => nextStepLinks({ state: 'verdict', expansionQualifies: false, ...a }, ENTRY, { role, canLog: true, teams: 3 })
    const sentences = [
      briefingNotice('Q4 2026'),
      ...Object.values(BRIEFING_TEXT).map((t) => (typeof t === 'function' ? t('Q4 2026') : t)),
      KICKOFF_TEXT.arrived('Q4 2026'),
      KICKOFF_TEXT.rule,
      KICKOFF_TEXT.logged(0, 2, 'Q4 2026'),
      KICKOFF_TEXT.teamResults('Mortgage Servicing'),
      KICKOFF_TEXT.logFor('Mortgage Servicing'),
      CLOSES_TEXT.heading('Q4 2026', 'Friday, January 1, 2027'),
      CLOSES_TEXT.checkIn('Recognition routine', 'Deposit Account Services', 'Monday, October 26, 2026'),
      CLOSES_TEXT.ending('Weekly one-on-ones', 'Mortgage Servicing', 'IL-1042', 'Q4 2026'),
      CLOSES_TEXT.undo,
      CLOSES_TEXT.lock,
      CLOSES_TEXT.none,
      noCheckInText('Coaching', 'Mortgage Servicing'),
      CHECK_IN_NOTE,
      checkInStarter('Recognition routine', 'Deposit Account Services'),
      capabilityText([]),
      capabilityText(capabilities('hrbp', OFF)),
      SUMMARY_NOTE,
      ...[...ACTIONS.values()].map((k) => k.nextStep),
      ...[{ expansionQualifies: true, label: 'Meaningful improvement' as const }, { label: 'Decline' as const }, { state: 'completion-unknown' }].flatMap((a) => link(a).map((l) => l.text)),
      ...quarterResults(engine, new Set(engine.teams.keys()), '2026Q3', OFF, 'hrbp', new Set<string>(MENU_TYPES)).flatMap((r) => r.links.map((l) => l.text)),
    ]
    for (const s of sentences) expect(causalPhrasesIn(s), s).toEqual([])
  })

  it('know the few whole capability questions, and only those', () => {
    for (const q of ['What can you do?', 'what can you do', 'How can you help me?', 'What can Loopy do?']) expect(isCapabilityQuestion(q), q).toBe(true)
    for (const q of ['What can you do about Mortgage Servicing?', 'Can you do it?', 'What did the coaching do?']) expect(isCapabilityQuestion(q), q).toBe(false)
  })
})

describe('nextStepLinks (A2): the rules’ state and label pick each next step’s one action', () => {
  const MANAGER = { role: 'manager' as const, canLog: true, teams: 2 }
  const verdict = (label: VerdictLabel, more: Partial<NextStepResult> = {}): NextStepResult => ({ state: 'verdict', label, confidence: 'High', expansionQualifies: false, ...more })

  it('expands with D48’s Log link: the entry’s own plan and no team, an "Other" name kept out of the address', () => {
    expect(nextStepLinks(verdict('Meaningful improvement', { expansionQualifies: true }), ENTRY, MANAGER)).toEqual([{ kind: 'log', text: 'Log the same intervention for another team', to: '/log?type=Weekly+one-on-ones&focus=Q05&outcome=turnover' }])
    const other = nextStepLinks(verdict('Meaningful improvement', { expansionQualifies: true }), { ...ENTRY, type: 'Other', otherName: 'Walking meetings' }, { ...MANAGER, teams: 5 })
    expect(other).toEqual([{ kind: 'log', text: 'Log the same intervention for more teams', to: '/log?type=Other&focus=Q05&outcome=turnover', state: { name: 'Walking meetings' } }])
    for (const l of other) expect(l.to).not.toMatch(/team=|Walking/)
    // No other team to log for, or no Log form for the role or option: nothing.
    expect(nextStepLinks(verdict('Meaningful improvement', { expansionQualifies: true }), ENTRY, { ...MANAGER, teams: 1 })).toEqual([])
    expect(nextStepLinks(verdict('Meaningful improvement', { expansionQualifies: true }), ENTRY, { ...MANAGER, canLog: false })).toEqual([])
  })

  it('gives the discontinue steps a filtered playbook link, and a manager the Stop panel only while the entry is open', () => {
    const playbook = { kind: 'playbook', text: 'See playbook alternatives (Customer service, voluntary turnover)', to: '/playbook?fn=Customer+service&outcome=turnover' }
    const stop = { kind: 'stop', text: 'Open the Stop panel', to: '/interventions/IL-1042?panel=stop' }
    for (const label of ['No meaningful change', 'Decline'] as const) {
      expect(nextStepLinks(verdict(label), ENTRY, MANAGER), label).toEqual([playbook, stop])
      expect(nextStepLinks(verdict(label), { ...ENTRY, open: false }, MANAGER), label).toEqual([playbook])
      // No Stop link for HR business partners.
      expect(nextStepLinks(verdict(label), ENTRY, { ...MANAGER, role: 'hrbp' }), label).toEqual([playbook])
    }
    // A mixed result is adjusted, never stopped, whatever its confidence.
    expect(nextStepLinks(verdict('Mixed result', { confidence: 'Low' }), ENTRY, MANAGER)).toEqual([playbook])
  })

  it('offers nothing where the step is to continue, and no Correct link anywhere', () => {
    expect(nextStepLinks(verdict('Meaningful improvement'), ENTRY, MANAGER)).toEqual([])
    // Low confidence continues, even for a decline (Section 7).
    expect(nextStepLinks(verdict('Decline', { confidence: 'Low' }), ENTRY, MANAGER)).toEqual([])
    for (const state of ['descriptive', 'not-reportable', 'unreliable', 'stopped']) expect(nextStepLinks({ state, expansionQualifies: false }, ENTRY, MANAGER), state).toEqual([])
  })

  it('opens the entry’s check-ins where one is missing or it was not carried out, while they are open', () => {
    for (const state of ['completion-unknown', 'not-carried-out']) {
      expect(nextStepLinks({ state, expansionQualifies: false }, ENTRY, MANAGER), state).toEqual([{ kind: 'checkins', text: 'Record check-ins', to: '/check-ins?intervention=IL-1042' }])
      expect(nextStepLinks({ state, expansionQualifies: false }, { ...ENTRY, open: false }, MANAGER), state).toEqual([])
    }
  })

  it('offers no verdict-based link while a reviewer mode is on, reading the result after the modes', () => {
    const a = interventionSummary(engine, engine.interventions.get('IL-1042')!).assessment
    expect(nextStepLinks(a, ENTRY, MANAGER).length).toBeGreaterThan(0)
    for (const modes of [PAUSE, { pauseVerdicts: false, limitToDescriptions: true }]) expect(nextStepLinks(moded(a, modes), ENTRY, MANAGER), JSON.stringify(modes)).toEqual([])
  })
})

describe('the quarter briefing’s rules (C2, C6, N3 a) on the seed data', () => {
  const MANAGER = new Set(['C', 'G'])
  const menu = new Set<string>(MENU_TYPES)

  it('lists results the quarter moved, only in the scope, after the modes', () => {
    // At the seed date, Q3 2026 is IL-1050's second after quarter: its earliest verdict date came, with completion unknown.
    const seen = quarterResults(engine, MANAGER, '2026Q3', OFF, 'manager', menu)
    expect(seen.map((r) => [r.why, r.interventionId])).toEqual([['reached', 'IL-1050']])
    expect(seen[0]).toMatchObject({ stateLabel: 'Completion unknown', links: [{ kind: 'checkins' }] })
    expect(quarterResults(engine, new Set(['D']), '2026Q3', OFF, 'manager', menu).every((r) => r.teamId === 'D')).toBe(true)
    const all = quarterResults(engine, new Set(engine.teams.keys()), '2026Q3', PAUSE, 'hrbp', menu)
    expect(all.length).toBeGreaterThan(1)
    for (const r of all) expect(r.label, r.interventionId).toBeNull()
    for (const r of all) expect(r.links.filter((l) => l.kind !== 'checkins'), r.interventionId).toEqual([])
    // FR-14: each verdict shown links its discussion questions on the entry's page; a result with no verdict shown has none.
    const open = quarterResults(engine, new Set(engine.teams.keys()), '2026Q3', OFF, 'hrbp', menu)
    expect(open.some((r) => r.label)).toBe(true)
    for (const r of open) expect(r.links.filter((l) => l.kind === 'discussion'), r.interventionId).toEqual(r.label ? [{ kind: 'discussion', text: 'Discussion questions', to: `/interventions/${r.interventionId}` }] : [])
    // Never a result that can get no verdict (Identity Theft Response and Wealth Advisory below the privacy minimum), nor one stopped before (IL-1055).
    for (const id of ['IL-1051', 'IL-1048', 'IL-1055']) expect(all.map((r) => r.interventionId), id).not.toContain(id)
    // Kinds in order, team names in order inside each.
    const order = ['final', 'reached', 'unknown']
    for (let i = 1; i < all.length; i++) {
      const [x, y] = [all[i - 1], all[i]]
      expect(order.indexOf(x.why) <= order.indexOf(y.why), y.interventionId).toBe(true)
      if (x.why === y.why) expect(byName(x.teamName, y.teamName), y.interventionId).toBeLessThanOrEqual(0)
    }
  })

  it('says completion became unknown only where this quarter is the one after quarter with no check-in', () => {
    /** The seed data less one entry's check-ins due in these quarters. */
    const without = (id: string, quarters: string[]) => {
      const raw = rawFromCsv()
      return new Engine({ ...raw, checkIns: raw.checkIns.filter((x) => !(x.interventionId === id && quarters.includes(quarterOf(x.dueDate)))) })
    }
    // IL-1042's third after quarter is Q3 2026: its earliest verdict date came before it.
    expect(quarterResults(without('IL-1042', ['2026Q3']), MANAGER, '2026Q3', OFF, 'manager', menu).map((r) => [r.why, r.interventionId])).toContainEqual(['unknown', 'IL-1042'])
    expect(quarterResults(without('IL-1042', ['2026Q2', '2026Q3']), MANAGER, '2026Q3', OFF, 'manager', menu).map((r) => r.interventionId)).not.toContain('IL-1042')
  })

  it('lists check-ins that came due since the clock last moved, each with its own on-time state', () => {
    const row = (id: number, dueDate: string) => ({ id, number: 1, dueDate, recordedDate: null, response: null, late: false, lateIfNow: false, overdue: false, intervention: { id: 'IL-1', typeLabel: 'Coaching', teamId: 'C', teamName: 'Mortgage Servicing', status: 'Active' } }) as CheckInRowDto
    // With no add yet, since Q3 2026's data arrived (October 1, 2026), up to today.
    expect(cameDue(engine, '2026Q3', [row(1, '2026-09-28'), row(2, '2026-10-05'), row(3, '2026-10-26'), row(4, '2026-11-02')]).map((r) => r.id)).toEqual([2, 3])
  })

  it('says what closes at the next add: on-time check-ins, then entries whose fourth after quarter arrives with it', () => {
    const next = { id: '2026Q4', label: 'Q4 2026', arrives: '2027-01-01' }
    const row = (id: number, dueDate: string, lateIfNow: boolean) => ({ id, number: 1, dueDate, recordedDate: null, response: null, late: false, lateIfNow, overdue: dueDate < engine.currentDate, intervention: { id: 'IL-1050', typeLabel: 'Recognition routine', teamId: 'G', teamName: 'Deposit Account Services', status: 'Active' } }) as CheckInRowDto
    const c = nextQuarterForecast(engine, MANAGER, next, [row(1, '2026-10-26', false), row(2, '2026-09-28', true), row(3, '2026-11-02', false)])
    expect(c.items.map((i) => i.text)).toEqual([CLOSES_TEXT.checkIn('Recognition routine', 'Deposit Account Services', 'Monday, October 26, 2026'), CLOSES_TEXT.ending('Weekly one-on-ones', 'Mortgage Servicing', 'IL-1042', 'Q4 2026')])
    expect(c.items.map((i) => i.link)).toEqual(['/check-ins?intervention=IL-1050', '/interventions/IL-1042'])
    expect(nextQuarterForecast(engine, new Set(['D']), next, []).items.every((i) => !teamsNamed(i.text).some((t) => t === 'C' || t === 'G'))).toBe(true)
    expect(nextQuarterForecast(engine, MANAGER, null, [])).toEqual({ next: null, items: [], notes: [] })
    // A stopped entry's check-ins have already ended.
    const raw = rawFromCsv()
    const stopped = new Engine({ ...raw, interventions: raw.interventions.map((iv) => (iv.id === 'IL-1042' ? { ...iv, stoppedDate: '2026-10-20' } : iv)) })
    expect(nextQuarterForecast(stopped, MANAGER, next, []).items).toEqual([])
    // Only an answer recorded in the app today can be undone (D38), never one the prepared data holds.
    const answered = (recordedInApp: boolean, stoppedDate: string | null = null) => {
      const at = raw.checkIns.findIndex((x) => x.interventionId === 'IL-1050' && !x.recordedDate)
      const interventions = raw.interventions.map((iv) => (iv.id === 'IL-1050' ? { ...iv, stoppedDate } : iv))
      return new Engine({ ...raw, interventions, checkIns: raw.checkIns.map((x, i) => (i === at ? { ...x, recordedDate: engine.currentDate, response: 'Done as planned', recordedInApp } : x)) })
    }
    expect(nextQuarterForecast(answered(false), MANAGER, next, []).notes).toEqual([])
    expect(nextQuarterForecast(answered(true), MANAGER, next, []).notes).toEqual([CLOSES_TEXT.undo])
    // Stopped today after the answer: undoCheckIn refuses it, so the note says nothing (only what can still be done).
    expect(nextQuarterForecast(answered(true, engine.currentDate), MANAGER, next, []).notes).toEqual([])
  })

  it('starts from Home’s overdue check-ins, up to three, never an "Other" entry', () => {
    const attention = agenda(engine, MANAGER, 'manager', []).attention
    const all = [...MENU_TYPES]
    expect(checkInStarters(engine, attention, all)).toEqual([checkInStarter('Recognition routine', 'Deposit Account Services')])
    // IL-0995 is Deposit Account Services's "Other" entry.
    expect(checkInStarters(engine, [{ kind: 'overdue', interventionId: 'IL-0995' }, ...attention], all)).toEqual([checkInStarter('Recognition routine', 'Deposit Account Services')])
    const many = [...engine.interventions.values()].filter((iv) => iv.type !== 'Other').map((iv) => ({ kind: 'overdue' as const, interventionId: iv.id }))
    expect(checkInStarters(engine, many, all)).toHaveLength(3)
  })

  it('offers only starters the fixed rules read whole, so a tap never reaches the AI fill', () => {
    // A menu name may end in punctuation (OTHER_NAME_PATTERN), which the reader's word edges do not read.
    const raw = rawFromCsv()
    const renamed = new Engine({ ...raw, interventions: raw.interventions.map((iv) => (iv.id === 'IL-1050' ? { ...iv, type: 'Huddle (pilot)' } : iv)) })
    const attention = agenda(renamed, MANAGER, 'manager', []).attention
    expect(attention.some((n) => n.kind === 'overdue' && n.interventionId === 'IL-1050')).toBe(true)
    expect(checkInStarters(renamed, attention, [...MENU_TYPES, 'Huddle (pilot)'])).toEqual([])
  })
})

describe('S6b rules-only cards (C6, E1, G1, E4) and their sentences', () => {
  const ALL = new Set(engine.teams.keys())
  const MANAGER = new Set(['C', 'G'])
  const menu = new Set<string>(MENU_TYPES)
  const LIMIT = { pauseVerdicts: false, limitToDescriptions: true }
  const FLAGS = ['Fewer than four after quarters', 'Partly carried out', 'An overlapping intervention', 'A survey quarter used below 60% response', 'Logged more than seven days after the start', 'Headline measures show different results']
  const row = (id: number, iv: string, team: string, dueDate: string) => ({ id, number: 1, dueDate, recordedDate: null, response: null, late: false, lateIfNow: false, overdue: false, intervention: { id: iv, typeLabel: 'Coaching', teamId: team, teamName: `Team ${team}`, status: 'Active' } }) as CheckInRowDto

  it('use no causal words (hard rule 5)', () => {
    const sentences = [
      CLOSES_TEXT.checkIns(12),
      CLOSES_TEXT.endings(3, 'Q4 2026'),
      BRIEF_TEXT.nextDue('Thursday, November 12, 2026'),
      BRIEF_TEXT.privacy('Identity Theft Response'),
      ...Object.values(PORTFOLIO_TEXT.reasons),
      PORTFOLIO_TEXT.paused,
      PORTFOLIO_TEXT.limited,
      MOVED_TEXT.heading('Q4 2026'),
      MOVED_TEXT.state('Below the evidence minimum', 'Meaningful improvement'),
      MOVED_TEXT.tier(2, 3),
      MOVED_TEXT.confidence('Moderate', 'High'),
      MOVED_TEXT.final,
      ...FLAGS.flatMap((f) => [MOVED_TEXT.flagGone(f), MOVED_TEXT.flagNew(f)]),
      MOVED_TEXT.stood('Friday, January 1, 2027', 'Q4 2026'),
      categorizeText('Weekly team huddle', 'Recognition routine', false),
      categorizeText('Desk rotation', 'Coaching', true),
      ...[...ACTIONS.values()].flatMap((k) => k.undoNextStep ?? []),
      ...NEXT_STEP_ORDER,
    ]
    for (const s of sentences) expect(causalPhrasesIn(s), s).toEqual([])
  })

  it('C6: an HR business partner reads two or more of a kind as one count with one link; one stays its own row; a manager keeps rows', () => {
    const next = { id: '2026Q4', label: 'Q4 2026', arrives: '2027-01-01' }
    const due = [row(1, 'IL-1050', 'G', '2026-10-26'), row(2, 'IL-1', 'A', '2026-10-19')]
    const rows = nextQuarterForecast(engine, ALL, next, due)
    const endings = rows.items.filter((i) => i.link.startsWith('/interventions/')).length
    expect(endings).toBeGreaterThan(1)
    expect(nextQuarterForecast(engine, ALL, next, due, 'hrbp').items).toEqual([
      { date: '2026-10-19', text: CLOSES_TEXT.checkIns(2), link: '/check-ins' },
      { date: '2027-01-01', text: CLOSES_TEXT.endings(endings, 'Q4 2026'), link: '/interventions' },
    ])
    expect(nextQuarterForecast(engine, MANAGER, next, due.slice(0, 1), 'hrbp').items).toEqual(nextQuarterForecast(engine, MANAGER, next, due.slice(0, 1)).items)
    expect(nextQuarterForecast(engine, ALL, next, due, 'manager')).toEqual(rows)
  })

  it('E1: one team’s brief, its active entries’ completion with their own due rows, then every result after the modes', () => {
    const due = [row(1, 'IL-1042', 'C', '2026-11-02'), row(2, 'IL-1050', 'G', '2026-10-26')]
    const discussion = { item: { id: 'Q05', name: 'Q05', wording: 'x' }, paragraphs: ['a', 'b', 'c'] }
    const b = teamBrief(engine, 'C', OFF, 'manager', menu, 2, due, (id) => (id === 'Q05' ? discussion : null))
    expect(b.team).toEqual({ id: 'C', name: 'Mortgage Servicing', suppressed: false })
    expect(b.completion.map((x) => [x.interventionId, x.due.map((r) => r.id)])).toEqual([['IL-1042', [1]]])
    expect(b.results.map((r) => [r.interventionId, r.discussion])).toEqual([['IL-1042', discussion]])
    expect(b.results[0].label).toBe(engine.assess('IL-1042').label)
    expect(b.notes).toEqual([])
    // Deposit Account Services's entry from 2025 has ended; only its active one waits on check-ins.
    const g = teamBrief(engine, 'G', OFF, 'manager', menu, 2, due, () => null)
    expect(g.results.length).toBeGreaterThan(g.completion.length)
    for (const x of g.completion) expect(interventionSummary(engine, engine.interventions.get(x.interventionId)!).status, x.interventionId).toBe('Active')
    const k = teamBrief(engine, 'K', OFF, 'hrbp', menu, 48, [], () => null)
    expect(k.notes).toEqual([BRIEF_TEXT.privacy('Identity Theft Response')])
    for (const r of k.results) expect(r, r.interventionId).toMatchObject({ label: null, confidence: null, tier: 1 })
    expect(teamBrief(engine, 'C', PAUSE, 'manager', menu, 2, [], () => null).results[0]).toMatchObject({ label: null, confidence: null, links: [] })
    // A page, so it follows the pause only, as the entry's page does; limiting answers to descriptions is Loopy's.
    const limited = teamBrief(engine, 'C', LIMIT, 'manager', menu, 2, [], () => null)
    expect(limited.results).toEqual(teamBrief(engine, 'C', OFF, 'manager', menu, 2, [], () => null).results)
    expect(limited.notes).toEqual([])
  })

  it('G1: every next step the rules give has its place in Section 7’s order; groups follow it, teams by name inside each; nothing under a mode', () => {
    for (const id of engine.interventions.keys()) expect(NEXT_STEP_ORDER, id).toContain(engine.assess(id).nextStep)
    const units = new Set([...engine.teams.values()].map((t) => t.unitId))
    const p = portfolio(engine, ALL, units, '2026Q3', OFF, menu, MENU_TYPES)
    expect(p.groups.map((g) => g.nextStep)).toEqual(NEXT_STEP_ORDER.filter((s) => p.groups.some((g) => g.nextStep === s)))
    expect(p.groups.flatMap((g) => g.results).length).toBe(interventionList(engine, ALL).length)
    for (const g of p.groups) expect(g.results.map((r) => r.teamName), g.nextStep).toEqual(g.results.map((r) => r.teamName).sort(byName))
    expect(p.types.length).toBeGreaterThan(0)
    expect(portfolio(engine, ALL, units, '2026Q3', PAUSE, menu, MENU_TYPES)).toEqual({ paused: true, note: PORTFOLIO_TEXT.paused, types: [], groups: [] })
    expect(portfolio(engine, ALL, units, '2026Q3', LIMIT, menu, MENU_TYPES)).toEqual({ paused: true, note: PORTFOLIO_TEXT.limited, types: [], groups: [] })
  })

  it('E4: names each caution flag by its kind, whatever its figures or entries', () => {
    const reasons = [...engine.interventions.keys()].flatMap((id) => engine.assess(id).confidenceReasons)
    expect(reasons.length).toBeGreaterThan(0)
    for (const r of reasons) expect(FLAGS, r).toContain(cautionFlag(r))
    expect(cautionFlag('Fewer than four after quarters (two of four so far)')).toBe(cautionFlag('Fewer than four after quarters (three of four so far)'))
    expect(cautionFlag('Logged 9 days after the start')).toBe('Logged more than seven days after the start')
    expect(cautionFlag('Overlaps with Coaching (IL-1), which shares the focus item')).toBe('An overlapping intervention')
  })

  it('E4: says what moved between a result kept before the add and the result now, only in scope, after the modes, never for a team below the privacy minimum', () => {
    const a = engine.assess('IL-1042')
    const flags = a.confidenceReasons.map(cautionFlag)
    const gone = FLAGS.find((f) => !flags.includes(f))!
    const other = a.confidence === 'Low' ? 'High' : 'Low'
    const kept = (over: object = {}) => ({ interventionId: 'IL-1042', state: a.state, stateLabel: a.stateLabel, label: a.label ?? null, tier: a.tier, confidence: a.confidence ?? null, reasons: a.confidenceReasons, isFinal: a.isFinal, ...over })
    expect(whatMoved(engine, MANAGER, [kept()], OFF)).toEqual([])
    expect(whatMoved(engine, MANAGER, [kept({ confidence: other, reasons: [...a.confidenceReasons, gone] })], OFF)).toEqual([
      { interventionId: 'IL-1042', typeLabel: 'Weekly one-on-ones', teamId: 'C', teamName: 'Mortgage Servicing', changes: [MOVED_TEXT.confidence(other, a.confidence!), MOVED_TEXT.flagGone(gone)] },
    ])
    // From no verdict to a verdict: the state alone, never a tier, confidence or flag line beside it.
    expect(whatMoved(engine, MANAGER, [kept({ state: 'descriptive', stateLabel: 'Below the evidence minimum', label: null, tier: 1, confidence: null, reasons: [] })], OFF)[0].changes).toEqual([MOVED_TEXT.state('Below the evidence minimum', a.stateLabel)])
    for (const modes of [PAUSE, LIMIT]) expect(whatMoved(engine, MANAGER, [kept({ confidence: other, tier: a.tier === 3 ? 2 : 3 })], modes), JSON.stringify(modes)).toEqual([])
    expect(whatMoved(engine, new Set(['D']), [kept({ confidence: other })], OFF)).toEqual([])
    // Identity Theft Response is below the privacy minimum: an earlier verdict is never set beside its result now.
    expect(whatMoved(engine, new Set(['K']), [{ interventionId: 'IL-1051', state: 'verdict', stateLabel: 'Meaningful improvement', label: 'Meaningful improvement', tier: 3, confidence: 'High', reasons: [], isFinal: false }], OFF)).toEqual([])
  })
})

describe('followUps (N3 b): the live starters an answer shows, for its own teams only', () => {
  const G = checkInStarter('Recognition routine', 'Deposit Account Services')
  const C = checkInStarter('Coaching', 'Mortgage Servicing')
  const CC = checkInStarter('Coaching', 'Retirement Accounts')
  const card = (teamName: string, typeLabel: string) => ({ teamName, typeLabel }) as AnswerVerdict
  const answer = (over: Partial<Parameters<typeof followUps>[1]>): Parameters<typeof followUps>[1] => ({ answerType: 'verdict', verdicts: [], trend: null, ...over })

  it('offers a starter for a team on the answer’s cards, never one for another team (Mortgage Servicing apart from Retirement Accounts)', () => {
    expect(followUps([G, C, CC], answer({ verdicts: [card('Mortgage Servicing', 'Weekly one-on-ones')] }))).toEqual([C])
    expect(followUps([G, C, CC], answer({ verdicts: [card('Retirement Accounts', 'Weekly one-on-ones')] }))).toEqual([CC])
  })

  it('offers one for the team of a trend answer', () => {
    expect(followUps([G, C], answer({ answerType: 'trend', trend: { teamId: 'G', teamName: 'Deposit Account Services' } as NonNullable<AnswerDto['trend']> }))).toEqual([G])
  })

  it('leaves out an entry whose card the answer shows, since A1’s rows are on it', () => {
    expect(followUps([G, C], answer({ verdicts: [card('Deposit Account Services', 'Recognition routine'), card('Mortgage Servicing', 'Workload rebalancing')] }))).toEqual([C])
  })

  it('offers none after a decline or a clarifying question, or once the starter is gone (its check-in recorded)', () => {
    expect(followUps([C], answer({ answerType: 'decline', verdicts: [card('Mortgage Servicing', 'Weekly one-on-ones')] }))).toEqual([])
    expect(followUps([C], answer({ answerType: 'clarify', verdicts: [card('Mortgage Servicing', 'Weekly one-on-ones')] }))).toEqual([])
    expect(followUps([], answer({ verdicts: [card('Mortgage Servicing', 'Weekly one-on-ones')] }))).toEqual([])
    expect(followUps([C], answer({ answerType: 'playbook' }))).toEqual([])
  })
})
