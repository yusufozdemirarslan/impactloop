// Team reviews and planning on the rules alone (S10: P6, E2, E3, E5): the plan and progress notes for the team, the
// scene's own requests, the sentences the scene, meeting and evidence calendar add, and the verdict date of a start whose
// baseline still waits for a survey quarter to arrive. Pure functions over the seed, with no database and no model.
import { describe, expect, it } from 'vitest'
import { MEETING_TEXT, PLAN_TEXT, SCENE_TEXT, sceneTeam } from '../../shared/briefing'
import { causalPhrasesIn, SYNTHETIC_NOTICE } from '../../shared/domain'
import { reviewLinks } from '../../shared/links'
import { progressNote, teamNote } from '../../shared/teamNote'
import { Engine, NO_VERDICT_DATE } from '../../server/analysis/engine'
import type { RawIntervention } from '../../server/analysis/types'
import { rawFromCsv } from '../../server/data/load'
import { TEAMS } from '../../server/data/org'

const scene = (text: string) => sceneTeam(text, TEAMS)

const plan = [
  { typeLabel: 'Recognition routine', owner: 'Team member', startDate: '2026-11-02', nextDue: '2026-11-30' },
  { typeLabel: 'Workload rebalancing', owner: 'Manager', startDate: '2026-11-02', nextDue: '2026-12-14' },
  { typeLabel: 'Other: Monthly team Q&A', owner: 'Manager', startDate: '2026-11-09', nextDue: null },
]

describe('a plan note and a progress note for the team (E5)', () => {
  it('lists the actions by start date with owner roles and the next check-in, the focus item by id, and ends with the synthetic-data notice', () => {
    expect(teamNote('Mortgage Servicing', 'Q04', plan)).toBe(
      'Mortgage Servicing’s plan: focus item Q04. From Monday, November 2, 2026: Recognition routine, owner Team member; Workload rebalancing, owner Manager. From Monday, November 9, 2026: Other: Monthly team Q&A, owner Manager. Next check-in: Monday, November 30, 2026. ' +
        SYNTHETIC_NOTICE,
    )
    // With no check-in ahead, the note leaves the line out rather than guessing one.
    expect(teamNote('Mortgage Servicing', 'Q04', [plan[2]])).not.toContain('Next check-in')
  })

  it('says each action’s latest answer as the team gave it and its next check-in, never lateness or a result', () => {
    const note = progressNote('Mortgage Servicing', [
      { ...plan[0], recorded: [{ dueDate: '2026-11-30', response: 'Done as planned' }, { dueDate: '2026-11-02', response: 'Not done' }] },
      { ...plan[1], recorded: [] },
    ])
    expect(note).toBe(
      'Mortgage Servicing’s progress. Recognition routine, since Monday, November 2, 2026: check-in of November 30, 2026 recorded as Done as planned; next check-in Monday, November 30, 2026. Workload rebalancing, since Monday, November 2, 2026: no check-in recorded yet; next check-in Monday, December 14, 2026. ' +
        SYNTHETIC_NOTICE,
    )
    expect(note).not.toMatch(/late|Tier|confidence|improvement|decline|https?:|\/interventions/i)
  })
})

describe('the team review scene’s own requests (P6)', () => {
  it('reads the scene’s sentences whole, in any letter case, keeping Mortgage Servicing apart from Retirement Accounts', () => {
    expect(scene('Get ready for Mortgage Servicing’s review')).toBe('C')
    expect(scene('get me ready for team cc\'s team review?')).toBe('CC')
    expect(scene('Prepare Deposit Account Services’s review.')).toBe('G')
    expect(scene('Prepare for Deposit Account Services’s team review')).toBe('G')
    expect(scene(SCENE_TEXT.starter('Identity Theft Response'))).toBe('K')
  })

  it('leaves every other wording to Ask: E1’s “Prepare my Mortgage Servicing review”, more words, or no team', () => {
    for (const q of ['Prepare my Mortgage Servicing review', 'Get ready for Mortgage Servicing’s review and tell me who is worst', 'Get ready for my review', 'Get ready for Team CCC’s review', 'Did Mortgage Servicing’s review go well?']) expect(scene(q), q).toBeNull()
  })

  it('links Team results with its discussion questions open, the brief and the meeting', () => {
    expect(reviewLinks('C')).toEqual({ discussion: '/teams/C#discussion', results: '/teams/C', brief: '/interventions?team=C&view=review', meeting: '/interventions?team=C&view=meeting' })
  })
})

describe('new shared sentences (S10)', () => {
  it('use no causal words (hard rule 5); the content check reads only src/', () => {
    const sentences = [
      ...Object.values(SCENE_TEXT).map((f) => f('Mortgage Servicing')),
      ...Object.values(MEETING_TEXT).map((v) => (typeof v === 'function' ? v('Mortgage Servicing') : v)),
      PLAN_TEXT.cutoff('Q1 2027', 'March 1, 2027'),
      PLAN_TEXT.pending('Q4 2026', 'January 1, 2027'),
      teamNote('Mortgage Servicing', 'Q04', plan),
      progressNote('Mortgage Servicing', [{ ...plan[0], recorded: [{ dueDate: '2026-11-30', response: 'Not done' }] }]),
    ]
    for (const s of sentences) expect(causalPhrasesIn(s), s).toEqual([])
  })
})

describe('a start whose baseline waits for a survey quarter (E3)', () => {
  const engine = new Engine(rawFromCsv())
  const entry = (teamId: string, startDate: string): RawIntervention => ({
    id: 'IL-preview',
    teamId,
    type: 'Preview',
    otherName: null,
    playbookCategory: null,
    focusItem: 'Q04',
    outcome: 'Q04',
    startDate,
    loggedDate: engine.currentDate,
    owner: 'Manager',
    checkInWeeks: 4,
    stoppedDate: null,
    assessedFocusItem: 'Q04',
    assessedOutcome: 'Q04',
    assessedStartDate: startDate,
    loggedDuringUse: true,
  })
  const dateOf = (teamId: string, startDate: string) => {
    const iv = entry(teamId, startDate)
    return engine.verdictDate(iv, engine.assessHypothetical(iv, []))
  }

  it('is not yet known while Q4 2026 is still to arrive and could make up the minimum, rather than refused', () => {
    expect(engine.loaded.has('2026Q4')).toBe(false)
    // Merchant Services meets the minimum in two of Q1 to Q3 2026 for this item, so its January start waits on Q4 2026.
    expect(dateOf('GG', '2026-11-02')).toMatchObject({ date: expect.any(String), reason: null })
    expect(dateOf('GG', '2027-01-18')).toEqual({ date: null, reason: null })
  })

  it('keeps the refusal when the quarters still to arrive cannot make up the minimum, and the privacy minimum’s own', () => {
    expect(dateOf('L', '2026-11-02')).toEqual({ date: null, reason: NO_VERDICT_DATE.baseline })
    // Wealth Advisory meets it in one of Q1 to Q3 2026, so Q4 2026 alone cannot make three.
    expect(dateOf('L', '2027-01-18')).toEqual({ date: null, reason: NO_VERDICT_DATE.baseline })
    expect(dateOf('K', '2027-01-18')).toEqual({ date: null, reason: NO_VERDICT_DATE.privacy })
  })
})
