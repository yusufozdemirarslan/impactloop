// Completion check-ins (FR-03): the due list and recent history within each user's scope, the three
// fixed responses, lateness, duplicates, not-yet-due check-ins, the end of check-ins at a stop or final
// verdict, reassessment after a check-in, and in-app reminders; then lateness for check-ins due when a
// quarter is added (FR-16).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addDays, daysBetween } from '../../shared/dates'
import { CHECK_IN_RESPONSES, REVIEW_QUESTIONS } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'

const TODAY = '2026-10-26'

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let manager: Client
beforeAll(async () => {
  app = await startApp()
  hrbp = await app.as(EMAIL.hrbp)
  manager = await app.as(EMAIL.manager)
})
afterAll(async () => app?.close())

interface Row {
  id: number
  number: number
  dueDate: string
  recordedDate: string | null
  response: string | null
  late: boolean
  overdue: boolean
  intervention: { id: string; teamId: string; status: string }
}

async function detail(id: string, as: Client = hrbp) {
  const r = await as.get(`/api/interventions/${id}`)
  expect(r.status).toBe(200)
  return r.json
}

/** A seeded check-in, found by its intervention and number (as the intervention page lists it). */
async function checkIn(interventionId: string, number: number, as: Client = hrbp) {
  const c = (await detail(interventionId, as)).checkIns.find((x: { number: number }) => x.number === number)
  expect(c, `${interventionId} check-in ${number}`).toBeTruthy()
  return c as Omit<Row, 'intervention'>
}

async function scopeTeams(as: Client) {
  return new Set<string>((await as.get('/api/meta')).json.teams.map((t: { id: string }) => t.id))
}

describe('FR-03 check-in list', () => {
  it('lists the manager’s due and overdue check-ins with the two review questions, and recent history', async () => {
    const r = await manager.get('/api/check-ins')
    expect(r.status).toBe(200)
    expect(r.json.currentDate).toBe(TODAY)
    expect(r.json.reviewQuestions).toEqual(['Did we complete the actions we said we would?', 'Did completing them make a difference?'])
    expect(r.json.reviewQuestions).toEqual(REVIEW_QUESTIONS)
    const due: Row[] = r.json.due
    for (const c of due) {
      expect(['C', 'G']).toContain(c.intervention.teamId)
      expect(c).toMatchObject({ recordedDate: null, response: null })
      expect(c.intervention.status).toBe('Active')
      expect(c.overdue).toBe(c.dueDate < TODAY)
    }
    // Deposit Account Services's recognition routine has four overdue check-ins and one due today.
    const g = due.filter((c) => c.intervention.id === 'IL-1050')
    expect(g.map((c) => [c.number, c.overdue])).toEqual([
      [5, true],
      [6, true],
      [7, true],
      [8, true],
      [9, false],
    ])
    // A check-in a month away is not due yet.
    expect(due.some((c) => c.intervention.id === 'IL-1050' && c.number === 10)).toBe(false)

    const history: Row[] = r.json.history
    expect(history.length).toBeGreaterThan(0)
    expect(history.length).toBeLessThanOrEqual(40)
    for (const c of history) {
      expect(['C', 'G']).toContain(c.intervention.teamId)
      expect(CHECK_IN_RESPONSES).toContain(c.response)
      expect(c.recordedDate! <= TODAY).toBe(true)
      expect(c.late).toBe(daysBetween(c.dueDate, c.recordedDate!) > 7)
    }
    expect(history.map((c) => c.recordedDate)).toEqual(history.map((c) => c.recordedDate).sort().reverse())
    // Deposit Account Services's huddle check-in recorded 13 days after its due date counts, marked late.
    expect(history.find((c) => c.intervention.id === 'IL-0995' && c.number === 11)).toMatchObject({ late: true, response: 'Done as planned' })
  })

  it('keeps each HR business partner to the teams in their units', async () => {
    // Jordan covers all four sites; the test-only HR business partner only Carrow and Dunmore (double letters).
    const hrbp2 = await app.as(EMAIL.hrbp2)
    for (const [client, patterns] of [
      [hrbp, [/^[A-Z]$/, /^([A-Z])\1$/]],
      [hrbp2, [/^([A-Z])\1$/]],
    ] as const) {
      const r = await client.get('/api/check-ins')
      expect(r.status).toBe(200)
      const teams = await scopeTeams(client)
      const rows: Row[] = [...r.json.due, ...r.json.history]
      expect(r.json.due.length).toBeGreaterThan(0)
      for (const c of rows) {
        expect(teams.has(c.intervention.teamId)).toBe(true)
        expect(patterns.some((p) => p.test(c.intervention.teamId)), c.intervention.teamId).toBe(true)
      }
      for (const p of patterns) expect(rows.some((c) => p.test(c.intervention.teamId)), String(p)).toBe(true)
    }
    const due: Row[] = (await hrbp.get('/api/check-ins')).json.due
    expect(due.find((c) => c.intervention.id === 'IL-1000' && c.number === 5)).toMatchObject({ dueDate: '2026-06-22', overdue: true })
  })

  it('is not open to leaders, reviewers or administrators', async () => {
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).get('/api/check-ins')).status).toBe(403)
  })
})

describe('the shared check-in rows (F6, A1)', () => {
  it('says before saving whether an answer today would be late, as the save then reports', async () => {
    const { due, history } = (await hrbp.get('/api/check-ins')).json as { due: (Row & { lateIfNow: boolean })[]; history: { lateIfNow: boolean }[] }
    expect(history.length).toBeGreaterThan(0)
    expect(history.every((c) => c.lateIfNow === false)).toBe(true)
    // Each way once; the answer is taken back so the rest of this file finds the row open.
    const stoppedAhead = new Set((await app.db.intervention.findMany({ where: { stoppedDate: { not: null } }, select: { id: true } })).map((x) => x.id))
    const open = due.filter((c) => !stoppedAhead.has(c.intervention.id) && c.intervention.id !== 'IL-1050')
    for (const lateIfNow of [true, false]) {
      const row = open.find((c) => c.lateIfNow === lateIfNow)
      expect(row, `a row with lateIfNow ${lateIfNow}`).toBeTruthy()
      const saved = await hrbp.post(`/api/check-ins/${row!.id}`, { response: 'Done as planned' })
      expect(saved.status, saved.text).toBe(200)
      expect(saved.json.late).toBe(lateIfNow)
      expect((await hrbp.post(`/api/check-ins/${row!.id}/undo`)).status).toBe(200)
    }
  })

  it('offers the answers in Loopy to managers and a link to HR business partners (Q15b)', async () => {
    expect((await manager.get('/api/check-ins')).json.answerInLoopy).toBe(true)
    expect((await hrbp.get('/api/check-ins')).json.answerInLoopy).toBe(false)
  })
})

describe('FR-03 recording a check-in', () => {
  it('records Done as planned, Partly done or Not done, once each', async () => {
    const cases = [
      { iv: 'IL-0970', number: 25, response: 'Done as planned', as: hrbp },
      { iv: 'IL-0976', number: 11, response: 'Partly done', as: hrbp },
      { iv: 'IL-1050', number: 9, response: 'Not done', as: manager },
    ]
    for (const { iv, number, response, as } of cases) {
      const c = await checkIn(iv, number, as)
      expect(c).toMatchObject({ dueDate: TODAY, recordedDate: null })
      const r = await as.post(`/api/check-ins/${c.id}`, { response })
      expect(r.status).toBe(200)
      expect(r.json).toMatchObject({ recordedDate: TODAY, late: false })
      expect(await checkIn(iv, number, as)).toMatchObject({ recordedDate: TODAY, response, late: false, overdue: false })
      const list = (await as.get('/api/check-ins')).json
      expect(list.due.some((x: Row) => x.id === c.id)).toBe(false)
      expect(list.history.find((x: Row) => x.id === c.id)).toMatchObject({ response, recordedDate: TODAY, late: false })
      // A recorded check-in cannot be recorded again, whatever the answer.
      expect((await as.post(`/api/check-ins/${c.id}`, { response: 'Done as planned' })).status).toBe(409)
      expect((await checkIn(iv, number, as)).response).toBe(response)
    }
  })

  it('accepts only the three fixed responses, never free text', async () => {
    const c = await checkIn('IL-1050', 6, manager)
    expect(c.overdue).toBe(true)
    const rejected = ['Done', 'done as planned', 'DONE AS PLANNED', 'Mostly done, we skipped one week', '', ' Partly done', 80, 0.8, true, null, ['Done as planned'], { response: 'Not done' }]
    for (const response of rejected) expect((await manager.post(`/api/check-ins/${c.id}`, { response })).status, JSON.stringify(response)).toBe(400)
    expect((await manager.post(`/api/check-ins/${c.id}`, { note: 'We did most of it' })).status).toBe(400)
    expect((await manager.post(`/api/check-ins/${c.id}`)).status).toBe(400)
    expect(await checkIn('IL-1050', 6, manager)).toMatchObject({ recordedDate: null, response: null })
  })

  it('counts a check-in recorded more than seven days after it was due, marked late', async () => {
    const before = (await detail('IL-1000')).intervention.assessment
    expect(before.completion).toBe('Carried out')
    const c = await checkIn('IL-1000', 5)
    expect(c).toMatchObject({ dueDate: '2026-06-22', recordedDate: null, overdue: true })
    const r = await hrbp.post(`/api/check-ins/${c.id}`, { response: 'Not done' })
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ recordedDate: TODAY, late: true })
    expect(await checkIn('IL-1000', 5)).toMatchObject({ recordedDate: TODAY, response: 'Not done', late: true, overdue: false })
    // It counts: a Not done in an after quarter makes the intervention partly carried out.
    const after = (await detail('IL-1000')).intervention.assessment
    expect(after.completion).toBe('Partly carried out')
    expect(after.confidenceReasons.some((x: string) => /partly carried out/i.test(x))).toBe(true)
  })

  it('treats up to seven days late as on time and eight days as late', async () => {
    // Seeded history: recorded 8 days after the due date is late; 3 days after is on time.
    const seeded = (await detail('IL-0984')).checkIns
    expect(seeded.find((x: Row) => x.number === 5)).toMatchObject({ dueDate: '2025-09-01', recordedDate: '2025-09-09', late: true })
    expect(seeded.find((x: Row) => x.number === 6)).toMatchObject({ dueDate: '2025-09-29', recordedDate: '2025-10-02', late: false })
    // Recording today: the synthetic clock only moves when a quarter is added, so two open
    // check-ins are given due dates exactly 7 and 8 days ago.
    const seven = await checkIn('IL-0972', 12)
    const eight = await checkIn('IL-0993', 4)
    await app.db.checkIn.update({ where: { id: seven.id }, data: { dueDate: addDays(TODAY, -7) } })
    await app.db.checkIn.update({ where: { id: eight.id }, data: { dueDate: addDays(TODAY, -8) } })
    expect((await hrbp.post(`/api/check-ins/${seven.id}`, { response: 'Done as planned' })).json).toMatchObject({ recordedDate: TODAY, late: false })
    expect((await hrbp.post(`/api/check-ins/${eight.id}`, { response: 'Done as planned' })).json).toMatchObject({ recordedDate: TODAY, late: true })
    expect(await checkIn('IL-0972', 12)).toMatchObject({ late: false })
    expect(await checkIn('IL-0993', 4)).toMatchObject({ late: true })
  })

  it('reassesses the intervention, so a missing check-in no longer leaves completion unknown', async () => {
    const before = (await detail('IL-1050', manager)).intervention.assessment
    expect(before).toMatchObject({ state: 'completion-unknown', completion: 'Completion unknown', nextStep: 'Record the missing check-in' })
    const revision = (await manager.get('/api/meta')).json.dataRevision
    // Q3 2026, an after quarter, had no check-in: record the July one.
    const c = await checkIn('IL-1050', 5, manager)
    expect(c).toMatchObject({ dueDate: '2026-07-06', overdue: true })
    const r = await manager.post(`/api/check-ins/${c.id}`, { response: 'Partly done' })
    expect(r.status).toBe(200)
    expect(r.json.late).toBe(true)
    expect((await manager.get('/api/meta')).json.dataRevision).toBeGreaterThan(revision)
    const after = (await detail('IL-1050', manager)).intervention.assessment
    expect(after.completion).toBe('Partly carried out')
    expect(after.state).not.toBe('completion-unknown')
    expect(after.nextStep).not.toBe('Record the missing check-in')
    expect(after.missing.join(' ')).not.toMatch(/Q3 2026/)
    if (after.state === 'verdict') expect(after.confidenceReasons.some((x: string) => /partly carried out/i.test(x))).toBe(true)
  })

  it('rejects recording a check-in twice', async () => {
    const c = await checkIn('IL-1042', 10, manager)
    expect(c).toMatchObject({ recordedDate: '2026-10-15', response: 'Done as planned' })
    for (const response of CHECK_IN_RESPONSES) expect((await manager.post(`/api/check-ins/${c.id}`, { response })).status).toBe(409)
    expect(await checkIn('IL-1042', 10, manager)).toMatchObject({ recordedDate: '2026-10-15', response: 'Done as planned' })
  })

  it('undoes a check-in recorded on the current date, keeping the earlier answer in the change history and reassessing', async () => {
    // Recorded as Not done in the lateness test above, which made the intervention partly carried out.
    const c = await checkIn('IL-1000', 5)
    expect(c).toMatchObject({ recordedDate: TODAY, response: 'Not done' })
    const r = await hrbp.post(`/api/check-ins/${c.id}/undo`, {})
    expect(r.status).toBe(200)
    expect(r.json.message).toMatch(/^Undone: Not done for .+ on .+ is no longer recorded\.$/)
    expect(await checkIn('IL-1000', 5)).toMatchObject({ recordedDate: null, response: null, overdue: true })
    expect((await hrbp.get('/api/check-ins')).json.due.some((x: Row) => x.id === c.id)).toBe(true)
    const d = await detail('IL-1000')
    expect(d.history).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'check-in', field: 'Check-in 5', from: 'Not done', to: null, affectsAssessment: true })]))
    expect(d.intervention.assessment.completion).toBe('Carried out')
    // The right answer can then be recorded, and the confirmation names what was recorded.
    const again = await hrbp.post(`/api/check-ins/${c.id}`, { response: 'Done as planned' })
    expect(again.status).toBe(200)
    expect(again.json.message).toMatch(/^Recorded: Done as planned for .+ on .+\. It counts, and is marked late/)
    expect(await checkIn('IL-1000', 5)).toMatchObject({ recordedDate: TODAY, response: 'Done as planned', late: true })
    expect((await detail('IL-1000')).intervention.assessment.completion).toBe('Carried out')
  })

  it('undoes only answers recorded on the current date, and only for the user’s own teams', async () => {
    // Seeded answers, recorded before the current date, may already stand behind a verdict.
    const seeded = await checkIn('IL-1042', 10, manager)
    const old = await manager.post(`/api/check-ins/${seeded.id}/undo`, {})
    expect(old.status).toBe(409)
    expect(old.json.error).toMatch(/current date/)
    expect(await checkIn('IL-1042', 10, manager)).toMatchObject({ recordedDate: '2026-10-15', response: 'Done as planned' })
    const open = await checkIn('IL-1050', 6, manager)
    expect(open.recordedDate).toBeNull()
    expect((await manager.post(`/api/check-ins/${open.id}/undo`, {})).status).toBe(409)
    // Recorded today by the HR business partner, on a team outside the manager's and the second HR business partner's scope.
    const t25 = await checkIn('IL-0970', 25)
    expect(t25).toMatchObject({ recordedDate: TODAY, response: 'Done as planned' })
    expect((await manager.post(`/api/check-ins/${t25.id}/undo`, {})).status).toBe(403)
    expect((await (await app.as(EMAIL.hrbp2)).post(`/api/check-ins/${t25.id}/undo`, {})).status).toBe(403)
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).post(`/api/check-ins/${t25.id}/undo`, {})).status).toBe(403)
    expect((await hrbp.post('/api/check-ins/99999999/undo', {})).status).toBe(404)
    expect(await checkIn('IL-0970', 25)).toMatchObject({ recordedDate: TODAY, response: 'Done as planned' })
  })

  it('records one answer, and takes back one, when two requests arrive together', async () => {
    const open = await checkIn('IL-1050', 6, manager)
    expect(open.recordedDate).toBeNull()
    const changes = async () => (await detail('IL-1050', manager)).history.filter((h: { field: string }) => h.field === 'Check-in 6').length
    const before = await changes()
    // Two tabs, or a resent request: one answer is recorded and the other refused.
    const recorded = await Promise.all(['Partly done', 'Not done'].map((response) => manager.post(`/api/check-ins/${open.id}`, { response })))
    expect(recorded.map((r) => r.status).sort()).toEqual([200, 409])
    expect(['Partly done', 'Not done']).toContain((await checkIn('IL-1050', 6, manager)).response)
    // Two undos take back that one answer, with one change-history row.
    const undone = await Promise.all([0, 1].map(() => manager.post(`/api/check-ins/${open.id}/undo`, {})))
    expect(undone.map((r) => r.status).sort()).toEqual([200, 409])
    expect(await checkIn('IL-1050', 6, manager)).toMatchObject({ recordedDate: null, response: null })
    expect(await changes()).toBe(before + 1)
  })

  it('rejects check-ins that are not due yet', async () => {
    for (const [iv, number, as] of [
      ['IL-1077', 3, hrbp],
      ['IL-1050', 10, manager],
    ] as const) {
      const c = await checkIn(iv, number, as)
      expect(daysBetween(TODAY, c.dueDate)).toBeGreaterThan(14)
      expect((await as.post(`/api/check-ins/${c.id}`, { response: 'Done as planned' })).status).toBe(400)
      expect(await checkIn(iv, number, as)).toMatchObject({ recordedDate: null, response: null })
    }
  })

  it('ends check-ins when an intervention stops', async () => {
    // A fortnightly check-in schedule whose first check-in falls due today.
    const logged = await hrbp.post('/api/interventions', { teamIds: ['B'], type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: '2026-10-12', owner: 'Manager', checkInWeeks: 2 })
    expect(logged.status).toBe(201)
    const id = logged.json.created[0].id
    const scheduled = (await detail(id)).checkIns
    expect(scheduled[0].dueDate).toBe(TODAY)
    expect(scheduled.length).toBeGreaterThan(1)
    expect((await hrbp.post(`/api/interventions/${id}/stop`)).status).toBe(200)
    const left = (await detail(id)).checkIns
    expect(left.map((c: Row) => c.number)).toEqual([1])
    expect((await hrbp.post(`/api/check-ins/${left[0].id}`, { response: 'Done as planned' })).status).toBe(409)
    expect((await hrbp.get('/api/check-ins')).json.due.some((c: Row) => c.intervention.id === id)).toBe(false)
    expect((await checkIn(id, 1)).recordedDate).toBeNull()
  })

  it('ends check-ins at the final verdict, leaving that verdict as it was', async () => {
    // Student Loan Servicing's recognition routine reached its final verdict on January 1, 2026, with its July 2025 check-in missed.
    const before = (await detail('IL-0912')).intervention
    expect(before.status).toBe('Final verdict')
    expect(before.assessment).toMatchObject({ state: 'verdict', isFinal: true, finalVerdictDate: '2026-01-01' })
    const missed = await checkIn('IL-0912', 9)
    expect(missed).toMatchObject({ dueDate: '2025-07-21', recordedDate: null })
    // It is no longer offered as due...
    expect((await hrbp.get('/api/check-ins')).json.due.some((c: Row) => c.id === missed.id)).toBe(false)
    // ...and, like a stopped intervention's, it cannot be recorded any more.
    const r = await hrbp.post(`/api/check-ins/${missed.id}`, { response: 'Not done' })
    expect.soft(r.status, 'recording a check-in after the final verdict').toBe(409)
    const after = (await detail('IL-0912')).intervention.assessment
    const verdict = (a: { label: string; tier: number; confidence: string; completion: string; nextStep: string }) => [a.label, a.tier, a.confidence, a.completion, a.nextStep]
    expect.soft(verdict(after), 'the final verdict').toEqual(verdict(before.assessment))
  })

  it('records check-ins only for the user’s own teams, and only for managers and HR business partners', async () => {
    const t26 = await checkIn('IL-0970', 26)
    expect((await manager.post(`/api/check-ins/${t26.id}`, { response: 'Done as planned' })).status).toBe(403)
    const hrbp2 = await app.as(EMAIL.hrbp2)
    expect((await hrbp2.post(`/api/check-ins/${t26.id}`, { response: 'Done as planned' })).status).toBe(403)
    const dd = await checkIn('IL-1025', 2, hrbp2)
    expect((await manager.post(`/api/check-ins/${dd.id}`, { response: 'Done as planned' })).status).toBe(403)
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).post(`/api/check-ins/${t26.id}`, { response: 'Done as planned' })).status).toBe(403)
    expect((await hrbp.post('/api/check-ins/99999999', { response: 'Done as planned' })).status).toBe(404)
    expect((await hrbp.post('/api/check-ins/not-a-number', { response: 'Done as planned' })).status).toBe(404)
    expect(await checkIn('IL-0970', 26)).toMatchObject({ recordedDate: null })
    expect(await checkIn('IL-1025', 2, hrbp2)).toMatchObject({ recordedDate: null })
  })
})

describe('FR-03 reminders appear in the app', () => {
  it('shows overdue check-ins as notices on the home screen, linking to the in-app check-ins', async () => {
    const r = await manager.get('/api/dashboard')
    expect(r.status).toBe(200)
    // The link opens Check-ins at this intervention's rows.
    expect(r.json.notices).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'overdue', interventionId: 'IL-1050', link: '/check-ins?intervention=IL-1050' })]))
    for (const n of r.json.notices) expect(n.link).toMatch(/^\/[a-z-]*/)
    const row = r.json.rows.find((x: { team: { id: string } }) => x.team.id === 'G')
    expect(row.overdue).toBeGreaterThan(0)
  })
})

describe('FR-16 check-ins due when a quarter is added', () => {
  beforeAll(async () => {
    const admin = await app.as(EMAIL.admin)
    const r = await admin.post('/api/admin/quarters/next')
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ quarter: '2026Q4', currentDate: '2027-01-01' })
  })

  it('tells every user in the app, with no other channel', async () => {
    const r = await manager.get('/api/notifications')
    expect(r.status).toBe(200)
    const quarter = r.json.notifications.filter((n: { kind: string }) => n.kind === 'quarter')
    expect(quarter).toHaveLength(1)
    expect(quarter[0].link).toBe('/app')
    for (const n of r.json.notifications) expect(Object.keys(n).sort()).toEqual(['createdAt', 'id', 'kind', 'link', 'readAt', 'text', 'userId'])
  })

  it('counts a check-in that fell due during the added quarter as on time when recorded before the next addition', async () => {
    const list = (await manager.get('/api/check-ins')).json
    expect(list.currentDate).toBe('2027-01-01')
    // IL-1050 check-ins 10 and 11 fell due on November 23 and December 21, 2026, after the old current
    // date (October 26) and too far ahead to record then.
    const tenth = list.due.find((c: Row) => c.intervention.id === 'IL-1050' && c.number === 10)
    const eleventh = list.due.find((c: Row) => c.intervention.id === 'IL-1050' && c.number === 11)
    expect(tenth).toMatchObject({ dueDate: '2026-11-23', recordedDate: null })
    expect(eleventh).toMatchObject({ dueDate: '2026-12-21', recordedDate: null })
    const r10 = await manager.post(`/api/check-ins/${tenth.id}`, { response: 'Done as planned' })
    const r11 = await manager.post(`/api/check-ins/${eleventh.id}`, { response: 'Done as planned' })
    expect(r10.status).toBe(200)
    expect(r11.status).toBe(200)
    expect(r10.json.recordedDate).toBe('2027-01-01')
    expect.soft(r10.json.late, 'check-in due 2026-11-23').toBe(false)
    expect.soft(r11.json.late, 'check-in due 2026-12-21').toBe(false)
    const history = (await manager.get('/api/check-ins')).json.history
    expect.soft(history.find((c: Row) => c.id === tenth.id)?.late, 'history row for check-in 10').toBe(false)
  })

  it('no longer undoes an answer recorded before the quarter was added', async () => {
    const c = await checkIn('IL-1000', 5)
    expect(c).toMatchObject({ recordedDate: TODAY, response: 'Done as planned' })
    expect((await hrbp.post(`/api/check-ins/${c.id}/undo`, {})).status).toBe(409)
    expect((await checkIn('IL-1000', 5)).response).toBe('Done as planned')
  })
})
