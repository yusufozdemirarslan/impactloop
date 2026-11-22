// Success metrics (PRD Section 10, R-11): a sign-in starts a measured visit; pages report verdict views, Log form
// opens, list filters and first-run steps (POST /api/events), and the server records saves, check-ins, undos and Ask
// verdict views itself. Every event is an audit-log row with no names, ids or free text, only the role it was sent in
// (UX-21), accepted only from HR business partners and managers, and reviewers read the counts, never shares
// (GET /api/success-metrics).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ACTION_KINDS, CANCEL_REASONS } from '../../shared/actions'
import { CHECK_IN_RESPONSES, VERDICT_LABELS } from '../../shared/domain'
import { FIRST_RUN_STEPS, INTERVENTION_VIEWS, METRIC_EVENTS, METRIC_SOURCES, WORK_ROLES } from '../../shared/metrics'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { defaultScript, FakeLlm, final, reply, toolCall, type Script } from '../helpers/fake-llm'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
/** Every result state the rules give (shared/domain.ts ResultState). */
const STATES = ['verdict', 'descriptive', 'not-reportable', 'unreliable', 'not-carried-out', 'completion-unknown', 'stopped']
const UNKNOWN = { error: 'Send one known event with its listed fields.' }
const DETAIL_VIEW = { event: 'verdict_viewed', source: 'detail', interventionId: 'IL-1042' }
const SHOWN = { event: 'first_run_step', step: 'shown' }
/** The AI fill's answer for the manager's description: Coaching on Deposit Account Services. */
const FILL = { type: 'Coaching', other_name: null, team_ids: ['G'], start_date: '2026-10-19', focus_item: 'Q06', intended_outcome: 'csat', owner: 'Manager', check_in_weeks: 4 }
const COACHING_G = { teamIds: ['G'], type: 'Coaching', focusItem: 'Q06', outcome: 'csat', startDate: '2026-10-19', owner: 'Manager', checkInWeeks: 4 }

const lastUser = (messages: { role: string; content: string | null }[]) => [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
/** While set, the AI fill answers only once it resolves, so a test can act while the model is still working. */
let slowFill: Promise<void> | undefined
/** The default script, plus the AI fill and a decline that still carries Identity Theft Response's not-reportable result. */
const script: Script = async (req, n) => {
  if (req.jsonSchema?.name === 'log_form') {
    await slowFill
    return reply([], JSON.stringify(FILL))
  }
  if (req.tools?.length && /^Rank Identity Theft Response/.test(lastUser(req.messages)))
    return reply([toolCall('final_answer', final({ answer_type: 'decline', explanation: 'ImpactLoop never ranks teams.', decline_reason: 'Rankings are not part of ImpactLoop.', alternative: 'Ask about one intervention.', intervention_ids: ['IL-1051'], team_ids: ['K'] }))])
  return defaultScript(req, n)
}

type Who = 'hrbp' | 'hrbp2' | 'manager' | 'reviewer'
const llm = new FakeLlm(script)
let app: Awaited<ReturnType<typeof startApp>>
const c = {} as Record<Who, Client>
/** Each client's visit key, from its sign-in. */
const visit = {} as Record<Who, string>

const latest = (action: string) => app.db.auditLog.findFirstOrThrow({ where: { action }, orderBy: { id: 'desc' } })
const detail = (row: { detail: string | null }) => JSON.parse(row.detail!)
const count = (action: string) => app.db.auditLog.count({ where: { action } })
const metricRows = () => app.db.auditLog.count({ where: { action: { in: [...METRIC_EVENTS] } } })
/** The session id in a client's cookie, which holds "s:<session id>.<signature>". */
const sidOf = (client: Client) => decodeURIComponent(client.cookie.slice('impactloop.sid='.length)).slice(2).split('.')[0]
/** Waits until a condition holds, such as a request reaching the model. */
const until = async (ok: () => boolean) => {
  while (!ok()) await new Promise((r) => setTimeout(r, 5))
}

beforeAll(async () => {
  app = await startApp({ llm })
  for (const k of ['hrbp', 'hrbp2', 'manager', 'reviewer'] as const) {
    c[k] = await app.as(EMAIL[k])
    visit[k] = detail(await latest('sign-in')).visit
  }
})
afterAll(async () => app?.close())

describe('R-11 measured visits', () => {
  it('starts a measured visit at sign-in: a random key and the starting role, never the session id', async () => {
    const fresh = await app.as(EMAIL.hrbp)
    const row = await latest('sign-in')
    const d = detail(row)
    expect(Object.keys(d).sort()).toEqual(['role', 'visit'])
    expect(d.role).toBe('hrbp')
    expect(d.visit).toMatch(UUID)
    expect(row.target).toBeNull()
    const sid = sidOf(fresh)
    expect(sid.length).toBeGreaterThan(16)
    expect(JSON.stringify(row)).not.toContain(sid)
    // The key lands in the session that sign-in created, so the visit's later events carry it.
    const session = JSON.parse((await app.db.session.findUniqueOrThrow({ where: { sid } })).data)
    expect(session.visit).toBe(d.visit)
    expect(typeof session.signedInAt).toBe('number')
    expect(new Set(Object.values(visit)).size).toBe(4)
  })
})

describe('R-11 verdict views', () => {
  it('records an opened intervention page with what the rules showed, and no id or team', async () => {
    const r = await c.hrbp.post('/api/events', DETAIL_VIEW)
    expect(r.status).toBe(204)
    expect(r.text).toBe('')
    const row = await latest('verdict_viewed')
    expect(row.target).toBeNull()
    const { secondsSinceSignIn, ...rest } = detail(row)
    expect(rest).toEqual({ source: 'detail', state: 'verdict', label: 'Meaningful improvement', tier: 3, role: 'hrbp', visit: visit.hrbp })
    expect(Number.isInteger(secondsSinceSignIn)).toBe(true)
    expect(secondsSinceSignIn).toBeGreaterThanOrEqual(0)
    expect(secondsSinceSignIn).toBeLessThanOrEqual(600)
    expect(JSON.stringify(row)).not.toMatch(/IL-1042|Mortgage Servicing/)

    // While reviewers pause verdicts the page shows no label, so none is recorded.
    expect((await c.reviewer.patch('/api/reviewer-modes', { pauseVerdicts: true })).status).toBe(200)
    try {
      expect((await c.hrbp.post('/api/events', DETAIL_VIEW)).status).toBe(204)
      expect(detail(await latest('verdict_viewed'))).toMatchObject({ source: 'detail', state: 'verdict', label: null, tier: 1, role: 'hrbp', visit: visit.hrbp })
    } finally {
      expect((await c.reviewer.patch('/api/reviewer-modes', { pauseVerdicts: false })).status).toBe(200)
    }
  })

  it('keeps verdict views in scope: 403 outside the user’s teams, 404 for an unknown id, and nothing recorded', async () => {
    const before = await count('verdict_viewed')
    const outside = await c.hrbp2.post('/api/events', DETAIL_VIEW)
    expect(outside.status).toBe(403)
    expect(outside.json.error).toBe('This intervention is outside your teams.')
    expect((await c.hrbp2.post('/api/events', { ...DETAIL_VIEW, interventionId: 'IL-9999' })).status).toBe(404)
    expect(await count('verdict_viewed')).toBe(before)
  })

  it('records an Ask answer that shows a result card on the server, and nothing for history or a decline', async () => {
    const r = await c.manager.post('/api/ask', { question: 'Did weekly one-on-ones reduce turnover on Mortgage Servicing?' })
    expect(r.status).toBe(200)
    const card = r.json.verdicts.find((v: { assessment: { label?: string } }) => v.assessment.label) ?? r.json.verdicts[0]
    expect(card.assessment.label).toBe('Meaningful improvement')
    const row = await latest('verdict_viewed')
    expect(row.target).toBeNull()
    expect(detail(row)).toMatchObject({ source: 'ask', state: card.assessment.state, label: card.assessment.label, tier: card.assessment.tier, role: 'manager', visit: visit.manager })

    // Reopening the conversation shows the same answer again: not a new view.
    const views = await count('verdict_viewed')
    expect((await c.manager.get(`/api/ask/history?conversationId=${r.json.conversationId}`)).status).toBe(200)
    // A decline shows no result card (src/components/ask/AskChat.tsx), even when it carries a not-reportable result.
    const decline = await c.hrbp.post('/api/ask', { question: 'Rank Identity Theft Response against the other teams.' })
    expect(decline.status).toBe(200)
    expect(decline.json.answerType).toBe('decline')
    expect(decline.json.verdicts.map((v: { assessment: { state: string } }) => v.assessment.state)).toEqual(['not-reportable'])
    expect(await count('verdict_viewed')).toBe(views)
  })
})

describe('R-11 time to log', () => {
  it('times a save from the Log form opening in the same visit, with its device and whether the AI fill was used', async () => {
    expect((await c.manager.post('/api/events', { event: 'log_form_opened', device: 'phone' })).status).toBe(204)
    expect(detail(await latest('log_form_opened'))).toEqual({ device: 'phone', source: 'form', role: 'manager', visit: visit.manager })
    expect((await c.manager.post('/api/interventions/parse', { description: 'Coaching on Deposit Account Services from last Monday, checking in every four weeks.' })).status).toBe(200)
    // A refused save records nothing, and the corrected one is still timed from the opening.
    const saves = await count('log_saved')
    expect((await c.manager.post('/api/interventions', { ...COACHING_G, focusItem: undefined })).status).toBe(400)
    expect(await count('log_saved')).toBe(saves)
    expect((await c.manager.post('/api/interventions', COACHING_G)).status).toBe(201)
    const saved = await latest('log_saved')
    expect(saved.target).toBeNull()
    const { durationSeconds, ...rest } = detail(saved)
    expect(rest).toEqual({ teamCount: 1, device: 'phone', aiFillUsed: true, source: 'ai-fill', role: 'manager', visit: visit.manager })
    expect(Number.isInteger(durationSeconds)).toBe(true)
    expect(durationSeconds).toBeGreaterThanOrEqual(0)
    expect(durationSeconds).toBeLessThanOrEqual(60)

    // A second save with no new opening is counted but not timed.
    expect((await c.manager.post('/api/interventions', { ...COACHING_G, startDate: '2026-10-12' })).status).toBe(201)
    expect(detail(await latest('log_saved'))).toEqual({ durationSeconds: null, teamCount: 1, device: null, aiFillUsed: false, source: 'form', role: 'manager', visit: visit.manager })

    // An HR business partner logging for two teams in one save, on a computer.
    expect((await c.hrbp.post('/api/events', { event: 'log_form_opened', device: 'desktop' })).status).toBe(204)
    expect((await c.hrbp.post('/api/interventions', { ...COACHING_G, teamIds: ['A', 'B'], type: 'Recognition routine', focusItem: 'Q04', outcome: 'productivity' })).status).toBe(201)
    expect(detail(await latest('log_saved'))).toMatchObject({ teamCount: 2, device: 'desktop', aiFillUsed: false, role: 'hrbp', visit: visit.hrbp })
  })

  it('records a same-day removal with its team count and device, never the entry (H3)', async () => {
    const saved = await c.manager.post('/api/interventions', { ...COACHING_G, startDate: '2026-10-13' })
    expect(saved.status).toBe(201)
    const removed = await c.manager.post('/api/interventions/remove', { ids: [saved.json.created[0].id], device: 'phone' })
    expect(removed.status, removed.text).toBe(200)
    expect(detail(await latest('log_removed'))).toEqual({ teamCount: 1, device: 'phone', source: 'form', role: 'manager', visit: visit.manager })
  })

  it('never undoes a role switch or sign-out made while the AI fill waits on the model', async () => {
    const jordan = await app.as(EMAIL.hrbp)
    const sid = sidOf(jordan)
    const description = 'Coaching on Deposit Account Services from last Monday, checking in every four weeks.'
    let release = () => {}
    /** Sends an AI fill and waits until it has reached the model, which then holds its answer until released. */
    const slowFillSent = async () => {
      slowFill = new Promise((r) => (release = r))
      const calls = llm.calls.length
      const sent = jordan.post('/api/interventions/parse', { description })
      await until(() => llm.calls.length > calls)
      return { sent }
    }
    try {
      // A role switch made meanwhile stands, and the open form still counts as filled from a description.
      expect((await jordan.post('/api/events', { event: 'log_form_opened', device: 'desktop' })).status).toBe(204)
      const first = await slowFillSent()
      expect((await jordan.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
      release()
      expect((await first.sent).status).toBe(200)
      expect((await jordan.get('/api/auth/me')).json.user.role).toBe('manager')
      expect(JSON.parse((await app.db.session.findUniqueOrThrow({ where: { sid } })).data).logForm).toMatchObject({ device: 'desktop', aiFill: true })

      // A sign-out made meanwhile ends the session for good, even though the fill's answer arrives afterwards.
      expect((await jordan.post('/api/events', { event: 'log_form_opened', device: 'phone' })).status).toBe(204)
      const second = await slowFillSent()
      expect((await jordan.post('/api/auth/logout')).status).toBe(204)
      release()
      expect((await second.sent).status).toBe(200)
      expect(await app.db.session.findUnique({ where: { sid } })).toBeNull()
      expect((await jordan.get('/api/auth/me')).status).toBe(401)
    } finally {
      release()
      slowFill = undefined
    }
  })
})

describe('R-11 check-ins', () => {
  it('records each answer and undo with lateness and device, never the check-in or intervention', async () => {
    const due = (await c.manager.get('/api/check-ins')).json.due
    expect(due.length).toBeGreaterThan(0)
    const id = due[0].id
    const r = await c.manager.post(`/api/check-ins/${id}`, { response: 'Partly done', device: 'phone' })
    expect(r.status).toBe(200)
    const recorded = await latest('checkin_recorded')
    expect(recorded.target).toBeNull()
    expect(detail(recorded)).toEqual({ response: 'Partly done', late: r.json.late, device: 'phone', source: 'form', role: 'manager', visit: visit.manager })
    const undone = await c.manager.post(`/api/check-ins/${id}/undo`, { device: 'desktop' })
    expect(undone.status).toBe(200)
    const row = await latest('checkin_undone')
    expect(row.target).toBeNull()
    expect(detail(row)).toEqual({ response: 'Partly done', device: 'desktop', role: 'manager', visit: visit.manager })

    // An unknown or missing device is stored as null, never refused.
    expect((await c.manager.post(`/api/check-ins/${id}`, { response: 'Done as planned', device: 'tablet' })).status).toBe(200)
    expect(detail(await latest('checkin_recorded'))).toMatchObject({ response: 'Done as planned', device: null })
    expect((await c.manager.post(`/api/check-ins/${id}/undo`)).status).toBe(200)
    expect(detail(await latest('checkin_undone'))).toMatchObject({ response: 'Done as planned', device: null })
  })
})

describe('R-11 list filters and first-run steps', () => {
  it('records how the interventions list is narrowed: a menu type, Other or all, and never the typed team', async () => {
    for (const type of ['Weekly one-on-ones', 'Other', 'all']) {
      const r = await c.hrbp.post('/api/events', { event: 'interventions_filtered', view: 'verdicts', result: 'Meaningful improvement', type, searched: true })
      expect(r.status, type).toBe(204)
      const d = detail(await latest('interventions_filtered'))
      expect(Object.keys(d).sort()).toEqual(['result', 'role', 'searched', 'type', 'view', 'visit'])
      expect(d).toEqual({ view: 'verdicts', result: 'Meaningful improvement', type, searched: true, role: 'hrbp', visit: visit.hrbp })
    }
  })

  it('records each first-run step', async () => {
    for (const step of FIRST_RUN_STEPS) {
      expect((await c.manager.post('/api/events', { event: 'first_run_step', step })).status, step).toBe(204)
      expect(detail(await latest('first_run_step'))).toEqual({ step, role: 'manager', visit: visit.manager })
    }
  })

  it('records the role each event was sent in: the active one, after a switch too, and never who sent it', async () => {
    const jordan = await app.as(EMAIL.hrbp)
    const key = detail(await latest('sign-in')).visit
    expect((await jordan.post('/api/events', SHOWN)).status).toBe(204)
    expect(detail(await latest('first_run_step'))).toEqual({ step: 'shown', role: 'hrbp', visit: key })
    // The same visit continues in the manager role (D35): its events say so, the ones the server records too.
    expect((await jordan.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
    expect((await jordan.post('/api/events', DETAIL_VIEW)).status).toBe(204)
    expect(detail(await latest('verdict_viewed'))).toMatchObject({ source: 'detail', role: 'manager', visit: key })
    expect((await jordan.post('/api/events', { event: 'log_form_opened', device: 'desktop' })).status).toBe(204)
    expect((await jordan.post('/api/interventions', { ...COACHING_G, startDate: '2026-10-05' })).status).toBe(201)
    expect(detail(await latest('log_saved'))).toMatchObject({ teamCount: 1, device: 'desktop', role: 'manager', visit: key })
    expect((await jordan.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    expect((await jordan.post('/api/events', { event: 'interventions_filtered', view: 'all', result: 'all', type: 'all', searched: false })).status).toBe(204)
    expect(detail(await latest('interventions_filtered'))).toEqual({ view: 'all', result: 'all', type: 'all', searched: false, role: 'hrbp', visit: key })
  })
})

describe('I6 Loopy’s cards as quality signals', () => {
  /** Open check-ins on the manager's teams, each used once. */
  const open = async () => {
    const due = (await c.manager.get('/api/check-ins')).json.due as { id: number }[]
    return (await app.db.checkIn.findMany({ where: { id: { in: due.map((x) => x.id) }, intervention: { stoppedDate: null } }, select: { id: true }, orderBy: { id: 'desc' } })).map((x) => x.id)
  }
  const cardFor = async (checkInId: number) => {
    const r = await c.manager.post('/api/ask/actions', { kind: 'check-in.record', input: { checkInId, response: 'Not done' } })
    expect(r.status, r.text).toBe(201)
    return r.json.action.id as string
  }
  const loopyCounts = async () => (await c.reviewer.get('/api/success-metrics')).json.loopy

  it('records each card made, saved, cancelled and refused on the server, with its kind, how it was made and a refusal’s code only', async () => {
    const before = await loopyCounts()
    const [a, b, d] = await open()
    const one = { kind: 'check-in.record', source: 'tap', role: 'manager', visit: visit.manager }
    const saved = await cardFor(a)
    expect(detail(await latest('action_proposed'))).toEqual(one)
    expect((await c.manager.post(`/api/ask/actions/${saved}/confirm`)).status).toBe(200)
    expect(detail(await latest('action_saved'))).toEqual(one)
    expect((await c.manager.post(`/api/ask/actions/${await cardFor(b)}/cancel`)).status).toBe(200)
    expect(detail(await latest('action_cancelled'))).toEqual(one)
    // Recorded on the page meanwhile, so the card's Confirm is refused.
    const refused = await cardFor(d)
    expect((await c.manager.post(`/api/check-ins/${d}`, { response: 'Done as planned' })).status).toBe(200)
    expect((await c.manager.post(`/api/ask/actions/${refused}/confirm`)).status).toBe(409)
    expect(detail(await latest('action_refused'))).toEqual({ kind: 'check-in.record', code: 'ACTION_REFUSED', role: 'manager', visit: visit.manager })
    expect(await loopyCounts()).toMatchObject({ proposed: before.proposed + 3, saved: before.saved + 1, cancelled: before.cancelled + 1, refused: before.refused + 1 })
  })

  it('takes a card opened in its form and a cancel’s reason from the page, as fixed values only', async () => {
    const before = await loopyCounts()
    expect((await c.hrbp.post('/api/events', { event: 'action_edited', kind: 'log' })).status).toBe(204)
    expect(detail(await latest('action_edited'))).toEqual({ kind: 'log', role: 'hrbp', visit: visit.hrbp })
    expect((await c.hrbp.post('/api/events', { event: 'action_cancel_reason', kind: 'log', reason: 'team' })).status).toBe(204)
    expect(detail(await latest('action_cancel_reason'))).toEqual({ kind: 'log', reason: 'team', role: 'hrbp', visit: visit.hrbp })
    const rows = await metricRows()
    for (const bad of [
      { event: 'action_edited', kind: 'Mortgage Servicing' },
      { event: 'action_edited', kind: 'log', title: 'Coaching for Mortgage Servicing' },
      { event: 'action_cancel_reason', kind: 'log', reason: 'Wrong team, should be C' },
      { event: 'action_cancel_reason', kind: 'log' },
      { event: 'action_saved', kind: 'log' },
    ])
      expect((await c.hrbp.post('/api/events', bad)).json, JSON.stringify(bad)).toEqual(UNKNOWN)
    expect(await metricRows()).toBe(rows)
    const after = await loopyCounts()
    expect(after.edited).toBe(before.edited + 1)
    expect(after.reasons.find((r: { reason: string }) => r.reason === 'team').count).toBe(before.reasons.find((r: { reason: string }) => r.reason === 'team').count + 1)
  })
})

describe('R-11 what a page may send', () => {
  it('accepts only the listed events, fields and values', async () => {
    const before = await metricRows()
    const filtered = { event: 'interventions_filtered', view: 'all', result: 'all', type: 'all', searched: false }
    const bad = [
      {},
      // Recorded by the server only.
      { event: 'checkin_recorded', response: 'Done as planned' },
      { event: 'verdict_viewed', source: 'ask', interventionId: 'IL-1042' },
      { ...DETAIL_VIEW, team: 'Mortgage Servicing' },
      { ...DETAIL_VIEW, interventionId: 'Mortgage Servicing' },
      { event: 'log_form_opened', device: 'tablet' },
      { ...filtered, type: 'Mortgage Servicing huddles' },
      { ...filtered, result: 'Great' },
      { ...filtered, view: 'teams' },
      { ...filtered, searched: 'Mortgage Servicing' },
      { event: 'first_run_step', step: 'Jordan clicked' },
      { ...SHOWN, note: 'free text' },
      [SHOWN],
    ]
    for (const body of bad) {
      const r = await c.hrbp.post('/api/events', body)
      expect(r.status, JSON.stringify(body)).toBe(400)
      expect(r.json, JSON.stringify(body)).toEqual(UNKNOWN)
    }
    expect(await metricRows()).toBe(before)
  })

  it('takes events from HR business partners and managers only, from this site', async () => {
    const before = await metricRows()
    for (const email of [EMAIL.leader, EMAIL.reviewer, EMAIL.admin]) expect((await (await app.as(email)).post('/api/events', SHOWN)).status, email).toBe(403)
    expect((await app.client().post('/api/events', SHOWN)).status).toBe(401)
    expect((await c.hrbp.req('POST', '/api/events', SHOWN, { origin: 'https://evil.example' })).status).toBe(403)
    expect(await metricRows()).toBe(before)
  })

  it('takes at most 120 events a minute from one session; other sessions are unaffected', async () => {
    const flood = await app.as(EMAIL.hrbp2)
    const statuses: number[] = []
    for (let i = 0; i < 120; i++) statuses.push((await flood.post('/api/events', SHOWN)).status)
    expect(statuses).toEqual(Array(120).fill(204))
    const over = await flood.post('/api/events', SHOWN)
    expect(over.status).toBe(429)
    expect(over.json).toEqual({ error: 'Too many events in a minute.' })
    expect((await c.hrbp2.post('/api/events', SHOWN)).status).toBe(204)
  })

  it('stores no names, ids or free text: only closed sets, numbers, booleans, the sending role and visit keys', async () => {
    const menuTypes = (await app.db.menuOption.findMany({ select: { type: true } })).map((m) => m.type)
    // I6: a card's kind, how it was made, a cancel's reason and a refusal's code are fixed lists too.
    const allowed = new Set<unknown>(['detail', 'ask', 'phone', 'desktop', 'all', 'Other', ...menuTypes, ...STATES, ...VERDICT_LABELS, ...CHECK_IN_RESPONSES, ...INTERVENTION_VIEWS, ...FIRST_RUN_STEPS, ...METRIC_SOURCES, ...ACTION_KINDS, ...CANCEL_REASONS, 'tap', 'rules', 'fill', 'model', 'ACTION_REFUSED'])
    const roles = new Set<unknown>(WORK_ROLES)
    const names = (await app.db.user.findMany({ select: { name: true } })).flatMap((u) => u.name.split(/\s+/))
    const rows = await app.db.auditLog.findMany({ where: { action: { in: [...METRIC_EVENTS] } } })
    // The tests above sent every kind of event.
    expect(new Set(rows.map((r) => r.action))).toEqual(new Set(METRIC_EVENTS))
    for (const row of rows) {
      expect(row.target, row.action).toBeNull()
      // Every event names which of the two roles that send events it was sent in, and only that key holds a role.
      expect(WORK_ROLES, row.action).toContain(detail(row).role)
      for (const [key, value] of Object.entries(detail(row))) {
        const ok = value === null || typeof value === 'number' || typeof value === 'boolean' || (key === 'visit' ? UUID.test(String(value)) : key === 'role' ? roles.has(value) : allowed.has(value))
        expect(ok, `${row.action} ${key}: ${JSON.stringify(value)}`).toBe(true)
      }
      expect(row.detail).not.toMatch(/IL-\d+|Team [A-Z]{1,2}\b/)
      for (const name of names) expect(row.detail, `${row.action} names ${name}`).not.toContain(name)
    }
  })
})

describe('R-11 reviewer figures', () => {
  let fresh: Awaited<ReturnType<typeof startApp>>
  beforeAll(async () => {
    fresh = await startApp()
  })
  afterAll(async () => fresh?.close())

  it('counts sign-ins and actions, never shares, for reviewers only', async () => {
    // A sign-in from before measuring began has no visit key, so it is not counted.
    const jordan = await fresh.db.user.findUniqueOrThrow({ where: { email: EMAIL.hrbp } })
    await fresh.db.auditLog.create({ data: { userId: jordan.id, action: 'sign-in' } })
    const hrbp = await fresh.as(EMAIL.hrbp)
    expect((await hrbp.post('/api/events', DETAIL_VIEW)).status).toBe(204)
    expect((await hrbp.post('/api/events', { event: 'interventions_filtered', view: 'verdicts', result: 'Meaningful improvement', type: 'all', searched: true })).status).toBe(204)
    const manager = await fresh.as(EMAIL.manager)
    expect((await manager.post('/api/events', SHOWN)).status).toBe(204)
    const reviewer = await fresh.as(EMAIL.reviewer)

    const r = await reviewer.get('/api/success-metrics')
    expect(r.status).toBe(200)
    // Two work sign-ins: the reviewer's own sign-in and the one with no visit key are left out.
    expect(r.json.activation).toEqual({
      signIns: 2,
      openedVerdict: 1,
      within10Minutes: 1,
      verdictsOpened: 1,
      fromDetail: 1,
      fromAsk: 0,
      improvements: 1,
      byRole: [
        { role: 'hrbp', verdictsOpened: 1 },
        { role: 'manager', verdictsOpened: 0 },
      ],
    })
    expect(r.json.filters).toEqual({
      listViews: 1,
      withResult: 1,
      improvements: 1,
      searched: 1,
      byRole: [
        { role: 'hrbp', listViews: 1, improvements: 1 },
        { role: 'manager', listViews: 0, improvements: 0 },
      ],
    })
    expect(r.json.firstRun).toEqual(FIRST_RUN_STEPS.map((step) => ({ step, signIns: step === 'shown' ? 1 : 0 })))
    expect(r.json.logging).toEqual({
      saves: 0,
      withAiFill: 0,
      byDevice: [
        { device: 'phone', timed: 0, medianSeconds: null, underTwoMinutes: 0 },
        { device: 'desktop', timed: 0, medianSeconds: null, underTwoMinutes: 0 },
      ],
    })
    expect(r.json.checkIns).toEqual({ recorded: 0, responses: CHECK_IN_RESPONSES.map((response) => ({ response, count: 0 })), late: 0, onPhone: 0, undone: 0 })
    expect(r.json.loopy).toEqual({ proposed: 0, saved: 0, cancelled: 0, refused: 0, edited: 0, reasons: CANCEL_REASONS.map((reason) => ({ reason, count: 0 })) })
    // Three sign-ins with a visit key and three events.
    expect(r.json.events).toBe(6)
    expect(r.text).not.toMatch(/share|rate|percent/i)

    for (const email of [EMAIL.hrbp, EMAIL.manager, EMAIL.leader, EMAIL.admin]) expect((await (await fresh.as(email)).get('/api/success-metrics')).status, email).toBe(403)
    expect((await fresh.client().get('/api/success-metrics')).status).toBe(401)
  })
})
