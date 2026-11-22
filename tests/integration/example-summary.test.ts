// The example leadership summary a fresh development database holds (UX audit R-08), so the leader view has
// one to read: approved and frozen by the demo account for the latest quarter, figures from the rules (FR-12)
// with at least 4 teams each, rule-based wording that passes the same recheck as an approval, labeled
// synthetic, and never seeded for tests or production.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { formatDate } from '../../shared/dates'
import { SYNTHETIC_NOTICE } from '../../shared/domain'
import { CURRENT_DATE } from '../../server/data/generator'
import { checkWording, templateWording } from '../../server/routes/summaries'
import { Services } from '../../server/services'
import { resetData } from '../../server/services/quarters'
import { seedExampleSummary } from '../../server/services/seed'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm } from '../helpers/fake-llm'
import { ANY_TEAM } from '../helpers/teams'

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let leader: Client

/** A JSON value with numbers rounded to 9 places and confidence and tier lists sorted, so summation order does not matter. */
function normalized(v: unknown, key?: string): unknown {
  if (typeof v === 'number') return Math.round(v * 1e9) / 1e9
  if (Array.isArray(v)) return key === 'confidences' || key === 'tiers' ? [...v].sort() : v.map((x) => normalized(x))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalized(x, k)]))
  return v
}

beforeAll(async () => {
  app = await startApp()
  // Test databases start with no summary.
  expect(await app.db.leadershipSummary.count()).toBe(0)
  expect(await seedExampleSummary(app.db, 'development')).toBe(1)
  hrbp = await app.as(EMAIL.hrbp)
  leader = await app.as(EMAIL.leader)
})
afterAll(async () => app?.close())

const example = async () => app.db.leadershipSummary.findFirstOrThrow()

describe('R-08 example leadership summary', () => {
  it('is seeded once, and never for tests or production', async () => {
    for (const env of ['test', 'production', 'development']) expect(await seedExampleSummary(app.db, env), env).toBe(0)
    expect(await app.db.leadershipSummary.count()).toBe(1)
  })

  it('is the demo account’s approved, frozen summary for the latest quarter, dated on the synthetic current date', async () => {
    const jordan = await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })
    const row = await example()
    expect(row).toMatchObject({ status: 'Approved', quarterId: '2026Q3', requestedById: jordan.id, approvedById: jordan.id })
    expect(row.approvedAt?.toISOString()).toBe(`${CURRENT_DATE}T12:00:00.000Z`)
    const list = (await hrbp.get('/api/summaries')).json.summaries
    expect(list.map((s: { id: number }) => s.id)).toEqual([row.id])
    expect(list[0]).toMatchObject({ approvedBy: 'Jordan Ellery', quarterLabel: 'Q3 2026' })
    expect((await hrbp.patch(`/api/summaries/${row.id}`, { wording: JSON.parse(row.wording) })).status).toBe(409)
    expect((await hrbp.post(`/api/summaries/${row.id}/approve`)).status).toBe(409)
  })

  it('shows leaders the facts recorded for acceptance scenario 5, naming no team', async () => {
    const list = (await leader.get('/api/summaries')).json.summaries
    expect(list).toHaveLength(1)
    const facts = list[0].facts
    expect(normalized(facts)).toEqual(normalized(JSON.parse(readFileSync('data/ground_truth.json', 'utf8')).acceptance_scenario_5_summary.facts))
    expect(JSON.stringify(facts)).not.toMatch(ANY_TEAM)
  })

  it('uses the rule-based template wording, which passes the FR-12 recheck and claims no causation', async () => {
    const row = await example()
    const facts = JSON.parse(row.facts)
    const wording = JSON.parse(row.wording)
    expect(wording).toEqual(templateWording(facts))
    expect(await checkWording(app.services, wording, facts)).toEqual([])
    const text = Object.values(wording).join(' ')
    expect(text).not.toMatch(ANY_TEAM)
    expect(text).not.toMatch(/\b(caused|proved|because of|due to|led to|drove|resulted in)\b/i)
    expect(text).toMatch(/coincided with/)
  })

  it('downloads labeled synthetic, with its approver and date, naming no team', async () => {
    const r = await leader.get(`/api/summaries/${(await example()).id}/download`)
    expect(r.status).toBe(200)
    expect(r.text).toContain('Synthetic data')
    expect(r.text).toContain(SYNTHETIC_NOTICE)
    expect(r.text).toContain(`Approved ${formatDate(CURRENT_DATE)} by Jordan Ellery`)
    expect(r.text).not.toMatch(ANY_TEAM)
  })

  it('comes back after an administrator resets the data outside tests, and not in tests', { timeout: 120_000 }, async () => {
    const adminId = (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.admin } })).id
    await resetData(app.services, adminId)
    expect(await app.db.leadershipSummary.count()).toBe(0)
    await resetData(new Services(app.db, { ...app.services.cfg, appEnv: 'development', seedProfile: 'development' }, new FakeLlm()), adminId)
    expect(await app.db.leadershipSummary.findMany({ select: { status: true, quarterId: true } })).toEqual([{ status: 'Approved', quarterId: '2026Q3' }])
  })
})
