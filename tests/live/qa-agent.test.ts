// QA fixes through the live agent (November 6, 2026), in the full check only: the flagship question (PRD scenario 1),
// asked as the people manager and as the HR business partner, gets no yes or no to whether the one-on-ones worked
// (loopy-3), and the steering committee's summary (PRD scenario 5) gives its started counts as counts by the quarter's
// end (loopy-2). Each asserts what the asker sees and that the model's own first wording needed no rewrite for it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { answersYesOrNo, startedInQuarter, YES_OR_NO } from '../../server/agent/check'
import { AzureLlm } from '../../server/agent/llm'
import { config, loadEnv } from '../../server/env'
import { BANNED_PHRASES } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'

loadEnv()
let app: Awaited<ReturnType<typeof startApp>>
const clients = {} as Record<'hrbp' | 'manager', Client>

beforeAll(async () => {
  app = await startApp({ llm: new AzureLlm(config()) })
  clients.hrbp = await app.as(EMAIL.hrbp)
  clients.manager = await app.as(EMAIL.manager)
})
afterAll(async () => app?.close())

/** Asks in a new conversation; returns the answer and the answer check's notes on the model's first wording. */
async function ask(who: keyof typeof clients, question: string) {
  const r = await clients[who].post('/api/ask', { question })
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  // The live model wrote it, and it was shown.
  expect(r.json.fromCache, JSON.stringify(r.json)).toBe(false)
  expect(r.json.checkStatus, JSON.stringify(r.json)).not.toBe('withheld')
  for (const p of BANNED_PHRASES) expect(r.json.explanation ?? '').not.toMatch(new RegExp(`\\b${p}\\b`, 'i'))
  const row = await app.services.db.agentQuery.findUniqueOrThrow({ where: { id: r.json.id } })
  return { answer: r.json, notes: (row.checkNotes ? JSON.parse(row.checkNotes) : []) as string[] }
}

describe('QA fixes through the live agent (loopy-2, loopy-3)', () => {
  for (const who of ['manager', 'hrbp'] as const) {
    it(`answers the flagship question as the ${who === 'manager' ? 'people manager' : 'HR business partner'} with what changed, never a yes or a no`, async () => {
      const { answer, notes } = await ask(who, 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?')
      const seen = JSON.stringify({ explanation: answer.explanation, checkStatus: answer.checkStatus, notes })
      expect(answer.answerType, seen).toBe('verdict')
      expect(answer.explanationSource, seen).toBe('ai')
      expect(answersYesOrNo(answer.explanation), seen).toBe(false)
      expect(notes, seen).not.toContain(YES_OR_NO)
    })
  }

  it('gives the steering committee’s summary its started counts by the end of the quarter', async () => {
    const { answer, notes } = await ask('hrbp', "Summarize last quarter's intervention results for the steering committee.")
    const seen = JSON.stringify({ explanation: answer.explanation, checkStatus: answer.checkStatus, notes })
    expect(answer.answerType, seen).toBe('summary')
    expect(answer.explanationSource, seen).toBe('ai')
    const f = answer.summary.facts
    const counts = [f.started, f.startedTeams, ...f.byType.map((t: { started: number | null }) => t.started)].filter((n): n is number => typeof n === 'number')
    expect(startedInQuarter(answer.explanation, { quarterLabel: f.quarterLabel, counts }), seen).toEqual([])
    expect(notes.filter((n) => / started in /.test(n)), seen).toEqual([])
  })
})
