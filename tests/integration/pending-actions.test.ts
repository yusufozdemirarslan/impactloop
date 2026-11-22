// Pending actions (contract section A, F5, F4's registry, F12): a change Loopy offers is stored on the server and only a
// Confirm click runs it, once, as its owner. The state machine, its races, its failures, and the audit entry each step writes.
import { createHash, randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ACTION_TEXT } from '../../server/agent/pending'
import { ACTIONS, type ActionKind } from '../../server/agent/actions'
import type { Db } from '../../server/db'
import { planned } from '../../server/routes/read'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { twoArrivals } from '../helpers/barrier'

type Hook = (model: string, operation: string, args: any) => void | Promise<void>
let hook: Hook | null = null
/** Runs once the query has returned, to hold a request between a read and its write. */
let afterRead: Hook | null = null
const wrapDb = (db: Db) =>
  db.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          await hook?.(model, operation, args)
          const out = await query(args)
          await afterRead?.(model, operation, args)
          return out
        },
      },
    },
  }) as unknown as Db

let app: Awaited<ReturnType<typeof startApp>>
let manager: Client
/** Open check-ins, none used twice unless a test leaves one open and hands it back (pushed last, so only the last tests reuse it). */
let free: number[]
const take = () => {
  const id = free.shift()
  expect(id, 'ran out of open check-ins').toBeDefined()
  return id!
}

/** A fresh session of the demo account, so each block has its own card cap and request budget. */
const session = () => app.as(EMAIL.hrbp)
const sidOf = (c: Client) => decodeURIComponent(c.cookie.split('=')[1]).slice(2).split('.')[0]

beforeAll(async () => {
  app = await startApp({ wrapDb })
  manager = await app.as(EMAIL.manager)
  const due = (await (await session()).get('/api/check-ins')).json.due as { id: number; intervention: { teamId: string } }[]
  // The due list keeps an intervention stopped ahead of the app's date; its check-ins cannot be answered.
  free = (await app.db.checkIn.findMany({ where: { id: { in: due.map((c) => c.id) }, intervention: { stoppedDate: null } }, select: { id: true }, orderBy: { id: 'asc' } })).map((c) => c.id)
  expect(free.length).toBeGreaterThan(30)
})
afterAll(async () => app?.close())
afterEach(() => {
  hook = null
  afterRead = null
  vi.useRealTimers()
  for (const k of ACTIONS.keys()) if (k.startsWith('test.')) ACTIONS.delete(k)
})

const makeCard = (c: Client, checkInId: number, response = 'Done as planned') => c.post('/api/ask/actions', { kind: 'check-in.record', input: { checkInId, response } })
async function card(c: Client, checkInId: number, response = 'Done as planned') {
  const r = await makeCard(c, checkInId, response)
  expect(r.status, r.text).toBe(201)
  return r.json.action as { id: string; status: string; canUndo: boolean; [k: string]: unknown }
}
const row = (id: string) => app.db.pendingAction.findUniqueOrThrow({ where: { id } })
const checkIn = (id: number) => app.db.checkIn.findUniqueOrThrow({ where: { id } })
const confirm = (c: Client, id: string) => c.post(`/api/ask/actions/${id}/confirm`)
const cancel = (c: Client, id: string) => c.post(`/api/ask/actions/${id}/cancel`)
const undo = (c: Client, id: string) => c.post(`/api/ask/actions/${id}/undo`)
const list = async (c: Client) => (await c.get('/api/ask/actions')).json.actions as { id: string; status: string; canUndo: boolean }[]
const shown = async (c: Client, id: string) => (await list(c)).find((a) => a.id === id)
const revision = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
const audits = async (id: string) => (await app.db.auditLog.findMany({ where: { action: { startsWith: 'loopy action' }, detail: { contains: id } }, orderBy: { id: 'asc' } })).map((a) => ({ ...a, parsed: JSON.parse(a.detail!) }))
const events = async (id: string) => (await audits(id)).map((a) => a.action.replace('loopy action ', ''))
const metrics = async (action: string) => app.db.auditLog.findMany({ where: { action }, orderBy: { id: 'desc' }, take: 1 })
const serviceRuns = (checkInId: number) => app.db.checkIn.count({ where: { id: checkInId, recordedDate: { not: null } } })

async function doneCard(c: Client, checkInId = take()) {
  const a = await card(c, checkInId)
  const r = await confirm(c, a.id)
  expect(r.status, r.text).toBe(200)
  return { id: a.id, checkInId }
}

const dbError = (code: string) => Object.assign(new Error('The database refused this.'), { code })
/** Throws once, when the matching call arrives. */
const failOnce = (model: string, operation: string, match: (args: any) => boolean, error: Error) => {
  hook = (m, o, args) => {
    if (m === model && o === operation && match(args)) {
      hook = null
      throw error
    }
  }
}

/** A kind with no record behind it, for what check-ins cannot reach: rows and service outcomes the test sets. */
const fakeKind = (over: Partial<ActionKind> = {}): ActionKind => ({
  roles: ['hrbp', 'manager'],
  tier: 'confirm',
  whenModes: 'unchanged',
  fromTap: true,
  input: z.object({ n: z.number() }),
  validate: async (_s, _u, p) => planned({ x: p.n }, { x: p.n + 1 }, { target: `fake:${p.n}`, teams: ['C'], title: 'A fake change' }),
  preview: (plan) => ({ title: plan.about!.title, question: 'Change it?', form: null, rows: [{ label: 'X', before: String(plan.plan.before.x), after: String(plan.plan.after.x) }], notes: [] }),
  execute: async (_s, _u, _p, { committed }) => {
    await committed(null)
    return { ok: true, status: 200, body: { message: 'Fake saved.' } }
  },
  nextStep: 'Check it.',
  ...over,
})
const fake = (c: Client, name: string, n: number) => c.post('/api/ask/actions', { kind: name, input: { n } })

describe('creating a card', () => {
  let me: Client
  beforeAll(async () => {
    me = await session()
  })

  it('stores a pending row for this user and session, writes nothing else, and shows no internals', async () => {
    const before = await revision()
    const id = take()
    const a = await card(me, id)
    expect(a).toEqual({ id: expect.any(String), kind: 'check-in.record', status: 'pending', preview: { title: expect.stringMatching(/^Check-in \d+ for IL-\d+ on /), question: 'Record this check-in?', form: expect.stringContaining('/check-ins?intervention=IL-'), rows: [{ label: 'Answer', before: 'Not recorded', after: 'Done as planned' }], notes: expect.any(Array) }, createdAt: expect.any(String), expiresAt: expect.any(String), decidedAt: null, undoneAt: null, canUndo: false, open: expect.stringContaining('/check-ins?intervention=IL-') })
    const r = await row(a.id)
    expect(r.sessionHash).toBe(createHash('sha256').update(sidOf(me)).digest('hex'))
    expect(r).toMatchObject({ activeRole: 'hrbp', source: 'rules', status: 'pending', kind: 'check-in.record', target: `check-in:${id}`, payload: { checkInId: id, response: 'Done as planned' } })
    expect(r.epoch).toBe((await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).actionEpoch)
    expect(r.targetTeams).toEqual([(await app.db.checkIn.findUniqueOrThrow({ where: { id }, include: { intervention: true } })).intervention.teamId])
    expect(Math.abs(r.expiresAt.getTime() - r.createdAt.getTime() - 5 * 60_000)).toBeLessThan(5_000)
    expect(await checkIn(id)).toMatchObject({ recordedDate: null, response: null })
    expect(await revision()).toBe(before)
    expect(await events(a.id)).toEqual(['create'])
  })

  it('looks a kind up in the Map, so a name every object inherits is not a kind', async () => {
    for (const kind of ['nope', '__proto__', 'constructor', 'toString', 42, undefined]) {
      const r = await me.post('/api/ask/actions', { kind, input: {} })
      expect(r.status, String(kind)).toBe(400)
      expect(r.json.code).toBe('ACTION_UNKNOWN_KIND')
    }
  })

  it('takes only kinds a tap can make, never model-built ones', async () => {
    ACTIONS.set('test.model', fakeKind({ fromTap: false }))
    const r = await fake(me, 'test.model', 1)
    expect(r.status).toBe(400)
    expect(r.json.code).toBe('ACTION_UNKNOWN_KIND')
  })

  it('takes by tap only the four kinds a screen offers; every model-built kind is refused as unknown before anything runs (gap-2)', async () => {
    expect([...ACTIONS].filter(([, k]) => k.fromTap).map(([name]) => name).sort()).toEqual(['categorize', 'check-in.record', 'log', 'summary.request'])
    const before = await app.db.pendingAction.count()
    for (const [name, k] of ACTIONS) {
      if (k.fromTap) continue
      const r = await me.post('/api/ask/actions', { kind: name, input: {} })
      expect(r.status, name).toBe(400)
      expect(r.json.code, name).toBe('ACTION_UNKNOWN_KIND')
    }
    expect(await app.db.pendingAction.count()).toBe(before)
  })

  it('checks the kind’s roles', async () => {
    ACTIONS.set('test.hrbp-only', fakeKind({ roles: ['hrbp'] }))
    const r = await fake(manager, 'test.hrbp-only', 1)
    expect(r.status).toBe(403)
    expect(r.json.code).toBe('ACTION_ROLE')
  })

  it('refuses input the kind does not list', async () => {
    const id = take()
    for (const input of [{ checkInId: id, response: 'Maybe' }, { checkInId: 'x', response: 'Done as planned' }, { checkInId: id, response: 'Done as planned', extra: 1 }, undefined]) {
      const r = await me.post('/api/ask/actions', { kind: 'check-in.record', input })
      expect(r.status).toBe(400)
      expect(r.json.code).toBe('ACTION_BAD_INPUT')
    }
    expect(await app.db.pendingAction.count({ where: { target: `check-in:${id}` } })).toBe(0)
  })

  it('passes the service’s refusal through and stores nothing', async () => {
    const before = await app.db.pendingAction.count()
    const missing = await makeCard(me, 99999999)
    expect(missing.status).toBe(404)
    expect(missing.json.error).toBe('No check-in with that id.')
    const outside = (await app.db.checkIn.findFirstOrThrow({ where: { intervention: { teamId: { notIn: ['C', 'G'] } }, recordedDate: null } })).id
    const refused = await makeCard(manager, outside)
    expect(refused.status).toBe(403)
    expect(await app.db.pendingAction.count()).toBe(before)
  })

  it('refuses a plan that would change nothing, so no card offers one', async () => {
    ACTIONS.set('test.same', fakeKind({ validate: async () => planned({ x: 1 }, { x: 1 }, { target: 'fake:same', teams: ['C'], title: 'Nothing' }) }))
    const r = await fake(me, 'test.same', 1)
    expect(r.status).toBe(400)
    expect(r.json).toEqual({ error: ACTION_TEXT.noChange, code: 'ACTION_NO_CHANGE' })
    expect(await app.db.pendingAction.count({ where: { target: 'fake:same' } })).toBe(0)
  })

  it('allows 10 open cards per session, and only open ones count', async () => {
    const c = await session()
    ACTIONS.set('test.free', fakeKind())
    const made = []
    for (let n = 0; n < 10; n++) {
      const r = await fake(c, 'test.free', n)
      expect(r.status).toBe(201)
      made.push(r.json.action.id as string)
    }
    const over = await fake(c, 'test.free', 10)
    expect(over.status).toBe(429)
    expect(over.json.code).toBe('ACTION_CAP')
    // Another session has its own count.
    expect((await fake(await session(), 'test.free', 11)).status).toBe(201)
    expect((await cancel(c, made[0])).status).toBe(200)
    expect((await fake(c, 'test.free', 12)).status).toBe(201)
    expect((await fake(c, 'test.free', 13)).status).toBe(429)
    await app.db.pendingAction.update({ where: { id: made[1] }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await fake(c, 'test.free', 14)).status).toBe(201)
  })

  it('holds the cap when two cards are made at once', async () => {
    const c = await session()
    ACTIONS.set('test.free', fakeKind())
    for (let n = 0; n < 9; n++) expect((await fake(c, 'test.free', n)).status).toBe(201)
    // Held after the count: with the lock the second never gets that far while the first waits, so it opens on its short timeout.
    const barrier = twoArrivals(700)
    afterRead = async (m, o) => {
      if (m === 'PendingAction' && o === 'count') await barrier.arrive()
    }
    const [a, b] = await Promise.all([fake(c, 'test.free', 20), fake(c, 'test.free', 21)])
    afterRead = null
    expect([a.status, b.status].sort()).toEqual([201, 429])
    expect(await app.db.pendingAction.count({ where: { sessionHash: createHash('sha256').update(sidOf(c)).digest('hex'), status: 'pending' } })).toBe(10)
  })
})

describe('Confirm', () => {
  let me: Client
  beforeAll(async () => {
    me = await session()
  })

  it('refuses a card whose team left the asker’s scope since it was made, in the same role: failed, and nothing written (gap-3)', async () => {
    // The manager of Mortgage Servicing and Deposit Account Services makes a card for Deposit Account Services; an administrator then leaves them Mortgage Servicing alone.
    const admin = await app.as(EMAIL.admin)
    const userId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.manager } })).id
    const id = (await app.db.checkIn.findFirstOrThrow({ where: { id: { in: free }, intervention: { teamId: 'G' } } })).id
    const a = await card(manager, id)
    expect((await admin.patch(`/api/admin/users/${userId}`, { teamIds: ['C'] })).status).toBe(200)
    try {
      const before = await revision()
      const r = await confirm(manager, a.id)
      expect(r.status, r.text).toBe(403)
      expect(r.json.error).toBe('This check-in is outside your teams.')
      expect(await row(a.id)).toMatchObject({ status: 'failed', result: { message: 'This check-in is outside your teams.' } })
      expect(await checkIn(id)).toMatchObject({ recordedDate: null, response: null })
      expect(await revision()).toBe(before)
    } finally {
      expect((await admin.patch(`/api/admin/users/${userId}`, { teamIds: ['C', 'G'] })).status).toBe(200)
    }
  })

  it('runs the service once, stores the undo and result, and audits who, what, before, after and via Loopy', async () => {
    const id = take()
    const a = await card(me, id, 'Partly done')
    const r = await confirm(me, a.id)
    expect(r.status, r.text).toBe(200)
    expect(r.json.action).toMatchObject({ id: a.id, status: 'done', canUndo: true })
    expect(r.json.message).toMatch(/^Recorded/)
    expect(await checkIn(id)).toMatchObject({ response: 'Partly done' })
    const stored = await row(a.id)
    expect(stored).toMatchObject({ status: 'done', undo: { id }, result: { message: r.json.message } })
    expect(stored.decidedAt).not.toBeNull()
    expect(await events(a.id)).toEqual(['create', 'confirm', 'done'])
    const jordan = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })
    for (const entry of await audits(a.id)) {
      expect(entry.userId).toBe(jordan.id)
      expect(entry.target).toBe(`check-in:${id}`)
      expect(entry.parsed).toMatchObject({ id: a.id, kind: 'check-in.record', title: stored.preview && (stored.preview as { title: string }).title, before: { Answer: 'Not recorded' }, after: { Answer: 'Partly done' }, via: 'loopy', role: 'hrbp', visit: expect.any(String) })
    }
    expect(await app.db.auditLog.count({ where: { action: 'record check-in', target: (await app.db.checkIn.findUniqueOrThrow({ where: { id } })).interventionId, detail: { contains: 'Partly done' } } })).toBeGreaterThan(0)
  })

  it('counts as a Loopy check-in (R-11) and leaves the Log form’s timing alone', async () => {
    expect((await me.post('/api/events', { event: 'log_form_opened', device: 'phone' })).status).toBe(204)
    const held = await app.db.session.findUniqueOrThrow({ where: { sid: sidOf(me) } })
    expect(JSON.parse(held.data).logForm).toBeTruthy()
    await doneCard(me)
    const [metric] = await metrics('checkin_recorded')
    expect(JSON.parse(metric.detail!)).toMatchObject({ response: 'Done as planned', late: expect.any(Boolean), device: null, source: 'loopy', role: 'hrbp' })
    expect(JSON.parse((await app.db.session.findUniqueOrThrow({ where: { sid: sidOf(me) } })).data).logForm).toEqual(JSON.parse(held.data).logForm)
  })

  it('claims the card and writes its audit row together: no audit, no claim', async () => {
    const id = take()
    const a = await card(me, id)
    failOnce('AuditLog', 'create', (args) => args.data.action === 'loopy action confirm', dbError('P2002'))
    expect((await confirm(me, a.id)).status).toBe(500)
    expect(await row(a.id)).toMatchObject({ status: 'pending', decidedAt: null })
    expect(await checkIn(id)).toMatchObject({ recordedDate: null })
  })

  it('checks the kind’s roles again at Confirm, leaving the card as it was', async () => {
    const kind = fakeKind()
    ACTIONS.set('test.roles', kind)
    const made = await fake(me, 'test.roles', 60)
    kind.roles = ['manager']
    const r = await confirm(me, made.json.action.id)
    expect(r.status).toBe(403)
    expect(r.json.code).toBe('ACTION_ROLE')
    expect((await row(made.json.action.id)).status).toBe('pending')
  })

  it('a second Confirm is refused with the stored outcome and does nothing', async () => {
    const id = take()
    const a = await card(me, id)
    const first = await confirm(me, a.id)
    expect(first.status).toBe(200)
    const again = await confirm(me, a.id)
    expect(again.status).toBe(409)
    expect(again.json).toMatchObject({ code: 'ACTION_ALREADY_DECIDED', outcome: { status: 'done', message: first.json.message } })
    expect((await events(a.id)).filter((e) => e === 'confirm')).toHaveLength(1)
  })

  it('two Confirms at once execute once', async () => {
    const id = take()
    const a = await card(me, id)
    const barrier = twoArrivals()
    hook = async (m, o, args) => {
      if (m === 'PendingAction' && o === 'updateMany' && args.data.status === 'running') await barrier.arrive()
    }
    const results = await Promise.all([confirm(me, a.id), confirm(me, a.id)])
    expect(barrier.met).toBe(true)
    hook = null
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    expect(['ACTION_RUNNING', 'ACTION_ALREADY_DECIDED']).toContain(results.find((r) => r.status === 409)!.json.code)
    expect((await row(a.id)).status).toBe('done')
    expect((await events(a.id)).filter((e) => e === 'confirm')).toHaveLength(1)
    expect(await app.db.auditLog.count({ where: { action: 'record check-in', target: (await checkIn(id)).interventionId } })).toBeGreaterThan(0)
    expect(await serviceRuns(id)).toBe(1)
  })

  it('a Confirm and a Cancel at once: one wins, and the record matches it', async () => {
    const id = take()
    const a = await card(me, id)
    // Each request reads the epoch right before its claim, so the two claims run side by side.
    const barrier = twoArrivals()
    hook = async (m, o) => {
      if (m === 'AppState' && o === 'findUniqueOrThrow') await barrier.arrive()
    }
    const results = await Promise.all([confirm(me, a.id), cancel(me, a.id)])
    expect(barrier.met).toBe(true)
    hook = null
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    const final = (await row(a.id)).status
    expect(['done', 'cancelled']).toContain(final)
    expect((await checkIn(id)).response).toBe(final === 'done' ? 'Done as planned' : null)
    expect((await events(a.id)).filter((e) => e === 'confirm' || e === 'cancel')).toHaveLength(1)
  })

  it('a card already running refuses Confirm and shows as running', async () => {
    const a = await card(me, take())
    await app.db.pendingAction.update({ where: { id: a.id }, data: { status: 'running', decidedAt: new Date() } })
    const r = await confirm(me, a.id)
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('ACTION_RUNNING')
    expect((await shown(me, a.id))?.status).toBe('running')
  })

  it('a row running over two minutes reads as unknown and is never run again', async () => {
    const id = take()
    const a = await card(me, id)
    await app.db.pendingAction.update({ where: { id: a.id }, data: { status: 'running', decidedAt: new Date(Date.now() - 2 * 60_000 - 1000) } })
    expect((await shown(me, a.id))?.status).toBe('unknown')
    const r = await confirm(me, a.id)
    expect(r.status).toBe(409)
    expect(r.json).toMatchObject({ code: 'ACTION_ALREADY_DECIDED', outcome: { status: 'unknown' } })
    expect((await row(a.id)).status).toBe('running')
    expect(await checkIn(id)).toMatchObject({ recordedDate: null })
  })

  it('expires exactly at expiresAt, derived on read, and keeps the row', async () => {
    const id = take()
    const a = await card(me, id)
    const at = Date.now() + 60_000
    await app.db.pendingAction.update({ where: { id: a.id }, data: { expiresAt: new Date(at) } })
    vi.useFakeTimers({ toFake: ['Date'], now: at })
    expect((await shown(me, a.id))?.status).toBe('expired')
    const late = await confirm(me, a.id)
    expect(late.status).toBe(410)
    expect(late.json.code).toBe('ACTION_EXPIRED')
    expect((await row(a.id)).status).toBe('pending')
    expect(await checkIn(id)).toMatchObject({ recordedDate: null })
    vi.setSystemTime(at - 1)
    expect((await shown(me, a.id))?.status).toBe('pending')
    expect((await confirm(me, a.id)).status).toBe(200)
  })

  it('a role switched since the card was made is refused with no status change, and works once switched back', async () => {
    const c = await session()
    const a = await card(c, take())
    expect((await c.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
    const r = await confirm(c, a.id)
    expect(r.status).toBe(403)
    expect(r.json.code).toBe('ACTION_ROLE')
    expect((await cancel(c, a.id)).status).toBe(403)
    expect(await row(a.id)).toMatchObject({ status: 'pending', decidedAt: null })
    expect(await events(a.id)).toEqual(['create'])
    expect((await c.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    expect((await confirm(c, a.id)).status).toBe(200)
  })

  it('refuses when the record no longer shows the card’s before value (409 ACTION_CHANGED), with the fresh values and no write', async () => {
    let shownNow = 1
    let ran = false
    ACTIONS.set(
      'test.changes',
      fakeKind({
        validate: async (_s, _u, p) => planned({ x: shownNow }, { x: 9 }, { target: `fake:${p.n}`, teams: ['C'], title: 'A fake change' }),
        execute: async (_s, _u, _p, { committed }) => {
          ran = true
          await committed(null)
          return { ok: true, status: 200, body: {} }
        },
      }),
    )
    const made = await fake(me, 'test.changes', 50)
    expect(made.status).toBe(201)
    shownNow = 2
    const r = await confirm(me, made.json.action.id)
    expect(r.status).toBe(409)
    expect(r.json).toMatchObject({ code: 'ACTION_CHANGED', error: ACTION_TEXT.changed, fresh: [{ label: 'X', before: '2', after: '9' }], nextStep: 'Check it.' })
    expect(ran).toBe(false)
    expect((await row(made.json.action.id)).status).toBe('failed')
    expect(await events(made.json.action.id)).toEqual(['create', 'confirm', 'failed'])
  })

  it('a refusal from the service marks the card failed and returns it with its next step', async () => {
    const id = take()
    const a = await card(me, id)
    expect((await me.post(`/api/check-ins/${id}`, { response: 'Not done' })).status).toBe(200)
    const r = await confirm(me, a.id)
    expect(r.status).toBe(409)
    expect(r.json).toMatchObject({ error: 'This check-in is already recorded.', code: 'ACTION_REFUSED', nextStep: expect.any(String) })
    expect(await row(a.id)).toMatchObject({ status: 'failed', result: { message: 'This check-in is already recorded.' } })
    expect(await checkIn(id)).toMatchObject({ response: 'Not done' })
    expect(await events(a.id)).toEqual(['create', 'confirm', 'failed'])
    expect((await confirm(me, a.id)).json.code).toBe('ACTION_ALREADY_DECIDED')
  })

  it('a throw before commit marks the card failed and leaves no partial write', async () => {
    const id = take()
    const a = await card(me, id)
    const before = await revision()
    // The bump comes after the check-in write in the same transaction, so this proves the write rolls back with it.
    failOnce('AppState', 'updateMany', () => true, dbError('P2002'))
    const r = await confirm(me, a.id)
    expect(r.status).toBe(500)
    expect(r.json).toEqual({ error: ACTION_TEXT.failed, code: 'ACTION_FAILED' })
    expect(await checkIn(id)).toMatchObject({ recordedDate: null, response: null, recordedById: null })
    expect(await revision()).toBe(before)
    expect(await row(a.id)).toMatchObject({ status: 'failed', undo: null })
    expect(await events(a.id)).toEqual(['create', 'confirm', 'failed'])
  })

  it('a throw it cannot place marks the card unknown, and it is never run again', async () => {
    const id = take()
    const a = await card(me, id)
    failOnce('AppState', 'updateMany', () => true, new Error('Connection terminated unexpectedly'))
    const r = await confirm(me, a.id)
    expect(r.status).toBe(500)
    expect(r.json).toEqual({ error: 'May have saved. Open the record to check.', code: 'ACTION_UNKNOWN' })
    expect((await row(a.id)).status).toBe('unknown')
    expect(await events(a.id)).toEqual(['create', 'confirm', 'unknown'])
    const again = await confirm(me, a.id)
    expect(again.json).toMatchObject({ code: 'ACTION_ALREADY_DECIDED', outcome: { status: 'unknown', message: 'May have saved. Open the record to check.' } })
    expect((await shown(me, a.id))?.canUndo).toBe(false)
  })

  it.each(['P2024', 'P2028'])('a timeout (%s) can come after a commit, so the card reads unknown', async (code) => {
    const id = take()
    const a = await card(me, id)
    failOnce('AppState', 'updateMany', () => true, dbError(code))
    const r = await confirm(me, a.id)
    expect(r.status).toBe(500)
    expect(r.json.code).toBe('ACTION_UNKNOWN')
    expect((await row(a.id)).status).toBe('unknown')
    free.push(id)
  })

  it('a dry run that throws tried nothing: the card is failed, never "may have saved"', async () => {
    let ran = false
    const kind = fakeKind({
      execute: async () => {
        ran = true
        return { ok: true, status: 200, body: {} }
      },
    })
    ACTIONS.set('test.dry', kind)
    const made = await fake(me, 'test.dry', 51)
    kind.validate = async () => {
      throw new Error('Connection terminated unexpectedly')
    }
    const r = await confirm(me, made.json.action.id)
    expect(r.status).toBe(500)
    expect(r.json).toEqual({ error: ACTION_TEXT.failed, code: 'ACTION_FAILED' })
    expect(ran).toBe(false)
    expect(await row(made.json.action.id)).toMatchObject({ status: 'failed', result: { message: ACTION_TEXT.failed } })
    expect(await events(made.json.action.id)).toEqual(['create', 'confirm', 'failed'])
  })

  it('saved but the card could not be marked: unknown, and the saved answer stands', async () => {
    const id = take()
    const a = await card(me, id)
    failOnce('PendingAction', 'update', (args) => args.data.status === 'done', dbError('P2002'))
    const r = await confirm(me, a.id)
    expect(r.status).toBe(500)
    expect(r.json.code).toBe('ACTION_UNKNOWN')
    expect((await row(a.id)).status).toBe('unknown')
    expect(await checkIn(id)).toMatchObject({ response: 'Done as planned' })
  })

  it('a throw after commit keeps the card done, with the undo, and flags the follow-up', async () => {
    const id = take()
    const a = await card(me, id)
    failOnce('AuditLog', 'create', (args) => args.data.action === 'record check-in', dbError('P2002'))
    const r = await confirm(me, a.id)
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ action: { status: 'done', canUndo: true }, message: ACTION_TEXT.followUp, followUpFailed: true })
    expect(await row(a.id)).toMatchObject({ status: 'done', undo: { id }, result: { followUpFailed: true, message: ACTION_TEXT.followUp } })
    expect(await checkIn(id)).toMatchObject({ response: 'Done as planned' })
    expect(await events(a.id)).toEqual(['create', 'confirm', 'done'])
    expect((await undo(me, a.id)).status).toBe(200)
  })

  it('a follow-up audit failing after a clean save also leaves the card done', async () => {
    const id = take()
    const a = await card(me, id)
    failOnce('AuditLog', 'create', (args) => args.data.action === 'loopy action done', dbError('P2002'))
    const r = await confirm(me, a.id)
    expect(r.status).toBe(200)
    expect(r.json.followUpFailed).toBe(true)
    expect(await row(a.id)).toMatchObject({ status: 'done', result: { followUpFailed: true } })
  })
})

describe('a forged Confirm (gap-4)', () => {
  it('a cross-site or form-encoded POST to Confirm is refused before it runs, and the card stays pending', async () => {
    const me = await session()
    const id = take()
    const a = await card(me, id)
    const cross = await me.req('POST', `/api/ask/actions/${a.id}/confirm`, {}, { origin: 'https://evil.example' })
    expect(cross.status).toBe(403)
    const form = await fetch(`${app.url}/api/ask/actions/${a.id}/confirm`, { method: 'POST', headers: { cookie: me.cookie, 'content-type': 'text/plain' }, body: 'x' })
    expect(form.status).toBe(415)
    expect(await row(a.id)).toMatchObject({ status: 'pending', decidedAt: null })
    expect(await checkIn(id)).toMatchObject({ recordedDate: null })
    expect(await events(a.id)).toEqual(['create'])
    // The same session's own Confirm still runs it; undone, the check-in serves the tests after this one.
    expect((await confirm(me, a.id)).status).toBe(200)
    expect((await undo(me, a.id)).status).toBe(200)
    free.push(id)
  })
})

describe('ownership', () => {
  it('a different session or user gets 404 on confirm, cancel and undo, with no status change, no audit, and an empty list', async () => {
    const owner = await session()
    const otherSession = await session()
    const pending = await card(owner, take())
    const done = await doneCard(owner)
    for (const stranger of [otherSession, manager]) {
      for (const send of [confirm, cancel]) {
        const r = await send(stranger, pending.id)
        expect(r.status).toBe(404)
        expect(r.json.code).toBe('ACTION_NOT_FOUND')
      }
      expect((await undo(stranger, done.id)).status).toBe(404)
      const ids = (await list(stranger)).map((a) => a.id)
      expect(ids).not.toContain(pending.id)
      expect(ids).not.toContain(done.id)
    }
    expect(await row(pending.id)).toMatchObject({ status: 'pending', decidedAt: null })
    expect(await row(done.id)).toMatchObject({ status: 'done', undoneAt: null })
    expect(await events(pending.id)).toEqual(['create'])
    expect(await events(done.id)).toEqual(['create', 'confirm', 'done'])
  })
})

describe('Cancel', () => {
  let me: Client
  beforeAll(async () => {
    me = await session()
  })

  it('moves pending to cancelled, audited, and runs nothing', async () => {
    const id = take()
    const a = await card(me, id)
    const r = await cancel(me, a.id)
    expect(r.status).toBe(200)
    expect(r.json.action.status).toBe('cancelled')
    expect(await row(a.id)).toMatchObject({ status: 'cancelled' })
    expect(await events(a.id)).toEqual(['create', 'cancel'])
    const entry = (await audits(a.id))[1]
    expect(entry.parsed).toMatchObject({ before: { Answer: 'Not recorded' }, after: { Answer: 'Done as planned' }, via: 'loopy', role: 'hrbp' })
    expect(await checkIn(id)).toMatchObject({ recordedDate: null })
    expect((await confirm(me, a.id)).json).toMatchObject({ code: 'ACTION_ALREADY_DECIDED', outcome: { status: 'cancelled' } })
    expect((await cancel(me, a.id)).json.code).toBe('ACTION_ALREADY_DECIDED')
  })

  it('cancels and audits together: no audit, no cancel', async () => {
    const a = await card(me, take())
    failOnce('AuditLog', 'create', (args) => args.data.action === 'loopy action cancel', dbError('P2002'))
    expect((await cancel(me, a.id)).status).toBe(500)
    expect((await row(a.id)).status).toBe('pending')
  })

  it('cannot cancel a card that expired or is done', async () => {
    const a = await card(me, take())
    await app.db.pendingAction.update({ where: { id: a.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await cancel(me, a.id)).status).toBe(410)
    expect((await row(a.id)).status).toBe('pending')
    const done = await doneCard(me)
    expect((await cancel(me, done.id)).json.code).toBe('ACTION_ALREADY_DECIDED')
    expect((await row(done.id)).status).toBe('done')
  })
})

describe('Undo', () => {
  let me: Client
  beforeAll(async () => {
    me = await session()
  })

  it('takes the answer back through the service, audits it reversed, and can run once', async () => {
    const { id, checkInId } = await doneCard(me)
    const r = await undo(me, id)
    expect(r.status, r.text).toBe(200)
    expect(r.json.action).toMatchObject({ status: 'undone', canUndo: false, undoneAt: expect.any(String) })
    expect(await checkIn(checkInId)).toMatchObject({ recordedDate: null, response: null, recordedById: null })
    expect(await row(id)).toMatchObject({ status: 'undone', result: { message: r.json.message } })
    expect(await events(id)).toEqual(['create', 'confirm', 'done', 'undo', 'undone'])
    const entry = (await audits(id))[3]
    expect(entry.parsed).toMatchObject({ before: { Answer: 'Done as planned' }, after: { Answer: 'Not recorded' }, via: 'loopy', role: 'hrbp' })
    const [metric] = await metrics('checkin_undone')
    expect(JSON.parse(metric.detail!)).toMatchObject({ response: 'Done as planned', device: null, source: 'loopy', role: 'hrbp' })
    const again = await undo(me, id)
    expect(again.status).toBe(409)
    expect(again.json).toMatchObject({ code: 'ACTION_ALREADY_DECIDED', outcome: { status: 'undone' } })
  })

  it('two Undos at once take the answer back once', async () => {
    const { id, checkInId } = await doneCard(me)
    const barrier = twoArrivals()
    hook = async (m, o) => {
      if (m === 'AppState' && o === 'findUniqueOrThrow') await barrier.arrive()
    }
    const results = await Promise.all([undo(me, id), undo(me, id)])
    expect(barrier.met).toBe(true)
    hook = null
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    expect((await row(id)).status).toBe('undone')
    expect(await checkIn(checkInId)).toMatchObject({ response: null })
    expect((await events(id)).filter((e) => e === 'undo')).toHaveLength(1)
  })

  it('only undoes a done card that has not been undone', async () => {
    const a = await card(me, take())
    expect((await undo(me, a.id)).json.code).toBe('ACTION_ALREADY_DECIDED')
    expect((await row(a.id)).status).toBe('pending')
    const { id, checkInId } = await doneCard(me)
    await app.db.pendingAction.update({ where: { id }, data: { undoneAt: new Date() } })
    expect((await undo(me, id)).status).toBe(409)
    expect((await row(id)).status).toBe('done')
    expect(await checkIn(checkInId)).toMatchObject({ response: 'Done as planned' })
  })

  it('claims and audits together: no audit, no undo', async () => {
    const { id, checkInId } = await doneCard(me)
    failOnce('AuditLog', 'create', (args) => args.data.action === 'loopy action undo', dbError('P2002'))
    expect((await undo(me, id)).status).toBe(500)
    expect(await row(id)).toMatchObject({ status: 'done', undoneAt: null })
    expect(await checkIn(checkInId)).toMatchObject({ response: 'Done as planned' })
  })

  it('checks the kind’s roles again at Undo', async () => {
    const kind = fakeKind({ undo: async () => ({ ok: true, status: 200, body: {} }) })
    ACTIONS.set('test.roles', kind)
    const made = await fake(me, 'test.roles', 61)
    expect((await confirm(me, made.json.action.id)).status).toBe(200)
    kind.roles = ['manager']
    const r = await undo(me, made.json.action.id)
    expect(r.status).toBe(403)
    expect((await row(made.json.action.id)).status).toBe('done')
  })

  it('refuses a walk-back: only the latest confirmed change on a target can be undone', async () => {
    const checkInId = take()
    const first = await doneCard(me, checkInId)
    expect((await me.post(`/api/check-ins/${checkInId}/undo`)).status).toBe(200)
    const second = await doneCard(me, checkInId)
    expect((await shown(me, first.id))?.canUndo).toBe(false)
    expect((await shown(me, second.id))?.canUndo).toBe(true)
    const r = await undo(me, first.id)
    expect(r.status).toBe(409)
    expect(r.json).toEqual({ error: ACTION_TEXT.notLatest, code: 'ACTION_NOT_LATEST' })
    expect(await row(first.id)).toMatchObject({ status: 'done', undoneAt: null })
    expect((await undo(me, second.id)).status).toBe(200)
    // An undone newer change still blocks the older one.
    expect((await undo(me, first.id)).json.code).toBe('ACTION_NOT_LATEST')
    expect(await events(first.id)).toEqual(['create', 'confirm', 'done'])
  })

  it('a newer change still being saved also blocks the older one', async () => {
    const checkInId = take()
    const first = await doneCard(me, checkInId)
    expect((await me.post(`/api/check-ins/${checkInId}/undo`)).status).toBe(200)
    const second = await card(me, checkInId)
    await app.db.pendingAction.update({ where: { id: second.id }, data: { status: 'running', decidedAt: new Date() } })
    expect((await shown(me, first.id))?.canUndo).toBe(false)
    const r = await undo(me, first.id)
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('ACTION_NOT_LATEST')
    expect(await row(first.id)).toMatchObject({ status: 'done', undoneAt: null })
    free.push(checkInId)
  })

  it('"latest" is per record: confirming another record leaves this one’s Undo in place', async () => {
    const x = await doneCard(me)
    const y = await doneCard(me)
    expect((await shown(me, x.id))?.canUndo).toBe(true)
    expect((await undo(me, x.id)).status).toBe(200)
    expect((await undo(me, y.id)).status).toBe(200)
    free.push(x.checkInId, y.checkInId)
  })

  it('"latest" is per session: another session’s newer action on the record does not block this one', async () => {
    const kind = fakeKind({
      execute: async (_s, _u, _p, { committed }) => {
        await committed({ at: 1 })
        return { ok: true, status: 200, body: {} }
      },
      undo: async (_s, _u, _a, { committed }) => {
        await committed(null)
        return { ok: true, status: 200, body: {} }
      },
    })
    ACTIONS.set('test.shared', kind)
    const other = await session()
    const mine = (await fake(me, 'test.shared', 62)).json.action.id as string
    expect((await confirm(me, mine)).status).toBe(200)
    expect((await confirm(other, (await fake(other, 'test.shared', 62)).json.action.id)).status).toBe(200)
    expect((await shown(me, mine))?.canUndo).toBe(true)
    expect((await undo(me, mine)).status).toBe(200)
  })

  it('a stale card cannot clear the same answer someone else recorded since', async () => {
    const shared = await app.db.checkIn.findFirstOrThrow({ where: { id: { in: free }, intervention: { teamId: { in: ['C', 'G'] } } } })
    free = free.filter((f) => f !== shared.id)
    const { id, checkInId } = await doneCard(me, shared.id)
    const jordan = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })
    expect((await row(id)).undo).toEqual({ id: checkInId, recordedById: jordan.id })
    expect((await manager.post(`/api/check-ins/${checkInId}/undo`)).status).toBe(200)
    expect((await manager.post(`/api/check-ins/${checkInId}`, { response: 'Done as planned' })).status).toBe(200)
    const r = await undo(me, id)
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('ACTION_CHANGED')
    const theirs = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.manager } })
    expect(await checkIn(checkInId)).toMatchObject({ response: 'Done as planned', recordedById: theirs.id })
    expect(await row(id)).toMatchObject({ status: 'done', undoneAt: null })
  })

  it('after the record changed refuses, puts the card back and writes nothing', async () => {
    const { id, checkInId } = await doneCard(me)
    expect((await me.post(`/api/check-ins/${checkInId}/undo`)).status).toBe(200)
    expect((await me.post(`/api/check-ins/${checkInId}`, { response: 'Partly done' })).status).toBe(200)
    const before = await revision()
    const interventionId = (await checkIn(checkInId)).interventionId
    const changes = await app.db.interventionChange.count({ where: { interventionId } })
    const r = await undo(me, id)
    expect(r.status).toBe(409)
    expect(r.json).toMatchObject({ code: 'ACTION_CHANGED', nextStep: expect.any(String) })
    expect(await checkIn(checkInId)).toMatchObject({ response: 'Partly done' })
    expect(await row(id)).toMatchObject({ status: 'done', undoneAt: null })
    expect(await revision()).toBe(before)
    expect(await app.db.interventionChange.count({ where: { interventionId } })).toBe(changes)
    expect(await events(id)).toEqual(['create', 'confirm', 'done', 'undo', 'undo refused'])
  })

  it('runs with the current role and scope: out of scope is refused and the card stays done', async () => {
    const c = await session()
    const outside = await app.db.checkIn.findFirstOrThrow({ where: { id: { in: free }, intervention: { teamId: { notIn: ['C', 'G'] } } } })
    free = free.filter((f) => f !== outside.id)
    const { id, checkInId } = await doneCard(c, outside.id)
    expect((await c.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
    expect((await list(c)).map((a) => a.id)).not.toContain(id)
    const r = await undo(c, id)
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('ACTION_CHANGED')
    expect(await row(id)).toMatchObject({ status: 'done', undoneAt: null })
    expect((await checkIn(checkInId)).response).toBe('Done as planned')
    await c.post('/api/auth/role', { role: 'hrbp' })
    expect((await undo(c, id)).status).toBe(200)
  })

  it('a kind with no undo says so', async () => {
    ACTIONS.set('test.noundo', fakeKind())
    const made = await fake(me, 'test.noundo', 70)
    expect((await confirm(me, made.json.action.id)).status).toBe(200)
    const r = await undo(me, made.json.action.id)
    expect(r.status).toBe(409)
    expect(r.json).toEqual({ error: 'This cannot be undone.', code: 'ACTION_NO_UNDO' })
    expect((await row(made.json.action.id)).status).toBe('done')
  })

  it('a done card that saved nothing has no Undo, though its kind has one: never claimed, never settled as unknown (agent-5)', async () => {
    // As a correction whose fields already held the new values at Confirm: done, with no snapshot to undo from.
    const undoRan = vi.fn(async () => ({ ok: true as const, status: 200, body: {} }))
    ACTIONS.set('test.nothing', fakeKind({ undo: undoRan }))
    const made = await fake(me, 'test.nothing', 71)
    expect((await confirm(me, made.json.action.id)).status).toBe(200)
    expect(await row(made.json.action.id)).toMatchObject({ status: 'done', undo: null })
    const r = await undo(me, made.json.action.id)
    expect(r.status).toBe(409)
    expect(r.json).toEqual({ error: 'This cannot be undone.', code: 'ACTION_NO_UNDO' })
    expect(undoRan).not.toHaveBeenCalled()
    expect(await row(made.json.action.id)).toMatchObject({ status: 'done', undoneAt: null })
  })

  it('a throw before commit puts the card back and leaves the answer', async () => {
    const { id, checkInId } = await doneCard(me)
    failOnce('AppState', 'updateMany', () => true, dbError('P2002'))
    const r = await undo(me, id)
    expect(r.status).toBe(500)
    expect(r.json.code).toBe('ACTION_FAILED')
    expect(await row(id)).toMatchObject({ status: 'done', undoneAt: null })
    expect(await checkIn(checkInId)).toMatchObject({ response: 'Done as planned' })
    expect((await undo(me, id)).status).toBe(200)
  })

  it('a throw it cannot place reads unknown and is not offered again', async () => {
    const { id } = await doneCard(me)
    failOnce('AppState', 'updateMany', () => true, new Error('Connection terminated unexpectedly'))
    const r = await undo(me, id)
    expect(r.status).toBe(500)
    expect(r.json.code).toBe('ACTION_UNKNOWN')
    expect((await row(id)).status).toBe('unknown')
    expect((await audits(id)).at(-1)).toMatchObject({ action: 'loopy action undo unknown', parsed: { before: { Answer: 'Done as planned' }, after: { Answer: 'Not recorded' } } })
    expect((await undo(me, id)).json).toMatchObject({ code: 'ACTION_ALREADY_DECIDED', outcome: { status: 'unknown' } })
  })

  it('undone but the card could not be marked: unknown, and the answer stays cleared', async () => {
    const { id, checkInId } = await doneCard(me)
    failOnce('PendingAction', 'update', (args) => args.data.status === 'undone', dbError('P2002'))
    const r = await undo(me, id)
    expect(r.status).toBe(500)
    expect(r.json.code).toBe('ACTION_UNKNOWN')
    expect((await row(id)).status).toBe('unknown')
    expect(await checkIn(checkInId)).toMatchObject({ response: null })
  })

  it('a throw after the undo committed keeps it undone', async () => {
    const { id, checkInId } = await doneCard(me)
    failOnce('AuditLog', 'create', (args) => args.data.action === 'undo check-in', dbError('P2002'))
    const r = await undo(me, id)
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ action: { status: 'undone' }, followUpFailed: true })
    expect(await row(id)).toMatchObject({ status: 'undone', result: { followUpFailed: true } })
    expect(await checkIn(checkInId)).toMatchObject({ response: null })
  })

  it('a row undoing refuses a second undo; over two minutes it reads as unknown', async () => {
    const { id } = await doneCard(me)
    await app.db.pendingAction.update({ where: { id }, data: { status: 'undoing', undoneAt: new Date() } })
    expect((await undo(me, id)).json.code).toBe('ACTION_RUNNING')
    await app.db.pendingAction.update({ where: { id }, data: { undoneAt: new Date(Date.now() - 2 * 60_000 - 1000) } })
    expect((await shown(me, id))?.status).toBe('unknown')
    expect((await undo(me, id)).json).toMatchObject({ code: 'ACTION_ALREADY_DECIDED', outcome: { status: 'unknown' } })
  })
})

describe('what the card shows (F18, F6)', () => {
  it('asks its question, links its form, and says when recording now will be marked late', async () => {
    const me = await session()
    const due = (await me.get('/api/check-ins')).json.due as { id: number; lateIfNow: boolean; intervention: { id: string } }[]
    const open = await app.db.checkIn.findMany({ where: { id: { in: due.map((c) => c.id) }, intervention: { stoppedDate: null } }, select: { id: true } })
    for (const lateIfNow of [true, false]) {
      const row = due.find((c) => c.lateIfNow === lateIfNow && open.some((o) => o.id === c.id))
      expect(row, `a free row with lateIfNow ${lateIfNow}`).toBeTruthy()
      const a = await card(me, row!.id)
      const preview = a.preview as { question: string; form: string; notes: string[] }
      expect(preview.question).toBe('Record this check-in?')
      expect(preview.form).toBe(`/check-ins?intervention=${row!.intervention.id}`)
      expect(preview.notes).toEqual(lateIfNow ? ['Counts, but marked late: more than 7 days past due.'] : [])
      await cancel(me, a.id)
    }
  })
})

describe('a card reopened with its conversation (F18)', () => {
  /** A stored turn carrying the card, as slice SM will write it. */
  async function storedTurn(owner: Client, actionId: string) {
    const conversationId = randomUUID()
    const { user } = (await owner.get('/api/auth/me')).json as { user: { id: number } }
    const answer = JSON.stringify({ answerType: 'general', restatement: null, explanation: 'Here is a card.', checkStatus: 'passed', proposal: { actionId, kind: 'check-in.record', targetTeams: ['C'], preview: { title: 'A card', question: 'A card?', form: null, rows: [], notes: [] } } })
    await app.db.agentQuery.create({ data: { userId: user.id, conversationId, question: 'Record it?', answerType: 'general', answer, model: 'fake-model', toolsCalled: '[]', latencyMs: 1, cacheKey: `card-${conversationId}`, checkStatus: 'passed' } })
    return conversationId
  }
  const reopened = async (c: Client, conversationId: string) => (await c.get(`/api/ask/history?conversationId=${conversationId}`)).json.turns[0].proposal as { outcome: { status: string; message: string | null } }

  it('says how a confirmed card ended, in a later session of the same account too', async () => {
    const me = await session()
    const checkInId = take()
    const a = await card(me, checkInId)
    expect((await confirm(me, a.id)).status).toBe(200)
    const id = await storedTurn(me, a.id)
    expect((await reopened(me, id)).outcome).toEqual({ status: 'done', message: expect.stringMatching(/^Recorded/) })
    expect((await reopened(await session(), id)).outcome.status).toBe('done')
    // Undone, it can serve the tests after this one.
    expect((await undo(me, a.id)).status).toBe(200)
    expect((await reopened(me, id)).outcome.status).toBe('undone')
    free.push(checkInId)
  })

  it('reads a card past its time as expired, and one whose row is gone too', async () => {
    const me = await session()
    const a = await card(me, free[0])
    await app.db.pendingAction.update({ where: { id: a.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await reopened(me, await storedTurn(me, a.id))).outcome).toEqual({ status: 'expired', message: null })
    expect((await reopened(me, await storedTurn(me, randomUUID()))).outcome).toEqual({ status: 'expired', message: null })
  })

  it("is never another account's outcome", async () => {
    const me = await session()
    const a = await card(me, free[0])
    const theirs = await storedTurn(manager, a.id)
    expect((await reopened(manager, theirs)).outcome.status).toBe('expired')
  })
})


describe('the list', () => {
  it('shows this session’s cards with a whitelisted shape, and hides any whose team left the current scope', async () => {
    const me = await session()
    const a = await card(me, take())
    const all = await me.get('/api/ask/actions')
    expect(all.status).toBe(200)
    expect(Object.keys(all.json.actions[0]).sort()).toEqual(['canUndo', 'createdAt', 'decidedAt', 'expiresAt', 'id', 'kind', 'open', 'preview', 'status', 'undoneAt'])
    expect(all.text).not.toContain('checkInId')
    await app.db.pendingAction.update({ where: { id: a.id }, data: { targetTeams: ['C', 'NOT-IN-SCOPE'] } })
    expect((await list(me)).map((x) => x.id)).not.toContain(a.id)
  })

  it('takes a stored card’s state, label and tier rows out while a reviewer mode is on', async () => {
    const me = await session()
    const a = await card(me, take())
    const rows = ['Answer', 'State', 'Label', 'Tier'].map((label) => ({ label, before: 'x', after: 'y' }))
    await app.db.pendingAction.update({ where: { id: a.id }, data: { preview: { title: 'A card', rows, notes: [] } } })
    const labels = async () => ((await shown(me, a.id)) as unknown as { preview: { rows: { label: string }[] } }).preview.rows.map((r) => r.label)
    expect(await labels()).toEqual(['Answer', 'State', 'Label', 'Tier'])
    try {
      await app.db.appState.update({ where: { id: 1 }, data: { pauseVerdicts: true } })
      expect(await labels()).toEqual(['Answer'])
      await app.db.appState.update({ where: { id: 1 }, data: { pauseVerdicts: false, limitToDescriptions: true } })
      expect(await labels()).toEqual(['Answer'])
    } finally {
      await app.db.appState.update({ where: { id: 1 }, data: { pauseVerdicts: false, limitToDescriptions: false } })
    }
  })
})

describe('a reset or a new quarter (the epoch)', () => {
  let second: Awaited<ReturnType<typeof startApp>>
  let me: Client
  let admin: Client
  beforeAll(async () => {
    second = await startApp({ wrapDb })
    me = await second.as(EMAIL.hrbp)
    admin = await second.as(EMAIL.admin)
  })
  afterAll(async () => second?.close())

  const due = async () => (await me.get('/api/check-ins')).json.due as { id: number }[]
  const postCard = async (id: number) => {
    const r = await me.post('/api/ask/actions', { kind: 'check-in.record', input: { checkInId: id, response: 'Done as planned' } })
    expect(r.status, r.text).toBe(201)
    return r.json.action.id as string
  }
  const cardRow = (id: string) => second.db.pendingAction.findUniqueOrThrow({ where: { id } })

  async function pendingAndDone() {
    const [one, two] = await due()
    const pendingId = await postCard(one.id)
    const doneId = await postCard(two.id)
    expect((await me.post(`/api/ask/actions/${doneId}/confirm`)).status).toBe(200)
    return { pendingId, doneId }
  }
  /** X1: a reset took the done card's change away, so it reads as reset, never saved; after a quarter add it stands, with no Undo. */
  async function expectVoid({ pendingId, doneId }: { pendingId: string; doneId: string }, after: 'reset' | 'quarter') {
    const cards = (await me.get('/api/ask/actions')).json.actions as { id: string; status: string; canUndo: boolean }[]
    expect(cards.find((c) => c.id === pendingId)?.status).toBe('expired')
    expect(cards.find((c) => c.id === doneId)).toMatchObject({ status: after === 'reset' ? 'reset' : 'done', canUndo: false })
    const confirmed = await me.post(`/api/ask/actions/${pendingId}/confirm`)
    expect(confirmed.status).toBe(410)
    expect(confirmed.json.code).toBe('ACTION_EXPIRED')
    expect((await me.post(`/api/ask/actions/${pendingId}/cancel`)).status).toBe(410)
    const undone = await me.post(`/api/ask/actions/${doneId}/undo`)
    expect(undone.status).toBe(410)
    expect(undone.json).toEqual(
      after === 'reset'
        ? { error: ACTION_TEXT.reset, code: 'ACTION_RESET' }
        : { error: ACTION_TEXT.undoClosed, code: 'ACTION_UNDO_CLOSED', nextStep: ACTIONS.get('check-in.record')!.nextStep },
    )
    expect((await cardRow(pendingId)).status).toBe('pending')
    expect(await cardRow(doneId)).toMatchObject({ status: 'done', undoneAt: null })
  }

  it('a reset voids pending cards, and a done card reads as removed by the reset with no Undo', async () => {
    const cards = await pendingAndDone()
    expect((await admin.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
    await expectVoid(cards, 'reset')
    // A quarter added after the reset leaves the card reset: its change is gone either way.
    expect((await admin.post('/api/admin/quarters/next')).status).toBe(200)
    expect(((await me.get('/api/ask/actions')).json.actions as { id: string; status: string }[]).find((c) => c.id === cards.doneId)?.status).toBe('reset')
  })

  it('a new quarter voids pending cards and takes Undo away from a done card, which stands', async () => {
    const cards = await pendingAndDone()
    expect((await admin.post('/api/admin/quarters/next')).status).toBe(200)
    await expectVoid(cards, 'quarter')
  })

  const appState = () => second.db.appState.findUniqueOrThrow({ where: { id: 1 } })
  const checkInRow = (id: number) => second.db.checkIn.findUniqueOrThrow({ where: { id } })
  const resetDemo = async () => expect((await admin.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
  const nextQuarter = async () => expect((await admin.post('/api/admin/quarters/next')).status).toBe(200)
  /**
   * Lands a reset or new quarter after the claim, at the service's first read of the check-in, before its transaction: a
   * write's transaction takes the lock a reset and an add take before anything else, so neither can land inside it (server-2).
   */
  const landAtWrite = (checkInId: number, land: () => Promise<unknown>) => {
    const landed = { done: false, revision: -1 }
    hook = async (m, o, args) => {
      if (m !== 'CheckIn' || o !== 'findUnique' || args.where?.id !== checkInId) return
      hook = null
      await land()
      landed.revision = (await appState()).dataRevision
      landed.done = true
    }
    return landed
  }
  async function expectNotExecuted(cardId: string, checkInId: number, landed: { done: boolean; revision: number }, r: { status: number; text: string; json: any }) {
    expect(landed.done).toBe(true)
    expect(r.status, r.text).toBe(409)
    expect(r.json).toMatchObject({ code: 'ACTION_CHANGED', error: ACTION_TEXT.changed, nextStep: expect.any(String) })
    expect(await cardRow(cardId)).toMatchObject({ status: 'failed', result: { message: ACTION_TEXT.changed } })
    expect((await appState()).dataRevision).toBe(landed.revision)
    // Zero either way: a reset's new rows have new ids, so the card's id is gone.
    expect(await second.db.checkIn.count({ where: { id: checkInId, recordedDate: { not: null } } })).toBe(0)
  }

  it('a new quarter landing between Confirm’s claim and the write executes nothing', async () => {
    await resetDemo()
    const [one] = await due()
    const id = await postCard(one.id)
    const landed = landAtWrite(one.id, nextQuarter)
    await expectNotExecuted(id, one.id, landed, await me.post(`/api/ask/actions/${id}/confirm`))
  })

  it('a reset landing between Confirm’s claim and the write executes nothing', async () => {
    await resetDemo()
    const [one] = await due()
    const id = await postCard(one.id)
    const landed = landAtWrite(one.id, resetDemo)
    await expectNotExecuted(id, one.id, landed, await me.post(`/api/ask/actions/${id}/confirm`))
  })

  it('a new quarter landing between Undo’s claim and the write takes nothing back, and the card stays done', async () => {
    await resetDemo()
    const [one] = await due()
    const id = await postCard(one.id)
    expect((await me.post(`/api/ask/actions/${id}/confirm`)).status).toBe(200)
    const saved = await checkInRow(one.id)
    const changes = await second.db.interventionChange.count()
    const landed = landAtWrite(one.id, nextQuarter)
    const r = await me.post(`/api/ask/actions/${id}/undo`)
    expect(landed.done).toBe(true)
    expect(r.status, r.text).toBe(409)
    expect(r.json.code).toBe('ACTION_CHANGED')
    expect(await cardRow(id)).toMatchObject({ status: 'done', undoneAt: null })
    expect(await checkInRow(one.id)).toMatchObject({ recordedDate: saved.recordedDate, response: saved.response, recordedById: saved.recordedById })
    expect(await second.db.interventionChange.count()).toBe(changes)
  })

  it('a check-in saved while a reset runs goes first or waits, and neither is aborted as a deadlock (server-2)', async () => {
    await resetDemo()
    const [one] = await due()
    // The save holds once its row is written, uncommitted; the reset is sent then, and the save goes on 1.5 s later,
    // past PostgreSQL's one-second deadlock check.
    let held!: () => void
    let release!: () => void
    const holding = new Promise<void>((r) => (held = r))
    const released = new Promise<void>((r) => (release = r))
    afterRead = async (m, o, args) => {
      if (m !== 'CheckIn' || o !== 'updateMany' || args.where?.id !== one.id) return
      afterRead = null
      held()
      await released
    }
    const saved = me.post(`/api/check-ins/${one.id}`, { response: 'Done as planned' })
    await holding
    const reset = admin.post('/api/admin/reset', { confirm: 'RESET' })
    await new Promise((r) => setTimeout(r, 1500))
    release()
    const [s1, r1] = await Promise.all([saved, reset])
    expect([s1.status, r1.status], `${s1.text} ${r1.text}`).toEqual([200, 200])
  })
})
