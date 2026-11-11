// Inputs to the analysis engine. The server builds them from the database; the data generator
// builds them in memory, so both run exactly the same rules.
import type { FunctionName, ItemId } from '../../shared/domain'

export interface RawTeam {
  id: string
  name: string
  unitId: string
  unitName: string
  departmentId: string
  departmentName: string
  function: FunctionName
  nominalHeadcount: number
}

export interface RawWeek {
  teamId: string
  weekStart: string
  quarterId: string
  headcount: number
  hires: number
  voluntaryLeavers: number
  scheduledHours: number
  absenceHours: number
  paidHours: number
  contactsHandled: number
  csatResponses: number
  csatScore: number | null
}

export interface RawSurvey {
  teamId: string
  quarterId: string
  surveyType: string
  headcount: number
  responses: number
  privacySuppressed: boolean
  means: Partial<Record<ItemId, number | null>>
  sds: Partial<Record<ItemId, number | null>>
}

export interface RawIntervention {
  id: string
  teamId: string
  type: string
  otherName: string | null
  playbookCategory: string | null
  focusItem: ItemId
  outcome: string
  startDate: string
  loggedDate: string
  owner: string
  checkInWeeks: number
  stoppedDate: string | null
  assessedFocusItem: ItemId
  assessedOutcome: string
  assessedStartDate: string
  loggedDuringUse: boolean
  /** G6: the first entry's id when one save logged it for several teams; prepared data has none. */
  batchId?: string | null
}

export interface RawCheckIn {
  id?: number
  interventionId: string
  number: number
  dueDate: string
  recordedDate: string | null
  response: string | null
  /** Recorded by a user in the app (not part of the prepared synthetic data). */
  recordedInApp?: boolean
}

export interface RawData {
  teams: RawTeam[]
  weeks: RawWeek[]
  surveys: RawSurvey[]
  interventions: RawIntervention[]
  checkIns: RawCheckIn[]
  /** Quarters whose data has arrived, in order. */
  loadedQuarterIds: string[]
  currentDate: string
}
