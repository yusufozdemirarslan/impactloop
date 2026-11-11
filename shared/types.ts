// Data transfer types shared by the server and the front end.
import type {
  CheckInResponse,
  Completion,
  Confidence,
  Direction,
  FunctionName,
  ItemId,
  MeasureId,
  OutcomeId,
  ResultState,
  Role,
  Tier,
  VerdictLabel,
} from './domain'

export interface ResultLine {
  measure: MeasureId
  measureName: string
  role: 'Focus item' | 'Intended outcome' | 'Exploratory'
  estimate: number
  low: number
  high: number
  unit: string
  decimals: number
  meaningful: boolean
  direction: 'improved' | 'declined' | 'no meaningful change'
  /** Season-paired change against the team's own baseline. */
  beforeAfter: number
  /** Average season-paired change of the comparison group (Tier 3 only). */
  comparisonChange: number | null
  matchedSimilarTeams: boolean
  /** Tier 2: average paired change of other same-function teams that ran nothing aimed at the measure. */
  broaderTrendChange: number | null
  matchedBroaderTrend: boolean
  quartersUsed: number
  baselineAverage: number | null
  afterAverage: number | null
}

export interface QuarterPlan {
  baseline: string[]
  skipped: string[]
  after: string[]
  allAfter: string[]
  pairs: Record<string, string>
}

export interface ComparisonInfo {
  teams: number
  defensible: boolean
  inStep: boolean
  description: string
}

export interface ShowYourWork {
  data: string[]
  baseline: string
  afterQuarters: string
  comparison: string
  method: string
  ruleVersion: string
  confidenceReasons: string[]
  overlaps: string[]
  limitations: string[]
  whatWouldChange: string[]
}

export interface Assessment {
  interventionId: string
  teamId: string
  state: ResultState
  stateLabel: string
  direction: Direction
  label?: VerdictLabel
  tier: Tier
  tierName: string
  confidence?: Confidence
  confidenceReasons: string[]
  lines: ResultLine[]
  exploratory: ResultLine[]
  completion: Completion
  plan: QuarterPlan
  comparison?: ComparisonInfo
  matchedSimilarTeams: boolean
  matchedBroaderTrend: boolean
  caveats: string[]
  missing: string[]
  /** The team is below the privacy minimum (fewer than 4 members): screens show the privacy panel, never a number. */
  belowPrivacyMinimum: boolean
  earliestVerdictDate?: string
  finalVerdictDate?: string
  nextStep: string
  nextStepReason: string
  expansionQualifies: boolean
  overlapIds: string[]
  isFinal: boolean
  explanation: string
  showYourWork: ShowYourWork
}

export interface ChartPoint {
  quarter: string
  label: string
  phase: 'Baseline' | 'Skipped' | 'After' | 'Later' | 'Before'
  team: number | null
  comparison: number | null
}

export interface InterventionChart {
  measure: MeasureId
  name: string
  role: 'Focus item' | 'Intended outcome'
  points: ChartPoint[]
  baselineAverage: number | null
  startQuarter: string
  hasComparison: boolean
  decimals: number
  unitSuffix: string
}

export interface TrendPoint {
  period: string
  label: string
  value: number | null
}

export interface TeamSummary {
  id: string
  name: string
  unitId: string
  unitName: string
  departmentName: string
  function: FunctionName
  members: number | null
  suppressed: boolean
}

export interface CheckInDto {
  id: number
  number: number
  dueDate: string
  recordedDate: string | null
  response: CheckInResponse | null
  late: boolean
  overdue: boolean
  quarter: string
}

export interface InterventionSummary {
  id: string
  teamId: string
  teamName: string
  unitName: string
  type: string
  typeLabel: string
  otherName: string | null
  categorized: boolean
  /** The menu type an "Other" entry is categorized as (FR-01), under which the playbook counts it unless it was logged during use (D27); null otherwise. */
  playbookCategory: string | null
  focusItem: ItemId
  outcome: OutcomeId
  startDate: string
  loggedDate: string
  owner: string
  checkInWeeks: number
  status: 'Active' | 'Stopped' | 'Final verdict'
  loggedDuringUse: boolean
  /** G6: the rollout it was logged in, one save for several teams (its first entry's id); null otherwise. */
  batchId: string | null
  /** False once the intervention stopped or its final verdict's quarter arrived (FR-03). */
  checkInsOpen: boolean
  overdue: number
  nextDue: string | null
  assessment: Assessment
}

export interface SessionUser {
  id: number
  email: string
  name: string
  initials: string
  role: Role
  roleLabel: string
  /** Roles this account can switch to (all five for the single demo account). */
  roles: Role[]
  scope: string
  canAsk: boolean
  noticeAccepted: boolean
  screens: string[]
  home: string
}
