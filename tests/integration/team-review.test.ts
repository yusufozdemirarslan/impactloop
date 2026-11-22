// Team reviews and the HR business partner's scale on the server (S6b): the short summary of what closes for HR business
// partners (C6), one team's review brief (E1), the decision view grouped by next step (G1), categorizing a waiting
// "Other" entry from one card (G3) and earlier results kept at each quarter add, with what moved (E4), through the real
// routes with a scripted model. Every card here is rules only: no model call and no query-log row; scope, the reviewer
// modes and the privacy minimum come from the server.
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '../../generated/prisma/client'
import { poolUrl } from '../../server/pg-url'
import { Services } from '../../server/services'
import { addNextQuarter } from '../../server/services/quarters'
import type { AgendaDto, BriefingDto, CheckInsDto, InterventionDetailDto, MenuDto, PendingActionDto, PortfolioDto, PreviewDto, TeamBriefDto } from '../../shared/api'
import { BRIEF_TEXT, categorizeText, CLOSES_TEXT, MOVED_TEXT, PLAN_TEXT, PORTFOLIO_TEXT } from '../../shared/briefing'
import { REVIEW_QUESTIONS } from '../../shared/domain'
import { NEXT_STEP_ORDER } from '../../server/analysis/briefing'
import { cautionFlag, NO_VERDICT_DATE } from '../../server/analysis/engine'
import { LIMITED_NOTE } from '../../server/agent/history'
import { PAUSED_STATE_LABEL } from '../../server/routes/read'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { defaultScript, FakeLlm } from '../helpers/fake-llm'

const llm = new FakeLlm(defaultScript)
let app: Awaited<ReturnType<typeof startApp>>
const WHO = ['hrbp', 'hrbp2', 'manager', 'managerD', 'reviewer', 'admin'] as const
const c = {} as Record<(typeof WHO)[number], Client>

beforeAll(async () => {
  app = await startApp({ llm })
  for (const k of WHO) c[k] = await app.as(EMAIL[k])
})
afterAll(async () => app?.close())

/** Runs `f`, and checks that it called no model and stored no question. */
async function rulesOnly<T>(f: () => Promise<T>) {
  const calls = llm.calls.length
  const turns = await app.db.agentQuery.count()
  const out = await f()
  expect(llm.calls.length, 'model calls').toBe(calls)
  expect(await app.db.agentQuery.count(), 'query-log rows').toBe(turns)
  return out
}
const ok = async <T>(who: Client, path: string) => {
  const r = await who.get(path)
  expect(r.status, `${path} ${JSON.stringify(r.json)}`).toBe(200)
  return r.json as T
}
const teamsOf = async (who: Client) => new Set(((await who.get('/api/meta')).json.teams as { id: string }[]).map((t) => t.id))
const modes = async (body: Record<string, boolean>) => expect((await c.reviewer.patch('/api/reviewer-modes', body)).status).toBe(200)
/** Runs `f` under each reviewer mode in turn, switching it off after. */
async function underEachMode(f: (mode: 'pauseVerdicts' | 'limitToDescriptions') => Promise<void>) {
  for (const mode of ['pauseVerdicts', 'limitToDescriptions'] as const) {
    await modes({ [mode]: true })
    try {
      await f(mode)
    } finally {
      await modes({ [mode]: false })
    }
  }
}
/** A rules-only result carries these fields and no figure (FR-13, D26). */
const RESULT_KEYS = ['confidence', 'interventionId', 'label', 'links', 'nextStep', 'nextStepReason', 'stateLabel', 'teamId', 'teamName', 'tier', 'typeLabel']

describe('what closes, for an HR business partner (C6)', () => {
  it('says each kind of two or more as one count with one link, never dozens of rows', async () => {
    const { closes } = await rulesOnly(() => ok<AgendaDto>(c.hrbp, '/api/ask/agenda'))
    const { due, currentDate } = await ok<CheckInsDto>(c.hrbp, '/api/check-ins')
    const onTime = due.filter((r) => r.dueDate <= currentDate && !r.lateIfNow)
    expect(onTime.length).toBeGreaterThan(1)
    expect(closes.items[0]).toEqual({ date: onTime.map((r) => r.dueDate).sort()[0], text: CLOSES_TEXT.checkIns(onTime.length), link: '/check-ins' })
    expect(closes.items.length).toBeLessThanOrEqual(2)
    // A manager keeps a row per item (S6a's own test pins them).
    for (const item of (await ok<AgendaDto>(c.manager, '/api/ask/agenda')).closes.items) expect(item.link, item.text).toMatch(/IL-\d+/)
  })
})

describe('a team review brief (E1)', () => {
  it('gives one team’s completion and due check-ins, then each result with its next step and Gallup’s paragraphs, from the rules alone', async () => {
    const brief = await rulesOnly(() => ok<TeamBriefDto>(c.manager, '/api/ask/team-brief/C'))
    const detail = await ok<InterventionDetailDto>(c.manager, '/api/interventions/IL-1042')
    const a = detail.intervention.assessment
    const { due } = await ok<CheckInsDto>(c.manager, '/api/check-ins')
    expect(brief).toMatchObject({ team: { id: 'C', name: 'Mortgage Servicing', suppressed: false }, reviewQuestions: REVIEW_QUESTIONS, answerInLoopy: true, gallupNotice: detail.discussion!.notice, notes: [], link: '/interventions?team=C&view=review' })
    expect(brief.completion).toEqual([{ interventionId: 'IL-1042', typeLabel: 'Weekly one-on-ones', completion: a.completion, nextDue: detail.intervention.nextDue, due: due.filter((r) => r.intervention.id === 'IL-1042'), link: '/check-ins?intervention=IL-1042' }])
    const [r] = brief.results
    expect(brief.results).toHaveLength(1)
    expect(r).toMatchObject({ interventionId: 'IL-1042', stateLabel: a.stateLabel, label: a.label ?? null, tier: a.tier, confidence: a.confidence ?? null, nextStep: a.nextStep, nextStepReason: a.nextStepReason, discussion: { item: detail.discussion!.item, paragraphs: detail.discussion!.paragraphs } })
    expect(r.discussion!.paragraphs).toHaveLength(3)
    expect(Object.keys(r).sort()).toEqual([...RESULT_KEYS, 'discussion', 'earliestVerdictDate', 'finalVerdictDate'].sort())
  })

  it('is only for a team in the asker’s scope, and only for teams that exist', async () => {
    const refused = await c.managerD.get('/api/ask/team-brief/C')
    expect([refused.status, refused.json]).toEqual([403, { error: 'This team is outside your scope.' }])
    const hrbp2 = await teamsOf(c.hrbp2)
    const notTheirs = [...(await teamsOf(c.hrbp))].find((t) => !hrbp2.has(t))!
    expect((await c.hrbp2.get(`/api/ask/team-brief/${notTheirs}`)).status).toBe(403)
    const unknown = await c.manager.get('/api/ask/team-brief/ZZZ')
    expect([unknown.status, unknown.json]).toEqual([404, { error: 'No team with that id.' }])
  })

  it('shows a team below the privacy minimum by states and dates only, and says so', async () => {
    const brief = await ok<TeamBriefDto>(c.hrbp, '/api/ask/team-brief/K')
    expect(brief.team).toEqual({ id: 'K', name: 'Identity Theft Response', suppressed: true })
    expect(brief.notes).toEqual([BRIEF_TEXT.privacy('Identity Theft Response')])
    expect(brief.results.length).toBeGreaterThan(0)
    for (const r of brief.results) {
      expect(r, r.interventionId).toMatchObject({ stateLabel: 'Not reportable', label: null, tier: 1, confidence: null, earliestVerdictDate: null })
      expect(Object.keys(r).sort(), r.interventionId).toEqual([...RESULT_KEYS, 'discussion', 'earliestVerdictDate', 'finalVerdictDate'].sort())
    }
  })

  it('shows results as the entry’s own page does: through the pause only, never limited to descriptions', async () => {
    await underEachMode(async (mode) => {
      const brief = await ok<TeamBriefDto>(c.manager, '/api/ask/team-brief/C')
      const a = (await ok<InterventionDetailDto>(c.manager, '/api/interventions/IL-1042')).intervention.assessment
      expect(brief.results[0], mode).toMatchObject({ stateLabel: a.stateLabel, label: a.label ?? null, tier: a.tier, confidence: a.confidence ?? null, nextStep: a.nextStep })
      if (mode === 'pauseVerdicts') expect(brief.results[0]).toMatchObject({ stateLabel: PAUSED_STATE_LABEL, label: null, links: [] })
      else expect(brief.results[0].label).not.toBeNull()
      expect(brief.notes, mode).toEqual([])
    })
  })
})

describe('the team review scene in Loopy (P6)', () => {
  const scene = (who: Client, team: string) => who.get(`/api/ask/team-brief/${team}?in=loopy`)
  const LIMITED_STATE_LABEL = 'Descriptive only: reviewers limited answers to descriptions'

  it('is the brief under both reviewer modes, as Loopy’s answers are, from the rules alone; the page keeps its own rule', async () => {
    const shown = await rulesOnly(async () => (await scene(c.manager, 'C')).json as TeamBriefDto)
    expect(shown).toEqual(await ok<TeamBriefDto>(c.manager, '/api/ask/team-brief/C'))
    await underEachMode(async (mode) => {
      const r = (await ok<TeamBriefDto>(c.manager, '/api/ask/team-brief/C?in=loopy')).results.find((x) => x.interventionId === 'IL-1042')!
      expect(r, mode).toMatchObject({ stateLabel: mode === 'pauseVerdicts' ? PAUSED_STATE_LABEL : LIMITED_STATE_LABEL, label: null, tier: 1, confidence: null, links: [] })
      expect((await ok<TeamBriefDto>(c.manager, '/api/ask/team-brief/C?in=loopy')).notes, mode).toEqual(mode === 'limitToDescriptions' ? [LIMITED_NOTE] : [])
      if (mode === 'limitToDescriptions') expect((await ok<TeamBriefDto>(c.manager, '/api/ask/team-brief/C')).results[0].label, 'the page').not.toBeNull()
    })
  })

  it('is only for a team in the asker’s scope, and shows a team below the privacy minimum by states and dates only', async () => {
    const refused = await scene(c.managerD, 'C')
    expect([refused.status, refused.json]).toEqual([403, { error: 'This team is outside your scope.' }])
    for (const k of ['reviewer', 'admin'] as const) expect((await scene(c[k], 'C')).status, k).toBe(403)
    const k = (await scene(c.hrbp, 'K')).json as TeamBriefDto
    expect(k.notes).toEqual([BRIEF_TEXT.privacy('Identity Theft Response')])
    for (const r of k.results) expect(r, r.interventionId).toMatchObject({ label: null, tier: 1, confidence: null, earliestVerdictDate: null })
  })
})

describe('the Log preview’s evidence calendar (E3)', () => {
  const preview = async (body: Record<string, unknown>) => {
    const r = await rulesOnly(() => c.hrbp.post('/api/interventions/preview', body))
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    return r.json as PreviewDto
  }

  it('says when the first after quarter’s survey opens and the six-week rule, as calendar facts, for a start not yet past', async () => {
    expect((await preview({ startDate: '2026-11-02', focusItem: 'Q04', teamIds: ['G'] })).calendar).toEqual([PLAN_TEXT.cutoff('Q1 2027', 'March 1, 2027')])
    expect((await preview({ startDate: '2026-11-02', focusItem: 'Q04' })).calendar).toEqual([PLAN_TEXT.cutoff('Q1 2027', 'March 1, 2027')])
  })

  it('names a baseline quarter still to arrive, and refuses no date it may still give (Merchant Services in January)', async () => {
    const p = await preview({ startDate: '2027-01-18', focusItem: 'Q04', teamIds: ['GG'] })
    expect(p).toMatchObject({ earliestVerdictDate: null, reason: null, calendar: [PLAN_TEXT.pending('Q4 2026', 'January 1, 2027'), PLAN_TEXT.cutoff('Q1 2027', 'March 1, 2027')] })
    expect(p.teams).toEqual([expect.objectContaining({ teamId: 'GG', earliestVerdictDate: null, reason: null })])
  })

  it('gives a start already past only the logging rules, and a team below the privacy minimum only its reason', async () => {
    expect((await preview({ startDate: '2026-10-19', focusItem: 'Q04', teamIds: ['G'] })).calendar).toEqual([])
    const k = await preview({ startDate: '2026-11-02', focusItem: 'Q04', teamIds: ['K'] })
    expect([k.reason, k.calendar]).toEqual([NO_VERDICT_DATE.privacy, []])
  })
})

describe('the decision view (G1)', () => {
  it('groups every result in scope under its next step in Section 7’s order, teams by name, from the rules alone', async () => {
    for (const k of ['hrbp', 'hrbp2'] as const) {
      const p = await rulesOnly(() => ok<PortfolioDto>(c[k], '/api/ask/portfolio'))
      expect(p, k).toMatchObject({ paused: false, note: null })
      const order = p.groups.map((g) => NEXT_STEP_ORDER.indexOf(g.nextStep))
      expect(order.every((i) => i >= 0), k).toBe(true)
      expect(order, k).toEqual([...order].sort((x, y) => x - y))
      const teams = await teamsOf(c[k])
      const all = p.groups.flatMap((g) => g.results)
      expect(all.length, k).toBe((await ok<{ interventions: unknown[] }>(c[k], '/api/interventions')).interventions.length)
      for (const g of p.groups) {
        const names = g.results.map((r) => r.teamName)
        expect(names, g.nextStep).toEqual([...names].sort((x, y) => x.localeCompare(y, 'en', { numeric: true })))
        for (const r of g.results) {
          expect(r.nextStep, r.interventionId).toBe(g.nextStep)
          expect(teams.has(r.teamId), `${k} ${r.interventionId}`).toBe(true)
          expect(Object.keys(r).sort(), r.interventionId).toEqual(RESULT_KEYS)
          // No Stop shortcut for HR business partners.
          expect(r.links.some((l) => l.kind === 'stop'), r.interventionId).toBe(false)
        }
      }
      for (const t of p.types) expect(t.reason, t.type).toBe(PORTFOLIO_TEXT.reasons[t.recommendation])
    }
    const all = await ok<PortfolioDto>(c.hrbp, '/api/ask/portfolio')
    expect(all.types.length).toBeGreaterThan(0)
    expect(all.groups.length).toBeGreaterThan(1)
  })

  it('is the HR business partner’s alone', async () => {
    for (const k of ['manager', 'reviewer', 'admin'] as const) expect((await c[k].get('/api/ask/portfolio')).status, k).toBe(403)
  })

  it('groups nothing while a reviewer mode is on', async () => {
    await underEachMode(async (mode) => {
      expect(await ok<PortfolioDto>(c.hrbp, '/api/ask/portfolio'), mode).toEqual({ paused: true, note: mode === 'pauseVerdicts' ? PORTFOLIO_TEXT.paused : PORTFOLIO_TEXT.limited, types: [], groups: [] })
    })
  })
})

describe('categorizing a waiting "Other" entry from one card (G3)', () => {
  const card = async (who: Client, interventionId: string, category: string) => who.post('/api/ask/actions', { kind: 'categorize', input: { interventionId, category } })
  const category = async (id: string) => (await app.db.intervention.findUniqueOrThrow({ where: { id } })).playbookCategory

  it('makes a card with the option’s own description beside the entry and Menu’s sentence, saves only on Confirm, and undoes by D51', async () => {
    const menu = await ok<MenuDto>(c.hrbp, '/api/menu')
    expect(menu.uncategorized.map((e) => e.id)).toContain('IL-0995')
    const option = menu.menu.find((m) => m.type === 'Recognition routine')!
    const made = await rulesOnly(() => card(c.hrbp, 'IL-0995', 'Recognition routine'))
    expect(made.status, JSON.stringify(made.json)).toBe(201)
    const action = made.json.action as PendingActionDto
    expect(action.preview).toEqual({
      title: 'Other entry on Deposit Account Services',
      question: 'Categorize as Recognition routine?',
      form: '/menu?entry=IL-0995',
      rows: [
        // X8: the entry keeps its name, so the row reads the same on both sides.
        { label: 'Name', before: 'Weekly team huddle', after: 'Weekly team huddle' },
        { label: 'Category', before: 'Waiting to be categorized', after: 'Recognition routine' },
        { label: 'Description', before: null, after: option.description },
        { label: 'Done means', before: null, after: option.definitionOfDone },
      ],
      notes: [categorizeText('Weekly team huddle', 'Recognition routine', false)],
    })
    expect(await category('IL-0995')).toBeNull()
    const done = await c.hrbp.post(`/api/ask/actions/${action.id}/confirm`)
    expect(done.status, JSON.stringify(done.json)).toBe(200)
    expect(done.json).toMatchObject({ category: 'Recognition routine', action: { status: 'done', canUndo: true } })
    expect(await category('IL-0995')).toBe('Recognition routine')
    expect((await ok<MenuDto>(c.hrbp, '/api/menu')).uncategorized.map((e) => e.id)).not.toContain('IL-0995')
    // Filed, it takes no second card: a card is only for an entry that still waits.
    const again = await card(c.hrbp, 'IL-0995', 'Coaching')
    expect(again.status).toBe(409)
    expect(again.json.error).toBe('The category of this entry changed meanwhile. Reload the page to see it as it is now.')
    const undone = await c.hrbp.post(`/api/ask/actions/${action.id}/undo`)
    expect(undone.status, JSON.stringify(undone.json)).toBe(200)
    expect(undone.json.message).toBe('Undone: Weekly team huddle on Deposit Account Services is no longer categorized as Recognition routine. It is waiting to be categorized again.')
    expect(await category('IL-0995')).toBeNull()
  })

  it('saves nothing when the entry was categorized after the card was made', async () => {
    const action = (await card(c.hrbp, 'IL-0995', 'Coaching')).json.action as PendingActionDto
    expect((await c.hrbp.post('/api/interventions/IL-0995/categorize', { category: 'Workload rebalancing', from: null })).status).toBe(200)
    try {
      const r = await c.hrbp.post(`/api/ask/actions/${action.id}/confirm`)
      expect(r.status).toBe(409)
      expect(r.json).toMatchObject({ code: 'ACTION_REFUSED', nextStep: 'Open Menu to categorize it there.' })
      expect(await category('IL-0995')).toBe('Workload rebalancing')
    } finally {
      expect((await c.hrbp.post('/api/interventions/IL-0995/categorize/undo', {})).status).toBe(200)
    }
  })

  it('says D27’s variant for an entry logged during use', async () => {
    const logged = await c.hrbp.post('/api/interventions', { teamIds: ['G'], type: 'Other', otherName: 'Desk rotation', focusItem: 'Q07', outcome: 'csat', startDate: '2026-10-19', owner: 'Manager', checkInWeeks: 4 })
    expect(logged.status, JSON.stringify(logged.json)).toBe(201)
    const id = logged.json.created[0].id as string
    const r = await card(c.hrbp, id, 'Coaching')
    expect(r.status, JSON.stringify(r.json)).toBe(201)
    expect((r.json.action as PendingActionDto).preview.notes).toEqual([categorizeText('Desk rotation', 'Coaching', true)])
    expect((await c.hrbp.post(`/api/ask/actions/${r.json.action.id}/cancel`)).status).toBe(200)
  })

  it('is the HR business partner’s alone, for an entry in their scope', async () => {
    expect((await card(c.manager, 'IL-0995', 'Coaching')).json).toMatchObject({ code: 'ACTION_ROLE' })
    const hrbp2 = await teamsOf(c.hrbp2)
    const outside = (await ok<MenuDto>(c.hrbp, '/api/menu')).uncategorized.find((e) => !hrbp2.has(e.teamId))!
    const r = await card(c.hrbp2, outside.id, 'Coaching')
    expect(r.status).toBe(403)
    expect(r.json.error).toBe('This intervention is outside your teams.')
  })
})

describe('earlier results kept at a quarter add (E4)', () => {
  let before: InterventionDetailDto
  it('keeps every result as it stood just before the add, and lists it on the entry’s page dated by its replacement', async () => {
    before = await ok<InterventionDetailDto>(c.manager, '/api/interventions/IL-1042')
    expect(before.earlierResults).toEqual([])
    const entries = await app.db.intervention.count({ where: { removedDate: null } })
    expect((await c.admin.post('/api/admin/quarters/next')).status).toBe(200)
    expect(await app.db.resultSnapshot.count({ where: { quarterId: '2026Q4' } })).toBe(entries)
    const a = before.intervention.assessment
    const after = await ok<InterventionDetailDto>(c.manager, '/api/interventions/IL-1042')
    expect(after.earlierResults).toEqual([{ quarterId: '2026Q4', quarterLabel: 'Q4 2026', until: '2027-01-01', stateLabel: a.stateLabel, label: a.label ?? null, tier: a.tier, confidence: a.confidence ?? null, flags: a.confidenceReasons.map(cautionFlag), completion: a.completion, isFinal: a.isFinal }])
  })

  it('lists none for a team below the privacy minimum', async () => {
    expect(await app.db.resultSnapshot.count({ where: { interventionId: 'IL-1051' } })).toBe(1)
    expect((await ok<InterventionDetailDto>(c.hrbp, '/api/interventions/IL-1051')).earlierResults).toEqual([])
  })

  it('says in the briefing what moved since, for the asker’s teams only, in team-name order', async () => {
    const b = await rulesOnly(() => ok<BriefingDto>(c.manager, '/api/ask/briefing'))
    const now = (await ok<InterventionDetailDto>(c.manager, '/api/interventions/IL-1042')).intervention.assessment
    const was = before.intervention.assessment
    const moved = b.moved.find((m) => m.interventionId === 'IL-1042')!
    expect(moved).toMatchObject({ typeLabel: 'Weekly one-on-ones', teamId: 'C', teamName: 'Mortgage Servicing' })
    // Its fourth after quarter arrived with Q4 2026 (the card's example).
    expect(moved.changes).toContain(MOVED_TEXT.final)
    if (was.confidence !== now.confidence) expect(moved.changes).toContain(MOVED_TEXT.confidence(was.confidence!, now.confidence!))
    for (const k of ['managerD', 'hrbp2'] as const) {
      const teams = await teamsOf(c[k])
      const list = (await ok<BriefingDto>(c[k], '/api/ask/briefing')).moved
      for (const m of list) expect(teams.has(m.teamId), `${k} ${m.interventionId}`).toBe(true)
      const names = list.map((m) => m.teamName)
      expect(names, k).toEqual([...names].sort((x, y) => x.localeCompare(y, 'en', { numeric: true })))
    }
  })

  it('shows earlier results and what moved through the reviewer modes', async () => {
    await underEachMode(async (mode) => {
      const b = await ok<BriefingDto>(c.hrbp, '/api/ask/briefing')
      for (const m of b.moved) for (const line of m.changes) expect(line, `${mode} ${m.interventionId}`).not.toMatch(/^(Tier|Confidence|Flag no longer shown|New flag)\b|Meaningful improvement|No meaningful change|Mixed result|Decline/)
      const [earlier] = (await ok<InterventionDetailDto>(c.manager, '/api/interventions/IL-1042')).earlierResults
      // The entry's page follows only the pause, as its live result does.
      if (mode === 'pauseVerdicts') expect(earlier).toMatchObject({ stateLabel: PAUSED_STATE_LABEL, label: null, tier: 1, confidence: null, flags: [] })
      else expect(earlier.label).toBe(before.intervention.assessment.label ?? null)
    })
  })

  it('builds the history outside the add’s transaction, from the data the add locks: one connection is enough, and a change saved meanwhile is in it', async () => {
    // A pool of one: a query outside the transaction while it holds the lock would wait for a connection and fail.
    const pool = new Pool({ connectionString: poolUrl(app.databaseUrl), max: 1, connectionTimeoutMillis: 3_000 })
    const one = new PrismaClient({ adapter: new PrismaPg(pool, { disposeExternalPool: true }), transactionOptions: { maxWait: 10_000, timeout: 20_000 } })
    const s = new Services(one, app.services.cfg, app.services.llm)
    const gone = (await app.db.intervention.findFirstOrThrow({ where: { removedDate: null, id: { not: 'IL-1042' } }, orderBy: { id: 'asc' } })).id
    // Another request saves a change just after the add built its engine, which moves the revision.
    const build = s.data.engine.bind(s.data)
    let saved = false
    s.data.engine = async () => {
      const engine = await build()
      if (!saved) {
        saved = true
        await app.db.$transaction([app.db.intervention.update({ where: { id: gone }, data: { removedDate: '2027-01-01' } }), app.db.appState.update({ where: { id: 1 }, data: { dataRevision: { increment: 1 } } })])
      }
      return engine
    }
    let added
    try {
      added = await addNextQuarter(s, (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.admin } })).id)
    } finally {
      await one.$disconnect()
    }
    if (!added.ok) throw new Error(added.error)
    expect(saved).toBe(true)
    expect(await app.db.resultSnapshot.count({ where: { quarterId: added.quarter } })).toBe(await app.db.intervention.count({ where: { removedDate: null } }))
    expect(await app.db.resultSnapshot.count({ where: { quarterId: added.quarter, interventionId: gone } })).toBe(0)
  })

  it('goes with a reset', async () => {
    expect((await c.admin.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
    expect(await app.db.resultSnapshot.count()).toBe(0)
    expect((await ok<InterventionDetailDto>(c.manager, '/api/interventions/IL-1042')).earlierResults).toEqual([])
  })
})
