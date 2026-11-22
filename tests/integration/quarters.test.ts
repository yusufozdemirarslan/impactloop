// Quarterly data updates (FR-16) and acceptance scenario 6: the seven load checks reject bad bundles
// with plain errors; adding 2026Q4 and then 2027Q1 moves the current date, notifies every active user
// and reassesses every intervention (Home Equity Lending then has its recorded verdict); reset restores the original
// data and the risk register, and keeps accounts, test reports and audit logs.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseCsv, toCsv, type CsvRow } from '../../server/data/csv'
import { addNextQuarter, checkBundle, RESET_REMOVES } from '../../server/services/quarters'
import { EMAIL, addAccount, startApp, type Client } from '../helpers/app'

type Who = keyof typeof EMAIL
type Recorded = { quarter_added: string; current_date: string; verdict_counts: Record<string, number>; planted: { decision: string; result: string; next_step: string }[] }

/** FR-16's seven load checks, in the order the PRD lists them. */
const CHECKS = ['Required fields present', 'Valid values', 'Responses within headcount', 'Known teams', 'Quarter order', 'Synthetic marker', 'No person-level fields or free text']
const truth = JSON.parse(readFileSync(join('data', 'ground_truth.json'), 'utf8'))
const recorded: Recorded[] = truth.expected_after_each_added_quarter

let app: Awaited<ReturnType<typeof startApp>>
const c = {} as Record<Who, Client>
let adminId: number
let scratch: string
let original: Awaited<ReturnType<typeof snapshot>>
let loggedId: string

/** The data a reset must restore (accounts, risks, reports and logs are left out on purpose). */
async function snapshot() {
  const db = app.db
  const st = await db.appState.findUniqueOrThrow({ where: { id: 1 } })
  return {
    state: { currentDate: st.currentDate, loadedThrough: st.loadedThrough, ruleVersion: st.ruleVersion },
    quarters: await db.quarter.findMany({ select: { id: true, loaded: true }, orderBy: { id: 'asc' } }),
    interventions: await db.intervention.findMany({ omit: { createdAt: true }, orderBy: { id: 'asc' } }),
    checkIns: await db.checkIn.findMany({ select: { interventionId: true, number: true, dueDate: true, recordedDate: true, response: true }, orderBy: [{ interventionId: 'asc' }, { number: 'asc' }] }),
    surveys: await db.teamQuarter.count(),
    lastSurveyQuarter: (await db.teamQuarter.aggregate({ _max: { quarterId: true } }))._max.quarterId,
    weeks: await db.teamWeek.count(),
    lastWeek: (await db.teamWeek.aggregate({ _max: { weekStart: true } }))._max.weekStart,
    menu: await db.menuOption.findMany({ select: { type: true, focusItem: true, outcome: true, status: true }, orderBy: { sortOrder: 'asc' } }),
  }
}

beforeAll(async () => {
  app = await startApp()
  for (const k of Object.keys(EMAIL) as Who[]) c[k] = await app.as(EMAIL[k])
  adminId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.admin } })).id
  scratch = mkdtempSync(join(tmpdir(), 'impactloop-quarters-'))
  original = await snapshot()
  // An intervention logged during use, on Scam Recovery (which has none), with check-ins every two weeks.
  const logged = await c.hrbp2.post('/api/interventions', { teamIds: ['LL'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: '2026-10-26', owner: 'Manager', checkInWeeks: 2 })
  if (logged.status !== 201) throw new Error(`Logging failed: ${logged.status} ${logged.text}`)
  loggedId = logged.json.created[0].id
})
afterAll(async () => {
  await app?.close()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
})

// ---------------------------------------------------------------- helpers

/** A copy of the prepared 2026Q4 bundle in the scratch folder, changed by `change`. */
function bundle(name: string, change: (dir: string) => void) {
  const dir = join(scratch, name.replace(/\W+/g, '-'))
  cpSync(join('data', 'quarters', '2026Q4'), dir, { recursive: true })
  change(dir)
  return dir
}

function editCsv(dir: string, file: string, change: (t: { columns: string[]; rows: CsvRow[] }) => { columns: string[]; rows: CsvRow[] } | void) {
  const path = join(dir, file)
  const table = parseCsv(readFileSync(path, 'utf8'))
  const out = change(table) ?? table
  writeFileSync(path, toCsv(out.columns, out.rows))
}

function editManifest(dir: string, change: (m: Record<string, unknown>) => void) {
  const path = join(dir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  change(manifest)
  writeFileSync(path, JSON.stringify(manifest, null, 2))
}

type Iv = { id: string; loggedDuringUse: boolean; assessment: { state: string; stateLabel: string; label?: string; tier: number; confidence?: string; nextStep: string } }

/** Every intervention, through the HR business partner of all four sites (all 48 teams). */
async function allInterventions() {
  const rows: Iv[] = (await c.hrbp.get('/api/interventions')).json.interventions
  return new Map(rows.map((x) => [x.id, x] as const))
}

/** Checks the planted results and verdict counts that data/ground_truth.json records after a quarter is added. */
async function expectRecorded(exp: Recorded) {
  expect((await c.hrbp.get('/api/meta')).json.currentDate).toBe(exp.current_date)
  const ivs = await allInterventions()
  expect(ivs.size).toBe(86) // 85 original interventions and the one logged during use
  for (const p of exp.planted) {
    const a = ivs.get(p.decision)!.assessment
    const result = a.state === 'verdict' ? `${a.label}, Tier ${a.tier}, ${a.confidence}` : a.stateLabel
    expect({ decision: p.decision, result, nextStep: a.nextStep }).toEqual({ decision: p.decision, result: p.result, nextStep: p.next_step })
  }
  const counts: Record<string, number> = {}
  for (const iv of ivs.values()) if (!iv.loggedDuringUse) counts[iv.assessment.stateLabel] = (counts[iv.assessment.stateLabel] ?? 0) + 1
  expect(counts).toEqual(exp.verdict_counts)
}

const quarterNotices = async (k: Who) => (await c[k].get('/api/notifications')).json.notifications.filter((n: { kind: string }) => n.kind === 'quarter')

// ---------------------------------------------------------------- tests

const BAD: { name: string; check: string; clue: string; change: (dir: string) => void }[] = [
  { name: 'synthetic set to false in manifest.json', check: 'Synthetic marker', clue: 'synthetic', change: (d) => editManifest(d, (m) => void (m.synthetic = false)) },
  { name: 'a row whose synthetic marker is FALSE', check: 'Synthetic marker', clue: 'team_weeks.csv row 2', change: (d) => editCsv(d, 'team_weeks.csv', (t) => void (t.rows[0].synthetic_marker = 'FALSE')) },
  {
    name: 'an employee_name column',
    check: 'No person-level fields or free text',
    clue: 'employee_name',
    change: (d) => editCsv(d, 'team_quarter_surveys.csv', (t) => ({ columns: [...t.columns, 'employee_name'], rows: t.rows.map((r) => ({ ...r, employee_name: 'Pat Example' })) })),
  },
  { name: 'responses above the headcount', check: 'Responses within headcount', clue: 'team_quarter_surveys.csv row 2', change: (d) => editCsv(d, 'team_quarter_surveys.csv', (t) => void (t.rows[0].responses = String(Number(t.rows[0].headcount) + 3))) },
  { name: 'an unknown team id', check: 'Known teams', clue: 'ZZZ', change: (d) => editCsv(d, 'team_quarter_surveys.csv', (t) => void (t.rows[0].team_id = 'ZZZ')) },
  { name: 'the wrong quarter id in manifest.json', check: 'Quarter order', clue: '2027Q1', change: (d) => editManifest(d, (m) => void (m.quarter = '2027Q1')) },
  { name: 'a survey row for another quarter', check: 'Quarter order', clue: '2026Q3', change: (d) => editCsv(d, 'team_quarter_surveys.csv', (t) => void (t.rows[0].quarter_id = '2026Q3')) },
  { name: 'a required column missing', check: 'Required fields present', clue: 'headcount', change: (d) => editCsv(d, 'team_weeks.csv', (t) => ({ columns: t.columns.filter((x) => x !== 'headcount'), rows: t.rows })) },
  { name: 'a check-in response outside the allowed values', check: 'Valid values', clue: 'Mostly done', change: (d) => editCsv(d, 'check_ins.csv', (t) => void (t.rows[0].response = 'Mostly done')) },
]

describe('FR-16 load checks', () => {
  it('passes an unchanged copy of the prepared 2026Q4 bundle on all seven checks', async () => {
    const { results, tables } = await checkBundle(app.services, bundle('unchanged', () => {}), '2026Q4')
    expect(results.map((r) => r.check)).toEqual(CHECKS)
    for (const r of results) expect(r, r.check).toMatchObject({ passed: true, errors: [] })
    expect(tables?.team_quarter_surveys.rows).toHaveLength(48)
  })

  it.each(BAD)('rejects a bundle with $name on the "$check" check, with plain errors', async ({ name, check, clue, change }) => {
    const dir = bundle(name, change)
    const direct = await checkBundle(app.services, dir, '2026Q4')
    expect(direct.results.filter((r) => !r.passed).map((r) => r.check)).toEqual([check])

    const r = await addNextQuarter(app.services, adminId, dir)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.status).toBe(422)
    expect(r.error).toMatch(/\S+/)
    const checks = r.checks ?? []
    expect(checks.map((x) => x.check)).toEqual(CHECKS)
    const failed = checks.filter((x) => !x.passed)
    expect(failed.map((x) => x.check)).toEqual([check])
    const errors = failed[0].errors
    expect(errors.length).toBeGreaterThan(0)
    for (const e of errors) {
      expect(typeof e).toBe('string')
      expect(e).not.toMatch(/\n|\bat \S+ \(|\[object|undefined|NaN|Error:/)
    }
    expect(errors.join(' ')).toContain(clue)
    for (const x of checks.filter((y) => y.passed)) expect(x.errors).toEqual([])
  })

  it('leaves the data, the date and the notices untouched after rejections, and records each rejected load', async () => {
    const meta = (await c.admin.get('/api/meta')).json
    expect(meta.currentDate).toBe('2026-10-26')
    expect(meta.loadedThrough.id).toBe('2026Q3')
    expect(await app.db.teamQuarter.count({ where: { quarterId: '2026Q4' } })).toBe(0)
    expect(await app.db.notification.count({ where: { kind: 'quarter' } })).toBe(0)
    expect(await app.db.dataLoad.count({ where: { status: 'rejected', quarterId: '2026Q4' } })).toBe(BAD.length)
    const data = (await c.admin.get('/api/admin/data')).json
    expect(data.next).toMatchObject({ id: '2026Q4', prepared: true })
    expect(data.loads[0]).toMatchObject({ quarterId: '2026Q4', action: 'add', status: 'rejected' })
    expect(data.loads[0].checks.some((x: { passed: boolean }) => !x.passed)).toBe(true)
  })
})

describe('FR-16 add next quarter', () => {
  it('lets only the administrator add a quarter', async () => {
    for (const k of ['hrbp', 'manager', 'leader', 'reviewer'] as const) expect((await c[k].post('/api/admin/quarters/next')).status).toBe(403)
    expect((await c.hrbp.get('/api/admin/data')).status).toBe(403)
  })

  it('loads 2026Q4: the seven checks pass, the date becomes 2027-01-01, every active user is notified and the data revision changes', async () => {
    const before = (await c.admin.get('/api/meta')).json
    const epoch = (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).actionEpoch
    const r = await c.admin.post('/api/admin/quarters/next')
    expect(r.status).toBe(200)
    expect((await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).actionEpoch).toBe(epoch + 1)
    expect(r.json).toMatchObject({ ok: true, quarter: '2026Q4', currentDate: '2027-01-01' })
    expect(r.json.checks.map((x: { check: string }) => x.check)).toEqual(CHECKS)
    for (const x of r.json.checks) expect(x, x.check).toMatchObject({ passed: true, errors: [] })

    const after = (await c.admin.get('/api/meta')).json
    expect(after.currentDate).toBe('2027-01-01')
    expect(after.loadedThrough.id).toBe('2026Q4')
    expect(after.quarters.map((q: { id: string }) => q.id).at(-1)).toBe('2026Q4')
    expect(after.dataRevision).not.toBe(before.dataRevision)

    expect(await app.db.user.count({ where: { active: true } })).toBe(Object.keys(EMAIL).length)
    for (const k of Object.keys(EMAIL) as Who[]) expect(await quarterNotices(k), k).toHaveLength(1)
    // Each notice opens its reader's own home screen; reviewers and administrators have their own (R-16).
    for (const k of Object.keys(EMAIL) as Who[]) expect((await quarterNotices(k))[0].link, k).toBe(k === 'reviewer' ? '/review' : k === 'admin' ? '/admin' : '/app')

    const data = (await c.admin.get('/api/admin/data')).json
    expect(data.loads[0]).toMatchObject({ quarterId: '2026Q4', action: 'add', status: 'loaded' })
    expect(data.next).toMatchObject({ id: '2027Q1', prepared: true })
  })

  it('reassesses every intervention: the planted results and verdict counts recorded for 2026Q4', async () => {
    expect(Number(loggedId.slice(3))).toBeGreaterThan(1100)
    await expectRecorded(recorded[0])
  })

  it('counts a check-in that fell due before the addition as on time when it is recorded before the next addition', async () => {
    const list = (await c.hrbp2.get('/api/check-ins')).json
    expect(list.currentDate).toBe('2027-01-01')
    // Due on 2026-11-09, between the old current date and the new one, and not yet recorded.
    const fellDue = list.due.find((x: { dueDate: string; intervention: { id: string } }) => x.intervention.id === loggedId && x.dueDate > '2026-10-26' && x.dueDate < '2027-01-01')
    expect(fellDue).toBeDefined()
    const r = await c.hrbp2.post(`/api/check-ins/${fellDue.id}`, { response: 'Done as planned' })
    expect(r.status).toBe(200)
    expect(r.json.recordedDate).toBe('2027-01-01')
    expect.soft(r.json.late, 'late flag when recording').toBe(false)
    const history = (await c.hrbp2.get('/api/check-ins')).json.history.find((x: { id: number }) => x.id === fellDue.id)
    expect(history).toMatchObject({ response: 'Done as planned' })
    expect.soft(history.late, 'late flag in the check-in history').toBe(false)
  })

  it('loads 2027Q1 next: the date becomes 2027-04-01 and Home Equity Lending has the verdict recorded in the data guide (acceptance scenario 6)', async () => {
    const r = await c.admin.post('/api/admin/quarters/next')
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ ok: true, quarter: '2027Q1', currentDate: '2027-04-01' })
    for (const x of r.json.checks) expect(x.passed).toBe(true)
    expect((await c.manager.get('/api/meta')).json.currentDate).toBe('2027-04-01')
    for (const k of Object.keys(EMAIL) as Who[]) expect(await quarterNotices(k), k).toHaveLength(2)

    // The data guide holds the same record as data/ground_truth.json.
    const guide = (await c.reviewer.get('/api/data-guide')).json.truth.after_two_quarters
    expect(guide).toEqual(truth.after_two_quarters)
    const exp = truth.after_two_quarters.find((g: { decision: string }) => g.decision === 'IL-1077')
    expect(exp).toMatchObject({ team: 'Home Equity Lending', expected_verdict: 'Meaningful improvement', expected_tier: 3, expected_confidence: 'Moderate' })
    const want = { label: exp.expected_verdict, tier: exp.expected_tier, confidence: exp.expected_confidence, nextStep: exp.expected_next_step }

    const a = (await c.hrbp.get('/api/interventions/IL-1077')).json.intervention.assessment
    expect({ label: a.label, tier: a.tier, confidence: a.confidence, nextStep: a.nextStep }).toEqual(want)
    // Asked about Home Equity Lending, Ask returns the same verdict.
    const asked = await c.hrbp.post('/api/ask', { question: exp.question })
    expect(asked.status).toBe(200)
    const v = asked.json.verdicts.find((x: { interventionId: string }) => x.interventionId === 'IL-1077')
    expect(v.assessment).toMatchObject(want)

    await expectRecorded(recorded[1])
  })
})

describe('FR-16 reset', () => {
  it('restores the original data and the risk register, and keeps accounts, test reports and audit logs', async () => {
    const seededRisk = (await c.reviewer.get('/api/risks')).json.risks.find((x: { id: string }) => x.id === 'R-05')
    const risk = await c.reviewer.patch('/api/risks/R-05', { likelihood: 'Medium', status: 'Correction active', reviewDate: '2027-02-15' })
    expect(risk.status).toBe(200)
    // Things a reset must keep.
    const report = await app.db.testReport.create({ data: { kind: 'Integration suite (FR-25)', passed: true, summary: JSON.stringify({ note: 'Kept across a reset.' }) } })
    const added = await addAccount(app.db, { name: 'Casey Newhire', email: 'casey.newhire@example.com', role: 'manager', teamIds: ['A'] })
    // Notices about what a reset removes (an added quarter, an entry logged since, an approved summary, a flag and a review
    // on an Ask answer, a reminder sent again) and one it keeps: AI spending.
    const summary = await c.hrbp.post('/api/summaries', { quarterId: '2027Q1' })
    expect((await c.hrbp.post(`/api/summaries/${summary.json.id}/approve`)).status).toBe(200)
    const reviewerId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.reviewer } })).id
    await app.db.notification.create({ data: { userId: reviewerId, kind: 'flag', text: 'An answer was flagged for review.', link: '/review' } })
    await app.db.notification.create({ data: { userId: reviewerId, kind: 'review', text: 'An answer was reviewed.', link: '/ask' } })
    const managerId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.manager } })).id
    await app.db.notification.create({ data: { userId: managerId, kind: 'reminder', text: 'Recognition routine on Deposit Account Services has overdue check-ins. Open Check-ins to record them.', link: '/check-ins?intervention=IL-1050' } })
    const spend = await app.db.notification.create({ data: { userId: adminId, kind: 'ai-spend', text: "AI spending reached 80% of this month's limit.", link: '/admin' } })
    const kinds = async () => new Set((await app.db.notification.findMany({ select: { kind: true } })).map((n) => n.kind))
    expect([...(await kinds())]).toEqual(expect.arrayContaining([...RESET_REMOVES, 'ai-spend']))
    const auditBefore = await app.db.auditLog.findMany({ orderBy: { id: 'asc' } })
    expect(auditBefore.map((x) => x.action)).toEqual(expect.arrayContaining(['log intervention', 'record check-in', 'add quarter', 'update risk']))
    const revBefore = (await c.admin.get('/api/meta')).json.dataRevision
    for (const k of ['hrbp', 'reviewer'] as const) expect((await c[k].post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(403)

    const r = await c.admin.post('/api/admin/reset', { confirm: 'RESET' })
    expect(r.status).toBe(200)
    expect(r.json.ok).toBe(true)

    // The original data is back: date, quarters, interventions, check-ins, surveys, weeks and menu.
    const meta = (await c.admin.get('/api/meta')).json
    expect(meta.currentDate).toBe('2026-10-26')
    expect(meta.loadedThrough.id).toBe('2026Q3')
    expect(meta.dataRevision).not.toBe(revBefore)
    expect(await snapshot()).toEqual(original)
    expect((await c.hrbp2.get(`/api/interventions/${loggedId}`)).status).toBe(404)
    expect(await app.db.intervention.count({ where: { loggedDuringUse: true } })).toBe(0)
    expect((await c.hrbp.get('/api/interventions/IL-1077')).json.intervention.assessment).toMatchObject({ stateLabel: 'Below the evidence minimum', earliestVerdictDate: '2027-04-01' })
    expect((await c.hrbp.get('/api/interventions/IL-1042')).json.intervention.assessment).toMatchObject({ label: 'Meaningful improvement', tier: 3, confidence: 'Moderate' })
    expect((await c.admin.get('/api/admin/data')).json.next).toMatchObject({ id: '2026Q4', prepared: true })

    // Accounts are kept, including one added during use, who can still sign in.
    const users = (await c.admin.get('/api/admin/users')).json.users.map((u: { email: string }) => u.email)
    expect(users).toEqual(expect.arrayContaining([...Object.values(EMAIL), 'casey.newhire@example.com']))
    const casey = app.client()
    await casey.login(added.email, added.password)
    expect((await casey.get('/api/notifications')).json.notifications.some((n: { kind: string }) => n.kind === 'reset')).toBe(true)

    // The risk register edit is undone; the test report and every earlier audit log entry are kept.
    expect((await c.reviewer.get('/api/risks')).json.risks.find((x: { id: string }) => x.id === 'R-05')).toMatchObject({ likelihood: seededRisk.likelihood, status: seededRisk.status, reviewDate: seededRisk.reviewDate })
    expect((await c.reviewer.get('/api/data-guide')).json.reports.map((x: { id: number }) => x.id)).toContain(report.id)
    const auditAfter = await app.db.auditLog.findMany({ orderBy: { id: 'asc' } })
    expect(auditAfter.slice(0, auditBefore.length)).toEqual(auditBefore)
    expect(auditAfter.map((x) => x.action)).toContain('reset data')

    // Everyone hears about the reset in the app, and the notice opens each reader's own home screen (R-16).
    for (const k of Object.keys(EMAIL) as Who[]) expect((await c[k].get('/api/notifications')).json.notifications.some((n: { kind: string }) => n.kind === 'reset'), k).toBe(true)
    const resetLink = async (k: Who) => (await c[k].get('/api/notifications')).json.notifications.find((n: { kind: string }) => n.kind === 'reset').link
    expect(await resetLink('reviewer')).toBe('/review')
    expect(await resetLink('admin')).toBe('/admin')
    expect(await resetLink('manager')).toBe('/app')

    // The notices about what the reset removed went with it, so no bell keeps a quarter's arrival dated after the restored
    // current date (B19); the AI spending notice stays.
    const after = await kinds()
    for (const kind of RESET_REMOVES) expect(after.has(kind), kind).toBe(false)
    expect(await app.db.notification.findUnique({ where: { id: spend.id } })).toMatchObject({ kind: 'ai-spend' })
    for (const k of Object.keys(EMAIL) as Who[]) {
      const dates = ((await c[k].get('/api/notifications')).json.notifications as { kind: string; createdAt: string }[]).filter((n) => n.kind !== 'ai-spend').map((n) => n.createdAt.slice(0, 10))
      expect(dates.every((d) => d <= '2026-10-26'), `${k}: ${dates.join(', ')}`).toBe(true)
    }
  })

  it('runs two resets sent at once one after the other: both succeed and the original data is back whole (audit 2)', async () => {
    const [a, b] = await Promise.all([c.admin.post('/api/admin/reset', { confirm: 'RESET' }), c.admin.post('/api/admin/reset', { confirm: 'RESET' })])
    expect([a.status, b.status]).toEqual([200, 200])
    expect(await snapshot()).toEqual(original)
  })

  it('can add the prepared quarters again after a reset, with the same recorded results', async () => {
    const r = await c.admin.post('/api/admin/quarters/next')
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ ok: true, quarter: '2026Q4', currentDate: '2027-01-01' })
    const ivs = await allInterventions()
    expect(ivs.size).toBe(85)
    for (const p of recorded[0].planted) {
      const a = ivs.get(p.decision)!.assessment
      expect(a.state === 'verdict' ? `${a.label}, Tier ${a.tier}, ${a.confidence}` : a.stateLabel, p.decision).toBe(p.result)
    }
  })
})
