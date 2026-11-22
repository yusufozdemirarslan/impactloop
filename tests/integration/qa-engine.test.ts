// QA fixes in the write routes and the rules (November 6, 2026): a correction re-plans only check-ins not yet due
// (home-1); a stop is refused once check-ins have ended (home-4) and when its date cannot be read (api-8); an "Other"
// entry is the same plan whatever its name's case or spacing (log-3); ids past PostgreSQL's integer range find nothing
// (api-4); verdicts are final once the fourth after quarter arrives (home-5); no weekly point shows a week below the
// privacy minimum (teams-4); and the note after a locked correction names only what the assessment keeps (client-a-5).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { daysBetween } from '../../shared/dates'
import { measureName, PRIVACY_MIN } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'

const TODAY = '2026-10-26'
type CheckIn = { id: number; number: number; dueDate: string; recordedDate: string | null; response: string | null; overdue: boolean }

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let manager: Client
beforeAll(async () => {
  app = await startApp()
  hrbp = await app.as(EMAIL.hrbp)
  manager = await app.as(EMAIL.manager)
})
afterAll(async () => app?.close())

async function detail(id: string, as: Client = hrbp) {
  const r = await as.get(`/api/interventions/${id}`)
  expect(r.status).toBe(200)
  return r.json as { intervention: { status: string; overdue: number; nextDue: string | null; checkInsOpen: boolean; startDate: string; assessment: { label?: string; overlapIds: string[] } }; checkIns: CheckIn[]; history: { kind: string }[] }
}

const rows = (id: string) => app.db.checkIn.findMany({ where: { interventionId: id }, select: { id: true, number: true, dueDate: true, recordedDate: true, response: true }, orderBy: { number: 'asc' } })

describe('a stop once check-ins have ended (home-4, FR-03, D22)', () => {
  it('is refused, and the final verdict, the playbook and other results stay as they were', async () => {
    const before = await detail('IL-0984')
    expect(before.intervention).toMatchObject({ status: 'Final verdict', checkInsOpen: false, assessment: { label: 'Decline' } })
    const playbook = (await hrbp.get('/api/playbook')).json.cells
    const sameTeam = (await detail('IL-0985')).intervention.assessment.overlapIds
    for (const [id, body] of [['IL-0984', { stoppedDate: TODAY }], ['IL-0984', undefined], ['IL-0922', { stoppedDate: '2026-06-01' }]] as const) {
      const r = await hrbp.req('POST', `/api/interventions/${id}/stop`, body)
      expect(r.status, id).toBe(409)
      expect(r.json.error).toBe('Check-ins ended when the fourth after quarter arrived, so this intervention can no longer be stopped.')
    }
    const after = await detail('IL-0984')
    expect(after.intervention).toMatchObject({ status: 'Final verdict', assessment: { label: 'Decline' } })
    expect(after.history.some((h) => h.kind === 'stop')).toBe(false)
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-0922' } })).stoppedDate).toBeNull()
    expect((await hrbp.get('/api/playbook')).json.cells).toEqual(playbook)
    expect((await detail('IL-0985')).intervention.assessment.overlapIds).toEqual(sameTeam)
    // Outside the user's teams it stays a 403, whatever the intervention's state.
    expect((await manager.post('/api/interventions/IL-0984/stop', { stoppedDate: TODAY })).status).toBe(403)
  })
})

describe('a stop date that cannot be read (api-8)', () => {
  it('is refused with the Stop form’s own message, never taken as today', async () => {
    for (const stoppedDate of ['2026-10-32', 'yesterday', '', 20260901, ['2026-09-01'], { date: '2026-09-01' }, true]) {
      const r = await manager.post('/api/interventions/IL-1050/stop', { stoppedDate })
      expect(r.status, JSON.stringify(stoppedDate)).toBe(400)
      expect(r.json).toEqual({ error: 'Choose a stop date.' })
    }
    const d = await detail('IL-1050', manager)
    expect(d.intervention.status).toBe('Active')
    expect(d.history.some((h) => h.kind === 'stop')).toBe(false)
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1050' } })).stoppedDate).toBeNull()
  })

  it('still takes a missing date (none sent, or null) as today', async () => {
    for (const [startDate, body] of [['2026-10-19', undefined], ['2026-10-12', { stoppedDate: null }]] as const) {
      const logged = await manager.post('/api/interventions', { teamIds: ['G'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate, owner: 'Manager', checkInWeeks: 4 })
      expect(logged.status).toBe(201)
      const r = await manager.req('POST', `/api/interventions/${logged.json.created[0].id}/stop`, body)
      expect([r.status, r.json.stoppedDate], JSON.stringify(body)).toEqual([200, TODAY])
    }
  })
})

describe('a correction of the check-in interval (home-1, FR-03)', () => {
  it('keeps every check-in already due, recorded or missed, and its overdue notice', async () => {
    const before = await detail('IL-0985')
    expect(before.intervention.overdue).toBe(1)
    expect(before.checkIns.find((c) => c.dueDate === '2026-04-27')).toMatchObject({ recordedDate: null, overdue: true })
    const due = (await rows('IL-0985')).filter((c) => c.dueDate < TODAY)
    const kpis = (await hrbp.get('/api/dashboard')).json.kpis
    expect((await hrbp.patch('/api/interventions/IL-0985', { checkInWeeks: 5 })).status).toBe(200)
    const after = await rows('IL-0985')
    expect(after.filter((c) => c.dueDate < TODAY)).toEqual(due)
    expect((await detail('IL-0985')).intervention.overdue).toBe(1)
    const dash = (await hrbp.get('/api/dashboard')).json
    expect(dash.kpis.overdue).toBe(kpis.overdue)
    expect(dash.notices).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'overdue', interventionId: 'IL-0985', title: '1 overdue check-in' })]))
  })

  it('never schedules a check-in before the app’s date, keeps the start date’s grid and numbers on after the kept ones', async () => {
    const d = await detail('IL-0985')
    const all = await rows('IL-0985')
    const kept = all.filter((c) => c.dueDate < TODAY)
    const added = all.filter((c) => c.dueDate >= TODAY)
    expect(added.map((c) => c.dueDate)).toEqual(['2026-11-09', '2026-12-14', '2027-01-18', '2027-02-22', '2027-03-29'])
    for (const c of added) {
      expect(c.recordedDate).toBeNull()
      expect(daysBetween(d.intervention.startDate, c.dueDate) % 35, c.dueDate).toBe(0)
    }
    const top = Math.max(...kept.map((c) => c.number))
    expect(added.map((c) => c.number)).toEqual(added.map((_, k) => top + k + 1))
    expect(d.intervention.nextDue).toBe('2026-11-09')
    // A shorter interval on a manager's own intervention adds no overdue check-in either.
    const iv1050 = await detail('IL-1050', manager)
    expect(iv1050.intervention.overdue).toBe(4)
    expect((await manager.patch('/api/interventions/IL-1050', { checkInWeeks: 2 })).status).toBe(200)
    const after1050 = await detail('IL-1050', manager)
    expect(after1050.intervention.overdue).toBe(4)
    expect(after1050.checkIns.filter((c) => c.dueDate >= TODAY).every((c) => !c.overdue && daysBetween('2026-02-16', c.dueDate) % 14 === 0)).toBe(true)
  })
})

describe('an "Other" entry logged twice under another case or spacing (log-3, D101, D153)', () => {
  it('is refused as the same plan, linking the first entry, while a different name is saved', async () => {
    const other = (otherName: string) => ({ teamIds: ['G'], type: 'Other', otherName, focusItem: 'Q07', outcome: 'productivity', startDate: '2026-09-14', owner: 'Manager', checkInWeeks: 4 })
    const first = await manager.post('/api/interventions', other('Lunch and learn'))
    expect(first.status).toBe(201)
    const id = first.json.created[0].id
    for (const name of ['LUNCH AND LEARN', 'lunch  and  learn', ' Lunch and learn ', 'Lunch And  Learn']) {
      const r = await manager.post('/api/interventions', other(name))
      expect(r.status, name).toBe(409)
      expect(r.json).toMatchObject({ code: 'DUPLICATE', interventionId: id, error: `Deposit Account Services already has this intervention starting September 14, 2026 (${id}). Open it to correct it instead.` })
    }
    expect((await manager.post('/api/interventions', other('Lunch and learn sessions'))).status).toBe(201)
    // Names stay stored as typed.
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id } })).otherName).toBe('Lunch and learn')
    expect(await app.db.intervention.count({ where: { teamId: 'G', type: 'Other', startDate: '2026-09-14' } })).toBe(2)
  })
})

describe('ids past PostgreSQL’s integer range in the write routes (api-4)', () => {
  it('find nothing (404), never a server error', async () => {
    for (const id of ['2147483647', '2147483648', '9007199254740993', '1e10']) {
      const ci = await hrbp.post(`/api/check-ins/${id}`, { response: 'Done as planned' })
      expect([id, ci.status, ci.json?.error]).toEqual([id, 404, 'No check-in with that id.'])
      const undo = await hrbp.post(`/api/check-ins/${id}/undo`, {})
      expect([id, undo.status, undo.json?.error]).toEqual([id, 404, 'No check-in with that id.'])
      const menu = await hrbp.patch(`/api/menu/${id}`, { description: 'A short description of the option.' })
      expect([id, menu.status, menu.json?.error]).toEqual([id, 404, 'No menu option with that id.'])
    }
  })
})

describe('final verdicts and weekly points through the API (home-5, teams-4)', () => {
  it('lists Merchant Services’s verdicts as final, with check-ins closed', async () => {
    const list = (await hrbp.get('/api/interventions')).json.interventions as { id: string; status: string; checkInsOpen: boolean }[]
    for (const id of ['IL-0932', 'IL-0942']) expect(list.find((x) => x.id === id), id).toMatchObject({ status: 'Final verdict', checkInsOpen: false })
  })

  it('gives no figure for Account Takeover Response’s weeks of 3 members, in the team’s results and in its weekly trends', async () => {
    const r = await hrbp.get('/api/teams/U')
    expect(r.status).toBe(200)
    for (const m of ['absenteeism', 'productivity', 'csat', 'workCompleted']) {
      const byWeek = new Map((r.json.weekly[m] as { period: string; value: number | null }[]).map((p) => [p.period, p.value]))
      expect([byWeek.get('2024-02-05'), byWeek.get('2024-02-12')], m).toEqual([null, null])
      // A week of 4 or more keeps its figures (a week with no survey replies has no customer satisfaction anyway).
      if (m !== 'csat') expect(byWeek.get('2024-01-29'), m).not.toBeNull()
    }
    const members = await hrbp.get('/api/teams/U/trend?measure=members&granularity=week')
    expect(members.json.suppressed).toBe(false)
    const points = members.json.points as { period: string; value: number | null }[]
    expect(points.some((p) => p.value !== null)).toBe(true)
    expect(points.every((p) => p.value === null || p.value >= PRIVACY_MIN)).toBe(true)
    expect(points.filter((p) => p.value === null).map((p) => p.period)).toEqual(['2024-02-05', '2024-02-12'])
  })
})

describe('the note after a correction more than 14 days after logging (client-a-5, FR-03)', () => {
  const KEPT = 'Logged more than 14 days ago, so the assessment still uses the original'
  const exploratory = async (id: string) => ((await hrbp.get(`/api/interventions/${id}`)).json.intervention.assessment.exploratory as { measure: string }[]).map((l) => l.measure)

  it('names the focus item, and no start date, when the check-in interval changes with it', async () => {
    const r = await hrbp.patch('/api/interventions/IL-1043', { focusItem: 'Q07', checkInWeeks: 5 })
    expect([r.status, r.json]).toEqual([200, { changed: 2, locked: true, note: `${KEPT} Q04 Recognition or Praise; the new measures appear as exploratory.` }])
    // As the note says, the new focus item appears as exploratory.
    expect(await exploratory('IL-1043')).toContain('Q07')
  })

  it('names the start date alone, with no exploratory measures, when only the start date changes', async () => {
    const before = await exploratory('IL-1044')
    const r = await hrbp.patch('/api/interventions/IL-1044', { startDate: '2026-02-02' })
    expect([r.status, r.json]).toEqual([200, { changed: 1, locked: true, note: `${KEPT} start date.` }])
    expect(await exploratory('IL-1044')).toEqual(before)
  })

  it('joins the kept measures and start date the same way, leaving out a check-in interval or a name', async () => {
    const outcome = await hrbp.patch('/api/interventions/IL-1045', { outcome: 'csat', startDate: '2026-01-12', checkInWeeks: 6 })
    expect([outcome.status, outcome.json.note]).toEqual([200, `${KEPT} Productivity and start date; the new measures appear as exploratory.`])
    const named = await hrbp.patch('/api/interventions/IL-1004', { otherName: 'Case tool', focusItem: 'Q03' })
    expect([named.status, named.json.note]).toEqual([200, `${KEPT} Q02 Materials and Equipment; the new measures appear as exploratory.`])
  })

  it('names what the assessment uses after an earlier locked correction, and nothing for a change back to it', async () => {
    // IL-1046 assesses Q06 and productivity from January 12, 2026.
    expect((await hrbp.patch('/api/interventions/IL-1046', { focusItem: 'Q07' })).json.note).toBe(`${KEPT} Q06 Encourages My Development; the new measures appear as exploratory.`)
    // A second correction still names the assessed focus item, not Q07, which the first one left on the entry.
    const second = await hrbp.patch('/api/interventions/IL-1046', { focusItem: 'Q05', outcome: 'csat' })
    expect([second.status, second.json.note]).toEqual([200, `${KEPT} Q06 Encourages My Development and Productivity; the new measures appear as exploratory.`])
    // Back to the assessed focus item: no focus item stays apart or appears as exploratory, so there is no note.
    const back = await hrbp.patch('/api/interventions/IL-1046', { focusItem: 'Q06' })
    expect([back.status, back.json]).toEqual([200, { changed: 1, locked: true, note: null }])
    const a = (await hrbp.get('/api/interventions/IL-1046')).json.intervention.assessment as { lines: { measure: string }[] }
    expect(a.lines.map((l) => l.measure)).toEqual(['Q06', 'productivity'])
    expect((await exploratory('IL-1046')).filter((m) => /^Q(0[1-9]|1[0-2])$/.test(m))).toEqual([])
    // The same for the outcome and the start date.
    const start = await hrbp.patch('/api/interventions/IL-1046', { outcome: 'productivity', startDate: '2026-02-02' })
    expect([start.status, start.json.note]).toEqual([200, `${KEPT} start date.`])
    const startBack = await hrbp.patch('/api/interventions/IL-1046', { startDate: '2026-01-12' })
    expect([startBack.status, startBack.json]).toEqual([200, { changed: 1, locked: true, note: null }])
  })

  it('promises no exploratory measures for a result that is not reportable, which shows none (round 3)', async () => {
    const before = (await hrbp.get('/api/interventions/IL-1048')).json.intervention
    expect(before.assessment.state).toBe('not-reportable')
    const other = before.focusItem === 'Q07' ? 'Q05' : 'Q07'
    const r = await hrbp.patch('/api/interventions/IL-1048', { focusItem: other })
    expect([r.status, r.json]).toEqual([200, { changed: 1, locked: true, note: `${KEPT} ${measureName(before.focusItem)}.` }])
    expect(await exploratory('IL-1048')).toEqual([])
  })
})

describe('a correction after a quarter is added (home-1)', () => {
  let later: Awaited<ReturnType<typeof startApp>>
  beforeAll(async () => {
    later = await startApp()
  })
  afterAll(async () => later?.close())

  it('keeps the missed check-in and starts the new schedule at the new date', async () => {
    const admin = await later.as(EMAIL.admin)
    expect((await admin.post('/api/admin/quarters/next')).status).toBe(200)
    const partner = await later.as(EMAIL.hrbp)
    const due = (await later.db.checkIn.findMany({ where: { interventionId: 'IL-0985' }, orderBy: { number: 'asc' } })).filter((c) => c.dueDate < '2027-01-01')
    expect((await partner.patch('/api/interventions/IL-0985', { checkInWeeks: 5 })).status).toBe(200)
    const after = await later.db.checkIn.findMany({ where: { interventionId: 'IL-0985' }, orderBy: { number: 'asc' } })
    expect(after.filter((c) => c.dueDate < '2027-01-01')).toEqual(due)
    expect(after.filter((c) => c.dueDate >= '2027-01-01').map((c) => c.dueDate)).toEqual(['2027-01-18', '2027-02-22', '2027-03-29'])
    const d = (await partner.get('/api/interventions/IL-0985')).json
    expect([d.intervention.overdue, d.intervention.nextDue]).toEqual([1, '2027-01-18'])
  })
})
