// Deterministic stand-in for the Azure model in integration tests: scripted tool calls and answers.
import { withTeamIds } from '../../server/agent/check'
import { LlmError, type LlmClient, type LlmRequest, type LlmResponse, type ToolCall } from '../../server/agent/llm'

export type Script = (req: LlmRequest, call: number) => LlmResponse | Promise<LlmResponse>

let n = 0
export const toolCall = (name: string, args: Record<string, unknown>): ToolCall => ({ id: `call_${++n}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })
export const reply = (toolCalls: ToolCall[], content: string | null = null): LlmResponse => ({ model: 'fake-model', content, toolCalls, latencyMs: 1 })

export class FakeLlm implements LlmClient {
  readonly primary = 'fake-model'
  readonly fallback = 'fake-fallback'
  calls: LlmRequest[] = []
  constructor(
    private script: Script = defaultScript,
    private enabled = true,
  ) {}
  available() {
    return this.enabled
  }
  async chat(req: LlmRequest) {
    this.calls.push(req)
    return this.script(req, this.calls.length)
  }
}

/** A model that fails like a rejected key. */
export function unavailableLlm(): LlmClient {
  return {
    primary: 'fake-model',
    fallback: 'fake-fallback',
    available: () => true,
    chat: async () => {
      throw new LlmError('auth', 'AI service error 401')
    },
  }
}

const lastUser = (req: LlmRequest) => [...req.messages].reverse().find((m) => m.role === 'user')?.content ?? ''
const toolMessages = (req: LlmRequest) => req.messages.filter((m) => m.role === 'tool')

/**
 * Default script: answers "Did <type> on Payroll Services ..." with compute_impact then a final verdict,
 * declines rankings, and asks a clarifying question for "meetings". Review and rewrite calls pass.
 */
export const defaultScript: Script = (req) => {
  if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (req.jsonSchema) return reply([], '{}')
  if (!req.tools?.length) return reply([], 'Rewritten explanation.')
  const q = lastUser(req)
  const tools = toolMessages(req)
  // A team by its name or its id, as the model reads the data block's pairs.
  const team = /Team ([A-Z]{1,2})\b/.exec(withTeamIds(q))?.[1]
  if (/rank|worst|best manager/i.test(q)) return reply([toolCall('final_answer', final({ answer_type: 'decline', explanation: 'ImpactLoop never ranks teams or managers.', decline_reason: 'Rankings are not part of ImpactLoop.', alternative: 'Ask about one intervention.' }))])
  if (/meetings/i.test(q)) return reply([toolCall('final_answer', final({ answer_type: 'clarify', explanation: 'More than one meeting intervention matches.', clarifying_question: 'Do you mean the weekly one-on-ones on Mortgage Servicing or the weekly team huddle on Deposit Account Services?' }))])
  if (!tools.length && team) return reply([toolCall('compute_impact', { intervention_id: null, team_id: team, intervention_type: null })])
  if (tools.length) {
    const result = JSON.parse(tools[tools.length - 1].content ?? '{}')
    if (result.error) return reply([toolCall('final_answer', final({ answer_type: 'decline', explanation: `That team is outside your scope.`, decline_reason: 'Outside your teams.', alternative: 'Ask about one of your teams.' }))])
    const a = result.assessments?.[0]
    return reply([toolCall('final_answer', final({ answer_type: 'verdict', explanation: `${a.team}'s result is ${a.result}. Next step: ${a.next_step}.`, intervention_ids: [a.intervention_id], team_ids: [a.team_id] }))])
  }
  return reply([toolCall('final_answer', final({ answer_type: 'general', explanation: 'ImpactLoop helps you see whether interventions coincided with change.' }))])
}

export function final(p: Partial<Record<string, unknown>>) {
  return {
    answer_type: 'general',
    restatement: 'You asked a question.',
    explanation: '',
    intervention_ids: [],
    team_ids: [],
    trend_metric: null,
    trend_granularity: null,
    playbook_outcome: null,
    library_ids: [],
    decline_reason: null,
    alternative: null,
    clarifying_question: null,
    ...p,
  }
}
