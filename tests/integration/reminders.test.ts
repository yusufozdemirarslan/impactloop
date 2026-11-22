// S9, G2: the app's own reminders about overdue check-ins (FR-03), in the same words for every team, with no sender and no
// counts. At a quarter add they ride in each manager's one briefing notice (C2): the briefing lists them, read live, and a
// full quarter after an annual survey's results it names each team with nothing logged since. An HR business partner
// sends one again from a Loopy card, once a quarter, with no Undo; such a notice shows in the manager role only, in scope,
// on the app date it was sent and while its rows are still overdue. Scripted model only. Each guard's test was seen
// failing with the guard off (D176).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { ACTIONS } from '../../server/agent/actions'
import { ACTION_TEXT } from '../../server/agent/pending'
import { interventionList } from '../../server/analysis/reports'
import { loadAuthUser } from '../../server/auth'
import { firstResends, REMINDER_TEXT } from '../../server/services/reminders'
import type { BriefingDto } from '../../shared/api'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { defaultScript, FakeLlm, final, reply, toolCall, type Script } from '../helpers/fake-llm'
import { TEAMS } from '../../server/data/org'

let script: Script = defaultScript
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
afterEach(() => {
  script = defaultScript
})
beforeAll(async () => {
  app = await startApp({ llm, cfg: { aiRateLimitPerMinute: 500 } })
})
afterAll(async () => app?.close())

const RESEND = (team_ids: string[] = []) => (async (req) => {
  if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (!req.tools?.length) return reply([], 'Rewritten explanation.')
  if (!req.messages.some((m) => m.role === 'tool')) return reply([toolCall('propose_reminder_resend', { team_ids })])
  return reply([toolCall('final_answer', final({ answer_type: 'general', explanation: 'Here is a card.' }))])
}) as Script
const QUESTION = 'Remind the managers about the overdue check-ins on Deposit Account Services.'
const LINK = '/check-ins?intervention=IL-1050'
const idOf = async (email: string) => (await app.db.user.findUniqueOrThrow({ where: { email } })).id
const reminders = (link = LINK) => app.db.notification.findMany({ where: { kind: 'reminder', link }, orderBy: { id: 'asc' } })
const bell = async (c: Client) => ((await c.get('/api/notifications')).json.notifications as { kind: string; link: string; text: string }[]).filter((n) => n.kind === 'reminder')
/** Today's reminders sent again, so the next test may send once more. */
const clearResends = async () => {
  const today = (await app.services.data.state()).currentDate
  await app.db.notification.deleteMany({ where: { kind: 'reminder', createdAt: { gte: new Date(`${today}T00:00:00.000Z`) } } })
}
async function as(email: string, role?: string) {
  const c = await app.as(email)
  if (role) expect((await c.post('/api/auth/role', { role })).status).toBe(200)
  return c
}

describe('a reminder sent again, in the bell (G2)', () => {
  it('shows in the manager role only, for an intervention in the reader’s scope, on the app date it was sent, while a check-in is still overdue', async () => {
    const [sam, jordan] = [await idOf(EMAIL.manager), await idOf(EMAIL.hrbp)]
    const today = (await app.services.data.state()).currentDate
    const at = (d: string) => new Date(`${d}T09:00:00.000Z`)
    await app.db.notification.createMany({
      data: [
        ...[sam, jordan].map((userId) => ({ userId, kind: 'reminder', text: REMINDER_TEXT.notice('Recognition routine', 'Deposit Account Services'), link: LINK, createdAt: at(today) })),
        // Merchant Disputes is outside the manager's teams; IL-1042 on Mortgage Servicing has nothing overdue; this one is from an earlier quarter.
        { userId: sam, kind: 'reminder', text: REMINDER_TEXT.notice('Recognition routine', 'Merchant Disputes'), link: '/check-ins?intervention=IL-0982', createdAt: at(today) },
        { userId: sam, kind: 'reminder', text: REMINDER_TEXT.notice('Weekly one-on-ones', 'Mortgage Servicing'), link: '/check-ins?intervention=IL-1042', createdAt: at(today) },
        { userId: sam, kind: 'reminder', text: REMINDER_TEXT.notice('Recognition routine', 'Deposit Account Services'), link: LINK, createdAt: at('2026-07-01') },
      ],
    })
    const shown = await bell(await as(EMAIL.manager))
    expect(shown.map((n) => n.link)).toEqual([LINK])
    // Never to an HR business partner, the all-roles account included (D35), which reads it as a manager.
    expect(await bell(await as(EMAIL.hrbp))).toEqual([])
    expect((await bell(await as(EMAIL.hrbp, 'manager'))).map((n) => n.link)).toEqual([LINK])
    await clearResends()
  })
})

describe('sent again from a Loopy card (G2, contract section A)', () => {
  it('only an HR business partner gets a card, never a manager, and only for teams in their scope', async () => {
    const before = await app.db.pendingAction.count()
    script = RESEND()
    for (const c of [await as(EMAIL.manager), await as(EMAIL.hrbp, 'manager')]) {
      const r = await c.post('/api/ask', { question: QUESTION })
      expect(r.status, r.text).toBe(200)
      expect(r.json.proposal).toBeUndefined()
      expect(r.json.explanation).toBe(ACTION_TEXT.roleCreate)
    }
    // An HR business partner of other units: Deposit Account Services's reminder is not theirs to send, and their own teams' overdue
    // check-ins have no manager account to remind.
    const other = await (await as(EMAIL.hrbp2)).post('/api/ask', { question: 'Remind the managers about overdue check-ins in my units.' })
    expect(other.json.proposal).toBeUndefined()
    expect(other.json.explanation).toBe(REMINDER_TEXT.allSent)
    expect(await app.db.pendingAction.count()).toBe(before)
    // The service itself refuses an intervention outside the asker's scope, as the page's routes do.
    const priya = (await loadAuthUser(app.db, await idOf(EMAIL.hrbp2)))!
    const plan = await ACTIONS.get('reminder.resend')!.validate(app.services, priya, { interventionIds: ['IL-1050'], noManager: false, capped: false, more: false })
    expect(plan).toMatchObject({ ok: false, status: 403 })
  })

  it('takes its teams from the asker’s words, never the model’s: Deposit Account Services asked for, Mortgage Servicing proposed, Deposit Account Services’s card', async () => {
    script = RESEND(['C'])
    const r = await (await as(EMAIL.hrbp)).post('/api/ask', { question: QUESTION })
    expect(r.json.proposal, r.text).toMatchObject({ kind: 'reminder.resend', targetTeams: ['G'] })
    expect(r.json.proposal.preview.rows.map((x: { label: string }) => x.label)).toEqual(['Deposit Account Services, IL-1050'])
  })

  it('two cards confirmed at the same moment send once: the second is refused under the lock', async () => {
    script = RESEND(['G'])
    const [a, b] = [await as(EMAIL.hrbp), await as(EMAIL.hrbp)]
    const cards = [(await a.post('/api/ask', { question: QUESTION })).json.proposal, (await b.post('/api/ask', { question: QUESTION })).json.proposal]
    expect(cards.every(Boolean)).toBe(true)
    const managersOfG = await app.db.managerTeam.count({ where: { teamId: 'G' } })
    const before = (await reminders()).length
    // Both pass their dry runs before either sends: the add and reset lock is held until both wait on it.
    let confirms: Promise<{ status: number; json: { error?: string } }>[] = []
    await app.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "AppState" WHERE id = 1 FOR UPDATE`
        confirms = [a.post(`/api/ask/actions/${cards[0].actionId}/confirm`), b.post(`/api/ask/actions/${cards[1].actionId}/confirm`)]
        for (let i = 0; i < 200; i++) {
          const [{ n }] = await app.db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%AppState%FOR UPDATE%'`
          if (Number(n) >= 2) break
          await new Promise((done) => setTimeout(done, 25))
        }
      },
      { timeout: 15_000 },
    )
    const done = await Promise.all(confirms)
    expect(done.map((r) => r.status).sort()).toEqual([200, 409])
    expect(done.find((r) => r.status === 409)!.json.error).toBe(REMINDER_TEXT.again('IL-1050'))
    expect((await reminders()).length).toBe(before + managersOfG)
    await clearResends()
  })

  it('lists the overdue reminders by team, sends nothing before Confirm, sends once more on it, has no Undo and says so, and a second resend is refused', async () => {
    script = RESEND(['G'])
    const [a, b] = [await as(EMAIL.hrbp), await as(EMAIL.hrbp)]
    const first = await a.post('/api/ask', { question: QUESTION })
    expect(first.json.proposal, first.text).toMatchObject({ kind: 'reminder.resend', targetTeams: ['G'] })
    expect(first.json.proposal.preview).toMatchObject({ title: REMINDER_TEXT.title, question: 'Send these reminders again?', form: null, rows: [{ label: 'Deposit Account Services, IL-1050', before: null, after: 'Recognition routine' }], notes: [REMINDER_TEXT.same, ACTION_TEXT.noUndo] })
    const second = await b.post('/api/ask', { question: QUESTION })
    expect(second.json.proposal).toMatchObject({ kind: 'reminder.resend' })
    const managersOfG = await app.db.managerTeam.count({ where: { teamId: 'G' } })
    const sentBefore = (await reminders()).length
    expect(sentBefore).toBe(1) // the earlier quarter's row above

    const done = await a.post(`/api/ask/actions/${first.json.proposal.actionId}/confirm`)
    expect(done.status, done.text).toBe(200)
    expect(done.json).toMatchObject({ message: REMINDER_TEXT.sent, action: { status: 'done', canUndo: false } })
    const after = await reminders()
    expect(after.length).toBe(sentBefore + managersOfG)
    expect(new Set(after.slice(-managersOfG).map((n) => n.text))).toEqual(new Set([REMINDER_TEXT.notice('Recognition routine', 'Deposit Account Services')]))
    expect((await bell(await as(EMAIL.manager))).map((n) => n.link)).toEqual([LINK])
    expect((await a.post(`/api/ask/actions/${first.json.proposal.actionId}/undo`)).json).toMatchObject({ error: ACTION_TEXT.noUndo, code: 'ACTION_NO_UNDO' })

    // Once a quarter: the other card is refused at Confirm, and a new question gets no card.
    const again = await b.post(`/api/ask/actions/${second.json.proposal.actionId}/confirm`)
    expect(again.status).toBe(409)
    expect(again.json.error).toBe(REMINDER_TEXT.again('IL-1050'))
    expect((await reminders()).length).toBe(sentBefore + managersOfG)
    const none = await (await as(EMAIL.hrbp)).post('/api/ask', { question: QUESTION })
    expect(none.json.proposal).toBeUndefined()
    expect(none.json.explanation).toBe(REMINDER_TEXT.allSent)
  })

  it('one card holds at most 100, by team name, and says more wait', () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({ id: `IL-${String(2000 + i)}`, teamName: TEAMS[i % TEAMS.length].name, typeLabel: 'Recognition routine' }))
    const first = firstResends(rows)
    expect(first.rows).toHaveLength(100)
    expect(first.more).toBe(true)
    expect(first.rows[0].teamName).toBe('Account Maintenance')
    expect(firstResends(rows.slice(0, 100)).more).toBe(false)
    expect(ACTIONS.get('reminder.resend')!.input.safeParse({ interventionIds: rows.map((r) => r.id), noManager: false, capped: false, more: true }).success).toBe(false)
  })
})

describe('at a quarter add (F8’s hook), in the manager’s one briefing notice (C2)', () => {
  const briefing = async (c: Client) => (await c.get('/api/ask/briefing')).json as BriefingDto
  const addQuarter = async () => {
    const r = await (await app.as(EMAIL.admin)).post('/api/admin/quarters/next', {})
    expect(r.status, r.text).toBe(200)
  }

  it('lists each overdue intervention on the manager’s teams in the same words, opening its rows; no separate notice, and none for an HR business partner', async () => {
    const notices = (await app.db.notification.aggregate({ _max: { id: true } }))._max.id ?? 0
    await addQuarter()
    const sam = await idOf(EMAIL.manager)
    // One notice each, the briefing: no reminder notice at the add.
    expect(await app.db.notification.count({ where: { kind: 'reminder', id: { gt: notices } } })).toBe(0)
    expect(await app.db.notification.count({ where: { userId: sam, kind: 'briefing', id: { gt: notices } } })).toBe(1)
    const engine = await app.services.data.engine()
    const teams = new Set((await app.db.managerTeam.findMany({ where: { userId: sam } })).map((m) => m.teamId))
    const due = interventionList(engine, teams).filter((r) => r.overdue > 0)
    expect(due.length).toBeGreaterThan(0)
    const b = await briefing(await as(EMAIL.manager))
    expect(b.reminders.map((r) => r.link.to).sort()).toEqual(due.map((r) => `/check-ins?intervention=${r.id}`).sort())
    expect(b.reminders).toContainEqual({ text: REMINDER_TEXT.notice('Recognition routine', 'Deposit Account Services'), link: { text: REMINDER_TEXT.open, to: LINK } })
    // Q4 2026 brings the annual results: no logging reminder on that add.
    expect(b.reminders.every((r) => r.link.to.startsWith('/check-ins?'))).toBe(true)
    expect((await briefing(await as(EMAIL.hrbp))).reminders).toEqual([])
  })

  it('a full quarter after the annual survey’s results, names each of the manager’s teams with nothing logged since it, never a type or a focus item', async () => {
    // Mortgage Servicing logs one after the survey, so it is not named.
    const manager = await as(EMAIL.manager)
    const today = (await app.services.data.state()).currentDate
    const logged = await manager.post('/api/interventions', { teamIds: ['C'], type: 'Other', otherName: 'Team lunch rota', focusItem: 'Q10', outcome: 'turnover', startDate: today, owner: 'Manager', checkInWeeks: 4 })
    expect(logged.status, logged.text).toBe(201)
    await addQuarter()
    const engine = await app.services.data.engine()
    const sam = await idOf(EMAIL.manager)
    const teams = (await app.db.managerTeam.findMany({ where: { userId: sam } })).map((m) => engine.teams.get(m.teamId)!).filter((t) => t.id !== 'C')
    expect(teams.length).toBeGreaterThan(0)
    const logging = (await briefing(await as(EMAIL.manager))).reminders.filter((r) => r.link.to.startsWith('/log?'))
    expect(logging.map((r) => r.link.to).sort()).toEqual(teams.map((t) => `/log?team=${t.id}`).sort())
    for (const t of teams) expect(logging).toContainEqual({ text: REMINDER_TEXT.logging(t.name, 'Q4 2026'), link: { text: `Log intervention for ${t.name}`, to: `/log?team=${t.id}` } })
    expect(JSON.stringify(logging)).not.toMatch(/Recognition|Q0\d|Q1[0-2]/)
  })
})
