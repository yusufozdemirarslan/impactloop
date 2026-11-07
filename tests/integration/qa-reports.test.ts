// QA fixes owned by reports (November 6, 2026), through the API: Leader Home without per-unit verdict counts (api-1),
// summaries that never nest (api-3), summary ids past the integer range (api-4), started totals that would reveal a
// hidden unit (api-10), summaries held back while verdicts are paused (govern-1), an HR business partner's summaries kept
// to the units they hold (govern-11), the drafting model's input (govern-12) and the check-in history's total (log-2).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PAUSED_SUMMARY_NOTE } from '../../server/agent/history'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm } from '../helpers/fake-llm'

const ALL_UNITS = ['Ashford Center', 'Bellmont Center', 'Carrow Center', 'Dunmore Center']
const UNIT_KEYS = ['carriedOutShare', 'onTimeShare', 'teams', 'teamsWithInterventions', 'unitId', 'unitName']
const VERDICT_WORDS = /Meaningful improvement|No meaningful change|Mixed result|Decline|Consider expanding|Review or retire|Keep testing/

const llm = new FakeLlm()
let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let hrbp2: Client
let leader: Client
let reviewer: Client
let admin: Client
let manager: Client
let currentDate: string

beforeAll(async () => {
  // The default fake model answers the wording request with '{}', so the rule-based template wording applies. A new
  // summary is an AI request, and this file requests more of them in a minute than the default limit.
  app = await startApp({ llm, cfg: { aiRateLimitPerMinute: 1_000 } })
  hrbp = await app.as(EMAIL.hrbp)
  hrbp2 = await app.as(EMAIL.hrbp2)
  leader = await app.as(EMAIL.leader)
  reviewer = await app.as(EMAIL.reviewer)
  admin = await app.as(EMAIL.admin)
  manager = await app.as(EMAIL.manager)
  currentDate = (await hrbp.get('/api/meta')).json.currentDate
})
afterAll(async () => app?.close())

const shownRows = (f: { followThrough: { teams: number | null }[] }) => f.followThrough.reduce((n, u) => n + (u.teams ?? 0), 0)
const wording = (f: any) => ({
  intro: `This summary covers interventions started by the end of ${f.quarterLabel}. Each figure covers at least 4 teams and names no team or person.`,
  results: 'Results so far show what coincided with interventions, alongside results that showed no meaningful change.',
  caveats: 'These results describe what coincided with each intervention and are not proof.',
  closing: 'Teams and managers decide what to do next, using these results in their team reviews.',
})

async function draft(c: Client = hrbp, body: Record<string, unknown> = {}) {
  const r = await c.post('/api/summaries', body)
  expect(r.status).toBe(201)
  return r.json
}
async function approved(c: Client = hrbp, body: Record<string, unknown> = {}) {
  const s = await draft(c, body)
  expect((await c.patch(`/api/summaries/${s.id}`, { wording: wording(s.facts) })).status).toBe(200)
  const a = await c.post(`/api/summaries/${s.id}/approve`)
  expect(a.status).toBe(200)
  return a.json
}
const setPause = async (on: boolean) => expect((await reviewer.patch('/api/reviewer-modes', { pauseVerdicts: on })).status).toBe(200)

describe('api-1 Leader Home and the approved summary together', () => {
  it('give leaders no per-unit verdict count, and no unit’s teams by subtraction', async () => {
    const s = await approved(hrbp)
    expect(s.units).toEqual(ALL_UNITS)
    const d = (await leader.get('/api/dashboard')).json
    expect(d.kind).toBe('units')
    for (const u of d.units) expect(Object.keys(u).sort(), u.unitName).toEqual(UNIT_KEYS)
    expect(JSON.stringify(d)).not.toMatch(VERDICT_WORDS)
    // The same quarter's summary: its started teams less the units Leader Home shows leave none or at least 4 teams.
    const f = (await leader.get(`/api/summaries/${s.id}`)).json.facts
    expect(d.latestQuarter).toBe(f.quarterLabel)
    const rest = f.startedTeams - d.units.reduce((n: number, u: any) => n + (u.teamsWithInterventions ?? 0), 0)
    expect(rest === 0 || rest >= 4, `rest ${rest}`).toBe(true)
    // Nothing on it changes while verdicts are paused, as it holds no verdict.
    await setPause(true)
    try {
      expect((await leader.get('/api/dashboard')).json).toEqual(d)
    } finally {
      await setPause(false)
    }
  })
})

describe('api-3 the all-roles account’s summaries all cover the same four sites (D35)', () => {
  it('requests every summary for all four sites, so approved summaries never nest', async () => {
    for (const quarterId of ['2026Q3', '2025Q4']) {
      const s = await draft(hrbp, { quarterId })
      expect(s.units, quarterId).toEqual(ALL_UNITS)
      expect(s.facts.units, quarterId).toEqual(ALL_UNITS)
    }
  })
})

describe('api-4 summary ids past the integer range', () => {
  it('answer 404, never 500, on every summary route', async () => {
    const s = await draft()
    for (const id of ['2147483648', '9007199254740993', '1e10']) {
      expect((await hrbp.get(`/api/summaries/${id}`)).status, id).toBe(404)
      expect((await hrbp.get(`/api/summaries/${id}/download`)).status, id).toBe(404)
      expect((await hrbp.patch(`/api/summaries/${id}`, { wording: wording(s.facts) })).status, id).toBe(404)
      expect((await hrbp.post(`/api/summaries/${id}/approve`)).status, id).toBe(404)
      expect((await leader.get(`/api/summaries/${id}`)).status, id).toBe(404)
    }
    expect((await hrbp.get('/api/summaries/2147483647')).json).toEqual({ error: 'No summary with that id.' })
  })
})

describe('api-8 a summary request whose quarter cannot be read', () => {
  it('is refused, never drafted for the latest quarter, while no quarter or null still means the latest', async () => {
    const count = () => app.db.leadershipSummary.count()
    const before = await count()
    for (const quarterId of [['2026Q3'], 5, {}, true]) {
      const r = await hrbp.post('/api/summaries', { quarterId })
      expect(r.status, JSON.stringify(quarterId)).toBe(400)
      expect(r.json).toEqual({ error: 'Choose a quarter whose data has arrived.' })
    }
    expect(await count()).toBe(before)
    const latest = (await hrbp.get('/api/meta')).json.loadedThrough.id
    expect((await draft(hrbp)).quarterId).toBe(latest)
    expect((await draft(hrbp, { quarterId: null })).quarterId).toBe(latest)
  })
})

describe('api-10 started totals beside a hidden unit', () => {
  it('leave none or at least 4 teams for the hidden units, in every quarter’s summary', async () => {
    const quarters: string[] = (await hrbp.get('/api/meta')).json.quarters.map((q: { id: string }) => q.id)
    const hiddenIn: string[] = []
    for (const quarterId of quarters) {
      const f = (await draft(hrbp, { quarterId })).facts
      if (f.startedTeams === null) {
        expect(f.started, quarterId).toBeNull()
        if (shownRows(f) > 0) hiddenIn.push(quarterId)
        continue
      }
      const rest = f.startedTeams - shownRows(f)
      expect(rest === 0 || rest >= 4, `${quarterId}: ${f.startedTeams} teams less the shown units leaves ${rest}`).toBe(true)
    }
    expect(hiddenIn).toEqual(expect.arrayContaining(['2025Q1', '2025Q2', '2025Q3']))
  })

  it('says so on the Q3 2025 sheet’s data and in its download, for its HR business partner and for leaders', async () => {
    const s = await approved(hrbp, { quarterId: '2025Q3' })
    expect(s.facts.followThrough.map((u: { teams: number | null }) => u.teams)).toEqual([null, 6, 9, 10])
    expect([s.facts.started, s.facts.startedTeams]).toEqual([null, null])
    for (const c of [hrbp, leader]) {
      const html = (await c.get(`/api/summaries/${s.id}/download`)).text
      expect(html).toContain('<p class="lede">Ashford Center, Bellmont Center, Carrow Center and Dunmore Center · 48 teams · Interventions started by the end of Q3 2025 (totals hidden to protect small groups), with verdicts as of that quarter</p>')
      expect(html).not.toMatch(/started on \d+ teams/)
    }
  })

  it('hides the totals of a summary stored before the fix, on screen and in the download, and keeps the rest as stored', async () => {
    const s = await draft(hrbp, { quarterId: '2025Q3' })
    const row = await app.db.leadershipSummary.findUniqueOrThrow({ where: { id: s.id } })
    // As stored before the fix: 37 interventions on 28 teams, beside rows of 6, 9 and 10 teams (Ashford's 3 hidden).
    const stored = JSON.stringify({ ...JSON.parse(row.facts), started: 37, startedTeams: 28 })
    const jordan = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })
    const old = await app.db.leadershipSummary.create({ data: { quarterId: '2025Q3', unitIds: row.unitIds, status: 'Approved', facts: stored, wording: row.wording, requestedById: jordan.id, approvedById: jordan.id, approvedAt: row.createdAt, createdAt: row.createdAt } })
    for (const c of [hrbp, leader]) {
      const shown = (await c.get(`/api/summaries/${old.id}`)).json
      expect([shown.facts.started, shown.facts.startedTeams]).toEqual([null, null])
      expect(shown.facts.followThrough).toEqual(s.facts.followThrough)
      const listed = (await c.get('/api/summaries')).json.summaries.find((x: { id: number }) => x.id === old.id)
      expect([listed.facts.started, listed.facts.startedTeams]).toEqual([null, null])
      const html = (await c.get(`/api/summaries/${old.id}/download`)).text
      expect(html).toContain('Interventions started by the end of Q3 2025 (totals hidden to protect small groups), with verdicts as of that quarter')
      expect(html).not.toContain('37 interventions started on 28 teams')
    }
    // The database keeps what it stored.
    expect((await app.db.leadershipSummary.findUniqueOrThrow({ where: { id: old.id } })).facts).toBe(stored)
  })
})

describe('govern-1 leadership summaries while reviewers pause verdicts', () => {
  it('are held back for HR business partners and leaders, then come back unchanged', async () => {
    const done = await approved(hrbp)
    const pending = await draft(hrbp)
    const before = { hrbp: (await hrbp.get('/api/summaries')).json, leader: (await leader.get('/api/summaries')).json }
    expect([before.hrbp.paused, before.leader.paused]).toEqual([false, false])
    expect(before.leader.summaries.map((x: { id: number }) => x.id)).toContain(done.id)
    const notices = await app.db.notification.count({ where: { kind: 'summary' } })
    await setPause(true)
    try {
      for (const c of [hrbp, leader]) {
        const r = await c.get('/api/summaries')
        expect(r.status).toBe(200)
        expect(r.json).toEqual({ summaries: [], quarters: before.hrbp.quarters, paused: true })
        expect(r.text).not.toMatch(VERDICT_WORDS)
      }
      const held = { status: 409, json: { error: PAUSED_SUMMARY_NOTE } }
      for (const [c, id] of [
        [hrbp, pending.id],
        [hrbp, done.id],
        [leader, done.id],
      ] as const) {
        expect(await c.get(`/api/summaries/${id}`), `open ${id}`).toMatchObject(held)
        expect(await c.get(`/api/summaries/${id}/download`), `download ${id}`).toMatchObject(held)
      }
      expect(await hrbp.patch(`/api/summaries/${pending.id}`, { wording: wording(pending.facts) })).toMatchObject(held)
      expect(await hrbp.post(`/api/summaries/${pending.id}/approve`)).toMatchObject(held)
      // A new request waits as before, and the pause tells nothing about a summary the reader cannot open.
      expect((await hrbp.post('/api/summaries')).status).toBe(409)
      expect((await leader.get(`/api/summaries/${pending.id}`)).status).toBe(403)
      expect((await hrbp.get('/api/summaries/999999')).status).toBe(404)
      // Nothing was approved or announced.
      expect((await app.db.leadershipSummary.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe('Draft')
      expect(await app.db.notification.count({ where: { kind: 'summary' } })).toBe(notices)
    } finally {
      await setPause(false)
    }
    expect((await hrbp.get('/api/summaries')).json).toEqual(before.hrbp)
    expect((await leader.get('/api/summaries')).json).toEqual(before.leader)
    expect((await hrbp.get(`/api/summaries/${done.id}`)).status).toBe(200)
  })
})

describe('govern-11 an HR business partner unlinked from a unit', () => {
  it('no longer lists, opens, edits, approves or downloads the summaries that cover it, until relinked', async () => {
    const priya = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp2 } })
    const both = await approved(hrbp2)
    const pending = await draft(hrbp2)
    expect(both.units).toEqual(['Carrow Center', 'Dunmore Center'])
    const listed = async () => (await hrbp2.get('/api/summaries')).json.summaries.map((x: { id: number }) => x.id)
    const unlink = await admin.patch(`/api/admin/users/${priya.id}`, { unitIds: ['carrow'] })
    expect(unlink.status).toBe(200)
    let carrowOnly: any
    try {
      carrowOnly = await draft(hrbp2)
      expect(carrowOnly.units).toEqual(['Carrow Center'])
      const ids = await listed()
      expect(ids).toContain(carrowOnly.id)
      expect(ids).not.toContain(both.id)
      expect(ids).not.toContain(pending.id)
      for (const s of [both, pending]) {
        expect(await hrbp2.get(`/api/summaries/${s.id}`)).toMatchObject({ status: 403, json: { error: 'You cannot open this summary.' } })
        expect(await hrbp2.get(`/api/summaries/${s.id}/download`)).toMatchObject({ status: 403, json: { error: 'You cannot open this summary.' } })
        expect(await hrbp2.patch(`/api/summaries/${s.id}`, { wording: wording(s.facts) })).toMatchObject({ status: 403, json: { error: 'You cannot edit this summary.' } })
        expect(await hrbp2.post(`/api/summaries/${s.id}/approve`)).toMatchObject({ status: 403, json: { error: 'You cannot approve this summary.' } })
      }
      expect((await hrbp2.get(`/api/summaries/${carrowOnly.id}`)).status).toBe(200)
      expect((await hrbp2.get(`/api/summaries/${carrowOnly.id}/download`)).status).toBe(200)
      // Leaders read every approved summary whatever an HR business partner's units are.
      expect((await leader.get(`/api/summaries/${both.id}`)).status).toBe(200)
    } finally {
      expect((await admin.patch(`/api/admin/users/${priya.id}`, { unitIds: ['carrow', 'dunmore'] })).status).toBe(200)
    }
    const ids = await listed()
    for (const s of [both, pending, carrowOnly]) expect(ids).toContain(s.id)
    expect((await hrbp2.get(`/api/summaries/${both.id}`)).status).toBe(200)
    expect((await hrbp2.get(`/api/summaries/${both.id}/download`)).status).toBe(200)
    expect((await hrbp2.patch(`/api/summaries/${pending.id}`, { wording: wording(pending.facts) })).status).toBe(200)
  })
})

describe('govern-12 the model drafting a summary’s wording', () => {
  it('reads the sheet header’s figures under names that say what they count, and is told never to add numbers up', async () => {
    llm.calls.length = 0
    const s = await draft(hrbp)
    const call = llm.calls.find((c) => c.jsonSchema?.name === 'wording')
    expect(call).toBeDefined()
    expect(call!.messages.find((m) => m.role === 'system')?.content).toContain('Use each number only as the facts give it, for what they say it counts; never add numbers together or work out a new one.')
    const input = JSON.parse(call!.messages.find((m) => m.role === 'user')!.content!)
    expect(input).toMatchObject({ teamsCovered: s.facts.teamsCovered, interventionsStartedByQuarterEnd: s.facts.started, teamsWithInterventionsStartedByQuarterEnd: s.facts.startedTeams })
    expect([input.teamsCovered, input.interventionsStartedByQuarterEnd, input.teamsWithInterventionsStartedByQuarterEnd]).toEqual([48, 85, 47])
  })
})

describe('log-2 the check-in history’s total', () => {
  const total = async (c: Client) => {
    const teams: string[] = (await c.get('/api/meta')).json.teams.map((t: { id: string }) => t.id)
    return app.db.checkIn.count({ where: { recordedDate: { not: null, lte: currentDate }, intervention: { teamId: { in: teams } } } })
  }

  it('counts every check-in recorded on the user’s teams, beyond the newest 40 the history lists', async () => {
    const all = (await hrbp.get('/api/check-ins')).json
    expect(all.history).toHaveLength(40)
    expect(all.historyTotal).toBe(await total(hrbp))
    expect(all.historyTotal).toBeGreaterThan(40)
    const own = (await manager.get('/api/check-ins')).json
    expect(own.historyTotal).toBe(await total(manager))
    expect(own.historyTotal).toBe(own.history.length)
  })

  it('rises with a check-in recorded and falls back when it is undone', async () => {
    const before = (await manager.get('/api/check-ins')).json.historyTotal
    const c = (await manager.get('/api/interventions/IL-1050')).json.checkIns.find((x: { number: number }) => x.number === 9)
    expect(c).toMatchObject({ dueDate: currentDate, recordedDate: null })
    expect((await manager.post(`/api/check-ins/${c.id}`, { response: 'Done as planned' })).status).toBe(200)
    expect((await manager.get('/api/check-ins')).json.historyTotal).toBe(before + 1)
    expect((await manager.post(`/api/check-ins/${c.id}/undo`, {})).status).toBe(200)
    expect((await manager.get('/api/check-ins')).json.historyTotal).toBe(before)
  })
})
