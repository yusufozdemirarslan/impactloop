// F16's invariant: a scripted Ask turn that calls every tool leaves the data tables as they were, and nothing at all is
// written while the tools run, proposal tools included (SM): a card is stored only after the answer's checks. Driven by
// Ask's fixed tool list, so a tool added later fails here until it has arguments, and then is held to the same rule. The
// test was seen failing with a write put inside a tool (D176).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ROUND_TOOLS } from '../../server/agent/agent'
import { EMAIL, startApp, type Client } from '../helpers/app'
import { FakeLlm, final, reply, toolCall } from '../helpers/fake-llm'

const ARGS: Record<string, Record<string, unknown>> = {
  list_teams: {},
  list_decisions: { team_id: null, intervention_type: null },
  compute_impact: { intervention_id: 'IL-1042', team_id: null, intervention_type: null },
  get_metric_trend: { team_id: 'C', metric: 'engagement', granularity: 'quarter' },
  get_playbook: { outcome: 'all', function: 'all' },
  get_leadership_summary: { quarter: null },
  search_library: { query: 'recognition' },
  get_summaries: {},
  list_rollouts: { intervention_type: null, logged_date: null },
  propose_check_in: { intervention_id: 'IL-1050', response: 'Done as planned' },
  propose_summary_request: { quarter_id: '2026Q3' },
  propose_categorize: { intervention_id: 'IL-0995', category: 'Coaching' },
  propose_correction: { intervention_id: 'IL-1050', whole_log: false, start_date: null, check_in_weeks: null, owner: 'Team member', other_name: null },
  propose_resume: { intervention_id: 'IL-1050' },
  propose_summary_wording: { parts: ['intro'] },
  propose_reminder_resend: { team_ids: [] },
  propose_menu_option: { intervention_id: 'IL-0995', description: 'Pairs meet weekly', definition_of_done: 'Every pair met four times' },
  // P1: the hand-off reads its entry's panel rules and changes nothing.
  open_panel: { intervention_id: 'IL-1050', panel: 'stop' },
  // S11: the review set, a catch-up's placement and planned dates only read too.
  open_scene: { team_id: 'G' },
  propose_check_ins: { intervention_id: 'IL-1050', parts: [{ response: 'Done as planned', check_ins: 'last', value: null }] },
  plan_dates: { team_ids: ['G'], intervention_type: 'Coaching', start_dates: ['November 2'] },
}
const TOOLS = ROUND_TOOLS.filter((t) => t.function.name !== 'final_answer')
// The asker's words ask for every change, so each proposal tool runs its dry run, not only the gate.
const QUESTION = 'Record IL-1050 as done as planned, categorize IL-0995 as Coaching, request the leadership summary for Q3 2026, correct IL-1050 as owned by a team member, undo the stop on IL-1050, make the intro of my summary draft one sentence, remind the managers about the overdue check-ins on Deposit Account Services, make IL-0995 a menu option where pairs meet weekly and done when every pair met four times, and how is IL-1042 going?'
// S11's tools read only after a sentence, never a question, so a second turn's words pass their gates: a report on
// check-ins, a review and a start with a menu option.
const REPORT = 'Deposit Account Services did the recognition routine as planned the last time, so get me ready for Deposit Account Services’s review, with the dates if Deposit Account Services starts coaching on November 2.'
const S11_TOOLS = ['open_scene', 'propose_check_ins', 'plan_dates']

const called: string[] = []
/** What a write would change, read the moment the tools have run. */
let written: Awaited<ReturnType<typeof live>> | null = null
/** What each tool returned, by name. */
const results = new Map<string, { error?: string }>()
const llm = new FakeLlm(async (req) => {
  if (req.jsonSchema) return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (req.messages.some((m) => m.role === 'tool')) {
    written = await live()
    for (const [i, m] of req.messages.filter((x) => x.role === 'tool').entries()) results.set(TOOLS[i].function.name, JSON.parse(m.content!))
    return reply([toolCall('final_answer', final({ answer_type: 'verdict', explanation: 'It coincided with a change. Next step: Continue.', intervention_ids: ['IL-1042'], team_ids: ['C'] }))])
  }
  const calls = TOOLS.map((t) => toolCall(t.function.name, ARGS[t.function.name]))
  called.push(...calls.map((c) => c.function.name))
  return reply(calls)
})
let app: Awaited<ReturnType<typeof startApp>>
const clients = {} as Record<'hrbp' | 'manager', Client>
beforeAll(async () => {
  app = await startApp({ llm })
  clients.hrbp = await app.as(EMAIL.hrbp)
  clients.manager = await app.as(EMAIL.manager)
  // A draft, so the wording tool (S9, G4) runs its dry run too.
  expect((await clients.hrbp.post('/api/summaries', { quarterId: '2026Q3' })).status).toBe(201)
})
afterAll(async () => app?.close())

const snapshot = () =>
  Promise.all([
    app.db.intervention.findMany({ orderBy: { id: 'asc' } }),
    app.db.checkIn.findMany({ orderBy: { id: 'asc' } }),
    app.db.interventionChange.findMany({ orderBy: { id: 'asc' } }),
    app.db.menuOption.findMany({ orderBy: { id: 'asc' } }),
    app.db.leadershipSummary.findMany({ orderBy: { id: 'asc' } }),
  ])
/** The app's state row (data revision, epoch, modes) and every other row an Ask turn could touch, whole, not counted (scripts-tests-4). */
const appState = () => app.db.appState.findUniqueOrThrow({ where: { id: 1 } })
const live = () =>
  Promise.all([appState(), app.db.pendingAction.findMany({ orderBy: { id: 'asc' } }), app.db.notification.findMany({ orderBy: { id: 'asc' } }), app.db.agentQuery.findMany({ orderBy: { id: 'asc' } }), app.db.auditLog.findMany({ orderBy: { id: 'asc' } })])

describe('Ask writes nothing (F16)', () => {
  for (const who of ['hrbp', 'manager'] as const)
    for (const [words, question] of [
      ['asks for every change', QUESTION],
      ['reports on check-ins, so S11’s tools read past their gates', REPORT],
    ])
      it(`a turn that calls every tool leaves the data tables unchanged and writes nothing while the tools run, as ${who}, whose words ${words}`, async () => {
        for (const t of TOOLS) expect(ARGS[t.function.name], `arguments for ${t.function.name}`).toBeDefined()
        called.length = 0
        written = null
        results.clear()
        const before = await snapshot()
        const state = await appState()
        const count = await live()
        const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
        try {
          expect((await clients[who].post('/api/ask', { question })).status).toBe(200)
        } finally {
          spy.mockRestore()
        }
        expect(called).toEqual(TOOLS.map((t) => t.function.name))
        if (question === REPORT) for (const name of S11_TOOLS) expect(results.get(name), name).not.toHaveProperty('error')
        expect(written).toEqual(count)
        expect(await snapshot()).toEqual(before)
        // A stored card or turn comes after the checks; the data revision, the epoch and the modes never move.
        expect(await appState()).toEqual(state)
      })
})
