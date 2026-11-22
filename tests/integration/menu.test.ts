// The intervention menu (FR-01): five options plus "Other", each with a description, a definition of
// done and an editable suggested focus item and outcome; upkeep by HR business partners only, never
// altering past entries; and categorizing "Other" entries so they join the playbook, with an undo that
// takes them out again (R-15).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../../server/db'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { twoArrivals } from '../helpers/barrier'

// PRD Section 6 menu table: option, what the team does, focus item, intended outcome.
const PRD_MENU = [
  { type: 'Weekly one-on-ones', does: '15 to 30 minutes with each member, weekly', focusItem: 'Q05', outcome: 'turnover' },
  { type: 'Recognition routine', does: 'Specific weekly recognition from the manager and peers', focusItem: 'Q04', outcome: 'productivity' },
  { type: 'Coaching', does: 'A monthly development conversation per member, around one stretch goal', focusItem: 'Q06', outcome: 'csat' },
  { type: 'Workload rebalancing', does: 'Work reassigned fairly and matched to strengths', focusItem: 'Q03', outcome: 'turnover' },
  { type: 'Work-schedule redesign', does: 'Shifts reworked with the team for predictability and easier swaps', focusItem: 'Q02', outcome: 'absenteeism' },
]

interface Option {
  id: number
  type: string
  description: string
  definitionOfDone: string
  focusItem: string
  outcome: string
  status: string
}

/** Holds the first call until released and lets later ones through, so one request waits at that point while others run. */
function holdFirst() {
  let release!: () => void
  const released = new Promise<void>((resolve) => (release = resolve))
  let held!: () => void
  const holding = new Promise<void>((resolve) => (held = resolve))
  let arrived = 0
  return {
    /** Settles once the first call waits. */
    holding,
    release,
    async arrive() {
      arrived += 1
      if (arrived > 1) return
      held()
      await released
    },
  }
}

/** Armed only inside the undo race tests: the undo route's read of the latest category change waits here. */
let latestChangeRead: { arrive(): Promise<void> } | null = null
/** Armed only inside the categorize race test: the categorize route's read of the chosen menu option waits here. */
let menuOptionRead: ReturnType<typeof twoArrivals> | null = null

let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let manager: Client
beforeAll(async () => {
  app = await startApp({
    wrapDb: (db) =>
      db.$extends({
        query: {
          interventionChange: {
            async findFirst({ args, query }) {
              const found = await query(args)
              await latestChangeRead?.arrive()
              return found
            },
          },
          menuOption: {
            async findUnique({ args, query }) {
              const found = await query(args)
              await menuOptionRead?.arrive()
              return found
            },
          },
        },
      }) as unknown as Db,
  })
  hrbp = await app.as(EMAIL.hrbp)
  manager = await app.as(EMAIL.manager)
})
afterAll(async () => app?.close())

const option = (over: Record<string, unknown> = {}) => ({ type: 'Team huddle', description: 'A short weekly huddle on the team’s priorities.', definitionOfDone: 'The huddle happens every week and ends with owners for each action.', focusItem: 'Q07', outcome: 'csat', ...over })

async function menu(as: Client = hrbp) {
  const r = await as.get('/api/menu')
  expect(r.status).toBe(200)
  return r.json as { menu: Option[]; uncategorized: { id: string; otherName: string; teamId: string; loggedDuringUse: boolean }[] }
}

const optionId = async (type: string) => (await menu()).menu.find((m) => m.type === type)!.id

async function detail(id: string, as: Client = hrbp) {
  const r = await as.get(`/api/interventions/${id}`)
  expect(r.status).toBe(200)
  return r.json
}

/** What a past entry's record and verdict look like, to compare before and after a menu change. */
async function pastEntry(id: string, as: Client = hrbp) {
  const iv = (await detail(id, as)).intervention
  const a = iv.assessment
  return { type: iv.type, focusItem: iv.focusItem, outcome: iv.outcome, state: a.state, label: a.label ?? null, tier: a.tier, confidence: a.confidence ?? null, lines: a.lines, nextStep: a.nextStep }
}

const playbookCells = async (as: Client = hrbp) => (await as.get('/api/playbook')).json.cells as { type: string; function: string; teams: number; suppressed: boolean; counts: Record<string, number>; tier3: number }[]

describe('FR-01 intervention menu', () => {
  it('lists the five options, each with a description, a definition of done and a suggested focus item and outcome', async () => {
    const { menu: options } = await menu()
    expect(options.map((m) => ({ type: m.type, focusItem: m.focusItem, outcome: m.outcome, status: m.status }))).toEqual(PRD_MENU.map(({ type, focusItem, outcome }) => ({ type, focusItem, outcome, status: 'Active' })))
    for (const [i, m] of options.entries()) {
      expect(m.description.startsWith(PRD_MENU[i].does)).toBe(true)
      expect(m.definitionOfDone.length).toBeGreaterThan(10)
    }
    // "Other" is not a stored option: it is always available when logging.
    expect(options.some((m) => m.type.toLowerCase() === 'other')).toBe(false)
    // Options are team-wide: every unit and team sees the same menu.
    const shape = (xs: Option[]) => xs.map(({ type, description, definitionOfDone, focusItem, outcome, status }) => ({ type, description, definitionOfDone, focusItem, outcome, status }))
    expect(shape((await menu(await app.as(EMAIL.hrbp2))).menu)).toEqual(shape(options))
    // Managers pick from the menu while logging, through the shared metadata; the menu screen is for HR business partners.
    const meta = (await manager.get('/api/meta')).json
    expect(shape(meta.menu.filter((m: Option) => m.status === 'Active'))).toEqual(shape(options))
    for (const who of [manager, await app.as(EMAIL.leader), await app.as(EMAIL.reviewer)]) expect((await who.get('/api/menu')).status).toBe(403)
  })

  it('logs a named "Other" entry, which waits in the uncategorized list', async () => {
    const r = await hrbp.post('/api/interventions', { teamIds: ['J'], type: 'Other', otherName: 'Walking meetings', focusItem: 'Q10', outcome: 'turnover', startDate: '2026-11-02', owner: 'Manager', checkInWeeks: 4 })
    expect(r.status).toBe(201)
    const id = r.json.created[0].id
    expect((await menu()).uncategorized).toEqual(expect.arrayContaining([expect.objectContaining({ id, otherName: 'Walking meetings', teamId: 'J', loggedDuringUse: true })]))
    expect((await detail(id)).intervention).toMatchObject({ type: 'Other', typeLabel: 'Other: Walking meetings', categorized: false })
  })

  it('adds an option, refusing duplicates and "Other"', async () => {
    const r = await hrbp.post('/api/menu', option())
    expect(r.status).toBe(201)
    expect(r.json).toMatchObject({ type: 'Team huddle', focusItem: 'Q07', outcome: 'csat', status: 'Active' })
    expect((await menu()).menu.map((m) => m.type)).toEqual([...PRD_MENU.map((m) => m.type), 'Team huddle'])
    // Its description joins the reference library's menu descriptions (FR-20).
    expect((await hrbp.get('/api/library')).json.menu.map((m: Option) => m.type)).toContain('Team huddle')
    expect((await hrbp.post('/api/menu', option())).status).toBe(409)
    expect((await hrbp.post('/api/menu', option({ type: 'Coaching' }))).status).toBe(409)
    for (const type of ['Other', 'other', ' OTHER ']) expect((await hrbp.post('/api/menu', option({ type }))).status, type).toBe(400)
    for (const bad of [{ focusItem: 'Q00' }, { focusItem: 'Q13' }, { outcome: 'engagement' }, { definitionOfDone: undefined }, { description: 'x' }, { type: 'AB' }])
      expect((await hrbp.post('/api/menu', option({ type: 'Peer support', ...bad }))).status, JSON.stringify(bad)).toBe(400)
    expect((await menu()).menu.filter((m) => m.type === 'Team huddle' || m.type === 'Peer support').map((m) => m.type)).toEqual(['Team huddle'])
  })

  it('edits the description and suggested focus item and outcome, without altering past entries or the survey', async () => {
    const id = await optionId('Coaching')
    const original = (await menu()).menu.find((m) => m.id === id)!
    const past = ['IL-1077', 'IL-1046', 'IL-1008']
    const before = await Promise.all(past.map((x) => pastEntry(x)))
    const rowsBefore = await app.db.intervention.findMany({ where: { type: 'Coaching' }, orderBy: { id: 'asc' } })
    const itemsBefore = (await hrbp.get('/api/library')).json.items
    try {
      const r = await hrbp.patch(`/api/menu/${id}`, { description: 'Monthly development conversations, each around one stretch goal.', focusItem: 'Q11', outcome: 'productivity' })
      expect(r.status).toBe(200)
      expect(r.json).toMatchObject({ id, type: 'Coaching', focusItem: 'Q11', outcome: 'productivity', status: 'Active', description: 'Monthly development conversations, each around one stretch goal.' })
      expect((await menu()).menu.find((m) => m.id === id)).toMatchObject({ focusItem: 'Q11', outcome: 'productivity' })
      // Past coaching entries keep their own focus item, outcome and verdict (rebuilt from the data).
      await app.services.data.bump()
      expect(await Promise.all(past.map((x) => pastEntry(x)))).toEqual(before)
      expect(before.map((b) => [b.focusItem, b.outcome])).toEqual([
        ['Q06', 'csat'],
        ['Q06', 'productivity'],
        ['Q06', 'csat'],
      ])
      expect(await app.db.intervention.findMany({ where: { type: 'Coaching' }, orderBy: { id: 'asc' } })).toEqual(rowsBefore)
      // The menu never changes the survey.
      expect((await hrbp.get('/api/library')).json.items).toEqual(itemsBefore)
    } finally {
      const { description, focusItem, outcome } = original
      expect((await hrbp.patch(`/api/menu/${id}`, { description, focusItem, outcome })).status).toBe(200)
    }
  })

  it('retires an option: it stays listed as Retired, cannot be logged, and past entries and the playbook keep it', async () => {
    const id = await optionId('Workload rebalancing')
    const past = ['IL-0984', 'IL-1049', 'IL-0946']
    const before = await Promise.all(past.map((x) => pastEntry(x)))
    const cellsBefore = (await playbookCells()).filter((c) => c.type === 'Workload rebalancing')
    try {
      const r = await hrbp.patch(`/api/menu/${id}`, { status: 'Retired' })
      expect(r.status).toBe(200)
      expect(r.json).toMatchObject({ id, type: 'Workload rebalancing', status: 'Retired' })
      expect((await menu()).menu.find((m) => m.id === id)?.status).toBe('Retired')
      expect((await hrbp.get('/api/meta')).json.menu.find((m: Option) => m.id === id)?.status).toBe('Retired')
      expect((await hrbp.get('/api/library')).json.menu.map((m: Option) => m.type)).not.toContain('Workload rebalancing')
      const log = { teamIds: ['J'], type: 'Workload rebalancing', focusItem: 'Q03', outcome: 'turnover', startDate: '2026-11-02', owner: 'Manager', checkInWeeks: 4 }
      expect((await hrbp.post('/api/interventions', log)).status).toBe(400)
      await app.services.data.bump()
      expect(await Promise.all(past.map((x) => pastEntry(x)))).toEqual(before)
      expect(before.map((b) => b.type)).toEqual(['Workload rebalancing', 'Workload rebalancing', 'Workload rebalancing'])
      expect((await playbookCells()).filter((c) => c.type === 'Workload rebalancing')).toEqual(cellsBefore)
    } finally {
      expect((await hrbp.patch(`/api/menu/${id}`, { status: 'Active' })).json.status).toBe('Active')
    }
  })

  it('is maintained by HR business partners only', async () => {
    const before = (await menu()).menu
    const id = before.find((m) => m.type === 'Recognition routine')!.id
    expect((await manager.post('/api/menu', option({ type: 'Manager option' }))).status).toBe(403)
    expect((await manager.patch(`/api/menu/${id}`, { description: 'Changed by a manager.' })).status).toBe(403)
    expect((await manager.patch(`/api/menu/${id}`, { status: 'Retired' })).status).toBe(403)
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) {
      const c = await app.as(email)
      expect((await c.post('/api/menu', option({ type: 'Other role option' }))).status).toBe(403)
      expect((await c.patch(`/api/menu/${id}`, { status: 'Retired' })).status).toBe(403)
    }
    expect((await menu()).menu).toEqual(before)
  })

  it('saves an edit only over the fields as its screen showed them, so a stale tab never overwrites a change saved meanwhile (B08)', async () => {
    const id = await optionId('Coaching')
    const original = (await menu()).menu.find((m) => m.id === id)!
    try {
      const a = await hrbp.patch(`/api/menu/${id}`, { description: 'A monthly development conversation (edited in tab A).', from: { description: original.description } })
      expect(a.status).toBe(200)
      // Tab B opened the option before tab A saved, and changes the same field.
      const b = await hrbp.patch(`/api/menu/${id}`, { description: 'A monthly development conversation (edited in tab B).', from: { description: original.description } })
      expect(b.status).toBe(409)
      expect(b.json.error).toBe('Coaching changed meanwhile, in another tab or by someone else. Reload the page to see it as it is now.')
      expect((await menu()).menu.find((m) => m.id === id)).toMatchObject({ description: 'A monthly development conversation (edited in tab A).', outcome: original.outcome })
      // A field tab A left alone saves over the value both tabs showed, and keeps tab A's change.
      const c = await hrbp.patch(`/api/menu/${id}`, { outcome: 'productivity', from: { outcome: original.outcome } })
      expect(c.status).toBe(200)
      expect(c.json).toMatchObject({ description: 'A monthly development conversation (edited in tab A).', outcome: 'productivity' })
      // Anything but the fields' values is refused outright.
      expect((await hrbp.patch(`/api/menu/${id}`, { outcome: 'csat', from: 'stale' })).status).toBe(400)
    } finally {
      const { description, focusItem, outcome } = original
      expect((await hrbp.patch(`/api/menu/${id}`, { description, focusItem, outcome })).status).toBe(200)
    }
  })

  it('rejects unknown options and invalid edits, and keeps each option’s name', async () => {
    const id = await optionId('Recognition routine')
    expect((await hrbp.patch('/api/menu/99999', { status: 'Retired' })).status).toBe(404)
    expect((await hrbp.patch('/api/menu/abc', { status: 'Retired' })).status).toBe(404)
    for (const bad of [{ status: 'Archived' }, { focusItem: 'Q13' }, { outcome: 'engagement' }, { description: 'x' }])
      expect((await hrbp.patch(`/api/menu/${id}`, bad)).status, JSON.stringify(bad)).toBe(400)
    // Renaming would detach past entries from their option, so the name stays.
    const rename = await hrbp.patch(`/api/menu/${id}`, { type: 'Renamed routine' })
    expect(rename.status).toBe(400)
    expect(rename.json.error).toMatch(/keeps its name/)
    expect((await menu()).menu.find((m) => m.id === id)).toMatchObject({ type: 'Recognition routine', status: 'Active', focusItem: 'Q04', outcome: 'productivity' })
  })
})

describe('FR-01 categorizing "Other" entries', () => {
  it('lets an HR business partner categorize an "Other" entry, which then leaves the uncategorized list', async () => {
    const before = await menu()
    expect(before.uncategorized).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'IL-1068', otherName: 'Peer buddy program', teamId: 'E' }),
        expect.objectContaining({ id: 'IL-0995', otherName: 'Weekly team huddle', teamId: 'G' }),
      ]),
    )
    const dash = async () => (await hrbp.get('/api/dashboard')).json.notices.filter((n: { kind: string; interventionId: string }) => n.kind === 'uncategorized' && n.interventionId === 'IL-1068')
    expect(await dash()).toHaveLength(1)
    const assessed = (await detail('IL-1068')).intervention.assessment

    const r = await hrbp.post('/api/interventions/IL-1068/categorize', { category: 'Weekly one-on-ones' })
    expect(r.status).toBe(200)
    // With the change it saved, which an Undo names (UX-11).
    expect(r.json).toEqual({ category: 'Weekly one-on-ones', changeId: expect.any(Number) })
    expect(r.json.changeId).toBe((await app.db.interventionChange.findFirstOrThrow({ where: { interventionId: 'IL-1068' }, orderBy: { id: 'desc' } })).id)
    const after = await menu()
    expect(after.uncategorized.map((u) => u.id)).not.toContain('IL-1068')
    expect(after.uncategorized.map((u) => u.id)).toContain('IL-0995')
    expect(await dash()).toHaveLength(0)
    // The entry keeps its own short name, focus item and outcome; only its playbook category is set.
    const d = await detail('IL-1068')
    expect(d.intervention).toMatchObject({ type: 'Other', otherName: 'Peer buddy program', typeLabel: 'Other: Peer buddy program', categorized: true, focusItem: 'Q10', outcome: 'turnover' })
    expect(d.intervention.assessment.state).toBe(assessed.state)
    expect(d.history).toEqual([expect.objectContaining({ kind: 'categorize', field: 'playbookCategory', from: null, to: 'Weekly one-on-ones', affectsAssessment: false })])
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1068' } })).playbookCategory).toBe('Weekly one-on-ones')
  })

  it('adds an "Other" entry’s verdict to the playbook only once it is categorized', async () => {
    // "Other" entries can receive verdicts while uncategorized.
    const a = (await detail('IL-0995')).intervention.assessment
    expect(a).toMatchObject({ state: 'verdict', label: 'No meaningful change', tier: 3 })
    const cell = async () => (await playbookCells()).find((c) => c.type === 'Coaching' && c.function === 'Customer service')!
    const before = await cell()
    expect(before.suppressed).toBe(false)
    expect((await hrbp.post('/api/interventions/IL-0995/categorize', { category: 'Coaching' })).status).toBe(200)
    const after = await cell()
    expect(after.teams).toBe(before.teams + 1)
    expect(after.counts['No meaningful change']).toBe(before.counts['No meaningful change'] + 1)
    expect(after.tier3).toBe(before.tier3 + 1)
    for (const label of ['Meaningful improvement', 'Mixed result', 'Decline']) expect(after.counts[label]).toBe(before.counts[label])
  })

  it('undoes a category set in ImpactLoop: the entry waits again, leaves the playbook, and its history keeps both steps (R-15)', async () => {
    // The test above categorized Deposit Account Services's "Weekly team huddle" (IL-0995) as Coaching.
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-0995' } })).playbookCategory).toBe('Coaching')
    const cell = async () => (await playbookCells()).find((c) => c.type === 'Coaching' && c.function === 'Customer service')!
    const categorized = await cell()
    const r = await hrbp.post('/api/interventions/IL-0995/categorize/undo')
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ category: null, message: 'Undone: Weekly team huddle on Deposit Account Services is no longer categorized as Coaching. It is waiting to be categorized again.' })
    expect((await menu()).uncategorized.map((u) => u.id)).toContain('IL-0995')
    expect((await hrbp.get('/api/dashboard')).json.notices.filter((n: { kind: string; interventionId: string }) => n.kind === 'uncategorized' && n.interventionId === 'IL-0995')).toHaveLength(1)
    const after = await cell()
    expect(after.teams).toBe(categorized.teams - 1)
    expect(after.counts['No meaningful change']).toBe(categorized.counts['No meaningful change'] - 1)
    expect(after.tier3).toBe(categorized.tier3 - 1)
    const d = await detail('IL-0995')
    // The verdict never depended on the category.
    expect(d.intervention).toMatchObject({ categorized: false, assessment: { state: 'verdict', label: 'No meaningful change', tier: 3 } })
    expect(d.history.map((h: { kind: string; from: string | null; to: string | null; affectsAssessment: boolean }) => [h.kind, h.from, h.to, h.affectsAssessment])).toEqual([
      ['categorize', null, 'Coaching', false],
      ['uncategorize', 'Coaching', null, false],
    ])
    expect(await app.db.auditLog.count({ where: { action: 'undo categorize other entry', target: 'IL-0995' } })).toBe(1)
    expect((await hrbp.post('/api/interventions/IL-0995/categorize/undo')).status).toBe(409)
  })

  it('lets only an HR business partner of the entry’s units undo a category, and only one set in ImpactLoop (R-15)', async () => {
    const categoryOf = async (id: string) => (await app.db.intervention.findUniqueOrThrow({ where: { id } })).playbookCategory
    // Online Banking Support's "Peer buddy program" (IL-1068) was categorized in the first test of this block.
    expect(await categoryOf('IL-1068')).toBe('Weekly one-on-ones')
    expect((await manager.post('/api/interventions/IL-1068/categorize/undo')).status).toBe(403)
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).post('/api/interventions/IL-1068/categorize/undo')).status, email).toBe(403)
    // Carrow and Dunmore only (test-only account): Online Banking Support is in Ashford.
    expect((await (await app.as(EMAIL.hrbp2)).post('/api/interventions/IL-1068/categorize/undo')).status).toBe(403)
    // A write from another site never reaches the route.
    expect((await hrbp.req('POST', '/api/interventions/IL-1068/categorize/undo', {}, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await hrbp.post('/api/interventions/IL-1042/categorize/undo')).status).toBe(400)
    expect((await hrbp.post('/api/interventions/IL-9999/categorize/undo')).status).toBe(404)
    // Credit Limit Services's "Mentoring circles" came categorized with the original data: nothing to undo.
    const seeded = await hrbp.post('/api/interventions/IL-0936/categorize/undo')
    expect(seeded.status).toBe(409)
    expect(seeded.json.error).toMatch(/original data/)
    expect(await categoryOf('IL-0936')).toBe('Coaching')
    expect(await categoryOf('IL-1068')).toBe('Weekly one-on-ones')
  })

  it('takes back one step only, to the category before, and only once when two undos arrive together (R-15)', async () => {
    const categoryOf = async () => (await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1068' } })).playbookCategory
    // Online Banking Support's "Peer buddy program" (IL-1068), categorized as Weekly one-on-ones, gets a second category (D51), over the
    // category the request names (UX-11).
    expect((await hrbp.post('/api/interventions/IL-1068/categorize', { category: 'Coaching', from: 'Weekly one-on-ones' })).json).toEqual({ category: 'Coaching', changeId: expect.any(Number) })
    // Both undos read the entry and its latest change before either writes (left alone, the second request reads after
    // the first has written), so only the write's own condition can stop the second.
    const gate = (latestChangeRead = twoArrivals())
    const undo = () => hrbp.post('/api/interventions/IL-1068/categorize/undo')
    const tries = await Promise.all([undo(), undo()]).finally(() => (latestChangeRead = null))
    expect(gate.met, 'both undos read the latest change before either wrote').toBe(true)
    expect(tries.map((t) => t.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(tries.find((t) => t.status === 200)!.json).toEqual({ category: 'Weekly one-on-ones', message: 'Undone: Peer buddy program on Online Banking Support is categorized as Weekly one-on-ones again.' })
    expect(tries.find((t) => t.status === 409)!.json.error).toMatch(/already undone/)
    expect(await categoryOf()).toBe('Weekly one-on-ones')
    // The first category stays: an undo is not undone in turn.
    const again = await hrbp.post('/api/interventions/IL-1068/categorize/undo')
    expect(again.status).toBe(409)
    expect(again.json.error).toMatch(/already undone/)
    expect(await categoryOf()).toBe('Weekly one-on-ones')
    expect((await menu()).uncategorized.map((u) => u.id)).not.toContain('IL-1068')
    expect((await detail('IL-1068')).history.map((h: { kind: string; from: string | null; to: string | null }) => [h.kind, h.from, h.to])).toEqual([
      ['categorize', null, 'Weekly one-on-ones'],
      ['categorize', 'Weekly one-on-ones', 'Coaching'],
      ['uncategorize', 'Coaching', 'Weekly one-on-ones'],
    ])
    expect(await app.db.auditLog.count({ where: { action: 'undo categorize other entry', target: 'IL-1068' } })).toBe(1)
  })

  it('places an "Other" entry categorized under a newly added option in the playbook', async () => {
    const hrbp2 = await app.as(EMAIL.hrbp2)
    expect((await hrbp2.post('/api/menu', option({ type: 'Focus time', focusItem: 'Q03', outcome: 'productivity' }))).status).toBe(201)
    // Carrow's "No-meeting Wednesdays" entry has a verdict and no category yet.
    expect((await detail('IL-1016', hrbp2)).intervention.assessment).toMatchObject({ state: 'verdict', label: 'No meaningful change' })
    expect((await menu(hrbp2)).uncategorized.map((u) => u.id)).toContain('IL-1016')
    const r = await hrbp2.post('/api/interventions/IL-1016/categorize', { category: 'Focus time' })
    expect(r.status).toBe(200)
    expect((await menu(hrbp2)).uncategorized.map((u) => u.id)).not.toContain('IL-1016')
    // Having left the uncategorized list, it must join the playbook under its new type, shown as
    // "too few teams" while fewer than 4 teams have verdicts.
    const cell = (await playbookCells(hrbp2)).find((c) => c.type === 'Focus time' && c.function === 'Customer service')
    expect(cell, 'playbook cell for the new "Focus time" option').toBeDefined()
    expect(cell?.suppressed).toBe(true)
  })

  it('is refused to managers and other roles, and only applies to "Other" entries in scope with a menu category', async () => {
    expect((await manager.post('/api/interventions/IL-0995/categorize', { category: 'Coaching' })).status).toBe(403)
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).post('/api/interventions/IL-0995/categorize', { category: 'Coaching' })).status).toBe(403)
    expect((await hrbp.post('/api/interventions/IL-1042/categorize', { category: 'Coaching' })).status).toBe(400)
    for (const category of ['Team offsite', 'Other', '', undefined]) expect((await hrbp.post('/api/interventions/IL-0995/categorize', { category })).status, String(category)).toBe(400)
    // An HR business partner outside the entry's units (test-only: Carrow and Dunmore) is refused for Deposit Account Services's entry.
    const categoryOf = async () => (await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-0995' } })).playbookCategory
    const was = await categoryOf()
    expect((await (await app.as(EMAIL.hrbp2)).post('/api/interventions/IL-0995/categorize', { category: 'Recognition routine' })).status).toBe(403)
    expect((await hrbp.post('/api/interventions/IL-9999/categorize', { category: 'Coaching' })).status).toBe(404)
    // A refused request changes nothing.
    expect(await categoryOf()).toBe(was)
    expect((await menu(await app.as(EMAIL.hrbp2))).uncategorized.map((u) => u.id)).toContain('IL-0938')
  })
})

describe('UX-11 categorizing over the category the screen showed, and undoing only the change it made', () => {
  /** Logs a fresh "Other" entry for Student Loan Servicing, waiting to be categorized; returns its id. */
  async function waiting(name: string) {
    const r = await hrbp.post('/api/interventions', { teamIds: ['J'], type: 'Other', otherName: name, focusItem: 'Q10', outcome: 'turnover', startDate: '2026-10-19', owner: 'Manager', checkInWeeks: 4 })
    expect(r.status, r.text).toBe(201)
    return r.json.created[0].id as string
  }
  const categoryOf = async (id: string) => (await app.db.intervention.findUniqueOrThrow({ where: { id } })).playbookCategory
  const changes = (id: string) => app.db.interventionChange.findMany({ where: { interventionId: id }, orderBy: { id: 'asc' } })
  const categorize = (id: string, body: Record<string, unknown>) => hrbp.post(`/api/interventions/${id}/categorize`, body)
  const undo = (id: string, body: Record<string, unknown> = {}) => hrbp.post(`/api/interventions/${id}/categorize/undo`, body)

  it('refuses the category an entry already has, and changes nothing', async () => {
    const id = await waiting('Desk rotation')
    expect((await categorize(id, { category: 'Coaching', from: null })).status).toBe(200)
    for (const body of [{ category: 'Coaching', from: 'Coaching' }, { category: 'Coaching' }]) {
      const r = await categorize(id, body)
      expect(r.status, JSON.stringify(body)).toBe(400)
      expect(r.json.error).toBe('This entry is already categorized as Coaching.')
    }
    expect(await categoryOf(id)).toBe('Coaching')
    expect(await changes(id)).toHaveLength(1)
    // Its one Undo still takes the entry back to waiting, so it never gets stuck.
    expect((await undo(id)).json).toMatchObject({ category: null })
  })

  it('refuses a category chosen on a screen that showed another one, so a stale tab never stacks a second category', async () => {
    const id = await waiting('Lunch and learn')
    const first = await categorize(id, { category: 'Coaching', from: null })
    expect(first.status).toBe(200)
    // A second tab, opened before, still shows the entry waiting.
    const stale = await categorize(id, { category: 'Recognition routine', from: null })
    expect(stale.status).toBe(409)
    expect(stale.json.error).toBe('The category of this entry changed meanwhile. Reload the page to see it as it is now.')
    expect(await categoryOf(id)).toBe('Coaching')
    expect((await changes(id)).map((c) => [c.kind, c.oldValue, c.newValue])).toEqual([['categorize', null, 'Coaching']])
    // Anything but a category name or none is refused outright.
    expect((await categorize(id, { category: 'Recognition routine', from: 7 })).status).toBe(400)
    // The first tab's Undo takes back its own change.
    expect((await undo(id, { changeId: first.json.changeId })).status).toBe(200)
    expect(await categoryOf(id)).toBeNull()
  })

  it('undoes only the change it names, and the latest change when it names none, as before', async () => {
    const id = await waiting('Quiet hours')
    const a = await categorize(id, { category: 'Coaching', from: null })
    expect((await undo(id, { changeId: a.json.changeId })).status).toBe(200)
    const b = await categorize(id, { category: 'Recognition routine', from: null })
    expect(b.status).toBe(200)
    // A late Undo for the first category, already taken back, cannot take back the second one.
    const late = await undo(id, { changeId: a.json.changeId })
    expect(late.status).toBe(409)
    expect(late.json.error).toMatch(/already undone/)
    expect(await categoryOf(id)).toBe('Recognition routine')
    for (const changeId of ['x', 0, -3, 1.5]) expect((await undo(id, { changeId })).status, String(changeId)).toBe(400)
    expect(await categoryOf(id)).toBe('Recognition routine')
    // A screen from before names no change, and takes back the latest one.
    expect((await undo(id)).json).toMatchObject({ category: null })
    expect((await changes(id)).map((c) => [c.kind, c.newValue])).toEqual([
      ['categorize', 'Coaching'],
      ['uncategorize', null],
      ['categorize', 'Recognition routine'],
      ['uncategorize', null],
    ])
  })

  it('takes back nothing when the change it names was undone and made again while it waited', async () => {
    const id = await waiting('Walking meetings')
    const first = await categorize(id, { category: 'Coaching', from: null })
    expect(first.status).toBe(200)
    // This tab's Undo reads the latest change, its own, and waits there while the change is undone and made again elsewhere.
    const gate = holdFirst()
    latestChangeRead = gate
    const late = undo(id, { changeId: first.json.changeId })
    try {
      await gate.holding
      expect((await undo(id)).status).toBe(200)
      expect((await categorize(id, { category: 'Coaching', from: null })).status).toBe(200)
    } finally {
      latestChangeRead = null
      gate.release()
    }
    // The category is the same again, but it is a later change: the late Undo is refused and leaves it in place.
    const r = await late
    expect(r.status).toBe(409)
    expect(r.json.error).toMatch(/already undone/)
    expect(await categoryOf(id)).toBe('Coaching')
    expect((await changes(id)).map((c) => [c.kind, c.newValue])).toEqual([
      ['categorize', 'Coaching'],
      ['uncategorize', null],
      ['categorize', 'Coaching'],
    ])
  })

  it('saves only one of two categorizations sent at once, with one change in the history', async () => {
    const id = await waiting('Stand-up walks')
    // Both requests read the entry and the chosen menu option before either writes (left alone, the second request reads
    // after the first has written), so only the write's own condition can stop the second.
    const gate = (menuOptionRead = twoArrivals())
    const tries = await Promise.all([categorize(id, { category: 'Coaching', from: null }), categorize(id, { category: 'Recognition routine', from: null })]).finally(() => (menuOptionRead = null))
    expect(gate.met, 'both requests read the menu option before either wrote').toBe(true)
    expect(tries.map((t) => t.status).sort((x, y) => x - y)).toEqual([200, 409])
    const saved = tries.find((t) => t.status === 200)!.json
    expect(await categoryOf(id)).toBe(saved.category)
    expect((await changes(id)).map((c) => [c.id, c.kind, c.oldValue, c.newValue])).toEqual([[saved.changeId, 'categorize', null, saved.category]])
  })
})
