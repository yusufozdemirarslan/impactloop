// The app's clock (UX-04, D23): every date a screen shows follows the app's synthetic current date, not the real one:
// the last sign-in, change history, notices, a summary's request and approval, and the load history. Audit logs,
// success-metric events, notice read times and test reports keep the real clock. Scripted model only.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { quarterById } from '../../shared/calendar'
import { CURRENT_DATE } from '../../server/data/generator'
import { addNextQuarter } from '../../server/services/quarters'
import { EMAIL, startApp, type Client } from '../helpers/app'

let app: Awaited<ReturnType<typeof startApp>>
let jordan: Client
let sam: Client
let morgan: Client
let riley: Client
let scratch: string

beforeAll(async () => {
  app = await startApp()
  jordan = await app.as(EMAIL.hrbp)
  sam = await app.as(EMAIL.manager)
  morgan = await app.as(EMAIL.reviewer)
  riley = await app.as(EMAIL.admin)
  scratch = mkdtempSync(join(tmpdir(), 'impactloop-app-clock-'))
})
afterAll(async () => {
  await app?.close()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
})

/** The day a timestamp is shown on: its UTC day (src/lib/format.ts, shortDay). */
const day = (t: string | Date | null | undefined) => (t ? new Date(t).toISOString().slice(0, 10) : null)
const idOf = async (email: string) => (await app.db.user.findUniqueOrThrow({ where: { email } })).id

/** Logs one intervention for Student Loan Servicing or Mortgage Servicing as the HR business partner; returns its id. */
async function log(body: Record<string, unknown>) {
  const r = await jordan.post('/api/interventions', { focusItem: 'Q06', outcome: 'csat', owner: 'Manager', checkInWeeks: 2, ...body })
  expect(r.status, r.text).toBe(201)
  return r.json.created[0].id as string
}

const history = async (id: string) => (await jordan.get(`/api/interventions/${id}`)).json.history as { at: string; kind: string }[]

describe('UX-04 dates on the app clock', () => {
  it('stamps a sign-in on the app date, which is not the real one', async () => {
    // A stamp on the real clock would show a later day than the header's.
    expect(new Date().toISOString().slice(0, 10) > CURRENT_DATE).toBe(true)
    const users: { email: string; lastLoginAt: string | null }[] = (await riley.get('/api/admin/users')).json.users
    for (const email of [EMAIL.hrbp, EMAIL.manager, EMAIL.reviewer, EMAIL.admin]) expect(day(users.find((u) => u.email === email)?.lastLoginAt), email).toBe(CURRENT_DATE)
  })

  it('dates each step of an intervention’s change history on the app date', async () => {
    // Started four weeks ago with check-ins every two weeks, so its first check-in is due today.
    const coaching = await log({ teamIds: ['J'], type: 'Coaching', startDate: '2026-09-28' })
    expect((await jordan.patch(`/api/interventions/${coaching}`, { owner: 'Team member' })).status).toBe(200)
    const checkIn = (await jordan.get(`/api/interventions/${coaching}`)).json.checkIns[0]
    expect((await jordan.post(`/api/check-ins/${checkIn.id}`, { response: 'Partly done' })).status).toBe(200)
    expect((await jordan.post(`/api/check-ins/${checkIn.id}/undo`, {})).status).toBe(200)
    expect((await jordan.post(`/api/interventions/${coaching}/stop`, {})).status).toBe(200)
    const other = await log({ teamIds: ['J'], type: 'Other', otherName: 'Clock test walks', startDate: '2026-10-19' })
    expect((await jordan.post(`/api/interventions/${other}/categorize`, { category: 'Coaching' })).status).toBe(200)
    expect((await jordan.post(`/api/interventions/${other}/categorize/undo`, {})).status).toBe(200)

    const steps = [...(await history(coaching)), ...(await history(other))]
    expect(steps.map((h) => h.kind)).toEqual(['correct', 'check-in', 'stop', 'categorize', 'uncategorize'])
    for (const h of steps) expect(day(h.at), h.kind).toBe(CURRENT_DATE)
  })

  it('dates notices on the app date, and lists the newest first whatever its date', async () => {
    const from = (await app.db.notification.aggregate({ _max: { id: true } }))._max.id ?? 0
    // Logging for Mortgage Servicing tells its manager; a flag tells the reviewers; the review's outcome tells the asker.
    await log({ teamIds: ['C'], type: 'Other', otherName: 'Clock test rota', startDate: '2026-10-19' })
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const asked = await jordan.post('/api/ask', { question: 'Did weekly one-on-ones on Mortgage Servicing reduce turnover?' }).finally(() => spy.mockRestore())
    expect(asked.status).toBe(200)
    expect((await jordan.post(`/api/answers/${asked.json.id}/flag`, { reason: 'Checking the notice dates.' })).status).toBe(200)
    const item = await app.db.reviewItem.findUniqueOrThrow({ where: { queryId: asked.json.id } })
    expect((await morgan.post(`/api/review/${item.id}`, { action: 'confirm' })).status).toBe(200)

    const made = await app.db.notification.findMany({ where: { id: { gt: from } } })
    expect(new Set(made.map((n) => n.kind))).toEqual(new Set(['logged', 'flag', 'review']))
    for (const n of made) expect(day(n.createdAt), n.kind).toBe(CURRENT_DATE)
    expect(made.every((n) => n.readAt === null)).toBe(true)

    // A notice made last comes first, even with an earlier date (a reset moves the app's date back).
    const last = await app.db.notification.create({ data: { userId: await idOf(EMAIL.manager), kind: 'logged', text: 'Clock test: made last.', link: null, createdAt: new Date('2026-01-05T09:00:00.000Z') } })
    expect((await sam.get('/api/notifications')).json.notifications[0].id).toBe(last.id)
    // Reading a notice keeps the real clock.
    expect((await sam.post('/api/notifications/read')).status).toBe(204)
    expect(day((await app.db.notification.findUniqueOrThrow({ where: { id: last.id } })).readAt)).toBe(new Date().toISOString().slice(0, 10))
  })

  it('dates a summary request and its approval on the app date, and lists the newest request first', async () => {
    const first = await jordan.post('/api/summaries', {})
    expect(first.status).toBe(201)
    expect(day(first.json.createdAt)).toBe(CURRENT_DATE)
    const approved = await jordan.post(`/api/summaries/${first.json.id}/approve`)
    expect(approved.status, approved.text).toBe(200)
    expect(day(approved.json.approvedAt)).toBe(CURRENT_DATE)
    const ready = await app.db.notification.findMany({ where: { kind: 'summary' } })
    expect(ready.length).toBeGreaterThan(0)
    for (const n of ready) expect(day(n.createdAt)).toBe(CURRENT_DATE)

    // On one app day, a request made later can carry an earlier time of day (the example summary is stamped at noon).
    const second = await jordan.post('/api/summaries', {})
    expect(second.status).toBe(201)
    await app.db.leadershipSummary.update({ where: { id: first.json.id }, data: { createdAt: new Date(`${CURRENT_DATE}T23:59:00.000Z`) } })
    expect((await jordan.get('/api/summaries')).json.summaries.map((x: { id: number }) => x.id)).toEqual([second.json.id, first.json.id])
  })

  it('dates each data load on the date it loads to, and lists the newest first', async () => {
    const adminId = await idOf(EMAIL.admin)
    // A bundle that fails the checks leaves the date where it is.
    const rejected = await addNextQuarter(app.services, adminId, join(scratch, 'no-bundle'))
    expect(rejected.ok).toBe(false)
    const from = (await app.db.notification.aggregate({ _max: { id: true } }))._max.id ?? 0

    // An added quarter moves the date to its arrival; its load and its notices are dated there, and so is a sign-in after it.
    const arrives = quarterById('2026Q4')!.arrives
    const added = await riley.post('/api/admin/quarters/next')
    expect(added.status, added.text).toBe(200)
    expect(added.json.currentDate).toBe(arrives)
    const quarterNotices = await app.db.notification.findMany({ where: { id: { gt: from }, kind: 'quarter' } })
    expect(quarterNotices.length).toBeGreaterThan(0)
    for (const n of quarterNotices) expect(day(n.createdAt)).toBe(arrives)
    await app.as(EMAIL.leader)
    expect(day((await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.leader } })).lastLoginAt)).toBe(arrives)
    // A notice a reset keeps, sent while the date is moved on, so it is dated after the date the reset goes back to.
    await app.services.notify([adminId], 'ai-spend', "AI spending reached 80% of this month's US$100 limit.", '/admin')

    // A reset moves the date back: its load and notices are dated on the original date, and still listed first, ahead of
    // the kept notice dated later. The quarter's notices go with the quarter (B19).
    expect((await riley.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
    const loads = (await riley.get('/api/admin/data')).json.loads as { action: string; status: string; createdAt: string }[]
    expect(loads.map((l) => [l.action, l.status, day(l.createdAt)])).toEqual([
      ['reset', 'loaded', CURRENT_DATE],
      ['add', 'loaded', arrives],
      ['add', 'rejected', CURRENT_DATE],
    ])
    const resetNotices = await app.db.notification.findMany({ where: { kind: 'reset' } })
    expect(resetNotices.length).toBeGreaterThan(0)
    for (const n of resetNotices) expect(day(n.createdAt)).toBe(CURRENT_DATE)
    const bell = (await riley.get('/api/notifications')).json.notifications as { kind: string; createdAt: string }[]
    expect(bell.map((n) => [n.kind, day(n.createdAt)]).slice(0, 2)).toEqual([
      ['reset', CURRENT_DATE],
      ['ai-spend', arrives],
    ])
    expect(bell.some((n) => n.kind === 'quarter')).toBe(false)
  })
})
