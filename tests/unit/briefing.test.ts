// Rules-only Loopy (S4: F7, C1, F13, A5, P5, N2) as pure functions over the engine built from the seed data, with no
// database and no model: its sentences, the agenda, the rules' predicted flags, the result-changed check and the page a
// path names. Routes and roles are in tests/integration/rules-loopy.test.ts.
import { describe, expect, it, vi } from 'vitest'
import { ASK_PAUSED, FILL_PAUSED } from '../../shared/ai'
import { ATTENTION_KINDS } from '../../shared/attention'
import { loggingText, RESULT_CHANGED_NOTE, summaryMissingText } from '../../shared/briefing'
import { correctionWarnings, lockNote, loggedLateNote, START_TOO_EARLY } from '../../shared/corrections'
import { causalPhrasesIn } from '../../shared/domain'
import type { AnswerVerdict, CheckInRowDto } from '../../shared/api'
import { agenda } from '../../server/analysis/briefing'
import { Engine, NO_VERDICT_DATE, PREDICTED_FLAGS } from '../../server/analysis/engine'
import { interventionSummary } from '../../server/analysis/reports'
import type { RawIntervention } from '../../server/analysis/types'
import { PAUSED_ENDED_NOTE, resultChanged, withModes, type StoredAnswer } from '../../server/agent/history'
import { pageContext } from '../../server/agent/pageContext'
import { rawFromCsv } from '../../server/data/load'
import type { Scope } from '../../server/scope'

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
    // Team G's "Other" entry comes after its overdue check-ins, as on Home, though the dashboard lists it first.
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
    const due = [row(1, 'Team G', '2026-10-30', false), row(2, 'Team G', '2026-10-01', true), row(3, 'Team C', '2026-11-01', false), row(4, 'Team C', '2026-10-05', true), row(5, 'Team C', '2026-10-28', false)]
    expect(agenda(engine, MANAGER, 'manager', due).due.map((r) => r.id)).toEqual([4, 2, 5, 3, 1])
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
    // Team C's weekly one-on-ones (IL-1042: Q05, turnover) run until January 1, 2027, into this entry's after quarters.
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
    // Team K has IL-1051 (Q05, turnover), which would otherwise overlap.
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
  const scope = { teamIds: new Set(['C', 'G']), unitIds: new Set(['ashford']), teamLevel: true, label: 'Teams C and G' } as Scope

  it('reads an intervention or a team in the scope from the page’s address alone', () => {
    expect(pageContext(engine, scope, '/interventions/IL-1050')).toMatchObject({ kind: 'intervention', iv: { id: 'IL-1050' } })
    expect(pageContext(engine, scope, '/interventions/IL-1050/?tab=x#check-ins')).toMatchObject({ kind: 'intervention', iv: { id: 'IL-1050' } })
    expect(pageContext(engine, scope, '/teams/G')).toEqual({ kind: 'team', teamId: 'G' })
  })

  it('is no page for anything else: outside the scope, unknown, another screen or none', () => {
    for (const at of ['/interventions/IL-0984', '/teams/D', '/teams/ZZ', '/interventions/IL-9999', '/check-ins?intervention=IL-1050', '/app', '', undefined]) expect(pageContext(engine, scope, at), String(at)).toBeNull()
  })
})
