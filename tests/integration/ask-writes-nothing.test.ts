// F16's invariant, while Loopy only reads: a scripted Ask turn that calls every tool leaves the data tables as they were.
// Driven by TOOL_DEFS, so a tool added later fails here until it has arguments, and then is held to the same rule. The test
// was seen failing with a write put inside a tool (D176).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { TOOL_DEFS } from '../../server/agent/tools'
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
}

const called: string[] = []
const llm = new FakeLlm((req) => {
  if (req.jsonSchema) return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (req.messages.some((m) => m.role === 'tool')) return reply([toolCall('final_answer', final({ answer_type: 'verdict', explanation: 'It coincided with a change. Next step: Continue.', intervention_ids: ['IL-1042'], team_ids: ['C'] }))])
  const calls = TOOL_DEFS.map((t) => toolCall(t.function.name, ARGS[t.function.name]))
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

describe('Ask writes nothing (F16)', () => {
  for (const who of ['hrbp', 'manager'] as const) {
    it(`a turn that calls every tool leaves the data tables unchanged, as ${who}`, async () => {
      for (const t of TOOL_DEFS) expect(ARGS[t.function.name], `arguments for ${t.function.name}`).toBeDefined()
      called.length = 0
      const before = await snapshot()
      const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
      try {
        expect((await clients[who].post('/api/ask', { question: 'How is IL-1042 going?' })).status).toBe(200)
      } finally {
        spy.mockRestore()
      }
      expect(called).toEqual(TOOL_DEFS.map((t) => t.function.name))
      expect(await snapshot()).toEqual(before)
    })
  }
})
