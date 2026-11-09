// I1: a correction or a summary edit sent from a stale tab is refused and told to reload, instead of overwriting what was
// saved meanwhile. Each guard's test was seen failing with the guard off (D176).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../../server/db'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { twoArrivals } from '../helpers/barrier'
import { FakeLlm } from '../helpers/fake-llm'

const CHANGED = 'This intervention changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.'
const STALE_SUMMARY = 'This summary changed while it was checked. Reload it and try again.'

/** Armed only inside a race test: the route's first read of the row waits here until both requests have read it. */
let interventionRead: ReturnType<typeof twoArrivals> | null = null
/** For a route with later reads that a first arrival's write could answer: both requests wait here, at the write itself. */
let interventionWrite: ReturnType<typeof twoArrivals> | null = null
let summaryRead: ReturnType<typeof twoArrivals> | null = null
/** Armed by `between`: the next read of a summary waits here. */
let holdRead: (() => Promise<void>) | null = null

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
beforeAll(async () => {
  app = await startApp({
    llm: new FakeLlm(undefined, false),
    wrapDb: (db) =>
      db.$extends({
        query: {
          intervention: {
            async findUnique({ args, query }) {
              const found = await query(args)
              await interventionRead?.arrive()
              return found
            },
            async updateMany({ args, query }) {
              await interventionWrite?.arrive()
              return query(args)
            },
          },
          leadershipSummary: {
            async findUnique({ args, query }) {
              const found = await query(args)
              await summaryRead?.arrive()
              const hold = holdRead
              holdRead = null
              await hold?.()
              return found
            },
          },
        },
      }) as unknown as Db,
  })
  hrbp = await app.as(EMAIL.hrbp)
})
afterAll(async () => app?.close())

let day = 0
/** A fresh running entry for Team C, every four weeks, owned by the Manager. */
async function logged() {
  const startDate = `2026-09-${String(++day).padStart(2, '0')}`
  const r = await hrbp.post('/api/interventions', { teamIds: ['C'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate, owner: 'Manager', checkInWeeks: 4 })
  expect(r.status).toBe(201)
  return r.json.created[0].id as string
}
const entry = (id: string) => app.db.intervention.findUniqueOrThrow({ where: { id } })
const history = (id: string) => app.db.interventionChange.findMany({ where: { interventionId: id } })
const dues = async (id: string) => (await app.db.checkIn.findMany({ where: { interventionId: id }, orderBy: { number: 'asc' } })).map((c) => c.dueDate)

/** Runs `first` as far as its read of the summary, `second` to its end, then lets `first` go on: `second` lands between its read and its write. */
async function between<A, B>(first: () => Promise<A>, second: () => Promise<B>) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  const read = new Promise<void>((resolve) => {
    holdRead = async () => {
      resolve()
      await gate
    }
  })
  const running = first()
  await read
  const inner = await second()
  release()
  return { first: await running, second: inner }
}

describe('PATCH /interventions/:id with from (I1)', () => {
  it('refuses a stale tab before check-ins are planned again, and saves what still matches', async () => {
    const id = await logged()
    expect((await hrbp.patch(`/api/interventions/${id}`, { checkInWeeks: 2, from: { checkInWeeks: 4 } })).status).toBe(200)
    const planned = await dues(id)
    const stale = await hrbp.patch(`/api/interventions/${id}`, { checkInWeeks: 8, from: { checkInWeeks: 4 } })
    expect(stale.status).toBe(409)
    expect(stale.json).toEqual({ error: CHANGED })
    expect((await entry(id)).checkInWeeks).toBe(2)
    expect(await dues(id)).toEqual(planned)
    expect(await history(id)).toHaveLength(1)
  })

  it('saves only one of two corrections sent at once from the same screen', async () => {
    const id = await logged()
    // Both read the entry before either writes, so only the write's own condition can stop the second.
    const gate = (interventionRead = twoArrivals())
    const tries = await Promise.all([hrbp.patch(`/api/interventions/${id}`, { checkInWeeks: 2, from: { checkInWeeks: 4 } }), hrbp.patch(`/api/interventions/${id}`, { checkInWeeks: 8, from: { checkInWeeks: 4 } })]).finally(() => (interventionRead = null))
    expect(gate.met, 'both requests read the entry before either wrote').toBe(true)
    expect(tries.map((t) => t.status).sort((x, y) => x - y)).toEqual([200, 409])
    expect(await history(id)).toHaveLength(1)
  })

  it('compares only the fields being changed', async () => {
    const id = await logged()
    await app.db.intervention.update({ where: { id }, data: { owner: 'Team member' } })
    expect((await hrbp.patch(`/api/interventions/${id}`, { checkInWeeks: 2, from: { checkInWeeks: 4, owner: 'Manager' } })).status).toBe(200)
  })

  it('sends no from: saved over whatever the entry holds, as before', async () => {
    const id = await logged()
    expect((await hrbp.patch(`/api/interventions/${id}`, { checkInWeeks: 2 })).status).toBe(200)
    expect((await hrbp.patch(`/api/interventions/${id}`, { checkInWeeks: 3 })).status).toBe(200)
    expect((await entry(id)).checkInWeeks).toBe(3)
  })

  it('does not count from as a change, and takes only plain values in it', async () => {
    const id = await logged()
    expect(await hrbp.patch(`/api/interventions/${id}`, { from: { checkInWeeks: 4 } })).toMatchObject({ status: 400, json: { error: 'Change at least one field.' } })
    // A query operator in from would widen the write's condition.
    expect((await hrbp.patch(`/api/interventions/${id}`, { checkInWeeks: 2, from: { owner: { not: 'x' } } })).status).toBe(400)
    expect((await entry(id)).checkInWeeks).toBe(4)
  })
})

describe('POST /interventions/:id/stop, sent twice at once (I1)', () => {
  it('stops once and writes one history row', async () => {
    const id = await logged()
    const gate = (interventionWrite = twoArrivals())
    const tries = await Promise.all([hrbp.post(`/api/interventions/${id}/stop`), hrbp.post(`/api/interventions/${id}/stop`)]).finally(() => (interventionWrite = null))
    expect(gate.met, 'both requests reached the write').toBe(true)
    expect(tries.map((t) => t.status).sort((x, y) => x - y)).toEqual([200, 409])
    expect(tries.find((t) => t.status === 409)!.json).toEqual({ error: 'This intervention is already stopped, or its start date changed. Reload it and try again.' })
    expect((await history(id)).filter((c) => c.kind === 'stop')).toHaveLength(1)
  })
})

const wording = (tag: string) => ({ intro: `This covers the quarter ${tag}.`, results: 'Results coincided with the interventions.', caveats: 'These results are not proof of anything.', closing: 'Teams and managers decide what to do next.' })
async function draft() {
  const r = await hrbp.post('/api/summaries', {})
  expect(r.status).toBe(201)
  return r.json as { id: number; wording: ReturnType<typeof wording> }
}
const held = async (id: number) => JSON.parse((await app.db.leadershipSummary.findUniqueOrThrow({ where: { id } })).wording)
const statusOf = async (id: number) => (await app.db.leadershipSummary.findUniqueOrThrow({ where: { id } })).status
const summaryNotices = () => app.db.notification.count({ where: { kind: 'summary' } })

describe('POST /summaries/:id/approve (I1)', () => {
  const approve = (id: number, body?: unknown) => hrbp.post(`/api/summaries/${id}/approve`, body)

  it('approves once and tells each leader once when two approvals arrive together', async () => {
    const d = await draft()
    const before = await summaryNotices()
    const gate = (summaryRead = twoArrivals())
    const tries = await Promise.all([approve(d.id), approve(d.id)]).finally(() => (summaryRead = null))
    expect(gate.met, 'both requests read the draft before either wrote').toBe(true)
    expect(tries.map((t) => t.status).sort((x, y) => x - y)).toEqual([200, 409])
    expect((await summaryNotices()) - before).toBe((await app.services.roleHolders('leader')).length)
  })

  it('refuses wording the approver’s screen did not show: it stays a draft and no leader is told', async () => {
    const d = await draft()
    expect((await hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('newer') })).status).toBe(200)
    const before = await summaryNotices()
    const stale = await approve(d.id, { from: d.wording })
    expect(stale.status).toBe(409)
    expect(stale.json).toEqual({ error: STALE_SUMMARY })
    expect(await statusOf(d.id)).toBe('Draft')
    expect(await summaryNotices()).toBe(before)
  })

  it('compares key by key, as an edit does', async () => {
    const d = await draft()
    const { intro, results, caveats, closing } = d.wording
    await app.db.leadershipSummary.update({ where: { id: d.id }, data: { wording: JSON.stringify({ closing, caveats, results, intro }) } })
    expect((await approve(d.id, { from: d.wording })).status).toBe(200)
  })

  it('refuses a from that is not wording, and takes none as before', async () => {
    const d = await draft()
    expect((await approve(d.id, { from: { intro: 1 } })).status).toBe(409)
    expect(await statusOf(d.id)).toBe('Draft')
    expect((await approve(d.id)).status).toBe(200)
  })

  it('an approval that read the draft before an edit does not freeze the new wording', async () => {
    const d = await draft()
    const r = await between(
      () => approve(d.id),
      () => hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('edited') }),
    )
    expect(r.second.status).toBe(200)
    expect(r.first).toMatchObject({ status: 409, json: { error: STALE_SUMMARY } })
    expect(await statusOf(d.id)).toBe('Draft')
    expect(await held(d.id)).toEqual(wording('edited'))
  })

  it('an edit that read the draft before an approval leaves the frozen wording alone', async () => {
    const d = await draft()
    const r = await between(
      () => hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('late') }),
      () => approve(d.id),
    )
    expect(r.second.status).toBe(200)
    expect(r.first).toMatchObject({ status: 409, json: { error: 'Approved summaries are frozen.' } })
    expect(await statusOf(d.id)).toBe('Approved')
    expect(await held(d.id)).toEqual(d.wording)
  })
})

describe('PATCH /summaries/:id with from (I1)', () => {
  it('refuses a stale tab, and keeps the wording saved meanwhile', async () => {
    const d = await draft()
    expect((await hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('first'), from: d.wording })).status).toBe(200)
    const stale = await hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('second'), from: d.wording })
    expect(stale.status).toBe(409)
    expect(stale.json).toEqual({ error: STALE_SUMMARY })
    expect(await held(d.id)).toEqual(wording('first'))
  })

  it('compares key by key: a draft whose parts are stored in the model’s order is not stale', async () => {
    const d = await draft()
    const { intro, results, caveats, closing } = d.wording
    // As a drafted summary can hold it: the same words, its parts in another order than the screen sends them.
    await app.db.leadershipSummary.update({ where: { id: d.id }, data: { wording: JSON.stringify({ closing, caveats, results, intro }) } })
    expect((await hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('kept'), from: d.wording })).status).toBe(200)
  })

  it('saves only one of two edits sent at once from the same screen', async () => {
    const d = await draft()
    // Both pass the key-by-key check before either writes, so only the write's own condition can stop the second.
    const gate = (summaryRead = twoArrivals())
    const tries = await Promise.all([hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('alpha'), from: d.wording }), hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('beta'), from: d.wording })]).finally(() => (summaryRead = null))
    expect(gate.met, 'both requests read the draft before either wrote').toBe(true)
    expect(tries.map((t) => t.status).sort((x, y) => x - y)).toEqual([200, 409])
  })

  it('sends no from: saved as before', async () => {
    const d = await draft()
    expect((await hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('first') })).status).toBe(200)
    expect((await hrbp.patch(`/api/summaries/${d.id}`, { wording: wording('second') })).status).toBe(200)
    expect(await held(d.id)).toEqual(wording('second'))
  })
})
