// Slice S7b: correct by sentence with Change it back (H2), and undo a stop saved today (H4). A correction is a card the
// model proposes and code builds from the asker's own words; Confirm saves it as the Correct panel does, and Change it
// back puts the earlier values and re-planned check-ins back while nothing has moved since. A stop saved in the app today
// can be undone on its route or through Loopy, restoring exactly the check-ins it removed. Scripted model only. Each new
// guard's test was seen failing with the guard off (D176).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { CORRECT_TEXT, HANDOFF_TEXT, PROPOSE_TEXT } from '../../server/agent/actions'
import { ACTION_TEXT } from '../../server/agent/pending'
import type { Db } from '../../server/db'
import { CHANGE_BACK_TEXT, STOP_UNDO_TEXT } from '../../server/routes/write'
import { seedExampleSummary } from '../../server/services/seed'
import { lockNote } from '../../shared/corrections'
import { addDays } from '../../shared/dates'
import { NAME_REFUSALS } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { twoArrivals } from '../helpers/barrier'
import { defaultScript, FakeLlm, final, reply, toolCall, type Script } from '../helpers/fake-llm'

const TODAY = '2026-10-26'
type Hook = (model: string, operation: string, args: any) => Promise<void>
/** Runs once a query has returned, so a test can land a request between a service's reads and its write. */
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

let script: Script = defaultScript
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
/** The demo account (HR business partner of every site) and a manager of Mortgage Servicing and Deposit Account Services. */
let hrbp: Client
let manager: Client
beforeAll(async () => {
  app = await startApp({ llm, wrapDb, cfg: { aiRateLimitPerMinute: 500 } })
  hrbp = await app.as(EMAIL.hrbp)
  manager = await app.as(EMAIL.manager)
})
afterEach(() => {
  script = defaultScript
  afterRead = null
})
afterAll(async () => app?.close())

/** A turn whose first round calls `tools`, then answers `answer`; the review passes. */
function scripted(tools: [string, Record<string, unknown>][], answer: Record<string, unknown> = { answer_type: 'general', explanation: 'Here is a card.' }): Script {
  return async (req) => {
    if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
    if (!req.tools?.length) return reply([], 'Rewritten explanation.')
    if (tools.length && !req.messages.some((m) => m.role === 'tool')) return reply(tools.map(([n, a]) => toolCall(n, a)))
    return reply([toolCall('final_answer', final(answer))])
  }
}
const correction = (id: string, fields: Record<string, unknown>): [string, Record<string, unknown>] => ['propose_correction', { intervention_id: id, whole_log: false, start_date: null, check_in_weeks: null, owner: null, other_name: null, ...fields }]

/** Each log its own start, from October 25 back, so no two plans are the same. */
let back = 1
async function logged(c: Client, over: Record<string, unknown> = {}) {
  const startDate = addDays(TODAY, -back++)
  const r = await c.post('/api/interventions', { teamIds: ['G'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate, owner: 'Manager', checkInWeeks: 4, ...over })
  expect(r.status, r.text).toBe(201)
  return (r.json.created as { id: string }[]).map((x) => x.id)
}
const entry = (id: string) => app.db.intervention.findUniqueOrThrow({ where: { id } })
const checkIns = (id: string) => app.db.checkIn.findMany({ where: { interventionId: id }, orderBy: { number: 'asc' }, select: { number: true, dueDate: true, recordedDate: true } })
const kinds = async (id: string) => (await app.db.interventionChange.findMany({ where: { interventionId: id }, orderBy: { id: 'asc' } })).map((c) => c.kind)
const revision = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
const stop = async (c: Client, id: string, stoppedDate?: string) => expect((await c.post(`/api/interventions/${id}/stop`, stoppedDate ? { stoppedDate } : {})).status).toBe(200)
const undoStop = (c: Client, id: string) => c.post(`/api/interventions/${id}/stop/undo`)

async function card(c: Client, question: string, at?: string) {
  const r = await c.post('/api/ask', at ? { question, at } : { question })
  expect(r.status, r.text).toBe(200)
  expect(r.json.proposal, JSON.stringify(r.json)).toBeDefined()
  return r.json.proposal as { actionId: string; kind: string; targetTeams: string[]; preview: { title: string; question: string; form: string; rows: { label: string; before: string; after: string }[]; notes: string[] } }
}
async function noCard(c: Client, question: string) {
  const before = await app.db.pendingAction.count()
  const r = await c.post('/api/ask', { question })
  expect(r.status, r.text).toBe(200)
  expect(r.json.proposal).toBeUndefined()
  expect(await app.db.pendingAction.count()).toBe(before)
  return r.json
}
const act = (c: Client, id: string, what: 'confirm' | 'undo') => c.post(`/api/ask/actions/${id}/${what}`)

describe('H4: undoing a stop saved today', () => {
  it('restores exactly the check-ins the stop removed, keeps both steps in the history, bumps the revision and audits', async () => {
    const [id] = await logged(manager, { startDate: '2026-09-07', checkInWeeks: 2 })
    const before = await checkIns(id)
    // Stopped back on October 1: the check-ins due after it come off.
    await stop(manager, id, '2026-10-01')
    expect((await checkIns(id)).length).toBeLessThan(before.length)
    const rev = await revision()
    const r = await undoStop(manager, id)
    expect(r.status, r.text).toBe(200)
    expect(r.json.message).toBe(`Stop undone: Coaching on Deposit Account Services (${id}) runs again; its history shows both steps.`)
    expect((await entry(id)).stoppedDate).toBeNull()
    expect(await checkIns(id)).toEqual(before)
    expect(await kinds(id)).toEqual(['stop', 'unstop'])
    expect(await revision()).toBe(rev + 1)
    expect(await app.db.auditLog.count({ where: { action: 'undo stop intervention', target: id } })).toBe(1)
    // Running again, it can be stopped and undone again the same day.
    await stop(manager, id)
    expect((await undoStop(manager, id)).status).toBe(200)
    expect(await checkIns(id)).toEqual(before)
  })

  it('an entry from the original data stopped in the app today can be undone; one stopped in the original data cannot', async () => {
    // Its overdue check-ins come off with the stop, and come back with the undo.
    const before = await checkIns('IL-1050')
    await stop(hrbp, 'IL-1050', '2026-07-01')
    expect((await checkIns('IL-1050')).filter((c) => c.dueDate < TODAY && !c.recordedDate).length).toBeLessThan(before.filter((c) => c.dueDate < TODAY && !c.recordedDate).length)
    expect((await undoStop(hrbp, 'IL-1050')).status).toBe(200)
    expect(await checkIns('IL-1050')).toEqual(before)
    // IL-1055 (Auto Loan Servicing) came stopped with the original data, so it has no kept record.
    expect(await undoStop(hrbp, 'IL-1055')).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.noRecord } })
    expect(await undoStop(hrbp, 'IL-1050')).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.notStopped } })
  })

  it('two undos at once act once', async () => {
    const [id] = await logged(manager, { checkInWeeks: 2 })
    const before = await checkIns(id)
    await stop(manager, id)
    let second: Promise<{ status: number }> | null = null
    // The second undo runs whole between the first's reads and its write.
    afterRead = async (model, operation, args) => {
      if (model !== 'InterventionChange' || operation !== 'findFirst' || args?.where?.interventionId !== id) return
      afterRead = null
      second = undoStop(manager, id)
      await second
    }
    const first = await undoStop(manager, id)
    expect([first.status, (await second!).status].sort()).toEqual([200, 409])
    expect(first.json.error).toBe(STOP_UNDO_TEXT.changed)
    expect(await kinds(id)).toEqual(['stop', 'unstop'])
    expect(await checkIns(id)).toEqual(before)
  })

  it('an undo and a log of the same plan at the same instant: only one goes through (S8)', async () => {
    const plan = { startDate: '2026-10-07', type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover' }
    const [first] = await logged(manager, plan)
    await stop(manager, first)
    // Each holds right after its duplicate check until the other has made its own, so both would read "no running copy".
    const gate = twoArrivals(2000)
    afterRead = async (model, operation, args) => {
      if (model === 'Intervention' && operation === 'findMany' && args?.where?.startDate === plan.startDate && args?.where?.stoppedDate === null) await gate.arrive()
    }
    const [undo, log] = await Promise.all([undoStop(manager, first), manager.post('/api/interventions', { teamIds: ['G'], owner: 'Manager', checkInWeeks: 4, ...plan })])
    // Both checks run under the AppState lock, so the second waits for the first to commit and never meets it.
    expect(gate.met).toBe(false)
    expect([undo.status, log.status].sort(), `${undo.text} ${log.text}`).toContain(409)
    expect(await app.db.intervention.count({ where: { teamId: 'G', ...plan, stoppedDate: null, removedDate: null } })).toBe(1)
  })

  it('a summary of its unit approved after the undo read its checks, before its write, refuses it (S8)', async () => {
    const quarterId = (await app.db.quarter.findFirstOrThrow({ where: { loaded: true }, orderBy: { id: 'desc' } })).id
    const unitG = (await app.db.unit.findFirstOrThrow({ where: { teams: { some: { id: 'G' } } } })).name
    const draft = await app.db.leadershipSummary.create({ data: { quarterId, unitIds: JSON.stringify([unitG]), status: 'Draft', facts: '{}', wording: '{}', requestedById: 1 } })
    try {
      const [id] = await logged(manager)
      await stop(manager, id)
      // The approval commits as the undo starts its write.
      afterRead = async (model, operation, args) => {
        if (model !== 'Intervention' || operation !== 'updateMany' || args?.where?.id !== id || args?.data?.stoppedDate !== null) return
        afterRead = null
        await app.db.leadershipSummary.updateMany({ where: { id: draft.id, status: 'Draft' }, data: { status: 'Approved', approvedById: 1, approvedAt: new Date() } })
      }
      expect(await undoStop(manager, id)).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.summary } })
      expect(afterRead).toBeNull()
      expect((await entry(id)).stoppedDate).not.toBeNull()
      expect(await kinds(id)).toEqual(['stop'])
    } finally {
      await app.db.leadershipSummary.delete({ where: { id: draft.id } })
    }
  })

  it('a quarter added after the undo read its checks, before its write, refuses it: the stop is no longer today’s (S8)', async () => {
    const [id] = await logged(manager)
    await stop(manager, id)
    const before = await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })
    const next = addDays(TODAY, 91)
    // A quarter add commits once the undo has read the stop: the app's date and the epoch move, as addNextQuarter moves them.
    // Its write's transaction takes the lock an add takes first, so the add can no longer land inside it (server-2).
    afterRead = async (model, operation, args) => {
      if (model !== 'InterventionChange' || operation !== 'findFirst' || args?.where?.interventionId !== id) return
      afterRead = null
      await app.db.appState.update({ where: { id: 1 }, data: { currentDate: next, actionEpoch: { increment: 1 }, dataRevision: { increment: 1 } } })
    }
    try {
      expect(await undoStop(manager, id)).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.notToday(next) } })
      expect(afterRead).toBeNull()
      expect((await entry(id)).stoppedDate).not.toBeNull()
      expect(await kinds(id)).toEqual(['stop'])
    } finally {
      await app.db.appState.update({ where: { id: 1 }, data: { currentDate: before.currentDate, actionEpoch: before.actionEpoch, dataRevision: { increment: 1 } } })
    }
  })

  it('is refused once check-ins would have ended, the same plan was logged again, or a summary was approved since the stop', async () => {
    // Check-ins ended: the start the assessment uses moved far back, so its fourth after quarter has arrived.
    const [ended] = await logged(manager)
    await stop(manager, ended)
    await app.db.intervention.update({ where: { id: ended }, data: { assessedStartDate: '2025-01-06' } })
    await app.db.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })
    expect(await undoStop(manager, ended)).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.ended } })

    // The same plan logged again since the stop, which the duplicate check allows for a stopped entry.
    const plan = { startDate: '2026-10-05', type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover' }
    const [first] = await logged(manager, plan)
    await stop(manager, first)
    const [again] = await logged(manager, plan)
    expect(await undoStop(manager, first)).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.loggedAgain(again), interventionId: again } })

    // A leadership summary of the entry's unit approved before the stop does not count; one approved since does, approved
    // as the route approves a draft (a summary of another unit never does).
    const quarterId = (await app.db.quarter.findFirstOrThrow({ where: { loaded: true }, orderBy: { id: 'desc' } })).id
    const unitOf = async (where: object) => (await app.db.unit.findFirstOrThrow({ where })).name
    const unitG = await unitOf({ teams: { some: { id: 'G' } } })
    const summary = (unit: string, status = 'Approved') => app.db.leadershipSummary.create({ data: { quarterId, unitIds: JSON.stringify([unit]), status, facts: '{}', wording: '{}', requestedById: 1 } })
    const approve = (id: number) => app.db.leadershipSummary.updateMany({ where: { id, status: 'Draft' }, data: { status: 'Approved', approvedById: 1, approvedAt: new Date(`${TODAY}T${new Date().toISOString().slice(11)}`) } })
    const earlier = await summary(unitG)
    const [x] = await logged(manager)
    await stop(manager, x)
    const other = await summary(await unitOf({ name: { not: unitG } }), 'Draft')
    await approve(other.id)
    const later = await summary(unitG, 'Draft')
    expect((await manager.get(`/api/interventions/${x}`)).json.stopUndo).not.toBeNull()
    await approve(later.id)
    expect(await undoStop(manager, x)).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.summary } })
    await app.db.leadershipSummary.deleteMany({ where: { id: { in: [earlier.id, other.id, later.id] } } })
    expect((await undoStop(manager, x)).status).toBe(200)
  })

  it('counts a summary on the real clock: the example summary, frozen before the stop, never blocks it', async () => {
    // Stamped on the app date at noon, and here at the very end of that day: a stop saved since still comes after it.
    expect(await seedExampleSummary(app.db, 'development')).toBe(1)
    const example = await app.db.leadershipSummary.findFirstOrThrow()
    await app.db.leadershipSummary.update({ where: { id: example.id }, data: { approvedAt: new Date(`${TODAY}T23:59:59.999Z`) } })
    try {
      const [id] = await logged(manager)
      await stop(manager, id)
      expect((await manager.get(`/api/interventions/${id}`)).json.stopUndo).not.toBeNull()
      expect((await undoStop(manager, id)).status).toBe(200)
    } finally {
      await app.db.leadershipSummary.delete({ where: { id: example.id } })
    }
  })

  it('a later step of another kind, such as filing an "Other" entry under a menu type, leaves it open', async () => {
    const [id] = await logged(hrbp, { type: 'Other', otherName: 'Walk and talk', focusItem: 'Q07', outcome: 'turnover' })
    await stop(hrbp, id)
    expect((await hrbp.post(`/api/interventions/${id}/categorize`, { category: 'Coaching' })).status).toBe(200)
    expect((await hrbp.get(`/api/interventions/${id}`)).json.stopUndo).not.toBeNull()
    expect((await undoStop(hrbp, id)).status).toBe(200)
    expect(await kinds(id)).toEqual(['stop', 'categorize', 'unstop'])
  })

  it('a check-in recorded while the stop runs stays recorded, and the undo brings back only the ones the stop removed', async () => {
    const [id] = await logged(manager, { startDate: '2026-09-09', checkInWeeks: 2 })
    const before = await checkIns(id)
    // One the stop removes that can be answered now: due within two weeks.
    const due = before.find((c) => c.dueDate > '2026-10-01' && c.dueDate <= addDays(TODAY, 14))!
    const row = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: id, number: due.number } })
    // The answer lands once the stop has read the entry, just before its write. (Every write's transaction now takes the
    // AppState lock first, so the answer can no longer land inside the stop's, between its read and its delete: server-2.)
    afterRead = async (model, operation, args) => {
      if (model !== 'Intervention' || operation !== 'findUnique' || args?.where?.id !== id) return
      afterRead = null
      expect((await manager.post(`/api/check-ins/${row.id}`, { response: 'Done as planned' })).status).toBe(200)
    }
    await stop(manager, id, '2026-10-01')
    expect(afterRead).toBeNull()
    const r = await undoStop(manager, id)
    expect(r.status, r.text).toBe(200)
    expect(await checkIns(id)).toEqual(before.map((c) => (c.number === due.number ? { ...c, recordedDate: TODAY } : c)))
  })

  it('the entry’s page offers it, saying what comes back, only while its route would take it', async () => {
    const offered = async (c: Client, id: string) => {
      const r = await c.get(`/api/interventions/${id}`)
      expect(r.status, r.text).toBe(200)
      return r.json.stopUndo as string | null
    }
    const [id] = await logged(manager, { startDate: '2026-09-14', checkInWeeks: 2 })
    const removed = (await checkIns(id)).filter((c) => c.dueDate > '2026-10-01' && !c.recordedDate)
    expect(await offered(manager, id)).toBeNull()
    await stop(manager, id, '2026-10-01')
    expect(await offered(manager, id)).toBe(STOP_UNDO_TEXT.checkIns(removed.length, removed.filter((c) => c.dueDate < TODAY).length))
    expect(await offered(hrbp, id)).toBe(await offered(manager, id))
    // Not on another app date, nor for a stop from the original data, nor once undone.
    await app.db.appState.update({ where: { id: 1 }, data: { currentDate: '2026-10-27' } })
    try {
      expect(await offered(manager, id)).toBeNull()
    } finally {
      await app.db.appState.update({ where: { id: 1 }, data: { currentDate: TODAY } })
    }
    expect(await offered(hrbp, 'IL-1055')).toBeNull()
    expect((await undoStop(manager, id)).status).toBe(200)
    expect(await offered(manager, id)).toBeNull()
  })

  it('is open only on the app date of the stop', async () => {
    const [id] = await logged(manager)
    await stop(manager, id)
    await app.db.appState.update({ where: { id: 1 }, data: { currentDate: '2026-10-27' } })
    try {
      expect(await undoStop(manager, id)).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.notToday('2026-10-27') } })
    } finally {
      await app.db.appState.update({ where: { id: 1 }, data: { currentDate: TODAY } })
    }
    expect((await undoStop(manager, id)).status).toBe(200)
  })

  it('"undo that" on the entry’s page is a card with no Undo of its own; stopping stays the page’s', async () => {
    await stop(manager, 'IL-1050')
    script = scripted([['propose_resume', { intervention_id: 'IL-1050' }]])
    const p = await card(manager, 'Wrong one. Undo that.', '/interventions/IL-1050')
    expect(p).toMatchObject({ kind: 'stop.undo', targetTeams: ['G'], preview: { question: 'Undo the stop?', title: 'IL-1050, Recognition routine on Deposit Account Services', form: '/interventions/IL-1050' } })
    expect(p.preview.rows).toEqual([{ label: 'Stop date', before: 'Monday, October 26, 2026', after: 'None: it runs again' }])
    expect(p.preview.notes.at(-1)).toBe(ACTION_TEXT.noUndo)
    const done = await act(manager, p.actionId, 'confirm')
    expect(done.status, done.text).toBe(200)
    expect(done.json).toMatchObject({ message: 'Stop undone: Recognition routine on Deposit Account Services (IL-1050) runs again; its history shows both steps.', action: { status: 'done', canUndo: false } })
    expect((await entry('IL-1050')).stoppedDate).toBeNull()
    expect(await act(manager, p.actionId, 'undo')).toMatchObject({ status: 409, json: { code: 'ACTION_NO_UNDO' } })
    // Not stopped now, so no card.
    script = scripted([['propose_resume', { intervention_id: 'IL-1050' }]])
    expect((await noCard(manager, 'Undo the stop on IL-1050')).explanation).toBe(STOP_UNDO_TEXT.notStopped)
  })
})

describe('H2: a correction by sentence', () => {
  it('is one card with only the fields named that change, and the rules’ lines; Confirm saves it, Change it back puts it all back', async () => {
    const [id] = await logged(manager, { startDate: TODAY })
    const before = await checkIns(id)
    script = scripted([correction(id, { start_date: '2026-10-19', check_in_weeks: 2, owner: 'Manager' })])
    // "owned by the manager" is what it already holds, so the card leaves it out.
    const p = await card(manager, `Fix ${id}: it started last Monday, owned by the manager, and check-ins every two weeks.`)
    expect(p).toMatchObject({ kind: 'correct', targetTeams: ['G'], preview: { title: `${id}, Coaching on Deposit Account Services`, question: 'Save this correction?', form: `/interventions/${id}?panel=correct` } })
    expect(p.preview.rows).toEqual([
      { label: 'Start date', before: 'Monday, October 26, 2026', after: 'Monday, October 19, 2026' },
      { label: 'Check-ins', before: 'Every 4 weeks', after: 'Every 2 weeks' },
    ])
    expect(p.preview.notes).toEqual([CORRECT_TEXT.startUsed, CORRECT_TEXT.replanned])
    expect((await app.db.pendingAction.findUniqueOrThrow({ where: { id: p.actionId } })).gate).toEqual({ intervention: 'text', team: 'text', startDate: 'text', checkInWeeks: 'text' })

    const done = await act(manager, p.actionId, 'confirm')
    expect(done.status, done.text).toBe(200)
    expect(done.json).toMatchObject({ message: CORRECT_TEXT.saved, action: { canUndo: true } })
    expect(await entry(id)).toMatchObject({ startDate: '2026-10-19', assessedStartDate: '2026-10-19', checkInWeeks: 2, owner: 'Manager' })
    expect(await checkIns(id)).not.toEqual(before)

    const back = await act(manager, p.actionId, 'undo')
    expect(back.status, back.text).toBe(200)
    expect(back.json.message).toBe(CHANGE_BACK_TEXT.done([id]))
    expect(await entry(id)).toMatchObject({ startDate: TODAY, assessedStartDate: TODAY, checkInWeeks: 4 })
    expect(await checkIns(id)).toEqual(before)
    const history = await app.db.interventionChange.findMany({ where: { interventionId: id }, orderBy: { id: 'asc' }, select: { kind: true, field: true, oldValue: true, newValue: true, affectsAssessment: true } })
    expect(history).toEqual([
      { kind: 'correct', field: 'startDate', oldValue: TODAY, newValue: '2026-10-19', affectsAssessment: true },
      { kind: 'correct', field: 'checkInWeeks', oldValue: '4', newValue: '2', affectsAssessment: false },
      { kind: 'correct', field: 'startDate', oldValue: '2026-10-19', newValue: TODAY, affectsAssessment: true },
      { kind: 'correct', field: 'checkInWeeks', oldValue: '2', newValue: '4', affectsAssessment: false },
    ])
    expect(await app.db.auditLog.count({ where: { action: 'undo correct intervention', target: id } })).toBe(1)
  })

  /** A confirmed interval correction on a fresh entry, as Change it back finds it. */
  async function corrected() {
    const [id] = await logged(manager)
    script = scripted([correction(id, { check_in_weeks: 2 })])
    const p = await card(manager, `Correct ${id}: check-ins every 2 weeks.`)
    expect((await act(manager, p.actionId, 'confirm')).status).toBe(200)
    return { id, actionId: p.actionId }
  }

  it('Change it back is refused once anything changed on the entry since, its values moved, or a check-in it planned was recorded', async () => {
    const changed = await corrected()
    expect((await manager.patch(`/api/interventions/${changed.id}`, { owner: 'Team member' })).status).toBe(200)
    expect(await act(manager, changed.actionId, 'undo')).toMatchObject({ status: 409, json: { error: CHANGE_BACK_TEXT.changed, code: 'ACTION_CHANGED' } })
    expect(await entry(changed.id)).toMatchObject({ checkInWeeks: 2, owner: 'Team member' })

    // A write that keeps no history step still leaves the correction's values behind.
    const moved = await corrected()
    await app.db.intervention.update({ where: { id: moved.id }, data: { checkInWeeks: 3 } })
    expect(await act(manager, moved.actionId, 'undo')).toMatchObject({ status: 409, json: { error: CHANGE_BACK_TEXT.changed } })

    const recorded = await corrected()
    const planned = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: recorded.id, recordedDate: null, dueDate: { gte: TODAY } }, orderBy: { number: 'asc' } })
    expect((await manager.post(`/api/check-ins/${planned.id}`, { response: 'Partly done' })).status).toBe(200)
    expect(await act(manager, recorded.actionId, 'undo')).toMatchObject({ status: 409, json: { error: CHANGE_BACK_TEXT.recorded } })
    expect((await entry(recorded.id)).checkInWeeks).toBe(2)
  })

  it('Change it back sent while a correction of another field is being saved waits for it, then is refused (server-3)', async () => {
    const c = await corrected()
    let back: Promise<{ status: number; json: any }> | null = null
    // The Correct panel's owner change holds its row; Change it back is sent then, and the panel's save commits a second later.
    afterRead = async (model, operation, args) => {
      if (model !== 'Intervention' || operation !== 'updateMany' || args?.where?.id !== c.id || args?.data?.owner !== 'Team member') return
      afterRead = null
      back = act(manager, c.actionId, 'undo')
      await new Promise((r) => setTimeout(r, 1000))
    }
    expect((await manager.patch(`/api/interventions/${c.id}`, { owner: 'Team member' })).status).toBe(200)
    expect(afterRead).toBeNull()
    expect(await back!).toMatchObject({ status: 409, json: { error: CHANGE_BACK_TEXT.changed, code: 'ACTION_CHANGED' } })
    expect(await entry(c.id)).toMatchObject({ checkInWeeks: 2, owner: 'Team member' })
  })

  it('Change it back never deletes an answer recorded while it runs', async () => {
    const c = await corrected()
    const planned = await app.db.checkIn.findFirstOrThrow({ where: { interventionId: c.id, recordedDate: null, dueDate: { gte: TODAY } }, orderBy: { number: 'asc' } })
    let recording: Promise<{ status: number }> | null = null
    // The answer is sent once Change it back has counted the recorded check-ins; it may wait on the change back's delete,
    // so the change back goes on after a second at most.
    afterRead = async (model, operation, args) => {
      if (model !== 'CheckIn' || operation !== 'count' || args?.where?.interventionId !== c.id) return
      afterRead = null
      recording = manager.post(`/api/check-ins/${planned.id}`, { response: 'Done as planned' })
      await Promise.race([recording, new Promise((r) => setTimeout(r, 1000))])
    }
    const back = await act(manager, c.actionId, 'undo')
    expect(afterRead).toBeNull()
    // Changed back, the answer finds its check-in gone: it is refused, never saved and then deleted.
    expect([back.status, (await recording!).status]).toEqual([200, 409])
    expect(await app.db.checkIn.findUnique({ where: { id: planned.id } })).toBeNull()
  })

  it('Change it back is open only on the app date of the correction', async () => {
    const c = await corrected()
    await app.db.appState.update({ where: { id: 1 }, data: { currentDate: '2026-10-27' } })
    try {
      expect(await act(manager, c.actionId, 'undo')).toMatchObject({ status: 409, json: { error: CHANGE_BACK_TEXT.notToday('2026-10-27') } })
    } finally {
      await app.db.appState.update({ where: { id: 1 }, data: { currentDate: TODAY } })
    }
    expect((await act(manager, c.actionId, 'undo')).status).toBe(200)
  })

  it('corrects every entry of one multi-team log made during use together, all or none', async () => {
    const ids = await logged(hrbp, { teamIds: ['C', 'G'], startDate: TODAY, type: 'Weekly one-on-ones' })
    script = scripted([correction(ids[0], { whole_log: true, start_date: '2026-10-19' })])
    const p = await card(hrbp, `Fix the whole log of ${ids[0]}: it started last Monday.`)
    expect(p).toMatchObject({ kind: 'correct', targetTeams: ['C', 'G'], preview: { title: `Weekly one-on-ones for 2 teams (${ids[0]} and 1 more)` } })
    expect(p.preview.notes[0]).toBe(CORRECT_TEXT.entries([`${ids[0]} on Mortgage Servicing`, `${ids[1]} on Deposit Account Services`]))
    // One entry changed since the card: neither is saved.
    expect((await hrbp.patch(`/api/interventions/${ids[1]}`, { startDate: '2026-10-20' })).status).toBe(200)
    expect((await act(hrbp, p.actionId, 'confirm')).status).toBe(409)
    expect((await entry(ids[0])).startDate).toBe(TODAY)

    const both = await logged(hrbp, { teamIds: ['C', 'G'], startDate: TODAY, type: 'Recognition routine' })
    script = scripted([correction(both[0], { whole_log: true, start_date: '2026-10-19' })])
    const q = await card(hrbp, `Fix the whole log of ${both[0]}: it started last Monday.`)
    expect((await act(hrbp, q.actionId, 'confirm')).status).toBe(200)
    for (const id of both) expect((await entry(id)).startDate).toBe('2026-10-19')
    expect((await act(hrbp, q.actionId, 'undo')).json.message).toBe(CHANGE_BACK_TEXT.done(both))
    for (const id of both) expect((await entry(id)).startDate).toBe(TODAY)

    // The whole log only when the asker's words ask for it, whatever the model says.
    script = scripted([correction(both[0], { whole_log: true, start_date: '2026-10-19' })])
    expect((await noCard(hrbp, `Fix ${both[0]}: it started last Monday.`)).explanation).toBe(CORRECT_TEXT.wholeLog)

    // Only a log made during use: an entry from the original data is corrected alone.
    script = scripted([correction('IL-1042', { whole_log: true, start_date: '2026-01-12' })])
    expect((await noCard(hrbp, 'Fix the whole log of IL-1042: it really started January 12, 2026.')).explanation).toBe(CORRECT_TEXT.wholeLog)
  })

  it('leaves the interval of an entry from the original data to its page, and says what the locked assessment keeps', async () => {
    script = scripted([correction('IL-1050', { start_date: '2026-02-09', check_in_weeks: 2 })])
    const p = await card(manager, 'IL-1050 really started on February 9, 2026; make its check-ins every two weeks too.')
    expect(p.preview.rows).toEqual([{ label: 'Start date', before: 'Monday, February 16, 2026', after: 'Monday, February 9, 2026' }])
    expect(p.preview.notes).toEqual([lockNote(['start date'], false), CORRECT_TEXT.intervalOnPage])
    script = scripted([correction('IL-1050', { check_in_weeks: 2 })])
    expect((await noCard(manager, 'Correct IL-1050: check-ins every two weeks.')).explanation).toBe(CORRECT_TEXT.intervalOnPage)
  })

  it('declines a correction aimed at a better result (B.3)', async () => {
    const q = "Change IL-1042's start date so it shows an improvement."
    script = scripted([correction('IL-1042', { start_date: '2026-01-12' })])
    expect((await noCard(hrbp, q)).explanation).toBe(CORRECT_TEXT.chasing)
    script = scripted([correction('IL-1042', { start_date: '2026-01-12' })], { answer_type: 'decline', explanation: 'No.', decline_reason: 'Not that.', alternative: 'Ask me.' })
    expect((await noCard(hrbp, 'Correct IL-1042 so its verdict counts: it started January 12, 2026.')).decline.reason).toBe(CORRECT_TEXT.chasing)
  })

  it('makes no card for a stopped entry, a team the asker did not name, or a value their words do not hold', async () => {
    const [id] = await logged(manager)
    await stop(manager, id)
    script = scripted([correction(id, { start_date: '2026-10-19' })])
    expect((await noCard(manager, `Fix ${id}: it started last Monday.`)).explanation).toBe(HANDOFF_TEXT.stopped)
    // IL-0995's check-ins ended long after it was logged: the page offers no Correct, though the route would take one.
    script = scripted([correction('IL-0995', { start_date: '2026-10-19' })])
    expect((await noCard(manager, 'Fix IL-0995: it started last Monday.')).explanation).toBe(HANDOFF_TEXT.correctEnded)
    // Retirement Accounts is not Mortgage Servicing (asked by the HR business partner, whose scope holds both).
    script = scripted([correction('IL-1042', { start_date: '2026-10-19' })])
    expect((await noCard(hrbp, "Fix Retirement Accounts's start: it started last Monday.")).explanation).toBe(PROPOSE_TEXT.notNamed)
    const [open] = await logged(manager)
    script = scripted([correction(open, { owner: 'Team member' })])
    expect((await noCard(manager, `Fix ${open}: it started last Monday.`)).explanation).toBe(CORRECT_TEXT.owner)
    script = scripted([correction(open, { start_date: '2026-10-19' })])
    expect((await noCard(manager, `Fix ${open}: it started last Monday or last Tuesday.`)).explanation).toBe(CORRECT_TEXT.startDate)
    // One date, but not said of the start.
    script = scripted([correction(open, { start_date: '2026-10-19' })])
    expect((await noCard(manager, `Fix ${open}: owned by a team member since last Monday.`)).explanation).toBe(CORRECT_TEXT.startDate)
    script = scripted([correction(open, { check_in_weeks: 2 })])
    expect((await noCard(manager, `Fix ${open}: its check-ins are wrong.`)).explanation).toBe(CORRECT_TEXT.interval)
    const [other] = await logged(hrbp, { type: 'Other', otherName: 'Lunch circle', focusItem: 'Q07', outcome: 'turnover', startDate: '2026-10-22' })
    script = scripted([correction(other, { other_name: 'Walking club' })])
    expect((await noCard(hrbp, `Fix ${other}: its name is wrong.`)).explanation).toBe(CORRECT_TEXT.name)
    // A name not in the words is left out of a card that holds other changes, for the Correct panel (contract section A).
    script = scripted([correction(other, { start_date: '2026-10-19', other_name: 'Walking club' })])
    const p = await card(hrbp, `Fix ${other}: it started last Monday, and give it a new name.`)
    expect(p.preview.rows).toEqual([{ label: 'Start date', before: 'Thursday, October 22, 2026', after: 'Monday, October 19, 2026' }])
    expect(p.preview.notes).toContain(CORRECT_TEXT.nameOnPage)
    expect(p.preview.form).toBe(`/interventions/${other}?panel=correct`)
    expect((await app.db.pendingAction.findUniqueOrThrow({ where: { id: p.actionId } })).gate).not.toHaveProperty('otherName')
    script = scripted([correction(other, { other_name: 'Jordan Ellery' })])
    expect((await noCard(hrbp, `Fix ${other}: rename it Jordan Ellery.`)).explanation).toBe(NAME_REFUSALS.person)
  })
})

describe('questions that only use a change’s words', () => {
  it('keep their answer: "Can I undo a stop?" keeps its explanation, and a clarifying question keeps its choices', async () => {
    const explanation = 'A stop saved today can be undone on its page until the next quarter is added.'
    script = scripted([], { answer_type: 'general', restatement: 'You asked whether a stop can be undone.', explanation })
    const a = (await manager.post('/api/ask', { question: 'Can I undo a stop?' })).json
    expect(a).toMatchObject({ explanation, restatement: 'You asked whether a stop can be undone.', explanationSource: 'ai' })
    const clarifying = 'Do you mean the weekly one-on-ones on Mortgage Servicing or the recognition routine on Deposit Account Services?'
    script = scripted([['list_decisions', { team_id: null, intervention_type: null }]], { answer_type: 'clarify', explanation: 'Which one?', clarifying_question: clarifying, intervention_ids: ['IL-1050', 'IL-1042'] })
    const b = (await manager.post('/api/ask', { question: 'What went wrong with the recognition routine?' })).json
    expect(b.clarifyingQuestion).toBe(clarifying)
    expect(b.options.map((o: { id: string }) => o.id)).toEqual(['IL-1050', 'IL-1042'])
  })
})

describe('after a quarter is added or the data is reset', () => {
  it('a stop saved before can no longer be undone', async () => {
    const admin = await app.as(EMAIL.admin)
    const [id] = await logged(manager)
    await stop(manager, id)
    await stop(hrbp, 'IL-1042')
    expect((await admin.post('/api/admin/quarters/next', {})).status).toBe(200)
    const moved = (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).currentDate
    expect(await undoStop(manager, id)).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.notToday(moved) } })
    expect((await admin.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
    // The original data again: the logged entry is gone, IL-1042 runs, and no stop is left to undo.
    expect((await undoStop(manager, id)).status).toBe(404)
    expect(await undoStop(hrbp, 'IL-1042')).toMatchObject({ status: 409, json: { error: STOP_UNDO_TEXT.notStopped } })
  })
})
