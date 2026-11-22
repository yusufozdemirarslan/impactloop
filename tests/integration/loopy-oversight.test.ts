// Slice S8: oversight of what Loopy changes. I5: reviewers pause Loopy's actions (a recorded departure from FR-24's list,
// Q12b): while it is on no card is made or confirmed, reading keeps working, and an Undo still takes a change back. I4: the
// asker's own list of what Loopy changed in the session, and the reviewers' view of Loopy's cards as review signals, with
// no names, people or teams. No model is called. Each new guard's test was seen failing with the guard off (D176).
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ACTIONS } from '../../server/agent/actions'
import { ACTION_TEXT, insertAction } from '../../server/agent/pending'
import { loadAuthUser } from '../../server/auth'
import type { Db } from '../../server/db'
import { addDays } from '../../shared/dates'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { ANY_TEAM } from '../helpers/teams'

/** Fails the `left`-th read of the app state from now, as a dropped connection would. */
let failing: { left: number } | null = null
const wrapDb = (db: Db) =>
  db.$extends({
    query: {
      appState: {
        async findUniqueOrThrow({ args, query }) {
          if (failing && --failing.left === 0) {
            failing = null
            throw new Error('connection lost')
          }
          return query(args)
        },
      },
    },
  }) as unknown as Db

let app: Awaited<ReturnType<typeof startApp>>
/** The demo account, as an HR business partner of every site: enough open check-ins for every card here. */
let asker: Client
let reviewer: Client
/** Open check-ins, each used once. */
let free: number[]
const take = () => free.shift()!

beforeAll(async () => {
  app = await startApp({ wrapDb })
  asker = await app.as(EMAIL.hrbp)
  reviewer = await app.as(EMAIL.reviewer)
  const due = (await asker.get('/api/check-ins')).json.due as { id: number }[]
  free = (await app.db.checkIn.findMany({ where: { id: { in: due.map((c) => c.id) }, intervention: { stoppedDate: null } }, select: { id: true }, orderBy: { id: 'asc' } })).map((c) => c.id)
  expect(free.length).toBeGreaterThan(10)
})
afterAll(async () => app?.close())

const checkInCard = (c: Client, checkInId = take()) => c.post('/api/ask/actions', { kind: 'check-in.record', input: { checkInId, response: 'Done as planned' } })
async function card(c: Client, made = checkInCard(c)) {
  const r = await made
  expect(r.status, r.text).toBe(201)
  return r.json.action as { id: string; status: string; canUndo: boolean; open: string | null; preview: { title: string } }
}
const act = (c: Client, id: string, what: 'confirm' | 'cancel' | 'undo' | 'tell') => c.post(`/api/ask/actions/${id}/${what}`)
const listed = async (c: Client) => (await c.get('/api/ask/actions')).json.actions as { id: string; status: string; canUndo: boolean; open: string | null }[]
const modes = (body: Record<string, boolean>) => reviewer.patch('/api/reviewer-modes', body)
/** Starts a fresh epoch, as a reset or a new quarter would: earlier cards leave the reviewers' counts. */
const newEpoch = () => app.db.appState.update({ where: { id: 1 }, data: { actionEpoch: { increment: 1 } } })

/** Each log its own start, from October 25 back, so no two plans are the same. */
let back = 1
const LOG = () => ({ teamIds: ['G'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: addDays('2026-10-26', -back++), owner: 'Manager', checkInWeeks: 4 })
/** A log card as the fill makes one (I3): `gate` says which fields Loopy read from the words. Owned by `c`'s session. */
async function readCard(c: Client, read: string[]) {
  const sid = decodeURIComponent(c.cookie.slice('impactloop.sid='.length)).slice(2).split('.')[0]
  const user = (await loadAuthUser(app.db, (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id))!
  const gate = Object.fromEntries(['type', 'teamIds', 'startDate', 'focusItem', 'outcome', 'owner', 'checkInWeeks'].map((f) => [f, read.includes(f) ? 'reading' : 'text']))
  const made = await insertAction(app.services, { user, sessionHash: createHash('sha256').update(sid).digest('hex'), visit: null }, 'log', LOG(), 'fill', gate)
  expect(made.status, JSON.stringify(made.body)).toBe(201)
  return (made.body as { action: { id: string } }).action
}
async function saved(c: Client, id: string) {
  const r = await act(c, id, 'confirm')
  expect(r.status, r.text).toBe(200)
  return r.json as { created?: { id: string }[] }
}

describe('I5: a pause switch for Loopy’s actions', () => {
  it('is a reviewer’s, confirmed on the page, audited, and moves the data revision; meta says so', async () => {
    const revision = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
    const before = await revision()
    try {
      const r = await modes({ pauseActions: true })
      expect(r.status, r.text).toBe(200)
      expect(r.json).toEqual({ limitToDescriptions: false, pauseVerdicts: false, pauseActions: true })
      expect(await revision()).toBe(before + 1)
      const audit = await app.db.auditLog.findFirstOrThrow({ where: { action: 'set reviewer modes' }, orderBy: { id: 'desc' } })
      expect(JSON.parse(audit.detail!)).toEqual({ pauseActions: true })
      expect((await asker.get('/api/meta')).json.modes).toEqual({ pauseVerdicts: false, limitToDescriptions: false, pauseActions: true })
      expect((await asker.patch('/api/reviewer-modes', { pauseActions: false })).status).toBe(403)
    } finally {
      expect((await modes({ pauseActions: false })).status).toBe(200)
    }
    expect((await asker.get('/api/meta')).json.modes.pauseActions).toBe(false)
  })

  it('while on, makes no card and saves none already shown; reading, rules and an Undo keep working', async () => {
    const open = await card(asker)
    const done = await card(asker)
    await saved(asker, done.id)
    const shownCheckIn = (await app.db.pendingAction.findUniqueOrThrow({ where: { id: open.id } })).payload as { checkInId: number }
    expect((await modes({ pauseActions: true })).status).toBe(200)
    try {
      // No new card, from a tap or a sentence the rules read; the reply names the page to use instead.
      const rows = await app.db.pendingAction.count()
      expect(await checkInCard(asker)).toMatchObject({ status: 409, json: { error: ACTION_TEXT.paused, code: 'ACTION_PAUSED', nextStep: 'Open the check-in to see it as it is now.' } })
      const typed = await asker.post('/api/ask/log-request', { text: 'Coaching for Mortgage Servicing from November 20.' })
      expect(typed.status, typed.text).toBe(409)
      expect(typed.json).toMatchObject({ error: ACTION_TEXT.paused, code: 'ACTION_PAUSED', form: expect.stringMatching(/^\/log\?/) })
      expect(await app.db.pendingAction.count()).toBe(rows)
      // The card shown before the pause ends unsaved, its check-in untouched.
      expect(await act(asker, open.id, 'confirm')).toMatchObject({ status: 409, json: { code: 'ACTION_PAUSED', nextStep: 'Open the check-in to see it as it is now.' } })
      expect(await app.db.pendingAction.findUniqueOrThrow({ where: { id: open.id } })).toMatchObject({ status: 'failed', result: { message: ACTION_TEXT.paused } })
      expect((await app.db.checkIn.findUniqueOrThrow({ where: { id: shownCheckIn.checkInId } })).recordedDate).toBeNull()
      expect(await app.db.auditLog.count({ where: { action: 'loopy action paused', detail: { contains: open.id } } })).toBe(1)
      // Loopy offers nothing to change, and the rules' own reading answers as before.
      expect((await asker.get('/api/ask/capabilities')).json).toEqual({ actions: [], starters: [], paused: true })
      expect((await asker.get('/api/ask/agenda')).status).toBe(200)
      // A change already saved can still be taken back.
      expect((await act(asker, done.id, 'undo')).status).toBe(200)
    } finally {
      expect((await modes({ pauseActions: false })).status).toBe(200)
    }
    await card(asker)
    expect((await asker.get('/api/ask/capabilities')).json.paused).toBe(false)
  })

  it('a Confirm whose read of the pause fails leaves its card pending, never claimed for good (contract A.5)', async () => {
    const shown = await card(asker)
    // The Confirm's first read of the app state passes; its read of the pause, right after the claim, fails.
    failing = { left: 2 }
    expect((await act(asker, shown.id, 'confirm')).status).toBe(500)
    expect(failing).toBeNull()
    expect((await app.db.pendingAction.findUniqueOrThrow({ where: { id: shown.id } })).status).toBe('pending')
    expect(await saved(asker, shown.id)).toBeDefined()
  })
})

describe('I4: what Loopy changed', () => {
  it('lists this session’s cards with the page each changed; another session sees none, and a reset or new quarter takes Open and Undo away', async () => {
    const checkIn = await card(asker)
    await saved(asker, checkIn.id)
    const log = await card(asker, asker.post('/api/ask/actions', { kind: 'log', input: LOG() }))
    const entry = (await saved(asker, log.id)).created![0].id
    let mine = await listed(asker)
    expect(mine.find((a) => a.id === checkIn.id)).toMatchObject({ status: 'done', canUndo: true, open: expect.stringMatching(/^\/check-ins\?intervention=IL-\d+$/) })
    expect(mine.find((a) => a.id === log.id)).toMatchObject({ status: 'done', canUndo: true, open: `/interventions/${entry}` })
    // The same account in another session (another demo visitor, D35) sees none of them.
    const other = (await listed(await app.as(EMAIL.hrbp))).map((a) => a.id)
    expect(other).not.toContain(checkIn.id)
    expect(other).not.toContain(log.id)
    // A removed log has no page to open.
    expect((await act(asker, log.id, 'undo')).status).toBe(200)
    expect((await listed(asker)).find((a) => a.id === log.id)).toMatchObject({ status: 'undone', open: null })
    // A log that may have saved (its service committed, marking the card did not) stores no entries: Open goes to
    // Interventions at its team, where any entry it made is, so "Open the record to check" always has a target.
    const maybe = await card(asker, asker.post('/api/ask/actions', { kind: 'log', input: LOG() }))
    await app.db.pendingAction.update({ where: { id: maybe.id }, data: { status: 'unknown', decidedAt: new Date(), result: { message: ACTION_TEXT.unknown } } })
    expect((await listed(asker)).find((a) => a.id === maybe.id)).toMatchObject({ status: 'unknown', canUndo: false, open: '/interventions?teamId=G' })
    await newEpoch()
    mine = await listed(asker)
    expect(mine.find((a) => a.id === checkIn.id)).toMatchObject({ status: 'done', canUndo: false, open: null })
  })

  it('gives reviewers counts by kind and only the cards that may have been wrong, worded about the card and dated by the app, each noted once', async () => {
    await newEpoch()
    // A check-in saved, then undone, and one cancelled: counted, never listed.
    const answered = await card(asker)
    await saved(asker, answered.id)
    expect((await act(asker, answered.id, 'undo')).status).toBe(200)
    expect((await act(asker, (await card(asker)).id, 'cancel')).status).toBe(200)
    // Refused by the app at Confirm (the pause): counted as refused. A Confirm that threw before its service ran fails its
    // card too, but nothing refused it, so it is not (as the Data guide's action_refused count leaves it out).
    const refused = await card(asker)
    expect((await modes({ pauseActions: true })).status).toBe(200)
    try {
      expect((await act(asker, refused.id, 'confirm')).status).toBe(409)
    } finally {
      expect((await modes({ pauseActions: false })).status).toBe(200)
    }
    const threw = await card(asker)
    const validate = vi.spyOn(ACTIONS.get('check-in.record')!, 'validate').mockRejectedValueOnce(new Error('connection lost'))
    try {
      expect(await act(asker, threw.id, 'confirm')).toMatchObject({ status: 500, json: { code: 'ACTION_FAILED' } })
    } finally {
      validate.mockRestore()
    }
    // A log whose start date Loopy read, corrected since the save: may have read it wrong.
    const misread = await readCard(asker, ['startDate'])
    const [entry] = (await saved(asker, misread.id)).created!
    expect((await asker.patch(`/api/interventions/${entry.id}`, { startDate: '2026-10-01' })).status).toBe(200)
    // A log whose owner Loopy read, where only its start date (from the words) was corrected: no signal.
    const kept = await readCard(asker, ['owner'])
    const [keptEntry] = (await saved(asker, kept.id)).created!
    expect((await asker.patch(`/api/interventions/${keptEntry.id}`, { startDate: '2026-10-02' })).status).toBe(200)
    // A log saved, then removed the same day.
    const removed = await card(asker, asker.post('/api/ask/actions', { kind: 'log', input: LOG() }))
    await saved(asker, removed.id)
    expect((await act(asker, removed.id, 'undo')).status).toBe(200)
    // I6's Tell reviewers: only once its owner cancelled it, only from its own session, once, and never a check-in.
    const told = await card(asker, asker.post('/api/ask/actions', { kind: 'log', input: LOG() }))
    expect((await act(asker, told.id, 'tell')).status).toBe(404)
    expect((await act(asker, told.id, 'cancel')).status).toBe(200)
    expect((await act(await app.as(EMAIL.hrbp), told.id, 'tell')).status).toBe(404)
    const reviewers = (await app.services.roleHolders('reviewer')).length
    expect(reviewers).toBeGreaterThan(0)
    const notice = { kind: 'flag', text: ACTION_TEXT.toldNotice, link: '/review?tab=actions' }
    expect(await act(asker, told.id, 'tell')).toMatchObject({ status: 200, json: { told: true, message: ACTION_TEXT.told } })
    expect((await act(asker, told.id, 'tell')).status).toBe(404)
    expect(await app.db.notification.count({ where: notice })).toBe(reviewers)
    expect(await app.db.auditLog.count({ where: { action: 'tell reviewers about loopy card', target: told.id } })).toBe(1)
    const checkInCancelled = await card(asker)
    expect((await act(asker, checkInCancelled.id, 'cancel')).status).toBe(200)
    expect((await act(asker, checkInCancelled.id, 'tell')).status).toBe(404)

    const r = await reviewer.get('/api/loopy-actions')
    expect(r.status, r.text).toBe(200)
    expect(r.json.counts).toEqual([
      { kind: 'check-in.record', made: 5, open: 0, saved: 1, undone: 1, cancelled: 2, refused: 1, expired: 0 },
      { kind: 'log', made: 4, open: 0, saved: 3, undone: 1, cancelled: 1, refused: 0, expired: 0 },
    ])
    // X13: a card still on screen is counted as open, so the buckets add up to what was made.
    const onScreen = await card(asker)
    expect(((await reviewer.get('/api/loopy-actions')).json.counts as { kind: string }[])[0]).toEqual({ kind: 'check-in.record', made: 6, open: 1, saved: 1, undone: 1, cancelled: 2, refused: 1, expired: 0 })
    expect((await act(asker, onScreen.id, 'cancel')).status).toBe(200)
    // Every card here was decided on the app's current date, which moves only with the epoch; newest first.
    const { currentDate: date } = await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })
    expect(r.json.signals).toEqual([
      { id: told.id, date, kind: 'log', signal: 'told', field: null },
      { id: removed.id, date, kind: 'log', signal: 'undone', field: null },
      { id: misread.id, date, kind: 'log', signal: 'corrected', field: 'Start date' },
    ])
    // No team, entry, person or card title.
    const names = (await app.db.user.findMany({ select: { name: true } })).flatMap((u) => u.name.split(/\s+/))
    expect(r.text).not.toMatch(ANY_TEAM)
    expect(r.text).not.toMatch(/IL-\d+|Coaching/)
    for (const name of names) expect(r.text).not.toContain(name)

    // One outcome: noted, audited, gone from the list; a second time, or a card never decided, is 404.
    expect((await reviewer.post(`/api/loopy-actions/${removed.id}/noted`)).json).toEqual({ noted: true })
    expect(await app.db.auditLog.count({ where: { action: 'note loopy action', target: removed.id } })).toBe(1)
    expect(((await reviewer.get('/api/loopy-actions')).json.signals as { id: string }[]).map((x) => x.id)).toEqual([told.id, misread.id])
    expect((await reviewer.post(`/api/loopy-actions/${removed.id}/noted`)).status).toBe(404)
    expect((await reviewer.post(`/api/loopy-actions/${(await card(asker)).id}/noted`)).status).toBe(404)
  })
})
