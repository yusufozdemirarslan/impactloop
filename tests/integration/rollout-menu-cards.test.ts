// S9 review, G6 and G7 through Loopy. list_rollouts finds one save for several of the asker's teams with no count, and
// code links its entries on Interventions with its own line and the count in scope. A waiting "Other" entry becomes a menu
// option on a card that copies its name, focus item and outcome by code and holds descriptions only as the asker typed
// them; Add to menu has no Undo and offers G3's own card for the entry. Without both descriptions in the asker's words,
// Menu's Add an option opens with the copied fields instead. Scripted model only. Each guard's test was seen failing with
// the guard off (D176).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MENU_TEXT } from '../../server/agent/actions'
import { ACTION_TEXT } from '../../server/agent/pending'
import { formatLongDate } from '../../shared/dates'
import { EMAIL, startApp } from '../helpers/app'
import { defaultScript, FakeLlm, final, reply, toolCall, type Script } from '../helpers/fake-llm'

/** A turn whose model calls the tools `calls` at once, then answers in general words. */
const CALLS = (calls: [string, Record<string, unknown>][]): Script => async (req) => {
  if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (!req.tools?.length) return reply([], 'Rewritten explanation.')
  if (!req.messages.some((m) => m.role === 'tool')) return reply(calls.map(([name, args]) => toolCall(name, args)))
  return reply([toolCall('final_answer', final({ answer_type: 'general', explanation: 'Here it is.' }))])
}
let script: Script = defaultScript
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
beforeAll(async () => {
  app = await startApp({ llm, cfg: { aiRateLimitPerMinute: 500 } })
})
afterAll(async () => app?.close())
afterEach(() => {
  script = defaultScript
})
const toolResult = (name: string) => JSON.parse(llm.calls.at(-1)!.messages.find((m) => m.role === 'tool' && llm.calls.at(-1)!.messages.some((a) => a.tool_calls?.some((t) => t.id === m.tool_call_id && t.function.name === name)))!.content!)

describe('one save for several teams, found by Loopy (G6)', () => {
  it('list_rollouts gives the asker’s saves with no count; code links the one asked about, with its line and its entries in scope', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    const today = (await app.services.data.state()).currentDate
    const saved = await hrbp.post('/api/interventions', { type: 'Coaching', focusItem: 'Q07', outcome: 'csat', startDate: '2026-11-09', owner: 'Manager', checkInWeeks: 4, teamIds: ['D', 'C', 'E'] })
    expect(saved.status, saved.text).toBe(201)
    const batch = saved.json.created[0].id
    script = CALLS([['list_rollouts', { intervention_type: 'Coaching', logged_date: null }]])
    const r = await hrbp.post('/api/ask', { question: 'How is the coaching rollout going?' })
    expect(r.status, r.text).toBe(200)
    expect(r.json.links).toContainEqual({ kind: 'rollout', text: 'Open on Interventions', to: `/interventions?batch=${batch}`, of: 3, line: `Coaching · logged together on ${formatLongDate(today)} · 3 entries in your scope` })
    expect(toolResult('list_rollouts')).toEqual({ rollouts: [{ rollout_id: batch, kind: 'Menu option', stored_name: 'Coaching', logged_date: today }] })
    // Another type finds none, so no link.
    script = CALLS([['list_rollouts', { intervention_type: 'Recognition routine', logged_date: null }]])
    const none = await hrbp.post('/api/ask', { question: 'How is the recognition rollout going?' })
    expect((none.json.links ?? []).filter((l: { kind: string }) => l.kind === 'rollout')).toEqual([])
    // More saves than a few, unnarrowed: the model must name one, so no link.
    for (const teamIds of [['H', 'J'], ['K', 'L'], ['M', 'N']]) expect((await hrbp.post('/api/interventions', { type: 'Coaching', focusItem: 'Q07', outcome: 'csat', startDate: '2026-11-09', owner: 'Manager', checkInWeeks: 4, teamIds })).status).toBe(201)
    script = CALLS([['list_rollouts', { intervention_type: null, logged_date: null }]])
    const many = await hrbp.post('/api/ask', { question: 'How are my rollouts going?' })
    expect(toolResult('list_rollouts').rollouts).toHaveLength(4)
    expect((many.json.links ?? []).filter((l: { kind: string }) => l.kind === 'rollout')).toEqual([])
    // A manager of Mortgage Servicing alone has one of its entries: no save of theirs for several teams.
    script = CALLS([['list_rollouts', { intervention_type: null, logged_date: null }]])
    const sam = await (await app.as(EMAIL.manager)).post('/api/ask', { question: 'How is the coaching rollout going?' })
    expect(toolResult('list_rollouts')).toEqual({ rollouts: [] })
    expect((sam.json.links ?? []).filter((l: { kind: string }) => l.kind === 'rollout')).toEqual([])
  })
})

describe('a menu option from a waiting "Other" entry, through Loopy (G7)', () => {
  const ENTRY = { name: 'Peer buddy program', focusItem: 'Q10', outcome: 'turnover' }
  const DOES = 'New members get a peer buddy for their first 90 days'
  const DONE = 'Every new member has a buddy named in week one'
  const PROPOSE = (description: string | null, definition_of_done: string | null) => CALLS([['propose_menu_option', { intervention_id: 'IL-1068', description, definition_of_done }]])

  it('with the descriptions the model wrote, not the asker: no card, and Menu’s Add an option opens with the copied fields', async () => {
    const cards = await app.db.pendingAction.count()
    script = PROPOSE(DOES, DONE)
    const r = await (await app.as(EMAIL.hrbp)).post('/api/ask', { question: "Make Online Banking Support's Peer buddy program a menu option." })
    expect(r.status, r.text).toBe(200)
    expect(r.json.proposal).toBeUndefined()
    expect(r.json.handoff).toEqual({ interventionId: 'IL-1068', teamId: 'E', panel: 'menu', links: [{ text: MENU_TEXT.open, to: '/menu', state: { option: ENTRY } }] })
    expect(r.json.explanation).toBe(MENU_TEXT.typeThem)
    expect(await app.db.pendingAction.count()).toBe(cards)
    expect(await app.db.menuOption.count({ where: { type: ENTRY.name } })).toBe(0)
  })

  it('never hands off an entry outside the asker’s scope, though their words name its IL id beside one of theirs (agent-1)', async () => {
    // The Carrow and Dunmore HR business partner: IL-1068 (Online Banking Support) is outside, IL-0938 (Client Onboarding) inside.
    script = PROPOSE(null, null)
    const r = await (await app.as(EMAIL.hrbp2)).post('/api/ask', { question: 'Add IL-1068 to the menu, like IL-0938 on Client Onboarding.' })
    expect(r.status, r.text).toBe(200)
    expect(r.json.handoff).toBeUndefined()
    expect(r.json.proposal).toBeUndefined()
    expect(JSON.stringify(r.json)).not.toMatch(/Peer buddy|"E"|Online Banking Support\b/)
    expect(toolResult('propose_menu_option').error).toBe('Name the team or the IL id the change is for.')
  })

  it('is an HR business partner’s alone: a manager gets no card', async () => {
    // IL-0995, Deposit Account Services's waiting entry, is in the manager's scope.
    script = CALLS([['propose_menu_option', { intervention_id: 'IL-0995', description: DOES, definition_of_done: DONE }]])
    const r = await (await app.as(EMAIL.manager)).post('/api/ask', { question: `Make IL-0995 a menu option. What the team does: ${DOES}. Done when: ${DONE}.` })
    expect(r.json.proposal).toBeUndefined()
    expect(r.json.handoff).toBeUndefined()
  })

  it('with both descriptions in the asker’s words: a card copying the rest by code; Add to menu adds it with no Undo and offers G3’s card for the entry', async () => {
    const hrbp = await app.as(EMAIL.hrbp)
    script = PROPOSE(`“${DOES}.”`, DONE)
    const r = await hrbp.post('/api/ask', { question: `Make Online Banking Support's Peer buddy program a menu option. What the team does: ${DOES}. Done when: ${DONE}.` })
    expect(r.json.proposal, r.text).toMatchObject({ kind: 'menu.add', targetTeams: ['E'] })
    expect(r.json.proposal.preview).toMatchObject({
      title: MENU_TEXT.title('IL-1068'),
      question: 'Add this menu option?',
      form: '/menu',
      formState: { option: ENTRY },
      rows: [
        { label: 'Name', after: ENTRY.name },
        { label: 'Focus item', after: expect.any(String) },
        { label: 'Intended outcome', after: expect.any(String) },
        { label: 'What the team does', after: DOES },
        { label: 'Done means', after: DONE },
      ],
      notes: [MENU_TEXT.everyTeam, ACTION_TEXT.noUndo],
    })
    expect(await app.db.menuOption.count({ where: { type: ENTRY.name } })).toBe(0)
    const done = await hrbp.post(`/api/ask/actions/${r.json.proposal.actionId}/confirm`)
    expect(done.status, done.text).toBe(200)
    expect(done.json).toMatchObject({ message: MENU_TEXT.added(ENTRY.name), categorize: { interventionId: 'IL-1068', category: ENTRY.name }, action: { status: 'done', canUndo: false } })
    expect(await app.db.menuOption.findUniqueOrThrow({ where: { type: ENTRY.name } })).toMatchObject({ description: DOES, definitionOfDone: DONE, focusItem: ENTRY.focusItem, outcome: ENTRY.outcome, status: 'Active' })
    // No notice to anyone, and the entry still waits until G3's own card is confirmed.
    expect(await app.db.notification.count({ where: { text: { contains: ENTRY.name } } })).toBe(0)
    const filed = await hrbp.post('/api/ask/actions', { kind: 'categorize', input: done.json.categorize })
    expect(filed.status, filed.text).toBe(201)
    expect((await hrbp.post(`/api/ask/actions/${filed.json.action.id}/confirm`)).status).toBe(200)
    expect((await app.db.intervention.findUniqueOrThrow({ where: { id: 'IL-1068' } })).playbookCategory).toBe(ENTRY.name)
    // Filed, it no longer waits: categorizing again is refused, and a new request has no entry to copy.
    const again = await hrbp.post('/api/ask/actions', { kind: 'categorize', input: done.json.categorize })
    expect(again.status).toBe(409)
  })
})
