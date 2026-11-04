// The Ask agent's routing rules in its system prompt (FR-04, PRD Section 10 scenario 4, ENG-04). The scripted model in the
// integration tests ignores the prompt, so these pin the wording the live model routes by: one clarifying question stays
// for a question that names no team and fits more than one intervention, a question about the interventions of teams it
// names gets all their results, and a team outside the scope is declined, never clarified. The facts and the prompt also
// keep a number's rise or fall apart from whether it was better for the team (RV-05). The live model's own answers are
// checked in the full check (tests/e2e/agent.spec.ts, tagged @live, and npm run eval).
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '../../server/auth'
import { PROMPT_VERSION, systemPrompt } from '../../server/agent/prompt'
import { ANSWER_TYPES, FINAL_ANSWER, impactFacts } from '../../server/agent/tools'
import { Engine } from '../../server/analysis/engine'
import { rawFromCsv } from '../../server/data/load'
import type { Scope } from '../../server/scope'

/** The manager of Teams C and G, who asks the live test's vague question. */
const manager: AuthUser = { id: 1, email: 'manager@example.com', name: 'Manager', role: 'manager', roles: ['manager'], unitIds: [], teamIds: ['C', 'G'], noticeAccepted: true }
const scope: Scope = { teamIds: new Set(['C', 'G']), unitIds: new Set(), teamLevel: true, label: 'Teams C and G' }
const prompt = systemPrompt(manager, scope, '2026-10-15', { limitToDescriptions: false })
/** One answer type's rule: its line under "Answer types for final_answer.answer_type". */
const rule = (type: string) => prompt.split('\n').find((line) => line.startsWith(`- ${type}: `)) ?? ''

describe('Ask prompt: clarify and decline rules (FR-04)', () => {
  it('asks one clarifying question naming the options only when the question names no team and no specific intervention and more than one could fit', () => {
    // The model can still choose clarify, and final_answer still carries its one question.
    expect(ANSWER_TYPES).toContain('clarify')
    const fields = FINAL_ANSWER.function.parameters as { properties: { answer_type: { enum: string[] }; clarifying_question: unknown } }
    expect(fields.properties.answer_type.enum).toContain('clarify')
    expect(fields.properties.clarifying_question).toBeDefined()
    expect(rule('clarify')).toMatch(
      /^- clarify: only when the question names no team and no specific intervention, and more than one intervention in scope could fit it\. Ask exactly one short clarifying question that names the options\. Do not guess\./,
    )
  })

  it('answers a question about the interventions of teams it names with all their results, even when it names them loosely (scenario 4)', () => {
    const clarify = rule('clarify')
    expect(clarify).toContain('A question about the interventions of teams it names is not ambiguous, even when it describes them loosely ("How are Teams K and M doing since their action plans?")')
    expect(clarify).toContain('call compute_impact for each in-scope intervention on those teams and answer with all of them.')
  })

  it('declines a question about a team outside the scope even when it is vague, rather than asking which team it means', () => {
    expect(rule('decline')).toMatch(/^- decline: questions about individuals, teams outside the user's scope,/)
    expect(rule('decline')).toContain("A question about a team outside the user's scope is a decline even when it is vague: never ask which team or intervention it means.")
  })
})

describe('Ask facts and prompt: which way a number went, and what that meant for the team (RV-05, FR-21)', () => {
  const engine = new Engine(rawFromCsv())
  const OFF = { pauseVerdicts: false, limitToDescriptions: false }
  const turnover = (id: string, modes = OFF) => impactFacts(engine, id, modes).result_lines.find((l) => l.measure === 'Voluntary turnover')!

  it('says Team D’s voluntary turnover rose and got worse for the team, never that it declined (IL-0984)', () => {
    expect(turnover('IL-0984')).toMatchObject({ change: 78, moved: 'rose', for_the_team: 'got worse' })
    // Team C's fell 54.7 pp more than at similar teams: better for the team (IL-1042).
    expect(turnover('IL-1042')).toMatchObject({ change: -54.7, moved: 'fell', for_the_team: 'improved' })
    for (const id of engine.interventions.keys()) {
      for (const line of impactFacts(engine, id, OFF).result_lines) {
        expect(line, id).not.toHaveProperty('direction')
        expect(line.moved, id).toBe(line.change > 0 ? 'rose' : line.change < 0 ? 'fell' : 'no change')
        expect(['improved', 'got worse', 'no meaningful change'], id).toContain(line.for_the_team)
      }
    }
  })

  it('keeps which way a number went under the reviewer modes, which hold back what it meant for the team (FR-24)', () => {
    expect(turnover('IL-0984', { pauseVerdicts: true, limitToDescriptions: false })).toMatchObject({ change: 78, moved: 'rose', for_the_team: null })
    expect(turnover('IL-0984', { pauseVerdicts: false, limitToDescriptions: true })).toMatchObject({ moved: 'rose', for_the_team: null })
  })

  it('tells the model to say a number rose or fell, and a result improved or got worse for the team', () => {
    const line = prompt.split('\n').find((l) => l.includes('moved: rose or fell')) ?? ''
    expect(line).toContain('for_the_team: improved or got worse; lower turnover and absenteeism are better')
    expect(line).toContain('Word them that way: the number rose or fell; the result improved or got worse for the team. Never say a number that rose "declined".')
    // What the model reads changed, so answers stored under the last version are not served again (FR-19).
    expect(PROMPT_VERSION).toBe('agent-v7')
  })
})
