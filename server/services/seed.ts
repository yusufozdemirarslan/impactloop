// Loads the committed synthetic data and reference content into SQLite. Every CSV passes the
// same data-contract checks as a quarterly load (FR-16) before anything is written.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RULE_VERSION } from '../../shared/domain'
import type { Db } from '../db'
import { parseCsv, type CsvRow } from '../data/csv'
import { TABLES, checkTable, type TableName } from '../data/contract'
import { CURRENT_DATE } from '../data/generator'

const DATA = 'data'
const read = (path: string) => readFileSync(join(DATA, path), 'utf8')
const num = (v: string) => (v === '' ? null : Number(v))
const bool = (v: string) => v === 'TRUE'
const opt = (v: string) => (v === '' ? null : v)

export function readTable(table: TableName, dir = 'csv') {
  return parseCsv(read(join(dir, TABLES[table].file)))
}

/** Throws a plain error listing failed checks. */
export function assertValid(table: TableName, columns: string[], rows: CsvRow[], knownTeams: Set<string>, extra: { quarterId?: string; knownInterventions?: Set<string> } = {}) {
  const failed = checkTable(table, columns, rows, { knownTeams, ...extra }).filter((r) => !r.passed)
  if (failed.length) throw new Error(failed.flatMap((f) => [`${f.check}:`, ...f.errors.map((e) => `  ${e}`)]).join('\n'))
}

async function chunked<T>(rows: T[], size: number, fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size))
}

export const weekRecord = (r: CsvRow) => ({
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
})

export const surveyRecord = (r: CsvRow) => {
  const rec: Record<string, unknown> = {
    teamId: r.team_id,
    quarterId: r.quarter_id,
    surveyType: r.survey_type,
    surveyOpen: r.survey_open,
    surveyClose: r.survey_close,
    headcount: Number(r.headcount),
    responses: Number(r.responses),
    privacySuppressed: bool(r.privacy_suppressed),
  }
  for (let i = 0; i <= 12; i++) {
    const id = `Q${String(i).padStart(2, '0')}`
    const key = `q${String(i).padStart(2, '0')}`
    rec[key] = num(r[`item_avg_${id}`])
    rec[`${key}Sd`] = num(r[`item_sd_${id}`])
  }
  return rec
}

/** Organization, calendar and reference content. */
export async function seedReference(db: Db) {
  const units = readTable('units')
  const departments = readTable('departments')
  const teams = readTable('teams')
  const quarters = readTable('quarters')
  const teamIds = new Set(teams.rows.map((t) => t.team_id))
  assertValid('teams', teams.columns, teams.rows, teamIds)
  assertValid('quarters', quarters.columns, quarters.rows, teamIds)
  await db.unit.createMany({ data: units.rows.map((u) => ({ id: u.unit_id, name: u.unit_name })) })
  await db.department.createMany({ data: departments.rows.map((d) => ({ id: d.department_id, name: d.department_name, unitId: d.unit_id, function: d.function })) })
  await db.team.createMany({
    data: teams.rows.map((t) => ({ id: t.team_id, name: t.team_name, unitId: t.unit_id, departmentId: t.department_id, function: t.function, nominalHeadcount: Number(t.nominal_headcount) })),
  })
  await db.quarter.createMany({
    data: quarters.rows.map((q) => ({
      id: q.quarter_id,
      label: q.label,
      short: q.short,
      season: Number(q.season),
      surveyKind: q.survey_kind,
      firstDay: q.first_day,
      lastDay: q.last_day,
      surveyOpens: q.survey_opens,
      surveyCloses: q.survey_closes,
      arrives: q.arrives,
      loaded: bool(q.loaded),
    })),
  })

  const gallup = JSON.parse(read('reference/gallup.json'))
  await db.gallupItem.createMany({
    data: gallup.items.map((it: { id: string; name: string; level: string; foundation: boolean; wording: string; discussion: string[] }, i: number) => ({
      id: it.id,
      name: it.name,
      level: it.level,
      foundation: it.foundation,
      wording: it.wording,
      discussion: JSON.stringify(it.discussion),
      sortOrder: i,
    })),
  })
  await db.referenceDoc.create({ data: { key: 'gallup', content: JSON.stringify({ notice: gallup.notice, source: gallup.source, reviewQuestions: gallup.reviewQuestions }) } })
  await db.referenceDoc.create({ data: { key: 'data_contract', content: JSON.stringify(TABLES) } })
  await db.referenceDoc.create({ data: { key: 'ground_truth', content: read('ground_truth.json') } })
  const library = JSON.parse(read('reference/library.json')) as { id: string; category: string; title: string; body: string; source: string }[]
  await db.libraryEntry.createMany({ data: library.map((l, i) => ({ ...l, sortOrder: i })) })
  await seedMenu(db)
  const risks = JSON.parse(read('reference/risks.json'))
  await db.risk.createMany({ data: risks })
  await db.appState.create({ data: { id: 1, currentDate: CURRENT_DATE, loadedThrough: '2026Q3', ruleVersion: RULE_VERSION } })
}

export async function seedMenu(db: Db) {
  const menu = JSON.parse(read('reference/menu.json')) as { type: string; description: string; definitionOfDone: string; focusItem: string; outcome: string }[]
  await db.menuOption.createMany({ data: menu.map((m, i) => ({ ...m, status: 'Active', sortOrder: i })) })
}

/** The original synthetic data: weekly metrics, surveys, interventions and check-ins. */
export async function seedOriginalData(db: Db) {
  const teamIds = new Set((await db.team.findMany({ select: { id: true } })).map((t) => t.id))
  const weeks = readTable('team_weeks')
  const surveys = readTable('team_quarter_surveys')
  const ivs = readTable('intervention_log')
  const checkIns = readTable('check_ins')
  assertValid('team_weeks', weeks.columns, weeks.rows, teamIds)
  assertValid('team_quarter_surveys', surveys.columns, surveys.rows, teamIds)
  assertValid('intervention_log', ivs.columns, ivs.rows, teamIds)
  assertValid('check_ins', checkIns.columns, checkIns.rows, teamIds, { knownInterventions: new Set(ivs.rows.map((r) => r.intervention_id)) })

  await chunked(weeks.rows.map(weekRecord), 1000, (data) => db.teamWeek.createMany({ data }))
  await chunked(surveys.rows.map(surveyRecord), 500, (data) => db.teamQuarter.createMany({ data: data as never }))
  await db.intervention.createMany({
    data: ivs.rows.map((r) => ({
      id: r.intervention_id,
      teamId: r.team_id,
      type: r.intervention_type,
      otherName: opt(r.other_name),
      playbookCategory: opt(r.playbook_category),
      focusItem: r.focus_item,
      outcome: r.intended_outcome,
      startDate: r.start_date,
      loggedDate: r.logged_date,
      owner: r.owner,
      checkInWeeks: Number(r.check_in_interval_weeks),
      stoppedDate: opt(r.stopped_date),
      assessedFocusItem: r.focus_item,
      assessedOutcome: r.intended_outcome,
      assessedStartDate: r.start_date,
      synthetic: true,
    })),
  })
  await chunked(
    checkIns.rows.map((r) => ({ interventionId: r.intervention_id, number: Number(r.check_in_number), dueDate: r.due_date, recordedDate: opt(r.recorded_date), response: opt(r.response) })),
    1000,
    (data) => db.checkIn.createMany({ data }),
  )
  return { weeks: weeks.rows.length, surveys: surveys.rows.length, interventions: ivs.rows.length, checkIns: checkIns.rows.length }
}
