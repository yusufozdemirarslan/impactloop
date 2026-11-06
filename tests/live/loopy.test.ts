// Loopy through the live agent (D170, D173): a greeting, thanks and a question about Loopy itself need none of
// ImpactLoop's data, so each is answered at once as a general answer, without the tools or any number, and Loopy says its
// own name. Each is asked in a new conversation of its own (D172).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AzureLlm } from '../../server/agent/llm'
import { config, loadEnv } from '../../server/env'
import { BANNED_PHRASES } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'

loadEnv()
let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
const conversations = new Set<string>()

beforeAll(async () => {
  app = await startApp({ llm: new AzureLlm(config()) })
  hrbp = await app.as(EMAIL.hrbp)
})
afterAll(async () => app?.close())

/** Asks as the demo HR business partner in a new conversation, and reads the answer's row in the query log. */
async function ask(question: string) {
  const r = await hrbp.post('/api/ask', { question })
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  expect(r.json.answerType, JSON.stringify(r.json)).toBe('general')
  expect(r.json.checkStatus, JSON.stringify(r.json)).not.toBe('withheld')
  // The live model wrote it: no stored answer, and no rule-based stand-in, whose words would pass every check below.
  expect(r.json.fromCache, JSON.stringify(r.json)).toBe(false)
  expect(r.json.explanationSource, JSON.stringify(r.json)).toBe('ai')
  for (const p of BANNED_PHRASES) expect(r.json.explanation ?? '').not.toMatch(new RegExp(`\\b${p}\\b`, 'i'))
  // A new conversation, holding only this turn (D172).
  expect(conversations.has(r.json.conversationId), r.json.conversationId).toBe(false)
  conversations.add(r.json.conversationId)
  expect(await app.services.db.agentQuery.count({ where: { conversationId: r.json.conversationId } })).toBe(1)
  const row = await app.services.db.agentQuery.findUnique({ where: { id: r.json.id } })
  expect(row).not.toBeNull()
  return { answer: r.json, toolsCalled: JSON.parse(row!.toolsCalled) as { name: string }[] }
}

describe('Loopy answers what needs no data at once, through the live agent (D170, D173)', () => {
  for (const question of ['Hello Loopy, what can you help me with?', 'Thanks, that is all for now.']) {
    it(`answers "${question}" without the tools or any number`, async () => {
      const { answer, toolsCalled } = await ask(question)
      expect(toolsCalled, JSON.stringify(answer)).toEqual([])
      expect(answer.explanation ?? '', JSON.stringify(answer)).not.toMatch(/\d/)
    })
  }

  it('says its name is Loopy', async () => {
    const { answer } = await ask('What is your name?')
    expect(answer.explanation ?? '', JSON.stringify(answer)).toMatch(/\bLoopy\b/)
  })
})
