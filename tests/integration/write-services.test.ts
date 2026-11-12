// The write services behind the routes (S1a): a dry run runs every check and writes nothing, `committed` fires only once
// the transaction has committed, `from` refuses a value that changed, and the data revision moves in the write's own
// transaction, on the service and on the routes.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { addDays } from '../../shared/dates'
import { BANNED_PHRASES, OWNERS } from '../../shared/domain'
import { loadAuthUser, type AuthUser } from '../../server/auth'
import type { Db } from '../../server/db'
import { editSummary, requestSummary } from '../../server/routes/summaries'
import { addMenuOption, categorizeIntervention, categorizeUndo, correctEntries, correctIntervention, editMenuOption, logIntervention, recordCheckIn, removeLoggedIntervention, stopIntervention, undoCheckIn, undoCorrect, undoStop } from '../../server/routes/write'
import { EpochMoved } from '../../server/services/data'
import { reminderCandidates, resendReminders } from '../../server/services/reminders'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm } from '../helpers/fake-llm'

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: AuthUser
let client: Client
let today: string
let team: string
let team2: string
let failBump = false
const llm = new FakeLlm()

beforeAll(async () => {
  app = await startApp({
    llm,
    cfg: { aiRateLimitPerMinute: 1_000 },
    wrapDb: (db) =>
      db.$extends({
        query: {
          appState: {
            async update({ args, query }) {
              if (failBump) throw new Error('bump failed')
              return query(args)
            },
          },
        },
      }) as unknown as Db,
  })
  const account = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })
  hrbp = (await loadAuthUser(app.db, account.id, 'hrbp'))!
  client = await app.as(EMAIL.hrbp)
  today = (await app.services.data.state()).currentDate
  ;[team, team2] = [...(await app.services.scope(hrbp)).teamIds].sort()
})
afterAll(async () => app?.close())

const s = () => app.services
const revision = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
/** Everything a service writes, so a dry run can be shown to leave it all as it was. */
const everything = async () =>
  JSON.stringify([
    await app.db.intervention.findMany({ orderBy: { id: 'asc' } }),
    await app.db.checkIn.findMany({ orderBy: { id: 'asc' } }),
    await app.db.interventionChange.count(),
    await app.db.menuOption.findMany({ orderBy: { id: 'asc' } }),
    await app.db.leadershipSummary.findMany({ orderBy: { id: 'asc' } }),
    await app.db.auditLog.count(),
    await app.db.notification.count(),
    await app.db.appState.findUniqueOrThrow({ where: { id: 1 } }),
  ])

let serial = 0
/** A log body no earlier one duplicates: each start date is used once. */
const logBody = (over: Record<string, unknown> = {}) => ({ teamIds: [team], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: addDays(today, -14 - ++serial), owner: OWNERS[0], checkInWeeks: 2, ...over })
async function logged(over: Record<string, unknown> = {}) {
  const r: any = await logIntervention(s(), hrbp, logBody(over))
  expect(r.status).toBe(201)
  return r.body.created[0].id as string
}
const entry = (id: string) => app.db.intervention.findUniqueOrThrow({ where: { id } })
/** The entry's first check-in, the one already due. */
const firstCheckIn = (id: string) => app.db.checkIn.findFirstOrThrow({ where: { interventionId: id }, orderBy: { number: 'asc' } })
const otherEntry = () => logged({ type: 'Other', otherName: `Lunch circle ${serial}`, focusItem: 'Q07', outcome: 'turnover' })
const menuOption = (over: Record<string, unknown> = {}) => ({ type: `Team huddle ${++serial}`, description: 'A short weekly huddle.', definitionOfDone: 'The huddle happens every week.', focusItem: 'Q07', outcome: 'csat', ...over })
async function addedOption() {
  const r: any = await addMenuOption(s(), hrbp, menuOption())
  expect(r.status).toBe(201)
  return r.body as { id: number; type: string; description: string }
}
async function draft() {
  const r: any = await requestSummary(s(), hrbp, {}, false)
  expect(r.status).toBe(201)
  return { id: r.body.id as number, wording: r.body.wording as Record<string, string> }
}
const NEW_CLOSING = 'Managers decide what to do next, using these results in their reviews.'
const summaryRow = (id: number) => app.db.leadershipSummary.findUniqueOrThrow({ where: { id } })

interface Case {
  name: string
  prepare(): Promise<any>
  call(c: any, opts: any): Promise<any>
  before(c: any): Record<string, unknown>
  /** Read outside any transaction, so it is true only once the write has committed. */
  written(c: any): Promise<boolean>
  undo?(c: any): unknown
  /** False for a service only a confirmed card's Undo calls, which plans nothing first. */
  dryRun?: false
}

const CASES: Case[] = [
  {
    name: 'logIntervention',
    prepare: async () => ({ body: logBody() }),
    call: (c, opts) => logIntervention(s(), hrbp, c.body, opts),
    before: () => ({}),
    written: async (c) => (await app.db.intervention.count({ where: { teamId: team, startDate: c.body.startDate } })) === 1,
    undo: () => ({ ids: [expect.stringMatching(/^IL-/)], loggedDate: today }),
  },
  {
    name: 'correctIntervention',
    prepare: async () => ({ id: await logged() }),
    call: (c, opts) => correctIntervention(s(), hrbp, c.id, { checkInWeeks: 3 }, opts),
    before: () => ({ checkInWeeks: 2 }),
    written: async (c) => (await entry(c.id)).checkInWeeks === 3,
    // lastChange (S7b): the history's newest step, which Change it back requires to stay the newest.
    undo: (c) => ({ id: c.id, appDate: today, restore: { checkInWeeks: 2 }, applied: { checkInWeeks: 3 }, schedule: { removed: expect.arrayContaining([expect.objectContaining({ number: 1 })]), rebuiltAfter: 0 }, lastChange: expect.any(Number) }),
  },
  {
    name: 'stopIntervention',
    prepare: async () => ({ id: await logged() }),
    call: (c, opts) => stopIntervention(s(), hrbp, c.id, {}, opts),
    before: () => ({ stoppedDate: null }),
    written: async (c) => (await entry(c.id)).stoppedDate === today,
  },
  {
    name: 'categorizeIntervention',
    prepare: async () => ({ id: await otherEntry() }),
    call: (c, opts) => categorizeIntervention(s(), hrbp, c.id, { category: 'Coaching' }, opts),
    before: () => ({ playbookCategory: null }),
    written: async (c) => (await entry(c.id)).playbookCategory === 'Coaching',
    undo: () => ({ changeId: expect.any(Number) }),
  },
  {
    name: 'categorizeUndo',
    prepare: async () => {
      const id = await otherEntry()
      await categorizeIntervention(s(), hrbp, id, { category: 'Coaching' })
      return { id }
    },
    call: (c, opts) => categorizeUndo(s(), hrbp, c.id, {}, opts),
    before: () => ({ playbookCategory: 'Coaching' }),
    written: async (c) => (await entry(c.id)).playbookCategory === null,
  },
  {
    name: 'recordCheckIn',
    prepare: async () => ({ checkIn: await firstCheckIn(await logged()) }),
    call: (c, opts) => recordCheckIn(s(), hrbp, c.checkIn.id, { response: 'Partly done' }, opts),
    before: () => ({ recordedDate: null, response: null, recordedById: null }),
    written: async (c) => (await app.db.checkIn.findUniqueOrThrow({ where: { id: c.checkIn.id } })).response === 'Partly done',
    undo: (c) => ({ id: c.checkIn.id, recordedById: hrbp.id }),
  },
  {
    name: 'undoCheckIn',
    prepare: async () => {
      const checkIn = await firstCheckIn(await logged())
      await recordCheckIn(s(), hrbp, checkIn.id, { response: 'Not done' })
      return { checkIn }
    },
    call: (c, opts) => undoCheckIn(s(), hrbp, c.checkIn.id, opts),
    before: () => ({ recordedDate: today, response: 'Not done', recordedById: hrbp.id }),
    written: async (c) => (await app.db.checkIn.findUniqueOrThrow({ where: { id: c.checkIn.id } })).response === null,
    undo: () => ({ response: 'Not done' }),
  },
  {
    name: 'addMenuOption',
    prepare: async () => ({ body: menuOption() }),
    call: (c, opts) => addMenuOption(s(), hrbp, c.body, opts),
    before: () => ({}),
    written: async (c) => (await app.db.menuOption.count({ where: { type: c.body.type } })) === 1,
  },
  {
    name: 'editMenuOption',
    prepare: async () => ({ option: await addedOption() }),
    call: (c, opts) => editMenuOption(s(), hrbp, c.option.id, { description: 'A longer weekly huddle.' }, opts),
    before: (c) => ({ description: c.option.description }),
    written: async (c) => (await app.db.menuOption.findUniqueOrThrow({ where: { id: c.option.id } })).description === 'A longer weekly huddle.',
    undo: (c) => ({ id: c.option.id, input: { description: c.option.description }, from: { description: 'A longer weekly huddle.' } }),
  },
  {
    name: 'requestSummary',
    prepare: async () => ({ count: await app.db.leadershipSummary.count() }),
    call: (_c, opts) => requestSummary(s(), hrbp, {}, false, opts),
    before: () => ({}),
    written: async (c) => (await app.db.leadershipSummary.count()) === c.count + 1,
  },
  {
    name: 'editSummary',
    prepare: async () => {
      const d = await draft()
      const row = await summaryRow(d.id)
      return { ...d, stored: row.wording, next: { wording: { ...d.wording, closing: NEW_CLOSING } } }
    },
    call: (c, opts) => editSummary(s(), hrbp, c.id, c.next, opts),
    before: (c) => ({ wording: c.stored }),
    written: async (c) => (JSON.parse((await summaryRow(c.id)).wording) as Record<string, string>).closing === NEW_CLOSING,
    undo: (c) => ({ id: c.id, input: { wording: c.wording }, from: { wording: JSON.stringify(c.next.wording) } }),
  },
  // gap-6: the services added with Loopy's cards.
  {
    name: 'undoStop',
    prepare: async () => {
      const id = await logged()
      expect((await stopIntervention(s(), hrbp, id, {})).ok).toBe(true)
      return { id }
    },
    call: (c, opts) => undoStop(s(), hrbp, c.id, opts),
    before: () => ({ stoppedDate: today }),
    written: async (c) => (await entry(c.id)).stoppedDate === null,
  },
  {
    name: 'removeLoggedIntervention',
    prepare: async () => ({ id: await logged() }),
    call: (c, opts) => removeLoggedIntervention(s(), hrbp, { ids: [c.id] }, opts),
    before: () => ({ removedDate: null }),
    written: async (c) => (await entry(c.id)).removedDate === today,
  },
  {
    name: 'correctEntries over two entries of one log',
    prepare: async () => {
      const r: any = await logIntervention(s(), hrbp, logBody({ teamIds: [team, team2] }))
      expect(r.status).toBe(201)
      return { ids: r.body.created.map((x: { id: string }) => x.id) as string[] }
    },
    call: (c, opts) => correctEntries(s(), hrbp, c.ids, { checkInWeeks: 3 }, opts),
    before: () => ({ checkInWeeks: 2 }),
    written: async (c) => (await Promise.all(c.ids.map((id: string) => entry(id)))).every((e) => e.checkInWeeks === 3),
    undo: (c) => c.ids.map((id: string) => expect.objectContaining({ id, appDate: today, restore: { checkInWeeks: 2 }, applied: { checkInWeeks: 3 } })),
  },
  {
    name: 'undoCorrect',
    prepare: async () => {
      const id = await logged()
      let undos: unknown = null
      expect((await correctEntries(s(), hrbp, [id], { checkInWeeks: 3 }, { committed: async (u) => void (undos = u) })).ok).toBe(true)
      return { id, undos }
    },
    call: (c, opts) => undoCorrect(s(), hrbp, c.undos, opts),
    before: () => ({}),
    written: async (c) => (await entry(c.id)).checkInWeeks === 2,
    dryRun: false,
  },
]

describe.each(CASES)('$name', (t) => {
  if (t.dryRun !== false)
  it('dry run: writes nothing, and returns the values as they stand', async () => {
    const c = await t.prepare()
    const committed = vi.fn(async () => {})
    const was = await everything()
    const r = await t.call(c, { dryRun: true, committed })
    expect(r).toMatchObject({ ok: true, status: 200, body: null })
    expect(r.plan.before).toEqual(t.before(c))
    expect(r.plan.after).toBeDefined()
    expect(committed).not.toHaveBeenCalled()
    expect(await everything()).toBe(was)
  })

  it('committed: fires once, after the commit and before the audit row, and the revision moves by one', async () => {
    const c = await t.prepare()
    const auditsBefore = await app.db.auditLog.count()
    const revisionBefore = await revision()
    const seen: { undo: unknown; written: boolean; audits: number }[] = []
    const r = await t.call(c, { committed: async (undo: unknown) => void seen.push({ undo, written: await t.written(c), audits: await app.db.auditLog.count() }) })
    expect(r.ok).toBe(true)
    expect(seen).toHaveLength(1)
    expect(seen[0].written).toBe(true)
    expect(seen[0].audits).toBe(auditsBefore)
    expect(seen[0].undo).toEqual(t.undo ? t.undo(c) : null)
    expect(await revision()).toBe(revisionBefore + 1)
    expect(await app.db.auditLog.count()).toBeGreaterThan(auditsBefore)
  })

  it('a bump that fails takes the write back, and committed never fires', async () => {
    const c = await t.prepare()
    const committed = vi.fn(async () => {})
    failBump = true
    await expect(t.call(c, { committed })).rejects.toThrow('bump failed')
    failBump = false
    expect(committed).not.toHaveBeenCalled()
    expect(await t.written(c)).toBe(false)
  })
})

describe('resendReminders (gap-6): notices only, so no revision; a reset or an add since the claim sends nothing', () => {
  const sent = () => app.db.notification.count({ where: { kind: 'reminder' } })
  const input = async () => {
    const ids = (await reminderCandidates(s(), hrbp, [])).ids
    expect(ids.length).toBeGreaterThan(0)
    return { interventionIds: [ids[0]] }
  }

  it('dry run: writes nothing', async () => {
    const committed = vi.fn(async () => {})
    const was = await everything()
    const r: any = await resendReminders(s(), hrbp, await input(), { dryRun: true, committed })
    expect(r).toMatchObject({ ok: true, status: 200, body: null })
    expect(committed).not.toHaveBeenCalled()
    expect(await everything()).toBe(was)
  })

  it('a claim from before a reset or an add: throws under the lock, sends nothing, and committed never fires', async () => {
    const committed = vi.fn(async () => {})
    const { actionEpoch } = await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })
    const before = await sent()
    await expect(resendReminders(s(), hrbp, await input(), { epoch: actionEpoch - 1, committed })).rejects.toBeInstanceOf(EpochMoved)
    expect(committed).not.toHaveBeenCalled()
    expect(await sent()).toBe(before)
  })

  it('committed: fires once, after the notices are in and before the audit row; the revision stays', async () => {
    const auditsBefore = await app.db.auditLog.count()
    const revisionBefore = await revision()
    const before = await sent()
    const seen: { sent: number; audits: number }[] = []
    const r = await resendReminders(s(), hrbp, await input(), { committed: async () => void seen.push({ sent: await sent(), audits: await app.db.auditLog.count() }) })
    expect(r.ok).toBe(true)
    expect(seen).toHaveLength(1)
    expect(seen[0].sent).toBeGreaterThan(before)
    expect(seen[0].audits).toBe(auditsBefore)
    expect(await revision()).toBe(revisionBefore)
    expect(await app.db.auditLog.count()).toBeGreaterThan(auditsBefore)
  })
})

describe('a dry run stops at the same refusals', () => {
  it('reports a duplicate log, found inside the transaction', async () => {
    const body = logBody()
    await logIntervention(s(), hrbp, body)
    const was = await everything()
    expect(await logIntervention(s(), hrbp, body, { dryRun: true })).toMatchObject({ ok: false, status: 409, body: { code: 'DUPLICATE' } })
    expect(await everything()).toBe(was)
  })

  it('refuses a check-in already recorded and an entry outside the scope', async () => {
    const checkIn = await firstCheckIn(await logged())
    await recordCheckIn(s(), hrbp, checkIn.id, { response: 'Partly done' })
    expect(await recordCheckIn(s(), hrbp, checkIn.id, { response: 'Partly done' }, { dryRun: true })).toMatchObject({ ok: false, status: 409 })
    const manager = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.managerD } })
    const outside = (await loadAuthUser(app.db, manager.id))!
    const scope = await s().scope(outside)
    const other = await app.db.intervention.findFirstOrThrow({ where: { teamId: { notIn: [...scope.teamIds] } } })
    expect(await stopIntervention(s(), outside, other.id, {}, { dryRun: true })).toMatchObject({ ok: false, status: 403, body: { error: 'This intervention is outside your teams.' } })
  })

  it('a correction that changes nothing plans nothing and writes nothing', async () => {
    const id = await logged()
    const was = await everything()
    const r: any = await correctIntervention(s(), hrbp, id, { checkInWeeks: 2 }, { dryRun: true })
    expect(r.plan).toEqual({ before: { checkInWeeks: 2 }, after: { checkInWeeks: 2 } })
    expect(await everything()).toBe(was)
  })

  it('a correction that changes nothing still fires committed, with no undo', async () => {
    const id = await logged()
    const committed = vi.fn(async () => {})
    const r = await correctIntervention(s(), hrbp, id, { checkInWeeks: 2 }, { committed })
    expect(r).toMatchObject({ ok: true, body: { changed: 0 } })
    expect(committed.mock.calls).toEqual([[null]])
  })

  it('logIntervention: committed has fired before an engine read that fails after the commit', async () => {
    const body = logBody()
    const committed = vi.fn(async () => {})
    const engine = vi.spyOn(s().data, 'engine').mockRejectedValueOnce(new Error('engine failed'))
    await expect(logIntervention(s(), hrbp, body, { committed })).rejects.toThrow('engine failed')
    engine.mockRestore()
    expect(committed).toHaveBeenCalledTimes(1)
    expect(await app.db.intervention.count({ where: { teamId: team, startDate: body.startDate } })).toBe(1)
  })

  it('a summary dry run never calls the model', async () => {
    const calls = llm.calls.length
    const r = await requestSummary(s(), hrbp, {}, true, { dryRun: true })
    expect(r.ok).toBe(true)
    expect(llm.calls.length).toBe(calls)
  })
})

describe('from: the write refuses a value that changed, and saves one that still matches', () => {
  it('correctIntervention', async () => {
    const id = await logged()
    const committed = vi.fn(async () => {})
    const stale: any = await correctIntervention(s(), hrbp, id, { owner: OWNERS[1] }, { from: { owner: OWNERS[1] }, committed })
    expect(stale).toMatchObject({ ok: false, status: 409, body: { error: expect.stringContaining('changed meanwhile') } })
    for (const p of BANNED_PHRASES) expect(stale.body.error).not.toMatch(new RegExp(`\\b${p}\\b`, 'i'))
    expect(committed).not.toHaveBeenCalled()
    expect((await entry(id)).owner).toBe(OWNERS[0])
    expect((await correctIntervention(s(), hrbp, id, { owner: OWNERS[1] }, { from: { owner: OWNERS[0] }, committed })).ok).toBe(true)
    expect(committed).toHaveBeenCalledTimes(1)
    expect((await entry(id)).owner).toBe(OWNERS[1])
  })

  it('categorizeIntervention', async () => {
    const id = await otherEntry()
    const committed = vi.fn(async () => {})
    expect(await categorizeIntervention(s(), hrbp, id, { category: 'Coaching' }, { from: { playbookCategory: 'Recognition routine' }, committed })).toMatchObject({ ok: false, status: 409 })
    expect(committed).not.toHaveBeenCalled()
    expect((await entry(id)).playbookCategory).toBeNull()
    expect((await categorizeIntervention(s(), hrbp, id, { category: 'Coaching' }, { from: { playbookCategory: null }, committed })).ok).toBe(true)
    expect(committed).toHaveBeenCalledTimes(1)
  })

  it('editMenuOption, including the undo it returns', async () => {
    const option = await addedOption()
    const committed = vi.fn(async () => {})
    const edit = { description: 'A longer weekly huddle.' }
    expect(await editMenuOption(s(), hrbp, option.id, edit, { from: { description: 'Someone else wrote this.' }, committed })).toMatchObject({ ok: false, status: 409 })
    expect(committed).not.toHaveBeenCalled()
    const r: any = await editMenuOption(s(), hrbp, option.id, edit, { from: { description: option.description }, committed })
    expect(r.ok).toBe(true)
    const back: any = await editMenuOption(s(), hrbp, option.id, r.undo.input, { from: r.undo.from })
    expect(back.body.description).toBe(option.description)
  })

  it('editSummary, including the undo it returns', async () => {
    const d = await draft()
    const committed = vi.fn(async () => {})
    const next = { wording: { ...d.wording, closing: NEW_CLOSING } }
    expect(await editSummary(s(), hrbp, d.id, next, { from: { wording: '{}' }, committed })).toMatchObject({ ok: false, status: 409, body: { error: 'This summary changed while it was checked. Reload it and try again.' } })
    expect(committed).not.toHaveBeenCalled()
    const stored = (await summaryRow(d.id)).wording
    const r: any = await editSummary(s(), hrbp, d.id, next, { from: { wording: stored }, committed })
    expect(r.ok).toBe(true)
    const back: any = await editSummary(s(), hrbp, d.id, r.undo.input, { from: r.undo.from })
    expect(back.ok).toBe(true)
    expect((await summaryRow(d.id)).wording).toBe(stored)
  })
})

describe('the routes move the data revision in the write’s own transaction', () => {
  const ROUTES: [string, () => Promise<{ send: () => Promise<{ status: number }>; changed: () => Promise<boolean> }>][] = [
    [
      'POST /check-ins/:id',
      async () => {
        const checkIn = await firstCheckIn(await logged())
        return { send: () => client.post(`/api/check-ins/${checkIn.id}`, { response: 'Done as planned' }), changed: async () => (await app.db.checkIn.findUniqueOrThrow({ where: { id: checkIn.id } })).response !== null }
      },
    ],
    [
      'POST /menu',
      async () => {
        const body = menuOption()
        return { send: () => client.post('/api/menu', body), changed: async () => (await app.db.menuOption.count({ where: { type: body.type } })) === 1 }
      },
    ],
    [
      'PATCH /menu/:id',
      async () => {
        const option = await addedOption()
        return { send: () => client.patch(`/api/menu/${option.id}`, { description: 'Retold in the route test.' }), changed: async () => (await app.db.menuOption.findUniqueOrThrow({ where: { id: option.id } })).description === 'Retold in the route test.' }
      },
    ],
    [
      'POST /summaries',
      async () => {
        const count = await app.db.leadershipSummary.count()
        return { send: () => client.post('/api/summaries', {}), changed: async () => (await app.db.leadershipSummary.count()) === count + 1 }
      },
    ],
    [
      'PATCH /summaries/:id',
      async () => {
        const d = await draft()
        return { send: () => client.patch(`/api/summaries/${d.id}`, { wording: { ...d.wording, closing: NEW_CLOSING } }), changed: async () => (JSON.parse((await summaryRow(d.id)).wording) as Record<string, string>).closing === NEW_CLOSING }
      },
    ],
    [
      'POST /summaries/:id/approve',
      async () => {
        const d = await draft()
        return { send: () => client.post(`/api/summaries/${d.id}/approve`, {}), changed: async () => (await summaryRow(d.id)).status === 'Approved' }
      },
    ],
  ]

  it.each(ROUTES)('%s', async (_name, setup) => {
    const t = await setup()
    failBump = true
    const failed = await t.send()
    failBump = false
    expect(failed.status).toBe(500)
    expect(await t.changed()).toBe(false)
    const before = await revision()
    expect((await t.send()).status).toBeLessThan(300)
    expect(await t.changed()).toBe(true)
    expect(await revision()).toBe(before + 1)
  })
})
