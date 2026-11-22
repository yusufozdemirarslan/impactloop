// Planted test stories (PRD Section 8 plus extra decline, no-effect and confounded cases).
// Expected results are what PRD Section 7 must produce; the generator verifies every one.
import type { CheckInResponse, Confidence, Direction, ItemId, OutcomeId, ResultState, Tier, VerdictLabel } from '../../shared/domain'

export interface Expectation {
  state: ResultState
  label?: VerdictLabel
  tier?: Tier
  confidence?: Confidence
  direction: Direction
  nextStep: string
  matchedSimilarTeams?: boolean
  earliestVerdictDate?: string
}

export interface InterventionSpec {
  id: string
  teamId: string
  type: string
  otherName?: string | null
  category?: string | null
  focus: ItemId
  outcome: OutcomeId
  start: string
  loggedAfter: number
  owner: 'Manager' | 'Team member'
  interval: number
  stopped?: string | null
  responses?: Record<number, CheckInResponse>
  late?: Record<number, number>
  missedFrom?: string | null
  onTimeOnly?: boolean
  notCarriedOut?: boolean
  /** Latent change in measure units (planted stories: the exact planted change). */
  effect: { focus: number; outcome: number }
  planted?: boolean
  /** Set after-quarter values exactly against similar teams (tier3) or the own baseline (tier2). */
  exact?: 'tier3' | 'tier2'
  /** Measures to set exactly (default: both headline measures). */
  exactMeasures?: string[]
  /** Whole leavers per quarter for planted turnover stories. */
  leavers?: Record<string, number>
  rates?: Record<string, number>
  minRate?: number
  focusDip?: number
  /** Keep at least this many same-function teams free of conflicting interventions. */
  protectPool?: number
  story?: string
  kind?: 'positive' | 'negative' | 'no effect' | 'confounded' | 'privacy' | 'too early' | 'not carried out' | 'mixed' | 'unreliable' | 'completion unknown' | 'stopped' | 'tier 2'
  expect?: Expectation
  /** Expected result once Q4 2026 and Q1 2027 are added (FR-16 acceptance scenario 6). */
  expectAfterTwoQuarters?: Expectation
}

const CONTINUE = 'Continue and re-check at the next team review'

export const PLANTED: InterventionSpec[] = [
  {
    id: 'IL-0961', teamId: 'V', type: 'Work-schedule redesign', category: 'Work-schedule redesign', focus: 'Q02', outcome: 'absenteeism', start: '2024-10-07', loggedAfter: 1, owner: 'Manager', interval: 4,
    onTimeOnly: true, focusDip: -0.3, effect: { focus: 0.5, outcome: -2.0 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'positive',
    story: 'Shifts reworked with the team; Q02 and absenteeism both improve far more than at similar teams over four after quarters.',
    expect: { state: 'verdict', label: 'Meaningful improvement', tier: 3, confidence: 'High', direction: 'positive', nextStep: 'Expand to similar teams, or continue' },
  },
  {
    id: 'IL-0984', teamId: 'D', type: 'Workload rebalancing', category: 'Workload rebalancing', focus: 'Q03', outcome: 'turnover', start: '2025-04-14', loggedAfter: 3, owner: 'Manager', interval: 4,
    responses: { 6: 'Partly done' }, late: { 3: 12 }, effect: { focus: -0.4, outcome: 25 }, planted: true, exact: 'tier3', protectPool: 6, minRate: 0.66, kind: 'negative',
    leavers: { '2024Q2': 1, '2024Q3': 1, '2024Q4': 0, '2025Q1': 1, '2025Q2': 3, '2025Q3': 3, '2025Q4': 2, '2026Q1': 3 },
    story: 'Disputes work reassigned; Q03 falls and voluntary turnover rises against similar teams.',
    expect: { state: 'verdict', label: 'Decline', tier: 3, confidence: 'Moderate', direction: 'negative', nextStep: 'Adjust or discontinue, and discuss with the team' },
  },
  {
    id: 'IL-0995', teamId: 'G', type: 'Other', otherName: 'Weekly team huddle', category: null, focus: 'Q07', outcome: 'csat', start: '2025-03-03', loggedAfter: 1, owner: 'Manager', interval: 4,
    effect: { focus: 0.05, outcome: 0.4 }, planted: true, story: 'A weekly 15-minute team meeting; supports the vague "did the meetings help?" question for Mortgage Servicing and Deposit Account Services.',
  },
  {
    id: 'IL-1008', teamId: 'S', type: 'Coaching', category: 'Coaching', focus: 'Q06', outcome: 'csat', start: '2025-07-07', loggedAfter: 0, owner: 'Manager', interval: 4,
    late: { 6: 11 }, focusDip: -0.25, effect: { focus: 0.45, outcome: -4.5 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'mixed',
    story: 'Monthly development conversations; Q06 improves while customer satisfaction declines.',
    expect: { state: 'verdict', label: 'Mixed result', tier: 3, confidence: 'Moderate', direction: 'mixed', nextStep: 'Adjust how it is done, and discuss with the team' },
  },
  {
    id: 'IL-1011', teamId: 'W', type: 'Work-schedule redesign', category: 'Work-schedule redesign', focus: 'Q02', outcome: 'absenteeism', start: '2025-10-06', loggedAfter: 77, owner: 'Manager', interval: 4,
    effect: { focus: 0.08, outcome: -0.3 }, planted: true, kind: 'unreliable', story: 'Logged 77 days after it started, so its dates are unreliable.',
    expect: { state: 'unreliable', tier: 1, direction: 'no verdict', nextStep: 'No verdict possible; discuss in team reviews' },
  },
  {
    id: 'IL-1016', teamId: 'CC', type: 'Other', otherName: 'No-meeting Wednesdays', category: null, focus: 'Q03', outcome: 'productivity', start: '2025-04-07', loggedAfter: 1, owner: 'Manager', interval: 4,
    onTimeOnly: true, effect: { focus: 0.03, outcome: 0.4 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'no effect',
    story: 'A meeting-free day each week; Q03 and productivity move no more than at similar teams over four after quarters.',
    expect: { state: 'verdict', label: 'No meaningful change', tier: 3, confidence: 'High', direction: 'no clear impact', nextStep: 'Adjust how it is done, or discontinue' },
  },
  {
    id: 'IL-1042', teamId: 'C', type: 'Weekly one-on-ones', category: 'Weekly one-on-ones', focus: 'Q05', outcome: 'turnover', start: '2026-01-08', loggedAfter: 0, owner: 'Manager', interval: 4,
    onTimeOnly: true, focusDip: -0.3, effect: { focus: 0.5, outcome: -45 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'positive',
    leavers: { '2025Q1': 3, '2025Q2': 3, '2025Q3': 2, '2025Q4': 3, '2026Q1': 0, '2026Q2': 1, '2026Q3': 0, '2026Q4': 1, '2027Q1': 0, '2027Q2': 1, '2027Q3': 1 },
    story: 'Weekly one-on-ones aimed at Q05 and turnover; both improve far more than at similar teams.',
    expect: { state: 'verdict', label: 'Meaningful improvement', tier: 3, confidence: 'Moderate', direction: 'positive', nextStep: 'Expand to similar teams, or continue' },
  },
  {
    id: 'IL-1043', teamId: 'F', type: 'Recognition routine', category: 'Recognition routine', focus: 'Q04', outcome: 'productivity', start: '2026-01-08', loggedAfter: 0, owner: 'Manager', interval: 4,
    onTimeOnly: true, effect: { focus: 0.04, outcome: 0.6 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'no effect',
    story: 'Recognition routine aimed at Q04 and productivity; no change beyond normal variation.',
    expect: { state: 'verdict', label: 'No meaningful change', tier: 3, confidence: 'Moderate', direction: 'no clear impact', nextStep: 'Adjust how it is done, or discontinue' },
  },
  {
    id: 'IL-1044', teamId: 'H', type: 'Work-schedule redesign', category: 'Work-schedule redesign', focus: 'Q02', outcome: 'absenteeism', start: '2026-01-08', loggedAfter: 0, owner: 'Manager', interval: 4,
    onTimeOnly: true, effect: { focus: 0.02, outcome: -0.15 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'confounded',
    story: 'Schedule redesign during the company-wide scheduling change; before/after alone would credit it, but similar teams moved the same.',
    expect: { state: 'verdict', label: 'No meaningful change', tier: 3, confidence: 'Moderate', direction: 'no clear impact', nextStep: 'Adjust how it is done, or discontinue', matchedSimilarTeams: true },
  },
  {
    id: 'IL-1045', teamId: 'P', type: 'Recognition routine', category: 'Recognition routine', focus: 'Q04', outcome: 'productivity', start: '2026-01-08', loggedAfter: 2, owner: 'Manager', interval: 4,
    late: { 4: 9 }, focusDip: -0.25, effect: { focus: 0.45, outcome: 4.6 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'positive',
    story: 'Overlaps with coaching aimed at productivity; both effective, so the verdicts cannot be separated.',
    expect: { state: 'verdict', label: 'Meaningful improvement', tier: 3, confidence: 'Low', direction: 'positive', nextStep: CONTINUE },
  },
  {
    id: 'IL-1046', teamId: 'P', type: 'Coaching', category: 'Coaching', focus: 'Q06', outcome: 'productivity', start: '2026-01-12', loggedAfter: 1, owner: 'Team member', interval: 4,
    focusDip: -0.25, effect: { focus: 0.45, outcome: 4.6 }, planted: true, exact: 'tier3', exactMeasures: ['Q06'], protectPool: 9, minRate: 0.66, kind: 'positive',
    story: 'Coaching overlapping the recognition routine, both aimed at productivity.',
    expect: { state: 'verdict', label: 'Meaningful improvement', tier: 3, confidence: 'Low', direction: 'positive', nextStep: CONTINUE },
  },
  {
    id: 'IL-1047', teamId: 'Y', type: 'Recognition routine', category: 'Recognition routine', focus: 'Q04', outcome: 'productivity', start: '2026-01-14', loggedAfter: 0, owner: 'Manager', interval: 4,
    effect: { focus: 0.45, outcome: 4.5 }, planted: true, exact: 'tier2', focusDip: -0.6, minRate: 0.66, kind: 'tier 2',
    story: 'Effective recognition routine on a disputes team with fewer than 5 qualifying similar teams.',
    expect: { state: 'verdict', label: 'Meaningful improvement', tier: 2, confidence: 'Low', direction: 'positive', nextStep: CONTINUE },
  },
  {
    id: 'IL-1048', teamId: 'L', type: 'Work-schedule redesign', category: 'Work-schedule redesign', focus: 'Q02', outcome: 'absenteeism', start: '2026-01-19', loggedAfter: 4, owner: 'Manager', interval: 6,
    rates: { '2025Q2': 0.6, '2025Q3': 0.6 }, effect: { focus: 0.1, outcome: -0.4 }, planted: true, kind: 'privacy',
    story: 'Five-member team whose baseline surveys fell below the privacy minimum.',
    expect: { state: 'not-reportable', tier: 1, direction: 'no verdict', nextStep: 'No verdict possible; discuss in team reviews' },
  },
  {
    id: 'IL-1049', teamId: 'R', type: 'Workload rebalancing', category: 'Workload rebalancing', focus: 'Q03', outcome: 'turnover', start: '2026-02-09', loggedAfter: 3, owner: 'Manager', interval: 4,
    notCarriedOut: true, responses: { 0: 'Partly done', 1: 'Not done', 2: 'Not done', 3: 'Not done', 4: 'Partly done', 5: 'Not done', 6: 'Not done', 7: 'Not done', 8: 'Not done', 9: 'Not done' },
    effect: { focus: 0, outcome: 0 }, planted: true, kind: 'not carried out', story: 'Workload rebalancing mostly Not done.',
    expect: { state: 'not-carried-out', tier: 1, direction: 'no verdict', nextStep: 'Adjust: complete or re-plan before assessing' },
  },
  {
    id: 'IL-1050', teamId: 'G', type: 'Recognition routine', category: 'Recognition routine', focus: 'Q04', outcome: 'productivity', start: '2026-02-16', loggedAfter: 1, owner: 'Manager', interval: 4,
    missedFrom: '2026-07-01', effect: { focus: 0.1, outcome: 1.0 }, planted: true, kind: 'completion unknown', story: 'Check-ins stopped being recorded in July 2026.',
    expect: { state: 'completion-unknown', tier: 1, direction: 'no verdict', nextStep: 'Record the missing check-in' },
  },
  {
    id: 'IL-1051', teamId: 'K', type: 'Weekly one-on-ones', category: 'Weekly one-on-ones', focus: 'Q05', outcome: 'turnover', start: '2026-02-02', loggedAfter: 1, owner: 'Manager', interval: 4,
    effect: { focus: 0, outcome: 0 }, planted: true, kind: 'privacy', story: 'Fewer than 4 members: below the privacy minimum everywhere.',
    expect: { state: 'not-reportable', tier: 1, direction: 'no verdict', nextStep: 'No verdict possible; discuss in team reviews' },
  },
  {
    id: 'IL-1055', teamId: 'B', type: 'Coaching', category: 'Coaching', focus: 'Q06', outcome: 'csat', start: '2026-03-02', loggedAfter: 2, owner: 'Manager', interval: 4,
    stopped: '2026-06-15', responses: { 2: 'Partly done' }, effect: { focus: 0, outcome: 0 }, planted: true, kind: 'stopped', story: 'The team stopped coaching in June 2026.',
    expect: { state: 'stopped', tier: 1, direction: 'no verdict', nextStep: 'Discontinue, as the team chose' },
  },
  {
    id: 'IL-1060', teamId: 'QQ', type: 'Other', otherName: 'Flexible hours pilot', category: 'Work-schedule redesign', focus: 'Q02', outcome: 'absenteeism', start: '2026-01-05', loggedAfter: 1, owner: 'Manager', interval: 4,
    onTimeOnly: true, effect: { focus: 0.02, outcome: -0.1 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'confounded',
    story: 'Flexible hours started the same week as the company-wide scheduling change; similar teams improved just as much.',
    expect: { state: 'verdict', label: 'No meaningful change', tier: 3, confidence: 'Moderate', direction: 'no clear impact', nextStep: 'Adjust how it is done, or discontinue', matchedSimilarTeams: true },
  },
  {
    id: 'IL-1068', teamId: 'E', type: 'Other', otherName: 'Peer buddy program', category: null, focus: 'Q10', outcome: 'turnover', start: '2026-07-13', loggedAfter: 2, owner: 'Team member', interval: 4,
    effect: { focus: 0.05, outcome: -2 }, planted: true, kind: 'too early', story: 'Started in July 2026: one after quarter so far.',
    expect: { state: 'descriptive', tier: 1, direction: 'too early to tell', nextStep: 'Continue until a verdict is possible', earliestVerdictDate: '2027-01-01' },
  },
  {
    id: 'IL-1077', teamId: 'M', type: 'Coaching', category: 'Coaching', focus: 'Q06', outcome: 'csat', start: '2026-09-03', loggedAfter: 1, owner: 'Manager', interval: 4,
    onTimeOnly: true, focusDip: -0.25, effect: { focus: 0.65, outcome: 6 }, planted: true, exact: 'tier3', protectPool: 9, minRate: 0.66, kind: 'too early',
    story: 'Coaching from September 3, 2026; below the evidence minimum until two after quarters arrive.',
    expect: { state: 'descriptive', tier: 1, direction: 'too early to tell', nextStep: 'Continue until a verdict is possible', earliestVerdictDate: '2027-04-01' },
    expectAfterTwoQuarters: { state: 'verdict', label: 'Meaningful improvement', tier: 3, confidence: 'Moderate', direction: 'positive', nextStep: 'Expand to similar teams, or continue' },
  },
]
