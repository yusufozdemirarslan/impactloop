// Builds engine input straight from the committed CSV files (unit tests and scripts; no database).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ITEM_IDS, type FunctionName, type ItemId } from '../../shared/domain'
import type { RawData, RawIntervention, RawSurvey, RawTeam, RawWeek } from '../analysis/types'
import { parseCsv } from './csv'
import { BASE_QUARTERS, CURRENT_DATE } from './generator'

const table = (path: string) => parseCsv(readFileSync(join('data', path), 'utf8')).rows
const num = (v: string) => (v === '' ? null : Number(v))

/** Original data plus the given prepared quarters (in order), as of the last one's arrival. */
export function rawFromCsv(addedQuarters: string[] = []): RawData {
  const units = new Map(table('csv/units.csv').map((u) => [u.unit_id, u.unit_name]))
  const departments = new Map(table('csv/departments.csv').map((d) => [d.department_id, d.department_name]))
  const teams: RawTeam[] = table('csv/teams.csv').map((t) => ({
    id: t.team_id,
    name: t.team_name,
    unitId: t.unit_id,
    unitName: units.get(t.unit_id)!,
    departmentId: t.department_id,
    departmentName: departments.get(t.department_id)!,
    function: t.function as FunctionName,
    nominalHeadcount: Number(t.nominal_headcount),
  }))
  const dirs = ['csv', ...addedQuarters.map((q) => `quarters/${q}`)]
  const weeks: RawWeek[] = dirs.flatMap((d) =>
    table(`${d}/team_weeks.csv`).map((r) => ({
      teamId: r.team_id,
      weekStart: r.week_start,
      quarterId: r.quarter_id,
      headcount: Number(r.headcount),
      hires: Number(r.hires),
      voluntaryLeavers: Number(r.voluntary_leavers),
      scheduledHours: Number(r.scheduled_hours),
      absenceHours: Number(r.absence_hours),
      paidHours: Number(r.paid_hours),
      contactsHandled: Number(r.contacts_handled),
      csatResponses: Number(r.csat_responses),
      csatScore: num(r.csat_score),
    })),
  )
  const surveys: RawSurvey[] = dirs.flatMap((d) =>
    table(`${d}/team_quarter_surveys.csv`).map((r) => ({
      teamId: r.team_id,
      quarterId: r.quarter_id,
      surveyType: r.survey_type,
      headcount: Number(r.headcount),
      responses: Number(r.responses),
      privacySuppressed: r.privacy_suppressed === 'TRUE',
      means: Object.fromEntries(ITEM_IDS.map((i) => [i, num(r[`item_avg_${i}`])])) as Record<ItemId, number | null>,
      sds: Object.fromEntries(ITEM_IDS.map((i) => [i, num(r[`item_sd_${i}`])])) as Record<ItemId, number | null>,
    })),
  )
  const interventions: RawIntervention[] = table('csv/intervention_log.csv').map((r) => ({
    id: r.intervention_id,
    teamId: r.team_id,
    type: r.intervention_type,
    otherName: r.other_name || null,
    playbookCategory: r.playbook_category || null,
    focusItem: r.focus_item as ItemId,
    outcome: r.intended_outcome,
    startDate: r.start_date,
    loggedDate: r.logged_date,
    owner: r.owner,
    checkInWeeks: Number(r.check_in_interval_weeks),
    stoppedDate: r.stopped_date || null,
    assessedFocusItem: r.focus_item as ItemId,
    assessedOutcome: r.intended_outcome,
    assessedStartDate: r.start_date,
    loggedDuringUse: false,
  }))
  const checkIns = new Map(
    table('csv/check_ins.csv').map((r) => [`${r.intervention_id}|${r.check_in_number}`, { interventionId: r.intervention_id, number: Number(r.check_in_number), dueDate: r.due_date, recordedDate: r.recorded_date || null, response: r.response || null }]),
  )
  for (const q of addedQuarters) {
    for (const r of table(`quarters/${q}/check_ins.csv`)) {
      const c = checkIns.get(`${r.intervention_id}|${r.check_in_number}`)
      if (c) Object.assign(c, { recordedDate: r.recorded_date || null, response: r.response || null })
    }
  }
  const quarters = table('csv/quarters.csv')
  const currentDate = addedQuarters.length ? quarters.find((q) => q.quarter_id === addedQuarters[addedQuarters.length - 1])!.arrives : CURRENT_DATE
  return { teams, weeks, surveys, interventions, checkIns: [...checkIns.values()], loadedQuarterIds: [...BASE_QUARTERS, ...addedQuarters], currentDate }
}
