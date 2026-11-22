// The quarter rhythm on the server (S6a): what closes at the next quarter add (C6), the bell's briefing notice the add
// sends (F8), the briefing it opens (C2, C5, A2), the one-tap summary request (G5) and the role's Loopy actions (N3 a),
// through the real routes with a scripted model. The briefing and the forecast are rules only: no model call and no
// query-log row; scope, the reviewer modes and the privacy minimum come from the server.
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AgendaDto, BriefingDto, CapabilitiesDto, PendingActionDto } from '../../shared/api'
import { briefingNotice, CLOSES_TEXT, KICKOFF_TEXT } from '../../shared/briefing'
import { SUMMARY_NOTE } from '../../server/agent/actions'
import { LlmError } from '../../server/agent/llm'
import { ACTION_TEXT } from '../../server/agent/pending'
import { readSummaryFacts } from '../../server/analysis/reports'
import { templateWording, WORDING_TEXT } from '../../server/routes/summaries'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { defaultScript, FakeLlm, reply } from '../helpers/fake-llm'

const WORDING = { intro: 'The quarter in brief.', results: 'Results follow the rules.', caveats: 'The data is synthetic.', closing: 'Teams decide what comes next.' }
let wordingFails = false
const llm = new FakeLlm((req, n) => {
  if (req.jsonSchema?.name !== 'wording') return defaultScript(req, n)
  if (wordingFails) throw new LlmError('server', 'The AI service failed.')
  return reply([], JSON.stringify(WORDING))
})
const wordingCalls = () => llm.calls.filter((r) => r.jsonSchema?.name === 'wording').length

let app: Awaited<ReturnType<typeof startApp>>
const WHO = ['hrbp', 'hrbp2', 'manager', 'managerD', 'leader', 'reviewer', 'admin'] as const
const c = {} as Record<(typeof WHO)[number], Client>
const ASKERS = ['hrbp', 'hrbp2', 'manager', 'managerD'] as const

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
const closesOf = async (who: Client) => {
  const r = await who.get('/api/ask/agenda')
  expect(r.status).toBe(200)
  return (r.json as AgendaDto).closes
}
const briefingOf = async (who: Client, quarter?: string) => {
  const r = await who.get(`/api/ask/briefing${quarter ? `?quarter=${quarter}` : ''}`)
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  return r.json as BriefingDto
}
const teamsOf = async (who: Client) => new Set(((await who.get('/api/meta')).json.teams as { id: string }[]).map((t) => t.id))
const userId = async (k: (typeof WHO)[number]) => (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL[k] } })).id
const modes = async (body: Record<string, boolean>) => expect((await c.reviewer.patch('/api/reviewer-modes', body)).status).toBe(200)
/** The session's AI request count in a window, as server/ratelimit.ts stores it (Q11b). */
const aiCount = async (prefix: 'ai-minute' | 'ai-day', k: (typeof WHO)[number]) => {
  const sid = decodeURIComponent(c[k].cookie.slice('impactloop.sid='.length)).slice(2).split('.')[0]
  const key = `${prefix}:${createHash('sha256').update(`session-${createHash('sha256').update(sid).digest('hex')}`).digest('hex').slice(0, 40)}`
  return { key, hits: (await app.db.rateLimit.findUnique({ where: { key } }))?.hits ?? 0 }
}

describe('before a quarter is added', () => {
  it('C6: says what the next add closes for the asker’s teams, by date then team, from the rules alone', async () => {
    const closes = await rulesOnly(() => closesOf(c.manager))
    expect(closes.next).toEqual({ id: '2026Q4', label: 'Q4 2026', arrives: '2027-01-01' })
    expect(closes.items).toEqual([
      { date: '2026-10-26', text: CLOSES_TEXT.checkIn('Recognition routine', 'Deposit Account Services', 'Monday, October 26, 2026'), link: '/check-ins?intervention=IL-1050' },
      { date: '2027-01-01', text: CLOSES_TEXT.ending('Weekly one-on-ones', 'Mortgage Servicing', 'IL-1042', 'Q4 2026'), link: '/interventions/IL-1042' },
    ])
    expect(closes.notes).toEqual([])
    // Each role's own teams only.
    for (const k of ['managerD', 'hrbp2'] as const) {
      const teams = await teamsOf(c[k])
      for (const item of (await closesOf(c[k])).items) {
        // S6b: an HR business partner's kind of two or more is one count, linked to its page (team-review.test.ts).
        if (k === 'hrbp2' && ['/check-ins', '/interventions'].includes(item.link)) continue
        const id = /IL-\d+/.exec(item.link)![0]
        expect(teams.has((await app.db.intervention.findUniqueOrThrow({ where: { id } })).teamId), `${k} ${id}`).toBe(true)
      }
    }
  })

  it('C6: notes that answers recorded today undo only until the add, and that new entries’ corrections count only until then', async () => {
    const due = (await c.manager.get('/api/check-ins')).json.due.find((r: { dueDate: string }) => r.dueDate === '2026-10-26')
    expect((await c.manager.post(`/api/check-ins/${due.id}`, { response: 'Done as planned' })).status).toBe(200)
    expect((await closesOf(c.manager)).notes).toEqual([CLOSES_TEXT.undo])
    // Not in another manager's scope.
    expect((await closesOf(c.managerD)).notes).toEqual([])
    expect((await c.manager.post(`/api/check-ins/${due.id}/undo`)).status).toBe(200)
    expect((await closesOf(c.manager)).notes).toEqual([])
    const logged = await c.managerD.post('/api/interventions', { teamIds: ['D'], type: 'Coaching', focusItem: 'Q04', outcome: 'productivity', startDate: '2026-10-26', owner: 'Manager', checkInWeeks: 4 })
    expect(logged.status, JSON.stringify(logged.json)).toBe(201)
    expect((await closesOf(c.managerD)).notes).toEqual([CLOSES_TEXT.lock])
    expect((await closesOf(c.manager)).notes).toEqual([])
  })

  it('C2: serves the newest loaded quarter, and refuses one whose data has not arrived', async () => {
    const b = await rulesOnly(() => briefingOf(c.manager))
    expect(b).toMatchObject({ quarterId: '2026Q3', label: 'Q3 2026', replaced: false, kickoff: null, summary: null })
    for (const q of ['2026Q4', 'nonsense']) expect((await c.manager.get(`/api/ask/briefing?quarter=${q}`)).status, q).toBe(400)
  })
})

describe('a quarter add (F8) and its briefing (C2, C5, A2)', () => {
  it('sends one briefing notice to each HR business partner and manager account, none to other roles', async () => {
    expect((await c.admin.post('/api/admin/quarters/next')).status).toBe(200)
    for (const k of ASKERS) {
      const list = (await c[k].get('/api/notifications')).json.notifications.filter((n: { kind: string }) => n.kind === 'briefing')
      expect(list.map((n: { text: string; link: string }) => [n.text, n.link]), k).toEqual([[briefingNotice('Q4 2026'), '/ask?briefing=2026Q4']])
    }
    for (const k of ['leader', 'reviewer', 'admin'] as const) expect(await app.db.notification.count({ where: { userId: await userId(k), kind: 'briefing' } }), k).toBe(0)
    // The account that holds every role (D35) sees it only while it acts in a role that asks Loopy.
    expect((await c.hrbp.post('/api/auth/role', { role: 'leader' })).status).toBe(200)
    try {
      expect((await c.hrbp.get('/api/notifications')).json.notifications.some((n: { kind: string }) => n.kind === 'briefing')).toBe(false)
    } finally {
      expect((await c.hrbp.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    }
  })

  it('gives a manager what the quarter brought for their teams, each result with its rules-picked next step', async () => {
    const b = await rulesOnly(() => briefingOf(c.manager, '2026Q4'))
    expect(b).toMatchObject({ quarterId: '2026Q4', label: 'Q4 2026', replaced: false, answerInLoopy: true, summary: null })
    const a = (await c.manager.get('/api/interventions/IL-1042')).json.intervention.assessment
    expect(b.results).toEqual([
      {
        why: 'final',
        interventionId: 'IL-1042',
        typeLabel: 'Weekly one-on-ones',
        teamId: 'C',
        teamName: 'Mortgage Servicing',
        stateLabel: a.stateLabel,
        label: a.label,
        tier: a.tier,
        confidence: a.confidence,
        nextStep: a.nextStep,
        // D48: the entry's own plan and no team; the manager has one other team. FR-14's questions are on the entry's page.
        links: [
          { kind: 'log', text: 'Log the same intervention for another team', to: '/log?type=Weekly+one-on-ones&focus=Q05&outcome=turnover' },
          { kind: 'discussion', text: 'Discussion questions', to: '/interventions/IL-1042' },
        ],
      },
    ])
    // Check-ins that came due with the add, each on time if recorded before the next one (FR-16).
    expect(b.due.length).toBeGreaterThan(0)
    for (const row of b.due) {
      expect(row.dueDate > '2026-10-26' && row.dueDate <= '2027-01-01', row.dueDate).toBe(true)
      expect(row.lateIfNow, row.dueDate).toBe(false)
      expect(['C', 'G']).toContain(row.intervention.teamId)
    }
    // C5: Q4 is the annual survey, so the season's kickoff joins: links, the rules, a count, a Log link per own team only.
    expect(b.kickoff).toEqual({
      text: KICKOFF_TEXT.arrived('Q4 2026'),
      links: [
        { text: 'Deposit Account Services results', to: '/teams/G' },
        { text: 'Mortgage Servicing results', to: '/teams/C' },
        { text: 'Playbook', to: '/playbook' },
      ],
      rule: KICKOFF_TEXT.rule,
      logged: KICKOFF_TEXT.logged(0, 2, 'Q4 2026'),
      logLinks: [
        { text: 'Log intervention for Deposit Account Services', to: '/log?team=G' },
        { text: 'Log intervention for Mortgage Servicing', to: '/log?team=C' },
      ],
    })
  })

  it('keeps every role to its own teams, gives HR business partners a count and never a list of teams, and no figures', async () => {
    for (const k of ['managerD', 'hrbp2'] as const) {
      const teams = await teamsOf(c[k])
      const b = await briefingOf(c[k])
      for (const r of b.results) expect(teams.has(r.teamId), `${k} ${r.interventionId}`).toBe(true)
      for (const row of b.due) expect(teams.has(row.intervention.teamId), `${k} ${row.id}`).toBe(true)
    }
    const all = await briefingOf(c.hrbp)
    expect(all.answerInLoopy).toBe(false)
    expect(all.kickoff).toMatchObject({ links: [{ text: 'Team results', to: '/teams' }, { text: 'Playbook', to: '/playbook' }], logged: KICKOFF_TEXT.logged(0, 48, 'Q4 2026'), logLinks: [{ text: 'Intervention dashboard', to: '/app#intervention-dashboard' }] })
    // No Stop link for HR business partners; a result shows its label, tier and confidence only, never a figure.
    expect(all.results.length).toBeGreaterThan(1)
    for (const r of all.results) {
      expect(Object.keys(r).sort(), r.interventionId).toEqual(['confidence', 'interventionId', 'label', 'links', 'nextStep', 'stateLabel', 'teamId', 'teamName', 'tier', 'typeLabel', 'why'])
      expect(r.links.some((l) => l.kind === 'stop'), r.interventionId).toBe(false)
    }
  })

  it('says a newer briefing replaced an older quarter’s, listing nothing', async () => {
    expect(await briefingOf(c.manager, '2026Q3')).toEqual({ quarterId: '2026Q3', label: 'Q3 2026', replaced: true, results: [], due: [], reviewQuestions: [], answerInLoopy: false, summary: null, kickoff: null, moved: [], reminders: [] })
    expect((await c.manager.get('/api/ask/briefing?quarter=2027Q1')).status).toBe(400)
  })

  it('shows results through the reviewer modes, with no verdict-based link and no summary to request while verdicts are paused', async () => {
    for (const mode of ['pauseVerdicts', 'limitToDescriptions']) {
      await modes({ [mode]: true })
      try {
        const [r] = (await briefingOf(c.manager)).results
        expect(r, mode).toMatchObject({ interventionId: 'IL-1042', label: null, tier: 1, confidence: null, links: [] })
        if (mode === 'pauseVerdicts') expect((await briefingOf(c.hrbp)).summary).toBeNull()
      } finally {
        await modes({ [mode]: false })
      }
    }
  })
})

describe('one-tap summary request (G5)', () => {
  const request = { kind: 'summary.request', input: { quarterId: '2026Q4' } }
  const card = async () => {
    const r = await c.hrbp.post('/api/ask/actions', request)
    expect(r.status, JSON.stringify(r.json)).toBe(201)
    return r.json.action as PendingActionDto
  }
  const drafts = () => app.db.leadershipSummary.findMany({ where: { quarterId: '2026Q4' }, orderBy: { id: 'asc' } })

  it('is offered in an HR business partner’s briefing, makes a card that saves nothing until Confirm, and cannot be undone', async () => {
    expect((await briefingOf(c.hrbp)).summary).toEqual({ text: 'No leadership summary for Q4 2026 yet.', link: '/summary', request })
    const action = await card()
    expect(action.preview).toEqual({ title: 'Leadership summary for Q4 2026', question: 'Request this leadership summary?', form: '/summary', rows: [{ label: 'Quarter', before: null, after: 'Q4 2026' }, expect.objectContaining({ label: 'Units', before: null })], notes: [SUMMARY_NOTE, ACTION_TEXT.noUndo], units: expect.any(Array) })
    expect(action.canUndo).toBe(false)
    expect(await drafts()).toEqual([])
    // The AI request is counted on the session's shared limits at Confirm (Q11b), once, with Ask's and the fill's.
    const [minute, day] = [await aiCount('ai-minute', 'hrbp'), await aiCount('ai-day', 'hrbp')]
    const calls = wordingCalls()
    const done = await c.hrbp.post(`/api/ask/actions/${action.id}/confirm`)
    expect(done.status, JSON.stringify(done.json)).toBe(200)
    // Drafted with AI, as the card said: the receipt adds nothing (X11).
    expect(done.json.message).toBeNull()
    expect(wordingCalls()).toBe(calls + 1)
    expect((await aiCount('ai-minute', 'hrbp')).hits).toBe(minute.hits + 1)
    expect((await aiCount('ai-day', 'hrbp')).hits).toBe(day.hits + 1)
    const [made] = await drafts()
    expect(made).toMatchObject({ status: 'Draft', requestedById: await userId('hrbp') })
    expect(JSON.parse(made.wording)).toEqual(WORDING)
    expect((await c.hrbp.post(`/api/ask/actions/${action.id}/undo`)).json).toMatchObject({ code: 'ACTION_NO_UNDO' })
    expect(await drafts()).toHaveLength(1)
    // Requested, it leaves the briefing.
    expect((await briefingOf(c.hrbp)).summary).toBeNull()
  })

  it('is the HR business partner’s alone, for a quarter whose data has arrived', async () => {
    expect((await c.manager.post('/api/ask/actions', request)).json).toMatchObject({ code: 'ACTION_ROLE' })
    expect((await c.hrbp.post('/api/ask/actions', { ...request, input: { quarterId: '2027Q1' } })).json).toMatchObject({ error: 'Choose a quarter whose data has arrived.' })
  })

  it('two cards for one quarter, from two tabs, confirmed at once: one draft, and the other is refused with nothing written (gap-5)', async () => {
    await app.db.leadershipSummary.deleteMany({ where: { quarterId: '2026Q4' } })
    const [one, two] = [await card(), await card()]
    const both = await Promise.all([one, two].map((a) => c.hrbp.post(`/api/ask/actions/${a.id}/confirm`)))
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    const refused = both.find((r) => r.status === 409)!
    expect(refused.json).toMatchObject({ error: 'You already have a Q4 2026 draft for these units. Open it on the Leadership summary page; its wording and approval are there.' })
    expect(await drafts()).toHaveLength(1)
    const failed = await app.db.pendingAction.findUniqueOrThrow({ where: { id: [one, two][both.indexOf(refused)].id } })
    expect(failed.status).toBe('failed')
    // A third, later, is refused the same way.
    expect((await c.hrbp.post(`/api/ask/actions/${(await card()).id}/confirm`)).status).toBe(409)
    expect(await drafts()).toHaveLength(1)
  })

  it('gets the rule-based wording over a shared AI limit, with no model call, and when the model fails', async () => {
    // Each Confirm makes the quarter's one draft, so the one before goes first (gap-5: a second is refused).
    const clear = () => app.db.leadershipSummary.deleteMany({ where: { quarterId: '2026Q4' } })
    await clear()
    const minute = await aiCount('ai-minute', 'hrbp')
    await app.db.rateLimit.upsert({ where: { key: minute.key }, update: { hits: 20 }, create: { key: minute.key, hits: 20, resetAt: new Date(Date.now() + 60_000) } })
    try {
      const calls = wordingCalls()
      const limited = await c.hrbp.post(`/api/ask/actions/${(await card()).id}/confirm`)
      expect(limited.status).toBe(200)
      // X11: the receipt says the draft has the rule-based wording, as the card said the AI drafts it.
      expect(limited.json.message).toBe(WORDING_TEXT.ruleBased)
      expect(wordingCalls()).toBe(calls)
      const made = (await drafts()).at(-1)!
      expect(JSON.parse(made.wording)).toEqual(templateWording(readSummaryFacts(made.facts)))
    } finally {
      await app.db.rateLimit.deleteMany()
    }
    await clear()
    wordingFails = true
    try {
      const calls = wordingCalls()
      const failed = await c.hrbp.post(`/api/ask/actions/${(await card()).id}/confirm`)
      expect(failed.status).toBe(200)
      expect(failed.json.message).toBe(WORDING_TEXT.ruleBased)
      // The page's own request says nothing new: it shows the wording itself.
      expect((await c.hrbp.post('/api/summaries', { quarterId: '2026Q4' })).json.message).toBeUndefined()
      expect(wordingCalls()).toBeGreaterThan(calls)
      const made = (await drafts()).at(-1)!
      expect(JSON.parse(made.wording)).toEqual(templateWording(readSummaryFacts(made.facts)))
    } finally {
      wordingFails = false
    }
  })

  it('waits while reviewers pause verdicts, and is not listed among the role’s actions then (N3 a)', async () => {
    await modes({ pauseVerdicts: true })
    try {
      expect((await c.hrbp.post('/api/ask/actions', request)).status).toBe(409)
      expect(((await c.hrbp.get('/api/ask/capabilities')).json as CapabilitiesDto).actions).not.toContain('request leadership summaries')
    } finally {
      await modes({ pauseVerdicts: false })
    }
  })
})

describe('what Loopy can do (N3 a)', () => {
  it('lists the role’s actions from the registry, and a manager’s starters that the fixed rules read', async () => {
    const hrbp = (await rulesOnly(() => c.hrbp.get('/api/ask/capabilities'))).json as CapabilitiesDto
    expect(hrbp).toEqual({ actions: ['record check-ins', 'prepare log entries for you to check', 'request leadership summaries', 'categorize "Other" entries'], starters: [], paused: false })
    const manager = (await c.manager.get('/api/ask/capabilities')).json as CapabilitiesDto
    expect(manager.actions).toEqual(['record check-ins', 'prepare log entries for you to check'])
    expect(manager.starters.length).toBeGreaterThan(0)
    expect(manager.starters.length).toBeLessThanOrEqual(3)
    for (const text of manager.starters) {
      const r = await rulesOnly(() => c.manager.post('/api/ask/log-request', { text }))
      expect(r.json, text).toMatchObject({ kind: 'checkin', readBy: 'rules', text: null, answerInLoopy: true })
    }
  })
})

describe('after the last prepared quarter (C6)', () => {
  it('says nothing closes, as no quarter is left that an add could load', async () => {
    while ((await c.admin.get('/api/admin/data')).json.next?.prepared) expect((await c.admin.post('/api/admin/quarters/next')).status).toBe(200)
    for (const k of ASKERS) expect(await closesOf(c[k]), k).toEqual({ next: null, items: [], notes: [] })
  })
})

describe('a reset', () => {
  it('removes the briefing notices, and the briefing is the original quarter’s again', async () => {
    expect((await c.admin.post('/api/admin/reset', { confirm: 'RESET' })).status).toBe(200)
    expect(await app.db.notification.count({ where: { kind: 'briefing' } })).toBe(0)
    expect((await briefingOf(c.manager)).quarterId).toBe('2026Q3')
  })
})
