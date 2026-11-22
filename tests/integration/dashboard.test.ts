// Intervention dashboard (FR-13): one row per team in scope, listed alphabetically and never sorted,
// ranked or scored, with interventions, completion, latest verdict and logging completeness; notices
// for overdue check-ins and uncategorized "Other" entries; and unit-level figures only for leaders.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quarterById } from '../../shared/calendar'
import { daysBetween } from '../../shared/dates'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { ANY_TEAM } from '../helpers/teams'

const COMPLETIONS = ['Carried out', 'Partly carried out', 'Not carried out', 'Completion unknown', 'Not yet assessed']
const MIN_TEAMS = 4

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let hrbp2: Client
let leader: Client
let currentDate: string
/** Interventions each HR business partner can see, with their current assessments. */
let mine: any[]
let theirs: any[]
let teams: { id: string; name: string; unitId: string }[]
let checkIns: { interventionId: string; dueDate: string; recordedDate: string | null }[]

beforeAll(async () => {
  app = await startApp()
  hrbp = await app.as(EMAIL.hrbp)
  hrbp2 = await app.as(EMAIL.hrbp2)
  leader = await app.as(EMAIL.leader)
  currentDate = (await hrbp.get('/api/meta')).json.currentDate
  mine = (await hrbp.get('/api/interventions')).json.interventions
  theirs = (await hrbp2.get('/api/interventions')).json.interventions
  teams = await app.db.team.findMany({ select: { id: true, name: true, unitId: true } })
  checkIns = await app.db.checkIn.findMany({ select: { interventionId: true, dueDate: true, recordedDate: true } })
})
afterAll(async () => app?.close())

const alphabetical = (names: string[]) => [...names].sort((a, b) => a.localeCompare(b))
const recordedFor = (ids: Set<string>) => checkIns.filter((c) => ids.has(c.interventionId) && c.recordedDate !== null && c.recordedDate <= currentDate)
const onTime = (rec: typeof checkIns) => rec.filter((c) => daysBetween(c.dueDate, c.recordedDate!) <= 7).length
const overdueFor = (id: string) => checkIns.filter((c) => c.interventionId === id && !(c.recordedDate && c.recordedDate <= currentDate) && c.dueDate < currentDate).length

/** Every key anywhere in a JSON value. */
function keysDeep(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) keysDeep(x, out)
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.add(k)
      keysDeep(x, out)
    }
  return out
}

describe('FR-13 intervention dashboard', () => {
  it('lists all 48 teams alphabetically for the HR business partner of all four sites, and a narrower one’s units only', async () => {
    const d = await hrbp.get('/api/dashboard')
    expect(d.status).toBe(200)
    expect(d.json.kind).toBe('teams')
    expect(teams).toHaveLength(48)
    const rows = d.json.rows
    expect(rows).toHaveLength(48)
    expect(rows.map((r: any) => r.team.id).sort()).toEqual(teams.map((t) => t.id).sort())
    const names = rows.map((r: any) => r.team.name)
    expect(names).toEqual(alphabetical(names))
    expect(names[0]).toBe('Account Maintenance')
    expect(names[names.length - 1]).toBe('Wire Fraud Investigations')
    expect(d.json.kpis.teams).toBe(48)

    // The test-only HR business partner of Carrow and Dunmore gets exactly those units' 24 teams.
    const theirTeams = teams.filter((t) => t.unitId === 'carrow' || t.unitId === 'dunmore')
    expect(theirTeams).toHaveLength(24)
    const other = (await hrbp2.get('/api/dashboard')).json
    expect(other.rows.map((r: any) => r.team.id).sort()).toEqual(theirTeams.map((t) => t.id).sort())
    expect(other.kpis.teams).toBe(24)
  })

  it('gives each team its interventions, completion, latest verdict and logging completeness', async () => {
    const d = (await hrbp.get('/api/dashboard')).json
    expect(d.latestAnnualSurvey).toBe('Q4 2025')
    const annual = quarterById('2025Q4')!
    for (const row of d.rows) {
      const id = row.team.id
      const own = mine.filter((iv) => iv.teamId === id)
      expect(row.interventions.map((x: any) => x.id).sort(), id).toEqual(own.map((x) => x.id).sort())
      for (const x of row.interventions) expect(x.typeLabel, id).toBe(own.find((o) => o.id === x.id).typeLabel)

      // A team that has logged nothing yet (Scam Recovery) has no latest verdict and nothing recorded.
      if (own.length === 0) {
        expect(row, id).toMatchObject({ latest: null, loggedSinceAnnual: false, onTimeShare: null, overdue: 0 })
        continue
      }

      // Latest verdict and its completion (B06): the most recently started intervention with a verdict, or, while none
      // has one, the most recently started intervention.
      const withVerdict = own.filter((iv) => iv.assessment.state === 'verdict')
      const pool = withVerdict.length ? withVerdict : own
      const newest = pool.reduce((m, iv) => (iv.startDate > m ? iv.startDate : m), '')
      expect(pool.filter((iv) => iv.startDate === newest).map((iv) => iv.id), id).toContain(row.latest.id)
      const latest = own.find((iv) => iv.id === row.latest.id)
      expect(COMPLETIONS, id).toContain(row.latest.completion)
      expect(row.latest.completion, id).toBe(latest.assessment.completion)
      expect(row.latest.stateLabel, id).toBe(latest.assessment.stateLabel)
      expect(row.latest.label, id).toBe(latest.assessment.label ?? null)
      expect(row.latest.tier, id).toBe(latest.assessment.tier)

      // Logging completeness: an intervention logged since the latest annual survey, and the on-time check-in share.
      expect(typeof row.loggedSinceAnnual, id).toBe('boolean')
      const logged = own.map((iv) => iv.loggedDate as string)
      if (logged.some((x) => x >= annual.arrives)) expect(row.loggedSinceAnnual, id).toBe(true)
      else if (logged.every((x) => x < annual.surveyOpens)) expect(row.loggedSinceAnnual, id).toBe(false)
      const rec = recordedFor(new Set(own.map((iv) => iv.id)))
      if (rec.length === 0) expect(row.onTimeShare, id).toBeNull()
      else expect(row.onTimeShare, id).toBeCloseTo(onTime(rec) / rec.length, 10)
    }
    const byId = new Map(d.rows.map((r: any) => [r.team.id, r]))
    expect(byId.get('C')).toMatchObject({ loggedSinceAnnual: true, latest: { id: 'IL-1042', label: 'Meaningful improvement', completion: 'Carried out', tier: 3 } })
    expect(byId.get('D')).toMatchObject({ loggedSinceAnnual: false, latest: { id: 'IL-0984', label: 'Decline' } })
    expect(byId.get('M')).toMatchObject({ loggedSinceAnnual: true, latest: { id: 'IL-1077', label: null, stateLabel: 'Below the evidence minimum', completion: 'Not yet assessed' } })
    expect(byId.get('K')).toMatchObject({ latest: { id: 'IL-1051', label: null, stateLabel: 'Not reportable' } })
    // Deposit Account Services's newest intervention has no verdict yet (its completion is unknown), and International Banking's is below the evidence
    // minimum: each row keeps the team's latest verdict, with that intervention's completion.
    expect(byId.get('G')).toMatchObject({ latest: { id: 'IL-0995', label: 'No meaningful change', stateLabel: 'No meaningful change', completion: 'Carried out', tier: 3 } })
    expect(byId.get('DD')).toMatchObject({ latest: { id: 'IL-0985', label: 'No meaningful change', completion: 'Carried out', tier: 3 } })
    expect(d.rows.filter((r: any) => r.interventions.length === 0).map((r: any) => r.team.id)).toEqual(['LL'])
    expect(d.kpis.loggedSinceAnnual).toBe(d.rows.filter((r: any) => r.loggedSinceAnnual).length)
    expect(d.rows.some((r: any) => r.onTimeShare !== null && r.onTimeShare < 1)).toBe(true)
  })

  it('cannot be sorted, ranked or scored', async () => {
    const base = (await hrbp.get('/api/dashboard')).json
    const order = base.rows.map((r: any) => r.team.id)
    for (const q of ['?sort=verdict', '?sort=-name', '?sort=onTimeShare&order=desc', '?orderBy=interventions&direction=desc', '?sort=latest&rank=true']) {
      const r = await hrbp.get(`/api/dashboard${q}`)
      expect(r.status, q).toBe(200)
      expect(r.json.rows.map((x: any) => x.team.id), q).toEqual(order)
    }
    expect([...keysDeep(base)].filter((k) => /rank|score|percentile|quartile|position/i.test(k))).toEqual([])
  })

  it('raises notices for overdue check-ins and uncategorized "Other" entries', async () => {
    const d = (await hrbp.get('/api/dashboard')).json
    const ids = new Set(mine.map((iv) => iv.id))
    for (const n of d.notices) expect(ids.has(n.interventionId), n.interventionId).toBe(true)

    // Overdue: check-ins past their due date and not recorded, on active interventions whose check-ins
    // are still open (they end at a stop or at the final verdict, FR-03).
    const overdue = new Map(mine.filter((iv) => iv.status === 'Active' && iv.checkInsOpen).map((iv) => [iv.id as string, overdueFor(iv.id)] as const).filter(([, n]) => n > 0))
    expect(mine.some((iv) => iv.status === 'Active' && !iv.checkInsOpen && overdueFor(iv.id) > 0)).toBe(true)
    expect(overdue.size).toBeGreaterThan(0)
    const overdueNotices = d.notices.filter((n: any) => n.kind === 'overdue')
    expect(overdueNotices.map((n: any) => n.interventionId).sort()).toEqual([...overdue.keys()].sort())
    // Each opens Check-ins at its own intervention's rows.
    for (const n of overdueNotices) expect(n.link).toBe(`/check-ins?intervention=${n.interventionId}`)
    for (const row of d.rows) {
      const n = mine.filter((iv) => iv.teamId === row.team.id).reduce((s, iv) => s + (overdue.get(iv.id) ?? 0), 0)
      expect(row.overdue, row.team.id).toBe(n)
    }
    expect(d.kpis.overdue).toBe([...overdue.values()].reduce((a, b) => a + b, 0))

    // Once check-ins have ended, a missing one can no longer be recorded, so it raises no "record it" notice.
    const ended = new Set(mine.filter((iv) => !iv.checkInsOpen && iv.assessment.state === 'completion-unknown').map((iv) => iv.id as string))
    expect(ended.size).toBeGreaterThan(0)
    expect(d.notices.filter((n: any) => n.kind === 'completion-unknown' && ended.has(n.interventionId))).toEqual([])

    // Uncategorized "Other" entries: they wait for an HR business partner before joining the playbook.
    const others = await app.db.intervention.findMany({ where: { type: 'Other', playbookCategory: null, teamId: { in: [...new Set(mine.map((iv) => iv.teamId as string))] } }, select: { id: true } })
    expect(others.map((o) => o.id).sort()).toEqual(['IL-0938', 'IL-0995', 'IL-1016', 'IL-1068'])
    const uncategorized = d.notices.filter((n: any) => n.kind === 'uncategorized')
    expect(uncategorized.map((n: any) => n.interventionId).sort()).toEqual(['IL-0938', 'IL-0995', 'IL-1016', 'IL-1068'])
    // Each opens Menu at its own entry, marked (R-03).
    for (const n of uncategorized) expect(n.link).toBe(`/menu?entry=${n.interventionId}`)
  })

  it('shows a manager only their own teams', async () => {
    const m = await app.as(EMAIL.manager)
    const d = (await m.get('/api/dashboard')).json
    expect(d.kind).toBe('teams')
    // Deposit Account Services before Mortgage Servicing.
    expect(d.rows.map((r: any) => r.team.id)).toEqual(['G', 'C'])
    expect(d.kpis.teams).toBe(2)
    const allowed = new Set(mine.filter((iv) => iv.teamId === 'C' || iv.teamId === 'G').map((iv) => iv.id))
    expect(d.kpis.interventions).toBe(allowed.size)
    expect(d.rows.flatMap((r: any) => r.interventions.map((x: any) => x.id)).sort()).toEqual([...allowed].sort())
    for (const n of d.notices) expect(allowed.has(n.interventionId), n.interventionId).toBe(true)
    expect(d.notices.map((n: any) => n.kind).sort()).toEqual(['overdue', 'uncategorized'])
    for (const x of d.recent) expect(['C', 'G']).toContain(x.teamId)
    expect(JSON.stringify(d)).not.toMatch(/Team (?![CG]\b)[A-Z]{1,2}\b/)

    for (const [email, only] of [
      [EMAIL.managerD, 'D'],
      [EMAIL.managerQQ, 'QQ'],
    ] as const) {
      const other = (await (await app.as(email)).get('/api/dashboard')).json
      expect(other.rows.map((r: any) => r.team.id), email).toEqual([only])
    }
  })

  it('shows leaders units only, with figures hidden when they cover fewer than 4 teams', async () => {
    const r = await leader.get('/api/dashboard')
    expect(r.status).toBe(200)
    const d = r.json
    expect(d.kind).toBe('units')
    expect(d.rows).toBeUndefined()
    expect(d.notices).toBeUndefined()
    expect(d.recent).toBeUndefined()
    const text = JSON.stringify(d)
    expect(text).not.toMatch(ANY_TEAM)
    expect(text).not.toMatch(/\bIL-\d{4}\b/)
    expect([...keysDeep(d)].filter((k) => /^(team|teamId|teamName|interventions?|latest)$/.test(k))).toEqual([])

    const units = await app.db.unit.findMany()
    expect(d.units.map((u: any) => u.unitName)).toEqual(alphabetical(units.map((u) => u.name)))
    // As of the latest quarter, as the page says, and as its leadership summary counts (B02): interventions started by
    // its end, and check-ins recorded by then.
    const { loadedThrough } = (await hrbp.get('/api/meta')).json
    expect(d.latestQuarter).toBe(loadedThrough.label)
    const lastDay = quarterById(loadedThrough.id)!.lastDay
    const all = [...mine, ...theirs].filter((iv) => !iv.loggedDuringUse && iv.startDate <= lastDay)
    const teamOf = new Map(all.map((iv) => [iv.id as string, iv.teamId as string]))
    for (const u of d.units) {
      // Follow-through only: no verdict count per unit, which a summary's headline count would give back by
      // subtraction (api-1). A new per-unit figure means revisiting this list.
      expect(Object.keys(u).sort(), u.unitName).toEqual(['carriedOutShare', 'onTimeShare', 'teams', 'teamsWithInterventions', 'unitId', 'unitName'])
      const unitTeams = new Set(teams.filter((t) => t.unitId === u.unitId).map((t) => t.id))
      expect(u.teams, u.unitName).toBe(unitTeams.size)
      const ivs = all.filter((iv) => unitTeams.has(iv.teamId))
      const withIv = new Set(ivs.map((iv) => iv.teamId)).size
      const ok = withIv >= MIN_TEAMS
      expect(u.teamsWithInterventions, u.unitName).toBe(ok ? withIv : null)

      const rec = recordedFor(new Set(ivs.map((iv) => iv.id))).filter((c) => c.recordedDate! <= lastDay)
      if (u.onTimeShare !== null) {
        expect(new Set(rec.map((c) => teamOf.get(c.interventionId))).size, u.unitName).toBeGreaterThanOrEqual(MIN_TEAMS)
        expect(u.onTimeShare, u.unitName).toBeCloseTo(onTime(rec) / rec.length, 10)
      }
      const assessed = ivs.filter((iv) => iv.assessment.completion !== 'Not yet assessed' && iv.status !== 'Stopped')
      if (u.carriedOutShare !== null) {
        expect(new Set(assessed.map((iv) => iv.teamId)).size, u.unitName).toBeGreaterThanOrEqual(MIN_TEAMS)
        expect(u.carriedOutShare, u.unitName).toBeCloseTo(assessed.filter((iv) => iv.assessment.completion === 'Carried out').length / assessed.length, 10)
      }
    }
    // The same units in the latest quarter's leadership summary read the same (B02): check-ins recorded after the
    // quarter's end count toward neither.
    expect(checkIns.some((c) => c.recordedDate !== null && c.recordedDate > lastDay && c.recordedDate <= currentDate)).toBe(true)
    const summary = await hrbp.post('/api/summaries', { quarterId: loadedThrough.id })
    expect(summary.status).toBe(201)
    expect(summary.json.facts.followThrough.length).toBeGreaterThan(0)
    for (const s of summary.json.facts.followThrough) {
      const u = d.units.find((x: any) => x.unitName === s.unit)
      expect({ unit: u.unitName, teams: u.teamsWithInterventions, onTimeShare: u.onTimeShare, carriedOutShare: u.carriedOutShare }, s.unit).toEqual(s)
    }

    // Leaders have no team-level views at all.
    for (const path of ['/api/teams', '/api/teams/C', '/api/interventions', '/api/check-ins', '/api/interventions/IL-1042']) expect((await leader.get(path)).status, path).toBe(403)
  })

  it('is not offered to reviewers or administrators', async () => {
    for (const email of [EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).get('/api/dashboard')).status, email).toBe(403)
    expect((await app.client().get('/api/dashboard')).status).toBe(401)
  })

  it('updates its notices when an "Other" entry is categorized or a new one is logged', async () => {
    const cat = await hrbp.post('/api/interventions/IL-0995/categorize', { category: 'Recognition routine' })
    expect(cat.status).toBe(200)
    const log = await hrbp.post('/api/interventions', { teamIds: ['A'], type: 'Other', otherName: 'Lunch and learn', focusItem: 'Q12', outcome: 'turnover', startDate: currentDate, owner: 'Team member', checkInWeeks: 4 })
    expect(log.status).toBe(201)
    const id: string = log.json.created[0].id
    expect(Number(id.replace('IL-', ''))).toBeGreaterThan(1100)

    const d = (await hrbp.get('/api/dashboard')).json
    const uncategorized = d.notices.filter((n: any) => n.kind === 'uncategorized').map((n: any) => n.interventionId)
    expect(uncategorized).not.toContain('IL-0995')
    expect(uncategorized).toContain('IL-1068')
    expect(uncategorized).toContain(id)
    const rowA = d.rows.find((r: any) => r.team.id === 'A')
    expect(rowA.interventions.map((x: any) => x.id)).toContain(id)
    expect(rowA.loggedSinceAnnual).toBe(true)
    expect(d.rows.map((r: any) => r.team.name)).toEqual(alphabetical(d.rows.map((r: any) => r.team.name)))
  })

  // Last: it logs an entry and switches a reviewer mode.
  it('offers Home’s Start here example only where Mortgage Servicing is in scope, never a copy logged during use, and none while verdicts are paused', async () => {
    const example = { interventionId: 'IL-1042', teamName: 'Mortgage Servicing', typeLabel: 'Weekly one-on-ones', question: 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?' }
    expect((await hrbp.get('/api/dashboard')).json.startHere).toEqual(example)
    expect((await (await app.as(EMAIL.manager)).get('/api/dashboard')).json.startHere).toEqual(example)
    for (const c of [hrbp2, await app.as(EMAIL.managerD), await app.as(EMAIL.managerQQ)]) expect((await c.get('/api/dashboard')).json.startHere).toBeNull()
    expect((await leader.get('/api/dashboard')).json).not.toHaveProperty('startHere')
    const copy = await hrbp.post('/api/interventions', { teamIds: ['C'], type: 'Weekly one-on-ones', focusItem: 'Q05', outcome: 'turnover', startDate: currentDate, owner: 'Manager', checkInWeeks: 4 })
    expect(copy.status).toBe(201)
    expect((await hrbp.get('/api/dashboard')).json.startHere).toEqual(example)
    const reviewer = await app.as(EMAIL.reviewer)
    expect((await reviewer.patch('/api/reviewer-modes', { pauseVerdicts: true })).status).toBe(200)
    try {
      expect((await hrbp.get('/api/dashboard')).json.startHere).toBeNull()
    } finally {
      expect((await reviewer.patch('/api/reviewer-modes', { pauseVerdicts: false })).status).toBe(200)
    }
  })
})
