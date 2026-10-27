// The data contract (PRD glossary): documented fields, meanings, units and allowed values of all
// loaded data. Export, seeding, quarterly loads (FR-16) and the Data guide all use this one source.
import { isIsoDate } from '../../shared/dates'
import { CHECK_IN_RESPONSES, ITEM_IDS, OUTCOME_IDS, OWNERS } from '../../shared/domain'
import type { CsvRow } from './csv'

export type ColumnType = 'string' | 'id' | 'int' | 'number' | 'bool' | 'date' | 'quarter'

export interface ColumnSpec {
  name: string
  type: ColumnType
  required: boolean
  description: string
  unit?: string
  allowed?: readonly string[]
  min?: number
  max?: number
}

export interface TableSpec {
  file: string
  description: string
  columns: ColumnSpec[]
}

const c = (name: string, type: ColumnType, required: boolean, description: string, extra: Partial<ColumnSpec> = {}): ColumnSpec => ({ name, type, required, description, ...extra })
const marker = c('synthetic_marker', 'bool', true, 'Always TRUE: every row is synthetic. Loads without it are rejected.')
const ITEM_COLUMNS = ITEM_IDS.flatMap((i) => [
  c(`item_avg_${i}`, 'number', false, `Team average for ${i} on the 1 to 5 scale; blank below the privacy minimum${i === 'Q00' ? ' and in pulse quarters' : ''}.`, { min: 1, max: 5 }),
  c(`item_sd_${i}`, 'number', false, `Standard deviation of ${i} answers within the team, used only for likely ranges and never shown.`, { min: 0, max: 2.5 }),
])

export const TABLES = {
  units: {
    file: 'units.csv',
    description: 'Sites. HR business partners cover units.',
    columns: [c('unit_id', 'id', true, 'Unit key'), c('unit_name', 'string', true, 'Unit name')],
  },
  departments: {
    file: 'departments.csv',
    description: 'Departments: one function within one site.',
    columns: [
      c('department_id', 'id', true, 'Department key'),
      c('department_name', 'string', true, 'Department name'),
      c('unit_id', 'id', true, 'Unit the department belongs to'),
      c('function', 'string', true, 'Kind of work', { allowed: ['Customer service', 'Card disputes and fraud'] }),
    ],
  },
  teams: {
    file: 'teams.csv',
    description: 'Teams. Lettered names only; no people are named anywhere.',
    columns: [
      c('team_id', 'id', true, 'Team key'),
      c('team_name', 'string', true, 'Team name'),
      c('unit_id', 'id', true, 'Unit key'),
      c('unit', 'string', true, 'Unit name'),
      c('department_id', 'id', true, 'Department key'),
      c('function', 'string', true, 'Kind of work', { allowed: ['Customer service', 'Card disputes and fraud'] }),
      c('nominal_headcount', 'int', true, 'Planned team size', { unit: 'people', min: 1, max: 30 }),
      c('size_band', 'string', true, 'Team-size group for caveats and the false-start test', { allowed: ['Under 10 members', '10 or more members'] }),
    ],
  },
  quarters: {
    file: 'quarters.csv',
    description: 'Survey calendar: a December annual survey and March, June and September pulses.',
    columns: [
      c('quarter_id', 'quarter', true, 'Quarter key, for example 2026Q1'),
      c('label', 'string', true, 'Display label'),
      c('short', 'string', true, 'Short label'),
      c('season', 'int', true, 'Quarter of the year', { min: 1, max: 4 }),
      c('survey_kind', 'string', true, 'Annual or pulse survey', { allowed: ['Annual survey', 'Pulse survey'] }),
      c('first_day', 'date', true, 'First day of the quarter'),
      c('last_day', 'date', true, 'Last day of the quarter'),
      c('survey_opens', 'date', true, 'Survey opening date'),
      c('survey_closes', 'date', true, 'Survey closing date'),
      c('arrives', 'date', true, "When the quarter's data arrives (first day of the next quarter)"),
      c('loaded', 'bool', true, 'Whether the quarter is part of the original data'),
    ],
  },
  team_weeks: {
    file: 'team_weeks.csv',
    description: 'Weekly team operational metrics from workforce and contact-center systems. A week belongs to the quarter containing its Thursday. A few weeks are missing, as in real feeds.',
    columns: [
      marker,
      c('team_id', 'id', true, 'Team key'),
      c('week_start', 'date', true, 'Monday of the week'),
      c('quarter_id', 'quarter', true, 'Quarter containing the week’s Thursday'),
      c('headcount', 'int', true, 'Team members at the start of the week', { unit: 'people', min: 0, max: 40 }),
      c('hires', 'int', true, 'Members who joined during the week', { unit: 'people', min: 0, max: 20 }),
      c('voluntary_leavers', 'int', true, 'Members who left by choice during the week', { unit: 'people', min: 0, max: 20 }),
      c('scheduled_hours', 'number', true, 'Hours scheduled for the team', { unit: 'hours', min: 0, max: 2000 }),
      c('absence_hours', 'number', true, 'Scheduled hours lost to unplanned absence', { unit: 'hours', min: 0, max: 2000 }),
      c('paid_hours', 'number', true, 'Paid hours', { unit: 'hours', min: 0, max: 2000 }),
      c('contacts_handled', 'int', true, 'Work completed: contacts handled (cases for disputes teams)', { unit: 'contacts', min: 0, max: 100000 }),
      c('csat_responses', 'int', true, 'Post-contact ratings received', { unit: 'ratings', min: 0, max: 100000 }),
      c('csat_score', 'number', false, 'Average post-contact rating; blank when no ratings arrived', { unit: '0 to 100', min: 0, max: 100 }),
    ],
  },
  team_quarter_surveys: {
    file: 'team_quarter_surveys.csv',
    description: 'Quarterly Q12 survey aggregates per team. Who responded is never recorded; results below 4 responses are blank.',
    columns: [
      marker,
      c('team_id', 'id', true, 'Team key'),
      c('quarter_id', 'quarter', true, 'Survey quarter'),
      c('survey_type', 'string', true, 'Annual (Q00 plus 12 items) or Pulse (12 items)', { allowed: ['Annual', 'Pulse'] }),
      c('survey_open', 'date', true, 'Survey opening date'),
      c('survey_close', 'date', true, 'Survey closing date'),
      c('headcount', 'int', true, 'Team members invited', { unit: 'people', min: 0, max: 40 }),
      c('responses', 'int', true, 'Responses received (never more than headcount)', { unit: 'people', min: 0, max: 40 }),
      c('response_rate', 'number', true, 'Responses as a share of headcount', { unit: '%', min: 0, max: 100 }),
      c('privacy_suppressed', 'bool', true, 'TRUE when fewer than 4 people responded; item results are then blank'),
      ...ITEM_COLUMNS,
    ],
  },
  intervention_log: {
    file: 'intervention_log.csv',
    description: 'Interventions teams logged. Only an "Other" name is free text; owners are roles, never names.',
    columns: [
      c('intervention_id', 'id', true, 'Intervention key'),
      marker,
      c('team_id', 'id', true, 'Team key'),
      c('intervention_type', 'string', true, 'Menu option or Other', { allowed: ['Weekly one-on-ones', 'Recognition routine', 'Coaching', 'Workload rebalancing', 'Work-schedule redesign', 'Other'] }),
      c('other_name', 'string', false, 'Short name of an "Other" entry'),
      c('playbook_category', 'string', false, 'Menu type the entry counts under in the playbook; blank for uncategorized Other entries', { allowed: ['Weekly one-on-ones', 'Recognition routine', 'Coaching', 'Workload rebalancing', 'Work-schedule redesign'] }),
      c('focus_item', 'string', true, 'Q12 item the intervention aims at', { allowed: ITEM_IDS }),
      c('intended_outcome', 'string', true, 'Outcome the intervention should move', { allowed: OUTCOME_IDS }),
      c('start_date', 'date', true, 'Start date'),
      c('logged_date', 'date', true, 'Date logged in ImpactLoop'),
      c('days_to_log', 'int', true, 'Days between start and logging', { unit: 'days', min: -400, max: 400 }),
      c('owner', 'string', true, 'Owner role', { allowed: OWNERS }),
      c('check_in_interval_weeks', 'int', true, 'Weeks between check-ins', { unit: 'weeks', min: 2, max: 8 }),
      c('stopped_date', 'date', false, 'Date the team stopped the intervention'),
    ],
  },
  check_ins: {
    file: 'check_ins.csv',
    description: 'Scheduled completion check-ins with their responses. No free text.',
    columns: [
      c('check_in_id', 'id', true, 'Check-in key'),
      c('intervention_id', 'id', true, 'Intervention key'),
      c('team_id', 'id', true, 'Team key'),
      c('check_in_number', 'int', true, 'Sequence number', { min: 1, max: 200 }),
      c('due_date', 'date', true, 'Due date'),
      c('recorded_date', 'date', false, 'Date recorded; blank if not recorded yet'),
      c('response', 'string', false, 'Completion response', { allowed: CHECK_IN_RESPONSES }),
      c('days_late', 'int', false, 'Days after the due date it was recorded', { unit: 'days', min: -30, max: 400 }),
      c('check_in_status', 'string', false, 'On time (at most 7 days late), Late, or Not recorded', { allowed: ['On time', 'Late', 'Not recorded'] }),
    ],
  },
} satisfies Record<string, TableSpec>

export type TableName = keyof typeof TABLES

/** Column names that would indicate person-level data; never allowed in any load. */
const PERSON_FIELD = /(employee|person|first_?name|last_?name|full_?name|email|phone|address|birth|gender|ethnic|salary|ssn|comment|free_?text|respondent)/i

export interface LoadContext {
  knownTeams: Set<string>
  /** For quarterly loads: the only quarter the rows may belong to. */
  quarterId?: string
  knownInterventions?: Set<string>
}

export interface CheckResult {
  check: string
  passed: boolean
  errors: string[]
}

export const LOAD_CHECKS = [
  'Required fields present',
  'Valid values',
  'Responses within headcount',
  'Known teams',
  'Quarter order',
  'Synthetic marker',
  'No person-level fields or free text',
] as const

/** Runs the seven FR-16 checks on one table and returns plain-language errors. */
export function checkTable(table: TableName, columns: string[], rows: CsvRow[], ctx: LoadContext): CheckResult[] {
  const spec: TableSpec = TABLES[table]
  const known = new Map(spec.columns.map((col) => [col.name, col]))
  const results = new Map<string, string[]>(LOAD_CHECKS.map((k) => [k, []]))
  const add = (check: (typeof LOAD_CHECKS)[number], msg: string) => {
    const list = results.get(check)!
    if (list.length < 5) list.push(msg)
    else if (list.length === 5) list.push('More rows have the same problem.')
  }
  for (const col of columns) {
    if (PERSON_FIELD.test(col)) add('No person-level fields or free text', `${spec.file}: column "${col}" looks like person-level data, which ImpactLoop never accepts.`)
    else if (!known.has(col)) add('No person-level fields or free text', `${spec.file}: unexpected column "${col}". Only the documented columns are allowed.`)
  }
  for (const col of spec.columns) if (col.required && !columns.includes(col.name)) add('Required fields present', `${spec.file}: required column "${col.name}" is missing.`)

  rows.forEach((row, i) => {
    const where = `${spec.file} row ${i + 2}`
    for (const col of spec.columns) {
      const v = row[col.name] ?? ''
      if (v === '') {
        if (col.required) add('Required fields present', `${where}: "${col.name}" is empty.`)
        continue
      }
      let ok = true
      if (col.type === 'int') ok = /^-?\d+$/.test(v) && (col.min === undefined || Number(v) >= col.min) && (col.max === undefined || Number(v) <= col.max)
      else if (col.type === 'number') ok = !Number.isNaN(Number(v)) && (col.min === undefined || Number(v) >= col.min) && (col.max === undefined || Number(v) <= col.max)
      else if (col.type === 'bool') ok = v === 'TRUE' || v === 'FALSE'
      else if (col.type === 'date') ok = isIsoDate(v)
      else if (col.type === 'quarter') ok = /^\d{4}Q[1-4]$/.test(v)
      else if (col.type === 'id') ok = /^[A-Za-z0-9_-]{1,40}$/.test(v)
      if (ok && col.allowed) ok = col.allowed.includes(v)
      if (ok && col.type === 'string' && !col.allowed && col.name !== 'other_name' && !['team_name', 'unit', 'unit_name', 'department_name', 'label', 'short'].includes(col.name)) ok = false
      if (ok && col.name === 'other_name' && (v.length > 60 || /[@<>]/.test(v))) ok = false
      if (!ok) add(col.name === 'other_name' ? 'No person-level fields or free text' : 'Valid values', `${where}: "${col.name}" has an invalid value "${v.slice(0, 40)}".`)
      // A sentence in a coded column is free text as well as an invalid value.
      if (!ok && col.name !== 'other_name' && col.type === 'string' && (v.trim().split(/\s+/).length >= 3 || /[,.!?;:]/.test(v)) && !col.allowed?.includes(v)) add('No person-level fields or free text', `${where}: "${col.name}" holds free text, which ImpactLoop never accepts.`)
    }
    if (spec.columns.some((col) => col.name === 'synthetic_marker') && row.synthetic_marker !== 'TRUE') add('Synthetic marker', `${where}: synthetic_marker must be TRUE.`)
    if (row.team_id !== undefined && table !== 'teams' && !ctx.knownTeams.has(row.team_id)) add('Known teams', `${where}: team "${row.team_id}" is not a known team.`)
    if (table === 'team_quarter_surveys' && Number(row.responses) > Number(row.headcount)) add('Responses within headcount', `${where}: ${row.responses} responses exceed a headcount of ${row.headcount}.`)
    if (ctx.quarterId && row.quarter_id && table === 'team_quarter_surveys' && row.quarter_id !== ctx.quarterId) add('Quarter order', `${where}: survey quarter ${row.quarter_id} does not match the quarter being added (${ctx.quarterId}).`)
    if (ctx.knownInterventions && row.intervention_id && !ctx.knownInterventions.has(row.intervention_id)) add('Valid values', `${where}: intervention "${row.intervention_id}" is not known.`)
  })
  return LOAD_CHECKS.map((check) => ({ check, passed: results.get(check)!.length === 0, errors: results.get(check)! }))
}

export interface BundleManifest {
  quarter: string
  synthetic: boolean
  seed: number
  files: string[]
  rows: Record<string, number>
  note: string
}
