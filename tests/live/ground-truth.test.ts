// Every planted decision asked through the live agent: verdicts and numbers must equal the database.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AzureLlm } from '../../server/agent/llm'
import { config, loadEnv } from '../../server/env'
import { BANNED_PHRASES } from '../../shared/domain'
import { EMAIL, startApp, type Client } from '../helpers/app'

loadEnv()
const truth = JSON.parse(readFileSync('data/ground_truth.json', 'utf8'))
let app: Awaited<ReturnType<typeof startApp>>
let hrbp: Client
let hrbp2: Client

beforeAll(async () => {
  app = await startApp({ llm: new AzureLlm(config()) })
  hrbp = await app.as(EMAIL.hrbp)
  hrbp2 = await app.as(EMAIL.hrbp2)
})
afterAll(async () => app?.close())

describe('planted decisions through the live agent (FR-04, FR-19, FR-21, FR-25)', () => {
  for (const d of truth.decisions) {
    it(`${d.decision} ${d.team}: ${d.expected_verdict}`, async () => {
      const c = /^Team [A-Z]$/.test(d.team) ? hrbp : hrbp2
      const r = await c.post('/api/ask', { question: d.question })
      expect(r.status, JSON.stringify(r.json)).toBe(200)
      const v = r.json.verdicts.find((x: { interventionId: string }) => x.interventionId === d.decision)
      expect(v, `answer type ${r.json.answerType}; verdicts ${r.json.verdicts.map((x: { interventionId: string }) => x.interventionId).join(',')}`).toBeDefined()
      expect(v.assessment.state).toBe(d.expected_state)
      expect(v.assessment.label ?? v.assessment.stateLabel).toBe(d.expected_verdict)
      expect(v.assessment.tier).toBe(d.expected_tier)
      expect(v.assessment.confidence ?? null).toBe(d.expected_confidence)
      // Numbers come from the rules on the database, never from the model.
      const engine = await app.services.data.engine()
      const a = engine.assess(d.decision)
      expect(v.assessment.lines.map((l: { estimate: number }) => l.estimate)).toEqual(a.lines.map((l) => l.estimate))
      for (const p of BANNED_PHRASES) expect(r.json.explanation ?? '').not.toMatch(new RegExp(`\\b${p}\\b`, 'i'))
      expect(r.json.checkStatus).not.toBe('withheld')
    })
  }
})
