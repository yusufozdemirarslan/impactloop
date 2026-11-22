// Quarterly data updates (FR-16): the seven load checks pass the prepared Q4 2026 bundle and reject each
// corruption with plain errors under the matching check. Also covers the bundle check that runs before
// "Add next quarter" (manifest and weekly rows), with only the two lookups it needs stubbed.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { LOAD_CHECKS, checkTable, type CheckResult, type TableName } from '../../server/data/contract'
import { parseCsv, toCsv, type CsvRow } from '../../server/data/csv'
import type { Services } from '../../server/services'
import { checkBundle } from '../../server/services/quarters'

const BUNDLE = join('data', 'quarters', '2026Q4')
const read = (path: string) => parseCsv(readFileSync(path, 'utf8'))
const knownTeams = new Set(read('data/csv/teams.csv').rows.map((r) => r.team_id))
const knownInterventions = new Set(read('data/csv/intervention_log.csv').rows.map((r) => r.intervention_id))

type BundleTable = 'team_weeks' | 'team_quarter_surveys' | 'check_ins'
const BUNDLE_TABLES: BundleTable[] = ['team_weeks', 'team_quarter_surveys', 'check_ins']
const committed = Object.fromEntries(BUNDLE_TABLES.map((t) => [t, read(join(BUNDLE, `${t}.csv`))])) as Record<BundleTable, { columns: string[]; rows: CsvRow[] }>
const logTable = read('data/csv/intervention_log.csv')

/** The context the "Add next quarter" bundle check passes for each file. */
const ctxFor = (table: TableName) => ({ knownTeams, quarterId: table === 'team_quarter_surveys' ? '2026Q4' : undefined, knownInterventions: table === 'check_ins' ? knownInterventions : undefined })

function corrupt(table: BundleTable | 'intervention_log', edit: (t: { columns: string[]; rows: CsvRow[] }) => void) {
  const source = table === 'intervention_log' ? logTable : committed[table]
  const t = { columns: [...source.columns], rows: source.rows.map((r) => ({ ...r })) }
  edit(t)
  return checkTable(table, t.columns, t.rows, ctxFor(table))
}
const failedChecks = (results: CheckResult[]) => results.filter((r) => !r.passed).map((r) => r.check)
const errorsOf = (results: CheckResult[], check: string) => results.find((r) => r.check === check)!.errors

/** Plain errors: short sentences without stack traces, codes or JavaScript artifacts; row errors name the file. */
function expectPlain(errors: string[], file?: string) {
  expect(errors.length).toBeGreaterThan(0)
  for (const e of errors) {
    expect(typeof e).toBe('string')
    expect(e).toMatch(/^[A-Za-z].*\.$/)
    expect(e.length).toBeLessThan(300)
    expect(e).not.toMatch(/\bat \S+:\d+|Error:|undefined|NaN|\[object|\bE[A-Z_]{3,}\b/)
  }
  if (file) expect(errors[0]).toContain(file)
}

/** Asserts that a corruption fails exactly the named check, with plain errors that mention `mention`. */
function expectOnly(results: CheckResult[], check: (typeof LOAD_CHECKS)[number], file: string, mention: string) {
  expect(failedChecks(results)).toEqual([check])
  expectPlain(errorsOf(results, check), file)
  expect(errorsOf(results, check).join(' ')).toContain(mention)
}

describe('FR-16 load checks', () => {
  it('lists the seven PRD checks, in the PRD order', () => {
    expect(LOAD_CHECKS).toHaveLength(7)
    const prd = [/required fields/i, /valid values/i, /responses within headcount/i, /known teams/i, /quarter order/i, /synthetic marker/i, /person-level fields or free text/i]
    LOAD_CHECKS.forEach((check, i) => expect(check).toMatch(prd[i]))
  })

  for (const table of BUNDLE_TABLES) {
    it(`passes the committed Q4 2026 ${table}.csv on every check`, () => {
      expect(committed[table].rows.length).toBeGreaterThan(0)
      const results = checkTable(table, committed[table].columns, committed[table].rows, ctxFor(table))
      expect(results.map((r) => r.check)).toEqual([...LOAD_CHECKS])
      for (const r of results) expect(r, r.check).toEqual({ check: r.check, passed: true, errors: [] })
    })
  }

  it('passes the committed intervention log, including its "Other" names', () => {
    expect(logTable.rows.some((r) => r.other_name)).toBe(true)
    expect(failedChecks(checkTable('intervention_log', logTable.columns, logTable.rows, ctxFor('intervention_log')))).toEqual([])
  })
})

describe('FR-16 each corruption fails the matching check with a plain error', () => {
  it('rejects a missing required column (required fields)', () => {
    const results = corrupt('team_weeks', (t) => {
      t.columns = t.columns.filter((c) => c !== 'voluntary_leavers')
      for (const r of t.rows) delete r.voluntary_leavers
    })
    expectOnly(results, 'Required fields present', 'team_weeks.csv', 'voluntary_leavers')
  })

  it('rejects a bad date (valid values)', () => {
    expectOnly(corrupt('team_weeks', (t) => (t.rows[0].week_start = '2026-11-31')), 'Valid values', 'team_weeks.csv', '2026-11-31')
    expectOnly(corrupt('check_ins', (t) => (t.rows[0].due_date = '26/10/2026')), 'Valid values', 'check_ins.csv', '26/10/2026')
  })

  it('rejects a check-in response outside the allowed list (valid values)', () => {
    expectOnly(corrupt('check_ins', (t) => (t.rows[0].response = 'Mostly done')), 'Valid values', 'check_ins.csv', 'Mostly done')
  })

  it('rejects more responses than headcount', () => {
    let headcount = ''
    const results = corrupt('team_quarter_surveys', (t) => {
      headcount = t.rows[0].headcount
      t.rows[0].responses = String(Number(headcount) + 2)
    })
    expectOnly(results, 'Responses within headcount', 'team_quarter_surveys.csv', headcount)
  })

  it('rejects an unknown team', () => {
    expectOnly(corrupt('team_weeks', (t) => (t.rows[0].team_id = 'ZZZ')), 'Known teams', 'team_weeks.csv', 'ZZZ')
    expectOnly(corrupt('check_ins', (t) => (t.rows[0].team_id = 'Q9')), 'Known teams', 'check_ins.csv', 'Q9')
  })

  it('rejects survey rows for a quarter other than the one being added (quarter order)', () => {
    expectOnly(corrupt('team_quarter_surveys', (t) => (t.rows[0].quarter_id = '2027Q1')), 'Quarter order', 'team_quarter_surveys.csv', '2027Q1')
  })

  it('rejects synthetic_marker FALSE', () => {
    expectOnly(corrupt('team_weeks', (t) => (t.rows[3].synthetic_marker = 'FALSE')), 'Synthetic marker', 'team_weeks.csv', 'synthetic_marker')
    expectOnly(corrupt('team_quarter_surveys', (t) => (t.rows[0].synthetic_marker = 'FALSE')), 'Synthetic marker', 'team_quarter_surveys.csv', 'synthetic_marker')
  })

  for (const column of ['employee_name', 'email']) {
    it(`rejects a person-level column (${column})`, () => {
      const results = corrupt('team_weeks', (t) => {
        t.columns.push(column)
        for (const r of t.rows) r[column] = column === 'email' ? 'jordan.ellery@example.com' : 'Jordan Ellery'
      })
      expectOnly(results, 'No person-level fields or free text', 'team_weeks.csv', column)
    })
  }

  it('rejects free text in a column that never holds free text (check-in response)', () => {
    const results = corrupt('check_ins', (t) => (t.rows[0].response = 'Done, and Sam said the team loved it'))
    expect(failedChecks(results)).toContain('No person-level fields or free text')
    expectPlain(errorsOf(results, 'No person-level fields or free text'), 'check_ins.csv')
  })

  it('rejects free text in the playbook category, which only holds menu types', () => {
    const results = corrupt('intervention_log', (t) => (t.rows.find((r) => r.intervention_type === 'Other' && r.playbook_category)!.playbook_category = 'Sam thinks this one is great'))
    const errors = results.flatMap((r) => r.errors)
    expect(failedChecks(results).length).toBeGreaterThan(0)
    expectPlain(errors, 'intervention_log.csv')
    expect(errors.join(' ')).toContain('playbook_category')
  })

  it('allows free text only as short "Other" names, never with contact details', () => {
    const results = corrupt('intervention_log', (t) => (t.rows.find((r) => r.intervention_type === 'Other')!.other_name = 'Ask sam.whitlock@example.com'))
    expectOnly(results, 'No person-level fields or free text', 'intervention_log.csv', 'other_name')
  })

  it('keeps the error list short when many rows have the same problem', () => {
    const results = corrupt('team_weeks', (t) => t.rows.forEach((r) => (r.synthetic_marker = 'FALSE')))
    expect(failedChecks(results)).toEqual(['Synthetic marker'])
    const errors = errorsOf(results, 'Synthetic marker')
    expect(errors.length).toBeLessThanOrEqual(6)
    expectPlain(errors.slice(0, 5), 'team_weeks.csv')
  })
})

describe('FR-16 bundle check before "Add next quarter"', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'impactloop-bundle-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))
  const services = {
    db: {
      team: { findMany: async () => [...knownTeams].map((id) => ({ id })) },
      intervention: { findMany: async () => [...knownInterventions].map((id) => ({ id })) },
      teamWeek: { aggregate: async () => ({ _max: { weekStart: '2026-10-19' } }) },
    },
  } as unknown as Services
  let n = 0

  /** A copy of the committed Q4 2026 bundle, optionally edited. */
  function bundle(edit?: { manifest?: (m: Record<string, unknown>) => void; weeks?: (rows: CsvRow[]) => void }) {
    const dir = join(tmp, `bundle-${++n}`)
    cpSync(BUNDLE, dir, { recursive: true })
    if (edit?.manifest) {
      const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
      edit.manifest(m)
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m))
    }
    if (edit?.weeks) {
      const t = read(join(dir, 'team_weeks.csv'))
      edit.weeks(t.rows)
      writeFileSync(join(dir, 'team_weeks.csv'), toCsv(t.columns, t.rows))
    }
    return dir
  }
  const failed = async (dir: string) => (await checkBundle(services, dir, '2026Q4')).results.filter((r) => !r.passed)

  it('passes the committed Q4 2026 bundle', async () => {
    const { results, tables } = await checkBundle(services, bundle(), '2026Q4')
    expect(results.map((r) => r.check)).toEqual([...LOAD_CHECKS])
    expect(results.every((r) => r.passed)).toBe(true)
    expect(tables).not.toBeNull()
  })

  it('rejects a manifest for another quarter (quarter order) or not marked synthetic', async () => {
    const other = await failed(bundle({ manifest: (m) => (m.quarter = '2027Q1') }))
    expect(other.map((r) => r.check)).toEqual(['Quarter order'])
    const notSynthetic = await failed(bundle({ manifest: (m) => (m.synthetic = false) }))
    expect(notSynthetic.map((r) => r.check)).toEqual(['Synthetic marker'])
    for (const r of [...other, ...notSynthetic]) expectPlain(r.errors)
  })

  it('rejects a weekly row after the quarter ends (quarter order)', async () => {
    const dir = bundle({ weeks: (rows) => rows.push({ ...rows[0], week_start: '2027-01-04', quarter_id: '2027Q1' }) })
    expect((await failed(dir)).map((r) => r.check)).toEqual(['Quarter order'])
  })

  it('rejects a weekly row from an earlier quarter (quarter order)', async () => {
    // Retirement Accounts has no week of January 27, 2025 in the original data, so nothing else would stop this row.
    const dir = bundle({ weeks: (rows) => rows.push({ ...rows.find((r) => r.team_id === 'CC')!, week_start: '2025-01-27', quarter_id: '2025Q1' }) })
    expect((await failed(dir)).map((r) => r.check)).toEqual(['Quarter order'])
  })
})
