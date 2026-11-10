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
  propose_check_in: { intervention_id: 'IL-1050', response: 'Done as planned' },
  propose_summary_request: { quarter_id: '2026Q3' },
  propose_categorize: { intervention_id: 'IL-0995', category: 'Coaching' },
  propose_correction: { intervention_id: 'IL-1050', whole_log: false, start_date: null, check_in_weeks: null, owner: 'Team member', other_name: null },
  propose_resume: { intervention_id: 'IL-1050' },
  // P1: the hand-off reads its entry's panel rules and changes nothing.
  open_panel: { intervention_id: 'IL-1050', panel: 'stop' },
}
const TOOLS = ROUND_TOOLS.filter((t) => t.function.name !== 'final_answer')
// The asker's words ask for every change, so each proposal tool runs its dry run, not only the gate.
const QUESTION = 'Record IL-1050 as done as planned, categorize IL-0995 as Coaching, request the leadership summary for Q3 2026, correct IL-1050 as owned by a team member, undo the stop on IL-1050, and how is IL-1042 going?'

const called: string[] = []
/** Every row written to the database, counted the moment the tools have run. */
let written: number | null = null
const llm = new FakeLlm(async (req) => {
  if (req.jsonSchema) return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (req.messages.some((m) => m.role === 'tool')) {
    written = await rows()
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
const rows = async () => (await Promise.all([app.db.pendingAction.count(), app.db.agentQuery.count(), app.db.auditLog.count(), app.db.notification.count()])).reduce((a, b) => a + b, 0)

describe('Ask writes nothing (F16)', () => {
  for (const who of ['hrbp', 'manager'] as const) {
    it(`a turn that calls every tool leaves the data tables unchanged and writes nothing while the tools run, as ${who}`, async () => {
      for (const t of TOOLS) expect(ARGS[t.function.name], `arguments for ${t.function.name}`).toBeDefined()
      called.length = 0
      written = null
      const before = await snapshot()
      const count = await rows()
      const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
      try {
        expect((await clients[who].post('/api/ask', { question: QUESTION })).status).toBe(200)
      } finally {
        spy.mockRestore()
      }
      expect(called).toEqual(TOOLS.map((t) => t.function.name))
      expect(written).toBe(count)
      expect(await snapshot()).toEqual(before)
    })
  }
})
