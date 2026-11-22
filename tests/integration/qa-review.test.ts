// QA fixes, review owner (November 6, 2026): ids past the integer range in addresses (api-4), account links listed twice
// (api-5), plain messages for unreadable requests (api-6), no stored copy of any API response (api-7), withdrawals of the
// playbook's own rows only (api-9), role names checked as names (auth-5), one review per item and no flag on a retracted
// answer (govern-3), each check note once in the review queue (govern-10), and adding only the quarter the confirmation
// named (govern-2). Answers to review are planted as Ask stores them, so no model is called.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { directionNotes, type StoredAnswer } from '../../server/agent/history'
import { interventionSummary } from '../../server/analysis/reports'
import type { Db } from '../../server/db'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { twoArrivals } from '../helpers/barrier'

/** The approved 409 wording for a stale tab (D97's pattern). */
const REVIEWED = 'This answer was reviewed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.'
const RETRACTED = 'A reviewer retracted this answer, so it can no longer be flagged.'
const QUARTER_CHANGED = 'The quarterly data changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.'

/**
 * Test-only holds on two of the app's database reads, armed inside one test at a time: a review's stamp, read after the
 * item's status and before the deciding write (routes/review.ts), and the latest loaded week, read by a quarter's bundle
 * check after the next quarter was looked up (services/quarters.ts).
 */
const holds: { reviewStamp: (() => Promise<void>) | null; bundleCheck: (() => Promise<void>) | null } = { reviewStamp: null, bundleCheck: null }

let app: Awaited<ReturnType<typeof startApp>>
/** The account that holds every role, signing in as HR business partner of all four sites (D35): it asks and flags. */
let jordan: Client
let morgan: Client
let riley: Client
let jordanId: number

beforeAll(async () => {
  app = await startApp({
    wrapDb: (db) =>
      db.$extends({
        query: {
          reviewItem: {
            async findFirst({ args, query }) {
              await holds.reviewStamp?.()
              return query(args)
            },
          },
          teamWeek: {
            async aggregate({ args, query }) {
              await holds.bundleCheck?.()
              return query(args)
            },
          },
        },
      }) as unknown as Db,
  })
  jordan = await app.as(EMAIL.hrbp)
  morgan = await app.as(EMAIL.reviewer)
  riley = await app.as(EMAIL.admin)
  jordanId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })).id
})
afterAll(async () => app?.close())

const idOf = async (email: string) => (await app.db.user.findUniqueOrThrow({ where: { email } })).id

// ---------------------------------------------------------------- api-4

describe('api-4 ids past the integer range', () => {
  it('answers 404 on the review and administration routes, never a server error', async () => {
    const cases: [Client, string, string, unknown, string][] = [
      [jordan, 'POST', '/api/answers/{id}/rate', { helpful: true }, 'No answer with that id.'],
      [jordan, 'POST', '/api/answers/{id}/flag', { reason: 'Checking a large id.' }, 'No answer with that id.'],
      [morgan, 'POST', '/api/review/{id}', { action: 'confirm' }, 'No review item with that id.'],
      [morgan, 'DELETE', '/api/playbook/withdrawals/{id}', undefined, 'No withdrawal with that id.'],
      [riley, 'PATCH', '/api/admin/users/{id}', { active: true }, 'No account with that id.'],
    ]
    for (const [client, method, path, body, error] of cases) {
      for (const id of ['2147483648', '1e10', '9007199254740993', '2147483647', '0', '-1']) {
        const r = await client.req(method, path.replace('{id}', id), body)
        expect(r.status, `${method} ${path} with ${id}`).toBe(404)
        expect(r.json, `${method} ${path} with ${id}`).toEqual({ error })
      }
    }
  })
})

// ---------------------------------------------------------------- api-5

describe('api-5 account links listed twice', () => {
  it('links a unit or team listed twice once, and the audit log records what was stored', async () => {
    const links = async (email: string) => (await riley.get('/api/admin/users')).json.users.find((u: { email: string }) => u.email === email) as { unitIds: string[]; teamIds: string[] }
    const priya = await idOf(EMAIL.hrbp2)
    const dana = await idOf(EMAIL.managerD)
    expect((await links(EMAIL.hrbp2)).unitIds).toEqual(['carrow', 'dunmore'])

    const once = await riley.patch(`/api/admin/users/${priya}`, { unitIds: ['carrow', 'carrow'] })
    expect(once.status).toBe(200)
    expect((await links(EMAIL.hrbp2)).unitIds).toEqual(['carrow'])
    const back = await riley.patch(`/api/admin/users/${priya}`, { unitIds: ['dunmore', 'carrow', 'dunmore'] })
    expect(back.status).toBe(200)
    expect((await links(EMAIL.hrbp2)).unitIds).toEqual(['carrow', 'dunmore'])
    const audit = await app.db.auditLog.findFirstOrThrow({ where: { action: 'update account', target: EMAIL.hrbp2 }, orderBy: { id: 'desc' } })
    expect(JSON.parse(audit.detail!)).toEqual({ unitIds: ['dunmore', 'carrow'] })

    const team = await riley.patch(`/api/admin/users/${dana}`, { teamIds: ['D', 'D'] })
    expect(team.status).toBe(200)
    expect((await links(EMAIL.managerD)).teamIds).toEqual(['D'])
    expect(await app.db.managerTeam.count({ where: { userId: dana } })).toBe(1)
  })
})

// ---------------------------------------------------------------- api-6

describe('api-6 requests the server cannot read', () => {
  it('get a plain sentence by status, never the parser’s or router’s message, which can quote the request', async () => {
    const READ = { error: 'The request could not be read.' }
    const LARGE = { error: 'The request is too large.' }
    const json = { 'content-type': 'application/json' }
    const post = (body: string, headers: Record<string, string> = json): RequestInit => ({ method: 'POST', headers, body })
    const cases: [string, string, RequestInit, number, object][] = [
      ['truncated JSON', '/api/interventions/preview', post('{"startDate": "2026-10-01",'), 400, READ],
      ['markup in the JSON', '/api/interventions/preview', post('{"note": </textarea><script>x</script>}'), 400, READ],
      ['JSON null', '/api/interventions/preview', post('null'), 400, READ],
      ['a body past 64 KB', '/api/interventions/preview', post(JSON.stringify({ pad: 'x'.repeat(70_000) })), 413, LARGE],
      ['a body that is not deflated', '/api/interventions/preview', post('{"a":1}', { ...json, 'content-encoding': 'deflate' }), 400, READ],
      ['an unknown content encoding', '/api/interventions/preview', post('{"a":1}', { ...json, 'content-encoding': 'br2<b>' }), 415, READ],
      ['an unknown charset', '/api/interventions/preview', post('{"a":1}', { 'content-type': 'application/json; charset=klingon' }), 415, READ],
      ['malformed JSON on sign-in', '/api/auth/login', post('{bad'), 400, READ],
      ['an address that does not decode', '/api/teams/%E0%A4%A', { method: 'GET' }, 400, READ],
    ]
    for (const [name, path, init, status, body] of cases) {
      const r = await fetch(`${app.url}${path}`, init)
      const text = await r.text()
      expect(r.status, name).toBe(status)
      expect(r.headers.get('content-type'), name).toMatch(/^application\/json/)
      expect(JSON.parse(text), name).toEqual(body)
      for (const leak of ['</textarea', 'script', 'KLINGON', 'br2', 'JSON at position', 'Unexpected token', 'decode param', 'header check', 'entity too large']) expect(text, `${name}: ${leak}`).not.toContain(leak)
    }
  })
})

// ---------------------------------------------------------------- api-7

describe('api-7 no stored copy of an API response', () => {
  it('asks the browser to keep none, signed in or not, for errors and the summary download too (D105)', async () => {
    const summary = await jordan.post('/api/summaries', {})
    expect(summary.status).toBe(201)
    const download = await jordan.get(`/api/summaries/${summary.json.id}/download`)
    expect(download.headers.get('content-disposition')).toMatch(/^attachment/)
    const malformed = await fetch(`${app.url}/api/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' })
    const responses: [string, { status: number; headers: Headers }, number][] = [
      ['GET /api/auth/me signed out', await app.client().get('/api/auth/me'), 401],
      ['GET /api/teams', await jordan.get('/api/teams'), 200],
      ['GET /api/interventions/IL-1042', await jordan.get('/api/interventions/IL-1042'), 200],
      ['GET /api/summaries/:id/download', download, 200],
      ['GET /api/nope', await jordan.get('/api/nope'), 404],
      ['GET /api/review as HR business partner', await jordan.get('/api/review'), 403],
      ['POST /api/ask with malformed JSON', malformed, 400],
      ['GET /api/health', await app.client().get('/api/health'), 200],
    ]
    for (const [name, r, status] of responses) {
      expect(r.status, name).toBe(status)
      expect(r.headers.get('cache-control'), name).toBe('no-store')
    }
  })
})

// ---------------------------------------------------------------- api-9

describe('api-9 withdrawing a playbook entry', () => {
  it('refuses a type the playbook has no row for, and still withdraws a menu type, retired or not', async () => {
    const r = await morgan.post('/api/playbook/withdrawals', { type: 'No such option', function: 'Customer service', reason: 'Checking the type check' })
    expect(r.status).toBe(400)
    expect(r.json).toEqual({ error: 'Choose an entry and give a reason.' })
    expect(await app.db.playbookWithdrawal.count()).toBe(0)
    expect((await morgan.get('/api/playbook')).json.withdrawals).toEqual([])

    // A retired menu type keeps its row in the playbook, so it can still be withdrawn and restored.
    const option = await app.db.menuOption.findFirstOrThrow({ where: { status: 'Active' }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] })
    await app.db.menuOption.update({ where: { id: option.id }, data: { status: 'Retired' } })
    try {
      const w = await morgan.post('/api/playbook/withdrawals', { type: option.type, function: 'Card disputes and fraud', reason: 'Checking a retired type.' })
      expect(w.status).toBe(201)
      expect(w.json).toMatchObject({ type: option.type, function: 'Card disputes and fraud' })
      expect((await morgan.delete(`/api/playbook/withdrawals/${w.json.id}`)).status).toBe(204)
    } finally {
      await app.db.menuOption.update({ where: { id: option.id }, data: { status: 'Active' } })
    }
    expect(await app.db.playbookWithdrawal.count()).toBe(0)
  })
})

// ---------------------------------------------------------------- auth-5

describe('auth-5 switching roles', () => {
  it('answers 400 to anything that is not one of the five role names, and keeps the role in use', async () => {
    expect((await jordan.post('/api/auth/role', { role: 'leader' })).status).toBe(200)
    try {
      for (const role of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', ['admin'], [['hrbp']], {}, 5, null, true, 'ADMIN', 'boss', undefined]) {
        const r = await jordan.post('/api/auth/role', { role })
        expect(r.status, JSON.stringify(role)).toBe(400)
        expect(r.json, JSON.stringify(role)).toEqual({ error: 'Choose one of the five roles.' })
      }
      expect((await jordan.get('/api/auth/me')).json.user.role).toBe('leader')
    } finally {
      expect((await jordan.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    }
    // A real role that a one-role account does not hold is still refused as before.
    const sam = await app.as(EMAIL.manager)
    const r = await sam.post('/api/auth/role', { role: 'admin' })
    expect(r.status).toBe(403)
    expect(r.json).toEqual({ error: 'This account cannot switch to that role.' })
  })
})

// ---------------------------------------------------------------- govern-3

/** A general answer to `question`, stored for the account that holds every role as Ask stores one. */
async function plantAnswer(question: string) {
  const answer = {
    answerType: 'general',
    restatement: 'You asked how ImpactLoop compares teams.',
    explanation: 'ImpactLoop compares a team with similar teams that ran nothing aimed at the same item or outcome.',
    explanationSource: 'ai',
    verdicts: [],
    trend: null,
    playbook: null,
    summary: null,
    library: [],
    decline: null,
    clarifyingQuestion: null,
    notes: [],
    checkStatus: 'passed',
    model: 'fake-model',
    synthetic: true,
    allowedNumbers: [],
    allowedTeams: [],
  }
  return app.db.agentQuery.create({ data: { userId: jordanId, conversationId: randomUUID(), question, answerType: 'general', answer: JSON.stringify(answer), model: 'fake-model', toolsCalled: '[]', latencyMs: 1, cacheKey: `qa-review ${randomUUID()}`, checkStatus: 'passed' } })
}

/** A planted answer its asker has flagged, and its review item. */
async function flagged(question: string) {
  const q = await plantAnswer(question)
  const r = await jordan.post(`/api/answers/${q.id}/flag`, { reason: 'Checking the review flow.' })
  expect(r.status).toBe(200)
  return { q, item: await app.db.reviewItem.findUniqueOrThrow({ where: { queryId: q.id } }) }
}

const reviewNotices = (q: { id: number; conversationId: string }) => app.db.notification.count({ where: { userId: jordanId, kind: 'review', link: `/ask?c=${q.conversationId}&turn=${q.id}` } })
const reviewAudits = (q: { id: number }) => app.db.auditLog.count({ where: { action: { startsWith: 'review ' }, target: String(q.id) } })
/** Passes every check a general answer's correction gets: no number, team, label or causal word. */
const CORRECTION = 'ImpactLoop compares results with similar groups that ran nothing aimed at the same item or outcome.'

describe('govern-3 one review per item', () => {
  it('refuses a review of an item already reviewed: the retraction and its note stand, with one notice and one audit entry', async () => {
    const { q, item } = await flagged('QA: how does ImpactLoop compare teams?')
    const retract = await morgan.post(`/api/review/${item.id}`, { action: 'retract', note: 'Withdrawn while checking.' })
    expect(retract.status).toBe(200)
    expect(retract.json).toEqual({ status: 'Retracted' })
    // A queue tab opened before the retraction still offers every action.
    for (const body of [{ action: 'confirm' }, { action: 'retract', note: 'Again.' }, { action: 'correct', explanation: CORRECTION }]) {
      const late = await morgan.post(`/api/review/${item.id}`, body)
      expect(late.status, body.action).toBe(409)
      expect(late.json, body.action).toEqual({ error: REVIEWED })
    }
    expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ status: 'Retracted', reviewNote: 'Withdrawn while checking.' })
    expect(await app.db.agentQuery.findUniqueOrThrow({ where: { id: q.id } })).toMatchObject({ retracted: true, correctedExplanation: null })
    expect(await reviewNotices(q)).toBe(1)
    expect(await reviewAudits(q)).toBe(1)
    expect((await morgan.get('/api/review')).json.items.find((i: { id: number }) => i.id === item.id)).toMatchObject({ status: 'Retracted', reviewNote: 'Withdrawn while checking.' })
  })

  it('lets one of two reviews sent at once decide the item, so the asker hears one outcome', async () => {
    const { q, item } = await flagged('QA: what does Tier 3 mean?')
    // Both wait after reading the item, still open, until the other has read it too.
    const barrier = twoArrivals()
    holds.reviewStamp = () => barrier.arrive()
    let both
    try {
      both = await Promise.all([morgan.post(`/api/review/${item.id}`, { action: 'retract' }), morgan.post(`/api/review/${item.id}`, { action: 'confirm' })])
    } finally {
      holds.reviewStamp = null
    }
    expect(barrier.met).toBe(true)
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect(both.find((r) => r.status === 409)!.json).toEqual({ error: REVIEWED })
    const won = both.find((r) => r.status === 200)!.json.status as string
    expect(['Retracted', 'Confirmed']).toContain(won)
    expect((await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe(won)
    expect((await app.db.agentQuery.findUniqueOrThrow({ where: { id: q.id } })).retracted).toBe(won === 'Retracted')
    expect(await reviewNotices(q)).toBe(1)
    expect(await reviewAudits(q)).toBe(1)
  })

  it('refuses a correction of an item already confirmed, and a new flag still reopens it for review (UX-12)', async () => {
    const { q, item } = await flagged('QA: how are similar teams chosen?')
    expect((await morgan.post(`/api/review/${item.id}`, { action: 'confirm' })).status).toBe(200)
    const late = await morgan.post(`/api/review/${item.id}`, { action: 'correct', explanation: CORRECTION })
    expect(late.status).toBe(409)
    expect(late.json).toEqual({ error: REVIEWED })
    expect(await app.db.agentQuery.findUniqueOrThrow({ where: { id: q.id } })).toMatchObject({ correctedExplanation: null })
    expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ status: 'Confirmed' })

    expect((await jordan.post(`/api/answers/${q.id}/flag`, { reason: 'Still unclear to me.' })).status).toBe(200)
    expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ status: 'Open', reason: 'Flagged' })
    const fixed = await morgan.post(`/api/review/${item.id}`, { action: 'correct', explanation: CORRECTION })
    expect(fixed.status).toBe(200)
    expect(fixed.json).toEqual({ status: 'Corrected' })
    expect(await app.db.agentQuery.findUniqueOrThrow({ where: { id: q.id } })).toMatchObject({ correctedExplanation: CORRECTION })
    expect(await reviewNotices(q)).toBe(2)
  })

  it('refuses a flag on an answer a reviewer retracted, which leaves its item reviewed and tells reviewers nothing', async () => {
    const { q, item } = await flagged('QA: what is a focus item?')
    expect((await morgan.post(`/api/review/${item.id}`, { action: 'retract', note: 'Withdrawn.' })).status).toBe(200)
    const flagNotices = () => app.db.notification.count({ where: { kind: 'flag' } })
    const before = await flagNotices()
    // The asker's tab, opened before the retraction, still shows Flag.
    const r = await jordan.post(`/api/answers/${q.id}/flag`, { reason: 'Flagging it from an older tab.' })
    expect(r.status).toBe(409)
    expect(r.json).toEqual({ error: RETRACTED })
    expect(await app.db.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ status: 'Retracted', reason: 'Flagged', reviewNote: 'Withdrawn.' })
    expect((await app.db.answerFeedback.findFirstOrThrow({ where: { queryId: q.id } })).flagReason).toBe('Checking the review flow.')
    expect(await flagNotices()).toBe(before)
  })
})

// ---------------------------------------------------------------- govern-10

describe('govern-10 check notes in the review queue', () => {
  it('lists each note once when the check made today finds again what the answer check noted', async () => {
    // IL-0920 (Estate Settlement): productivity rose. An explanation stored as rewritten says it fell, and the answer check of the
    // first wording noted just that (agent.ts keeps those notes with the rewritten answer).
    const engine = await app.services.data.engine()
    const iv = engine.interventions.get('IL-0920')!
    const sum = interventionSummary(engine, iv)
    const productivity = sum.assessment.lines.find((l) => l.measure === 'productivity')!
    expect(productivity.estimate).toBeGreaterThan(0)
    const explanation = `Productivity fell ${Math.abs(productivity.estimate).toFixed(1)} pts; productivity was lower than at similar teams.`
    const verdicts = [{ interventionId: iv.id, teamId: iv.teamId, teamName: sum.teamName, typeLabel: sum.typeLabel, status: sum.status, assessment: sum.assessment, charts: [], discussion: null }]
    const answer = { answerType: 'verdict', restatement: 'You asked about the recognition routine on Estate Settlement.', explanation, explanationSource: 'ai', verdicts, trend: null, playbook: null, summary: null, library: [], decline: null, clarifyingQuestion: null, notes: [], checkStatus: 'rewritten', model: 'fake-model', synthetic: true, allowedNumbers: [], allowedTeams: [iv.teamId] }
    const notes = directionNotes(answer as unknown as StoredAnswer)
    expect(notes.length).toBeGreaterThan(0)
    const q = await app.db.agentQuery.create({
      data: { userId: jordanId, conversationId: randomUUID(), question: 'Did the recognition routine on Estate Settlement help?', answerType: 'verdict', answer: JSON.stringify(answer), model: 'fake-model', toolsCalled: '[]', latencyMs: 1, cacheKey: `qa-review ${randomUUID()}`, checkStatus: 'rewritten', checkNotes: JSON.stringify([notes[0]]) },
    })
    // Reopened, it reads rule-based only and waits for review (D143).
    const item = await app.db.reviewItem.create({ data: { queryId: q.id, reason: 'Rule-based only', dueBy: '2026-10-29' } })
    const listed = (await morgan.get('/api/review')).json.items.find((i: { id: number }) => i.id === item.id)
    expect(listed.query.checkStatus).toBe('rule-based-only')
    expect(listed.query.checkNotes).toEqual([...new Set(notes)])
    expect(listed.query.checkNotes).toContain(notes[0])
  })
})

// ---------------------------------------------------------------- govern-2 (moves the current date, so it runs last)

describe('govern-2 adding the quarter the confirmation named', () => {
  const add = (body?: unknown) => riley.post('/api/admin/quarters/next', body)
  const state = () => app.db.appState.findUniqueOrThrow({ where: { id: 1 } })
  const loaded = async (id: string) => (await app.db.quarter.findUniqueOrThrow({ where: { id } })).loaded

  it('loads the named quarter once: the same confirmation again changes nothing', async () => {
    const first = await add({ quarterId: '2026Q4' })
    expect(first.status).toBe(200)
    expect(first.json).toMatchObject({ ok: true, quarter: '2026Q4', currentDate: '2027-01-01' })
    const loads = await app.db.dataLoad.count()

    const again = await add({ quarterId: '2026Q4' })
    expect(again.status).toBe(409)
    expect(again.json).toMatchObject({ ok: false, error: QUARTER_CHANGED })
    expect(await state()).toMatchObject({ loadedThrough: '2026Q4', currentDate: '2027-01-01' })
    expect(await loaded('2027Q1')).toBe(false)
    expect(await app.db.dataLoad.count()).toBe(loads)
    const active = await app.db.user.count({ where: { active: true } })
    const notices = await app.db.notification.groupBy({ by: ['userId'], where: { kind: 'quarter' }, _count: { _all: true } })
    expect(notices).toHaveLength(active)
    for (const n of notices) expect(n._count._all, `user ${n.userId}`).toBe(1)
    // A quarter that is not the next one is refused the same way.
    expect((await add({ quarterId: '2027Q2' })).json).toMatchObject({ ok: false, error: QUARTER_CHANGED })
    expect(await loaded('2027Q2')).toBe(false)
  })

  it('lets one of two adds of the same quarter sent at once load it, and refuses the other with 409', async () => {
    // Both wait after looking up the next quarter, until the other has looked too, so both checked it before either loads.
    const barrier = twoArrivals()
    holds.bundleCheck = () => barrier.arrive()
    let both
    try {
      both = await Promise.all([add({ quarterId: '2027Q1' }), add({ quarterId: '2027Q1' })])
    } finally {
      holds.bundleCheck = null
    }
    expect(barrier.met).toBe(true)
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect(both.find((r) => r.status === 409)!.json).toMatchObject({ ok: false, error: QUARTER_CHANGED })
    expect(await state()).toMatchObject({ loadedThrough: '2027Q1', currentDate: '2027-04-01' })
    expect(await loaded('2027Q2')).toBe(false)
    expect(await app.db.dataLoad.count({ where: { quarterId: '2027Q1' } })).toBe(1)
    expect(await app.db.notification.count({ where: { kind: 'quarter' } })).toBe(2 * (await app.db.user.count({ where: { active: true } })))
  })

  it('records no rejected load when another add has loaded the quarter while its bundle was being checked', async () => {
    // The first add waits just before it reads the latest loaded week, until a second add of the same quarter is done.
    let reached!: () => void
    let release!: () => void
    const atCheck = new Promise<void>((r) => (reached = r))
    const released = new Promise<void>((r) => (release = r))
    let held = false
    holds.bundleCheck = async () => {
      if (held) return
      held = true
      reached()
      await released
    }
    let stale
    try {
      stale = add({ quarterId: '2027Q2' })
      await atCheck
      const fresh = await add({ quarterId: '2027Q2' })
      expect(fresh.status).toBe(200)
    } finally {
      release()
      holds.bundleCheck = null
    }
    const late = await stale
    expect(late.status).toBe(409)
    expect(late.json).toMatchObject({ ok: false, error: QUARTER_CHANGED })
    expect(await app.db.dataLoad.findMany({ where: { quarterId: '2027Q2' }, select: { status: true } })).toEqual([{ status: 'loaded' }])
    expect(await state()).toMatchObject({ loadedThrough: '2027Q2', currentDate: '2027-07-01' })
  })

  it('still adds the next quarter for a request that names none, as scripts send it', async () => {
    const r = await add()
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ ok: true, quarter: '2027Q3', currentDate: '2027-10-01' })
    const loads = await app.db.dataLoad.count()
    expect((await add({ quarterId: '2027Q3' })).json).toMatchObject({ ok: false, error: QUARTER_CHANGED })
    expect(await app.db.dataLoad.count()).toBe(loads)
    expect(await state()).toMatchObject({ loadedThrough: '2027Q3', currentDate: '2027-10-01' })
  })

  it('loads nothing when a reset lands while the add is being prepared, so no quarter is skipped (server-1)', async () => {
    const reset = async () => expect((await riley.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
    await reset()
    expect((await add({ quarterId: '2026Q4' })).status).toBe(200)
    // The add of 2027Q1 waits just before it reads the latest loaded week, until a reset back to 2026Q3 is done.
    let reached!: () => void
    let release!: () => void
    const atCheck = new Promise<void>((r) => (reached = r))
    const released = new Promise<void>((r) => (release = r))
    let held = false
    holds.bundleCheck = async () => {
      if (held) return
      held = true
      reached()
      await released
    }
    let stale
    try {
      stale = add({ quarterId: '2027Q1' })
      await atCheck
      await reset()
    } finally {
      release()
      holds.bundleCheck = null
    }
    const late = await stale
    expect(late.status, late.text).toBe(409)
    expect(late.json).toMatchObject({ ok: false, error: QUARTER_CHANGED })
    expect(await state()).toMatchObject({ loadedThrough: '2026Q3' })
    expect([await loaded('2026Q4'), await loaded('2027Q1')]).toEqual([false, false])
  })
})
