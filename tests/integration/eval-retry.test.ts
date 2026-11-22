// SM-L1: the FR-25 evaluation asks a question once more only after an AI service failure, never after an answer, right or
// wrong, or a refusal, and reports each failure's kind from ask()'s audit row. Scripted failing model; no live model.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ask } from '../../server/agent/agent'
import { LlmError } from '../../server/agent/llm'
import { loadAuthUser, type AuthUser } from '../../server/auth'
import { askWithRetry, auditedKind } from '../../scripts/eval-retry'
import { EMAIL, startApp } from '../helpers/app'
import { FakeLlm, final, reply, toolCall } from '../helpers/fake-llm'

/** How the next agent rounds go: 'down' and 'server' fail as the service does, 'silent' never calls final_answer. */
let plan: ('down' | 'server' | 'silent' | 'answer')[] = []
let answer: Record<string, unknown> = { answer_type: 'general', explanation: 'Interventions are read by fixed rules.' }
const llm = new FakeLlm((req) => {
  if (req.jsonSchema?.name === 'review') return reply([], JSON.stringify({ pass: true, issues: [] }))
  if (!req.tools?.length) return reply([], 'Rewritten.')
  const next = plan.length > 1 ? plan.shift()! : plan[0]
  if (next === 'down') throw new LlmError('network', 'AI service unreachable')
  if (next === 'server') throw new LlmError('server', 'AI service error 503', 503)
  if (next === 'silent') return reply([], 'Thinking.')
  return reply([toolCall('final_answer', final(answer))])
})
let app: Awaited<ReturnType<typeof startApp>>
let user: AuthUser
beforeAll(async () => {
  app = await startApp({ llm, cfg: { aiRateLimitPerMinute: 500 } })
  user = (await loadAuthUser(app.db, (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL.manager } })).id))!
})
afterAll(async () => app?.close())

/** One question through the policy, counting how often it was asked. */
async function evaluate(question: string) {
  let asked = 0
  const out = await askWithRetry(() => (asked++, ask(app.services, user, question)), auditedKind(app.db, user.id))
  return { ...out, asked }
}

describe('the evaluation’s retry policy (SM-L1)', () => {
  it('asks again once after an AI service failure, and reports its kind from the audit row', async () => {
    plan = ['down', 'answer']
    const r = await evaluate('What is the privacy minimum, once more?')
    expect(r.asked).toBe(2)
    expect(r.result).toMatchObject({ answerType: 'general' })
    expect(r.failures).toEqual([{ status: 503, code: 'AI_UNAVAILABLE', kind: 'network' }])
  })

  it('stops after the one retry, reporting both failures', async () => {
    plan = ['server']
    const r = await evaluate('What is a Tier 3 verdict, once more?')
    expect(r.asked).toBe(2)
    expect(r.result).toEqual({ error: expect.stringMatching(/^Ask is paused/) })
    expect(r.failures).toEqual([
      { status: 503, code: 'AI_UNAVAILABLE', kind: 'server' },
      { status: 503, code: 'AI_UNAVAILABLE', kind: 'server' },
    ])
  })

  it('counts a 5xx with no audit row as a service failure too, its kind unknown', async () => {
    plan = ['silent']
    const r = await evaluate('How are similar teams chosen, once more?')
    expect(r.asked).toBe(2)
    expect(r.failures).toEqual([
      { status: 502, code: 'NO_ANSWER', kind: null },
      { status: 502, code: 'NO_ANSWER', kind: null },
    ])
  })

  it('never asks again after an answer, even a wrong one, or after a refusal', async () => {
    plan = ['answer']
    answer = { answer_type: 'decline', explanation: 'No.', decline_reason: 'Not that.', alternative: 'Ask another.' }
    const wrong = await evaluate('Did weekly one-on-ones on Mortgage Servicing make a difference, once more?')
    expect(wrong.asked).toBe(1)
    expect(wrong.result).toMatchObject({ answerType: 'decline' })
    expect(wrong.failures).toEqual([])
    const refused = await evaluate('Hi')
    expect(refused.asked).toBe(1)
    expect(refused.result).toEqual({ error: 'Ask a question between 3 and 500 characters.' })
    expect(refused.failures).toEqual([])
  })
})
