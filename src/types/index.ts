// Domain types for ImpactLoop. Terms follow docs/PRD.md exactly.

export type Role = 'hrbp' | 'manager' | 'leader' | 'reviewer' | 'admin'

export interface DemoUser {
  role: Role
  roleLabel: string
  name: string
  initials: string
  scope: string
  /** Team ids this role may see. Leaders see units only; admins see no results. */
  teamIds: string[]
  canAsk: boolean
}

export type FunctionName = 'Customer service' | 'Card disputes and fraud'

export interface Unit {
  id: string
  name: string
}

export interface Team {
  id: string
  name: string
  unitId: string
  function: FunctionName
  members: number
}

export type ItemId =
  | 'Q00'
  | 'Q01'
  | 'Q02'
  | 'Q03'
  | 'Q04'
  | 'Q05'
  | 'Q06'
  | 'Q07'
  | 'Q08'
  | 'Q09'
  | 'Q10'
  | 'Q11'
  | 'Q12'

export type OutcomeId = 'turnover' | 'absenteeism' | 'productivity' | 'csat'
export type MeasureId = ItemId | OutcomeId | 'engagement' | 'response'

export type ItemLevel = 'Basic needs' | 'Individual' | 'Teamwork' | 'Growth'

export interface ItemDef {
  id: ItemId
  name: string
  level: ItemLevel | 'Overall satisfaction'
  foundation: boolean
}

export interface OutcomeDef {
  id: OutcomeId
  name: string
  intendedOutcome: string
  unit: string
  /** -1 when lower is better (turnover, absenteeism). */
  direction: 1 | -1
  threshold: number
  decimals: number
}

export interface Quarter {
  id: string
  label: string
  short: string
  season: 1 | 2 | 3 | 4
  surveyKind: 'Annual survey' | 'Pulse survey'
  surveyOpens: string
  surveyCloses: string
  firstDay: string
  /** First day of the following quarter: when this quarter's data arrives. */
  arrives: string
}

/** One value per quarter in QUARTERS order; null = not collected or below the privacy minimum. */
export type Series = (number | null)[]

export interface TeamQuarterData {
  teamId: string
  responses: number[]
  responseRate: number[]
  measures: Record<MeasureId, Series>
}

export type InterventionType =
  | 'Weekly one-on-ones'
  | 'Recognition routine'
  | 'Coaching'
  | 'Workload rebalancing'
  | 'Work-schedule redesign'
  | 'Other'

export interface MenuOption {
  type: Exclude<InterventionType, 'Other'>
  description: string
  definitionOfDone: string
  focusItem: ItemId
  outcome: OutcomeId
  status: 'Active' | 'Retired'
}

export type CheckInResponse = 'Done as planned' | 'Partly done' | 'Not done'

export interface CheckIn {
  due: string
  recorded?: string
  response?: CheckInResponse
}

export type Completion = 'Carried out' | 'Partly carried out' | 'Not carried out' | 'Completion unknown' | 'Not yet assessed'

export type InterventionStatus = 'Active' | 'Stopped' | 'Final verdict'

export interface InterventionSpec {
  /** Planted change relative to similar teams (Tier 3) or the baseline (Tier 2), in measure units. */
  effect: { focus: number; outcome: number }
  /** Half-width of the 90% likely range. */
  halfWidth: { focus: number; outcome: number }
  comparisonTeams: number
  comparisonInStep: boolean
}

export interface Intervention {
  id: string
  teamId: string
  type: InterventionType
  otherName?: string
  categorized?: boolean
  focusItem: ItemId
  outcome: OutcomeId
  startDate: string
  loggedDate: string
  owner: 'Manager' | 'Team member'
  checkInWeeks: number
  stoppedDate?: string
  checkIns: CheckIn[]
  spec: InterventionSpec
}

export type VerdictLabel = 'Meaningful improvement' | 'No meaningful change' | 'Mixed result' | 'Decline'
export type Tier = 1 | 2 | 3
export type Confidence = 'High' | 'Moderate' | 'Low'

export type ResultState =
  | 'verdict'
  | 'descriptive'
  | 'not-reportable'
  | 'unreliable'
  | 'not-carried-out'
  | 'completion-unknown'
  | 'stopped'

export interface ResultLine {
  measure: MeasureId
  measureName: string
  role: 'Focus item' | 'Intended outcome'
  estimate: number
  low: number
  high: number
  unit: string
  decimals: number
  meaningful: boolean
  direction: 'improved' | 'declined' | 'no meaningful change'
  beforeAfter: number
  matchedSimilarTeams: boolean
}

export interface QuarterPlan {
  baseline: string[]
  skipped: string[]
  after: string[]
  pairs: Record<string, string>
}

export interface Assessment {
  interventionId: string
  state: ResultState
  stateLabel: string
  label?: VerdictLabel
  tier: Tier
  tierName: string
  confidence?: Confidence
  confidenceReasons: string[]
  lines: ResultLine[]
  completion: Completion
  plan: QuarterPlan
  comparison?: { teams: number; description: string; defensible: boolean }
  matchedSimilarTeams: boolean
  caveats: string[]
  missing: string[]
  earliestVerdictDate?: string
  nextStep: string
  nextStepReason: string
  expansionQualifies: boolean
  overlapIds: string[]
  isFinal: boolean
  explanation: string
}

export interface ChartPoint {
  quarter: string
  team: number | null
  comparison?: number | null
}

export type PlaybookLabel = VerdictLabel
export interface PlaybookRecord {
  type: Exclude<InterventionType, 'Other'>
  function: FunctionName
  outcome: OutcomeId
  label: PlaybookLabel
  tier: 2 | 3
  overlap: boolean
  teamKey: string
}

export interface ReviewItem {
  id: string
  question: string
  reason: 'Flagged' | 'Withheld' | 'Rule-based only' | 'Random spot-check'
  unit: string
  received: string
  dueBy: string
  status: 'Open' | 'Corrected' | 'Confirmed' | 'Retracted'
  note: string
}

export interface Risk {
  id: string
  description: string
  harmed: string
  likelihood: 'Low' | 'Medium' | 'High'
  harm: 'Low' | 'Medium' | 'High'
  signal: string
  correction: string
  owner: string
  lastTest: string
  status: 'Monitored' | 'Correction active'
  reviewDate: string
}
