// Same-day removal of a mistaken log (H3): POST /api/interventions/remove takes back entries the asker logged on the
// current app date, before anyone built on them, all or none, with a record kept. A removed entry leaves every read, its
// address answers 404 in one line, and its id is never used again; a reset afterwards restores the original data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BANNED_PHRASES } from '../../shared/domain'
import type { Db } from '../../server/db'
import { REMOVE_TEXT } from '../../server/routes/write'
import { EMAIL, startApp, type Client } from '../helpers/app'

const TODAY = '2026-10-26'
type Hook = (model: string, operation: string, args: any) => Promise<void>
/** Runs once a query has returned, so a test can land a change between the service's reads and its write. */
let afterRead: Hook | null = null
const wrapDb = (db: Db) =>
  db.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const out = await query(args)
          await afterRead?.(model, operation, args)
          return out
        },
      },
    },
  }) as unknown as Db

let app: Awaited<ReturnType<typeof startApp>>
/** The demo account (HR business partner of every site), a manager of Mortgage Servicing and Deposit Account Services, and an HR business partner of Carrow and Dunmore. */
let hrbp: Client
let manager: Client
let hrbp2: Client
beforeAll(async () => {
  app = await startApp({ wrapDb })
  hrbp = await app.as(EMAIL.hrbp)
  manager = await app.as(EMAIL.manager)
  hrbp2 = await app.as(EMAIL.hrbp2)
})
afterAll(async () => app?.close())

/** Starts from October 25 back, one per log, so no two plans are the same; every first two-week check-in is due by today. */
let day = 25
async function logged(c: Client, teamIds = ['C']) {
  const startDate = `2026-10-${String(day--).padStart(2, '0')}`
  const r = await c.post('/api/interventions', { teamIds, type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate, owner: 'Manager', checkInWeeks: 2 })
  expect(r.status, r.text).toBe(201)
  return (r.json.created as { id: string }[]).map((x) => x.id).sort()
}
const remove = (c: Client, ids: string[]) => c.post('/api/interventions/remove', { ids })
const removedDate = async (id: string) => (await app.db.intervention.findUniqueOrThrow({ where: { id } })).removedDate
const revision = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
const jordan = () => app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })

describe('removing a log the day it was logged', () => {
  it('marks it removed, deletes its open check-ins, keeps a record and swaps the logged notice for a removal notice', async () => {
    const [id] = await logged(manager)
    const me = await jordan()
    expect(await app.db.notification.count({ where: { userId: me.id, kind: 'logged', link: `/interventions/${id}` } })).toBe(1)
    expect(await app.db.checkIn.count({ where: { interventionId: id } })).toBeGreaterThan(0)
    const rev = await revision()
    const r = await remove(manager, [id])
    expect(r.status, r.text).toBe(200)
    expect(r.json).toEqual({ removed: [id], message: `Removed: ${id} (Coaching, Mortgage Servicing). It no longer counts, and a record of the removal is kept.` })
    expect(await removedDate(id)).toBe(TODAY)
    expect(await app.db.checkIn.count({ where: { interventionId: id } })).toBe(0)
    expect(await app.db.interventionChange.findMany({ where: { interventionId: id }, select: { kind: true, field: true, oldValue: true, newValue: true } })).toEqual([{ kind: 'remove', field: 'removedDate', oldValue: null, newValue: TODAY }])
    expect(await app.db.notification.count({ where: { link: `/interventions/${id}` } })).toBe(0)
    const notice = await app.db.notification.findFirstOrThrow({ where: { userId: me.id, kind: 'logged' }, orderBy: { id: 'desc' } })
    expect(notice).toMatchObject({ text: 'Coaching, logged for Mortgage Servicing on October 26, 2026, was removed.', link: null })
    expect((await hrbp.get('/api/notifications')).json.notifications.map((n: { text: string }) => n.text)).toContain(notice.text)
    expect(await revision()).toBe(rev + 1)
    expect(await app.db.auditLog.count({ where: { action: 'remove intervention', target: id } })).toBe(1)
    for (const text of [r.json.message, notice.text]) for (const phrase of BANNED_PHRASES) expect(text.toLowerCase()).not.toContain(phrase)
  })

  it('leaves every read, answers its address with one plain line, and never gives its id again', async () => {
    const admin = await app.as(EMAIL.admin)
    const count = (await admin.get('/api/admin/data')).json.counts.interventions
    const [id] = await logged(manager)
    expect((await admin.get('/api/admin/data')).json.counts.interventions).toBe(count + 1)
    expect((await remove(manager, [id])).status).toBe(200)
    const gone = { error: `${id} was removed on October 26, 2026, the day it was logged.` }
    expect((await manager.get(`/api/interventions/${id}`)).json).toEqual(gone)
    expect((await manager.get(`/api/interventions/${id}`)).status).toBe(404)
    expect((await manager.get(`/interventions/${id}`)).status).toBe(404)
    expect((await manager.patch(`/api/interventions/${id}`, { owner: 'Team member' })).json).toEqual(gone)
    expect((await manager.post(`/api/interventions/${id}/stop`, {})).json).toEqual(gone)
    expect((await manager.get('/api/interventions')).json.interventions.map((x: { id: string }) => x.id)).not.toContain(id)
    expect((await manager.get('/api/check-ins')).json.due.map((c: { intervention: { id: string } }) => c.intervention.id)).not.toContain(id)
    expect((await manager.get('/api/teams/C')).json.interventions.map((x: { id: string }) => x.id)).not.toContain(id)
    expect((await app.services.data.engine()).interventions.has(id)).toBe(false)
    expect((await admin.get('/api/admin/data')).json.counts.interventions).toBe(count)
    // A stale logged notice for it, had one been kept, would not show either.
    const me = await jordan()
    await app.db.notification.create({ data: { userId: me.id, kind: 'logged', text: 'Coaching was logged for Mortgage Servicing.', link: `/interventions/${id}` } })
    expect((await hrbp.get('/api/notifications')).json.notifications.map((n: { link: string | null }) => n.link)).not.toContain(`/interventions/${id}`)
    // The same plan again is a new entry, never the removed one's duplicate, and takes a new id.
    const entry = await app.db.intervention.findUniqueOrThrow({ where: { id } })
    const again = await manager.post('/api/interventions', { teamIds: ['C'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: entry.startDate, owner: 'Manager', checkInWeeks: 2 })
    expect(again.status, again.text).toBe(201)
    expect(Number(again.json.created[0].id.slice(3))).toBeGreaterThan(Number(id.slice(3)))
  })

  it('takes several entries at once, or none of them', async () => {
    const both = [...(await logged(manager, ['C'])), ...(await logged(manager, ['G']))].sort()
    expect((await manager.post(`/api/interventions/${both[1]}/stop`, {})).status).toBe(200)
    const r = await remove(manager, both)
    expect(r.status).toBe(409)
    expect(r.json).toEqual({ error: REMOVE_TEXT.stopped, interventionId: both[1] })
    expect(await removedDate(both[0])).toBeNull()
    const many = await logged(hrbp, ['A', 'B', 'C'])
    const all = await remove(hrbp, many)
    expect(all.status, all.text).toBe(200)
    expect(all.json.message).toMatch(/They no longer count, and a record of the removal is kept\.$/)
    for (const id of many) expect(await removedDate(id)).toBe(TODAY)
  })
})

describe('what cannot be removed', () => {
  const refused = async (c: Client, id: string, status: number, error: string) => {
    const rev = await revision()
    const r = await remove(c, [id])
    expect(r.status, r.text).toBe(status)
    expect(r.json.error).toBe(error)
    expect(await removedDate(id)).toBeNull()
    expect(await revision()).toBe(rev)
  }

  it('an entry from the original data', async () => refused(hrbp, 'IL-1042', 409, REMOVE_TEXT.original))

  it('an entry someone else logged', async () => refused(hrbp, (await logged(manager))[0], 409, REMOVE_TEXT.notYours))

  it('an entry logged before the current date', async () => {
    const [id] = await logged(manager)
    await app.db.intervention.update({ where: { id }, data: { loggedDate: '2026-10-25' } })
    await refused(manager, id, 409, REMOVE_TEXT.notToday(TODAY))
  })

  it('a stopped entry', async () => {
    const [id] = await logged(manager)
    expect((await manager.post(`/api/interventions/${id}/stop`, {})).status).toBe(200)
    await refused(manager, id, 409, REMOVE_TEXT.stopped)
  })

  it('an entry with a recorded check-in', async () => {
    const [id] = await logged(manager)
    const first = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: id }, orderBy: { number: 'asc' } })
    expect((await manager.post(`/api/check-ins/${first.id}`, { response: 'Partly done' })).status).toBe(200)
    await refused(manager, id, 409, REMOVE_TEXT.recorded)
  })

  it('an entry with any change row, the asker’s own correction too (contract section A: "no change row")', async () => {
    const [id] = await logged(manager)
    expect((await hrbp.patch(`/api/interventions/${id}`, { owner: 'Team member' })).status).toBe(200)
    await refused(manager, id, 409, REMOVE_TEXT.changedSince)
    const [own] = await logged(manager)
    expect((await manager.patch(`/api/interventions/${own}`, { owner: 'Team member' })).status).toBe(200)
    await refused(manager, own, 409, REMOVE_TEXT.changedSince)
  })

  it('an entry outside the asker’s teams, an unknown or removed one, and a request naming none', async () => {
    const [id] = await logged(manager)
    await refused(hrbp2, id, 403, 'This intervention is outside your teams.')
    expect((await remove(manager, ['IL-9999'])).json).toEqual({ error: 'No intervention with that id.' })
    expect((await remove(manager, [id])).status).toBe(200)
    expect((await remove(manager, [id])).json).toEqual({ error: `${id} was removed on October 26, 2026, the day it was logged.` })
    for (const body of [{}, { ids: [] }, { ids: ['1101'] }, { ids: 'IL-1101' }]) expect((await manager.post('/api/interventions/remove', body)).json).toEqual({ error: REMOVE_TEXT.choose })
  })

  it('an entry stopped between the checks and the write: the write checks again', async () => {
    const [id] = await logged(manager)
    // The last read before the write is the change count; a stop lands right after it.
    afterRead = async (model, operation) => {
      if (model !== 'InterventionChange' || operation !== 'count') return
      afterRead = null
      await app.db.intervention.update({ where: { id }, data: { stoppedDate: TODAY } })
    }
    try {
      await refused(manager, id, 409, REMOVE_TEXT.changed)
      expect(await app.db.checkIn.count({ where: { interventionId: id } })).toBeGreaterThan(0)
    } finally {
      afterRead = null
    }
  })

  it('a check-in recorded while the removal writes: never a removed entry with a recorded check-in', async () => {
    const [id] = await logged(manager)
    const first = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: id }, orderBy: { number: 'asc' } })
    // The recording starts as the removal's first write lands, and gets up to a second and a half to finish before the
    // removal goes on: it commits at once if nothing holds its check-in, or waits for the removal if the removal holds it.
    let recording: Promise<{ status: number }> | null = null
    afterRead = async (model, operation) => {
      if (!((model === 'CheckIn' && operation === 'deleteMany') || (model === 'Intervention' && operation === 'updateMany'))) return
      afterRead = null
      recording = manager.post(`/api/check-ins/${first.id}`, { response: 'Done as planned' })
      await Promise.race([recording, new Promise((done) => setTimeout(done, 1500))])
    }
    try {
      const r = await remove(manager, [id])
      await recording
      const recorded = await app.db.checkIn.count({ where: { interventionId: id, recordedDate: { not: null } } })
      // One of the two wins whole: removed with no check-in left, or kept with its recorded check-in.
      expect({ removal: r.status, removed: (await removedDate(id)) !== null, recorded }).toEqual(r.status === 200 ? { removal: 200, removed: true, recorded: 0 } : { removal: 409, removed: false, recorded: 1 })
    } finally {
      afterRead = null
    }
  })
})

describe('a write that lands right after a removal commits: each write checks for it again', () => {
  /** Runs `removal` once the write's read of `model` returns, then lets the write go on. */
  async function raced(model: 'Intervention' | 'CheckIn', removal: () => Promise<void>, write: () => Promise<{ status: number; json: any }>) {
    afterRead = async (m, operation) => {
      if (m !== model || operation !== 'findUnique') return
      afterRead = null
      await removal()
    }
    try {
      return await write()
    } finally {
      afterRead = null
    }
  }
  /** The real removal, by the person who logged the entry. */
  const removeBy = (c: Client, id: string) => async () => expect((await remove(c, [id])).status).toBe(200)
  /** A removal's mark alone, where the real one would be refused (a change row or a recorded check-in) or would delete the row the write reads. */
  const markRemoved = (id: string) => async () => void (await app.db.intervention.update({ where: { id }, data: { removedDate: TODAY } }))
  const entry = (id: string) => app.db.intervention.findUniqueOrThrow({ where: { id } })
  const firstCheckIn = (id: string) => app.db.checkIn.findFirstOrThrow({ where: { interventionId: id }, orderBy: { number: 'asc' } })
  const otherLogged = async () => {
    const r = await hrbp.post('/api/interventions', { teamIds: ['C'], type: 'Other', otherName: `Peer shadowing ${day}`, focusItem: 'Q07', outcome: 'csat', startDate: `2026-10-${String(day--).padStart(2, '0')}`, owner: 'Manager', checkInWeeks: 2 })
    expect(r.status, r.text).toBe(201)
    return r.json.created[0].id as string
  }

  it('a correction', async () => {
    const [id] = await logged(manager)
    const r = await raced('Intervention', removeBy(manager, id), () => manager.patch(`/api/interventions/${id}`, { owner: 'Team member' }))
    expect(r.status).toBe(409)
    expect(r.json.error).toBe('This intervention changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.')
    expect((await entry(id)).owner).toBe('Manager')
  })

  it('a stop', async () => {
    const [id] = await logged(manager)
    const r = await raced('Intervention', removeBy(manager, id), () => manager.post(`/api/interventions/${id}/stop`, {}))
    expect(r.status).toBe(409)
    expect(r.json.error).toBe('This intervention is already stopped, or its start date changed. Reload it and try again.')
    expect((await entry(id)).stoppedDate).toBeNull()
  })

  it('a category', async () => {
    const id = await otherLogged()
    const r = await raced('Intervention', removeBy(hrbp, id), () => hrbp.post(`/api/interventions/${id}/categorize`, { category: 'Coaching' }))
    expect(r.status).toBe(409)
    expect(r.json.error).toBe('The category of this entry changed meanwhile. Reload the page to see it as it is now.')
    expect((await entry(id)).playbookCategory).toBeNull()
  })

  it('a category’s Undo', async () => {
    const id = await otherLogged()
    expect((await hrbp.post(`/api/interventions/${id}/categorize`, { category: 'Coaching' })).status).toBe(200)
    const r = await raced('Intervention', markRemoved(id), () => hrbp.post(`/api/interventions/${id}/categorize/undo`, {}))
    expect(r.status).toBe(409)
    expect((await entry(id)).playbookCategory).toBe('Coaching')
  })

  it('a check-in', async () => {
    const [id] = await logged(manager)
    const c = await firstCheckIn(id)
    const r = await raced('CheckIn', markRemoved(id), () => manager.post(`/api/check-ins/${c.id}`, { response: 'Done as planned' }))
    expect(r.status).toBe(409)
    expect((await firstCheckIn(id)).recordedDate).toBeNull()
  })

  it('a check-in’s Undo', async () => {
    const [id] = await logged(manager)
    const c = await firstCheckIn(id)
    expect((await manager.post(`/api/check-ins/${c.id}`, { response: 'Done as planned' })).status).toBe(200)
    const r = await raced('CheckIn', markRemoved(id), () => manager.post(`/api/check-ins/${c.id}/undo`, {}))
    expect(r.status).toBe(409)
    expect(r.json.error).toBe('This answer was already undone or changed. Reload the page to see the check-in as it is now.')
    expect((await firstCheckIn(id)).response).toBe('Done as planned')
  })
})

describe('a removal that meets a change still being saved', () => {
  it('waits for it, then sees its change row and removes nothing', async () => {
    const [id] = await logged(manager)
    let removal: Promise<{ status: number; json: any }> | undefined
    // Once the correction has written its change row, uncommitted: the removal starts, and the correction commits only
    // when the removal is waiting for the entry's row.
    afterRead = async (model, operation) => {
      if (model !== 'InterventionChange' || operation !== 'createMany') return
      afterRead = null
      removal = remove(manager, [id])
      for (let i = 0; ; i++) {
        const [{ n }] = await app.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`
        if (n) break
        if (i > 250) throw new Error('The removal never waited for the entry.')
        await new Promise((done) => setTimeout(done, 20))
      }
    }
    try {
      const corrected = await manager.patch(`/api/interventions/${id}`, { owner: 'Team member' })
      expect(corrected.status, corrected.text).toBe(200)
    } finally {
      afterRead = null
    }
    const r = await removal!
    expect(r.status).toBe(409)
    expect(r.json.error).toBe(REMOVE_TEXT.changed)
    expect(await removedDate(id)).toBeNull()
    expect(await app.db.checkIn.count({ where: { interventionId: id } })).toBeGreaterThan(0)
  })
})

describe('a reset after a removal', () => {
  it('restores the original data: the removed entry, its record and its notice are gone, and ids start again', async () => {
    const [id] = await logged(manager)
    expect((await remove(manager, [id])).status).toBe(200)
    const admin = await app.as(EMAIL.admin)
    expect((await admin.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
    expect(await app.db.intervention.count({ where: { removedDate: { not: null } } })).toBe(0)
    expect((await manager.get(`/api/interventions/${id}`)).json).toEqual({ error: 'No intervention with that id.' })
    expect(await app.db.notification.count({ where: { text: { contains: 'was removed' } } })).toBe(0)
    const [fresh] = await logged(manager)
    expect(fresh).toBe('IL-1101')
    expect((await remove(manager, [fresh])).status).toBe(200)
  })
})
