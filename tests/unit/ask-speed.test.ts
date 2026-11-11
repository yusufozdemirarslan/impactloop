// S3, the parts needing no database: the scope summary (memoized on the Engine, keyed by role, teams and modes, no figures),
// focus facts, the fixed answer format's check and its rule-based fallback, and the forced tool choice on the wire.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ROUND_TOOLS } from '../../server/agent/agent'
import { checkExplanation, collectNumbers, endsWithNextStep, NO_NEXT_STEP } from '../../server/agent/check'
import { moded, ruleBasedExplanation } from '../../server/agent/history'
import { AzureLlm } from '../../server/agent/llm'
import { FIXED_PROMPT } from '../../server/agent/prompt'
import { entriesNamed, focusEntries, LIST_CAP, LIST_NOTE, runTool, scopeSummary, type SummaryTable, type ToolContext } from '../../server/agent/tools'
import type { AuthUser } from '../../server/auth'
import { Engine } from '../../server/analysis/engine'
import { rawFromCsv } from '../../server/data/load'
import { config } from '../../server/env'
import type { Scope } from '../../server/scope'
import { ASK_STEPS } from '../../shared/ai'
import { causalPhrasesIn } from '../../shared/domain'

const engine = new Engine(rawFromCsv())
const OFF = { pauseVerdicts: false, limitToDescriptions: false }
const LIMIT = { pauseVerdicts: false, limitToDescriptions: true }
const PAUSE = { pauseVerdicts: true, limitToDescriptions: false }
const user = (role: AuthUser['role']): AuthUser => ({ id: 1, email: 'x@example.com', name: 'X', role, roles: [role], unitIds: [], teamIds: [], noticeAccepted: true })
const scope = (...teams: string[]): Scope => ({ teamIds: new Set(teams), unitIds: new Set(), teamLevel: true, label: teams.join(' ') })
const manager = user('manager')
const CG = scope('C', 'G')
/** A summary table's rows as objects keyed by its columns. */
const rowsOf = (t: SummaryTable) => t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])))

describe('scopeSummary', () => {
  it('is built once per engine and scope, whatever the order of the scope’s ids', () => {
    expect(scopeSummary(engine, manager, scope('G', 'C'), OFF)).toBe(scopeSummary(engine, manager, scope('C', 'G'), OFF))
  })

  it('keeps each key apart: another role, another manager’s teams, another mode, another engine', () => {
    const base = scopeSummary(engine, manager, CG, OFF)
    expect(scopeSummary(engine, user('hrbp'), CG, OFF)).not.toBe(base)
    expect(scopeSummary(engine, manager, scope('D'), OFF)).not.toBe(base)
    expect(scopeSummary(engine, manager, CG, LIMIT)).not.toBe(base)
    expect(scopeSummary(engine, manager, CG, PAUSE)).not.toBe(scopeSummary(engine, manager, CG, LIMIT))
    expect(scopeSummary(new Engine(rawFromCsv()), manager, CG, OFF)).not.toBe(base)
  })

  it('holds no figures and no members, and only the scope’s own rows', () => {
    const s = scopeSummary(engine, manager, CG, OFF)
    expect(rowsOf(s.teams).map((t) => t.team_id)).toEqual(['C', 'G'])
    expect(s.interventions.rows.length).toBeGreaterThan(0)
    for (const iv of rowsOf(s.interventions)) expect(['C', 'G']).toContain(iv.team_id)
    // Each row holds a value for every column, in the columns' order.
    for (const t of [s.teams, s.interventions]) for (const r of t.rows) expect(r).toHaveLength(t.columns.length)
    expect(rowsOf(s.interventions).find((iv) => iv.intervention_id === 'IL-1042')).toMatchObject({ team_id: 'C', stored_name: expect.any(String), start_date: engine.interventions.get('IL-1042')!.startDate })
    const text = JSON.stringify(s)
    expect(text).not.toContain('members')
    // Nothing in it is a number: a figure reaches the model only from a tool or a focus fact (FR-21).
    const noNumbers = (v: unknown) => {
      expect(typeof v).not.toBe('number')
      if (v && typeof v === 'object') Object.values(v).forEach(noNumbers)
    }
    noNumbers(s)
    // Team D, on no list of this scope.
    expect(text).not.toMatch(/"D"/)
    expect(text).not.toContain('Team D"')
  })

  it('gives no team another manager’s rows, nor an HR business partner another unit’s', () => {
    const d = scopeSummary(engine, manager, scope('D'), OFF)
    expect(rowsOf(d.teams).map((t) => t.team_id)).toEqual(['D'])
    expect(JSON.stringify(d)).not.toMatch(/"[CG]"/)
    const unitIds = [...new Set([...engine.teams.values()].map((t) => t.unitId))].slice(0, 2)
    const two = [...engine.teams.values()].filter((t) => unitIds.includes(t.unitId)).map((t) => t.id)
    const rows = scopeSummary(engine, user('hrbp'), scope(...two), OFF)
    expect(rowsOf(rows.teams).map((t) => t.team_id).sort()).toEqual([...two].sort())
    for (const iv of rowsOf(rows.interventions)) expect(two).toContain(iv.team_id)
  })

  it('says each mode’s state label, never the verdict, and keeps the verdict when no mode is on', () => {
    const iv = (s: { interventions: SummaryTable }, id: string) => rowsOf(s.interventions).find((x) => x.intervention_id === id)!
    expect(iv(scopeSummary(engine, manager, CG, OFF), 'IL-1042').result).toBe(engine.assess('IL-1042').stateLabel)
    expect(iv(scopeSummary(engine, manager, CG, LIMIT), 'IL-1042').result).toBe(moded(engine.assess('IL-1042'), LIMIT).stateLabel)
    expect(iv(scopeSummary(engine, manager, CG, PAUSE), 'IL-1042').result).toBe('Verdicts paused by reviewers')
    expect(JSON.stringify(scopeSummary(engine, manager, CG, LIMIT))).not.toContain('Meaningful improvement')
  })
})

describe('focus facts', () => {
  const ofTeam = (t: string) => [...engine.interventions.values()].filter((iv) => iv.teamId === t).sort((a, b) => b.startDate.localeCompare(a.startDate) || a.id.localeCompare(b.id)).map((iv) => iv.id)

  it('finds the IL ids and teams named, ids first, newest entry first, in any case', () => {
    expect(focusEntries(engine, CG, 'What about il-1042?', '')).toEqual(['IL-1042'])
    expect(focusEntries(engine, CG, 'Did Team C improve?', '')).toEqual(ofTeam('C').slice(0, 4))
    expect(entriesNamed(engine, CG, ['IL-1042 and Team G'])).toEqual(['IL-1042', ...ofTeam('G')])
  })

  it('reads the current question before the last turn, and the last turn when the question names nothing', () => {
    expect(focusEntries(engine, CG, 'and its confidence?', 'Did Team G improve?')).toEqual(ofTeam('G').slice(0, 4))
    expect(focusEntries(engine, CG, 'IL-1042 again', 'Did Team G improve?')[0]).toBe('IL-1042')
  })

  it('never carries an entry outside the scope, and a name outside it takes no place', () => {
    expect(focusEntries(engine, CG, 'IL-1060 and Team QQ', '')).toEqual([])
    // Four entries on Team G would not fit behind an out-of-scope id, were it counted.
    expect(focusEntries(engine, CG, 'IL-1060 and Team G', '')).toEqual(ofTeam('G').slice(0, 4))
    expect(focusEntries(engine, CG, 'Teams C and G', '').length).toBeLessThanOrEqual(4)
  })

  it('stops at 4', () => {
    expect(focusEntries(engine, scope(...engine.teams.keys()), 'Team A, Team C, Team D, Team G and Team K', '').length).toBe(4)
  })
})

describe('SP: what each call sends', () => {
  it('keeps the fixed prompt and tool list, sent on every call, within the speed pass’s size', () => {
    // 24,277 bytes before SP (agent-v18); every byte is sent, cached or not, against the AI service's token rate.
    expect(FIXED_PROMPT.length + JSON.stringify(ROUND_TOOLS).length).toBeLessThanOrEqual(22_100)
  })

  type Listed = { decisions: Record<string, unknown>[]; note?: string }
  const list = async (sc: Scope, args: Record<string, unknown>) => (await runTool('list_decisions', { team_id: null, intervention_type: null, ...args }, { s: {} as ToolContext['s'], user: user('hrbp'), scope: sc, engine, modes: OFF })) as Listed
  const full = (d: Record<string, unknown>) => expect(d).toMatchObject({ intervention_id: expect.any(String), team: expect.any(String), start_date: expect.any(String), result: expect.any(String) })

  it('gives a whole scope’s list past 12 entries as ids and teams only, still every entry and its count', async () => {
    const all = scope(...engine.teams.keys())
    const whole = await list(all, {})
    expect(whole.decisions.length).toBeGreaterThan(LIST_CAP)
    expect(whole.decisions.map((d) => d.intervention_id).sort()).toEqual([...engine.interventions.keys()].sort())
    for (const d of whole.decisions) expect(Object.keys(d)).toEqual(['intervention_id', 'team_id'])
    expect(whole.note).toBe(LIST_NOTE)
    // The count an answer may state stays allowed by the answer check (FR-21).
    expect(collectNumbers([whole]).has(whole.decisions.length)).toBe(true)
    // The model routes by the description, so it promises no field this reply leaves out.
    expect(ROUND_TOOLS.find((t) => t.function.name === 'list_decisions')!.function.description).not.toMatch(/label|result|status|start/i)
  })

  it('keeps full rows for one team, one type, or a scope of 12 entries or fewer', async () => {
    const all = scope(...engine.teams.keys())
    for (const d of (await list(all, { team_id: 'C' })).decisions) full(d)
    const typed = await list(all, { intervention_type: 'Recognition routine' })
    expect(typed.note).toBeUndefined()
    for (const d of typed.decisions) full(d)
    const short = await list(CG, {})
    expect(short.decisions.length).toBeLessThanOrEqual(LIST_CAP)
    expect(short.note).toBeUndefined()
    for (const d of short.decisions) full(d)
  })
})

describe('the fixed format', () => {
  it('passes one last sentence that begins "Next step:"', () => {
    expect(endsWithNextStep('Team C improved. Next step: Expand to similar teams, or continue.')).toBe(true)
    expect(endsWithNextStep('Next step: Record the missing check-in.')).toBe(true)
    expect(endsWithNextStep('Team C improved. Next step: continue')).toBe(true)
  })

  it('fails with no next step, one mid-text, or one with nothing after it', () => {
    expect(endsWithNextStep('Team C improved.')).toBe(false)
    expect(endsWithNextStep('Next step: continue. Team C improved.')).toBe(false)
    expect(endsWithNextStep('Team C improved. Next step:')).toBe(false)
    expect(endsWithNextStep('Team C improved in the next step: continue.')).toBe(false)
  })

  it('checks it only when the answer has the format to keep', () => {
    expect(checkExplanation('Team C improved.', [], ['C'], { fixedFormat: true })).toEqual([NO_NEXT_STEP])
    expect(checkExplanation('Team C improved.', [], ['C'])).toEqual([])
    expect(checkExplanation('Team C improved. Next step: continue.', [], ['C'], { fixedFormat: true })).toEqual([])
  })
})

describe('the rule-based fallback', () => {
  const single = (id: string, modes = OFF) => ruleBasedExplanation([{ assessment: moded(engine.assess(id), modes) }])

  it('keeps the order: the result, its numbers, a caveat, the next step, within 80 words per result', () => {
    const a = engine.assess('IL-1042')
    const text = single('IL-1042')
    expect(text.startsWith(a.explanation)).toBe(true)
    const rest = text.slice(a.explanation.length)
    const at = (part: string) => rest.indexOf(part)
    expect(at(a.lines[0].measureName)).toBeGreaterThanOrEqual(0)
    expect(at('Next step:')).toBeGreaterThan(at(a.lines[0].measureName))
    if (a.caveats[0]) {
      expect(at(a.caveats[0])).toBeGreaterThan(at(a.lines[0].measureName))
      expect(at(a.caveats[0])).toBeLessThan(at('Next step:'))
    }
    expect(endsWithNextStep(text)).toBe(true)
    for (const id of engine.interventions.keys()) {
      const t = single(id)
      expect(t.trim().split(/\s+/).length, id).toBeLessThanOrEqual(80)
      expect(endsWithNextStep(t), id).toBe(true)
      expect(causalPhrasesIn(t), id).toEqual([])
    }
  })

  it('states no numbers for a result that is not reportable, and the mode’s words under a mode', () => {
    for (const id of engine.interventions.keys()) {
      if (engine.assess(id).state === 'not-reportable') expect(single(id), id).not.toMatch(/\d/)
    }
    expect(single('IL-1042', LIMIT)).toContain('Next step: Continue; reviewers limited answers to descriptions.')
    expect(single('IL-1042', PAUSE)).toContain('Next step: Continue; reviewers have paused verdicts.')
    expect(single('IL-1042', LIMIT)).not.toContain('Meaningful improvement')
  })

  it('puts each result’s parts in turn when an answer has several', () => {
    expect(ruleBasedExplanation([{ assessment: engine.assess('IL-1042') }, { assessment: engine.assess('IL-0984') }])).toBe(`${single('IL-1042')} ${single('IL-0984')}`)
  })
})

describe('new words', () => {
  it('uses no causal wording in the progress lines or the format note', () => {
    for (const s of [...Object.values(ASK_STEPS), NO_NEXT_STEP]) expect(causalPhrasesIn(s), s).toEqual([])
  })

  it('uses no causal wording in any tool or parameter description or the list note, sent on every call (SP)', () => {
    const described: string[] = []
    JSON.stringify(ROUND_TOOLS, (k, v) => (k === 'description' && typeof v === 'string' && described.push(v), v))
    expect(described.length).toBeGreaterThan(ROUND_TOOLS.length)
    for (const s of [LIST_NOTE, ...described]) expect(causalPhrasesIn(s), s).toEqual([])
  })
})

describe('tool choice on the wire', () => {
  afterEach(() => vi.unstubAllGlobals())
  const cfg = { ...config(), azureEndpoint: 'https://ai.example.invalid', azureKey: 'test-key-not-real', model: 'primary-model', fallbackModel: 'fallback-model' }
  const forced = { messages: [{ role: 'user' as const, content: 'Hi' }], tools: [{ type: 'function' as const, function: { name: 'final_answer', description: '', parameters: {} } }], toolChoice: { type: 'function' as const, function: { name: 'final_answer' } } }

  it('sends a forced tool in Chat Completions’ shape, and in the flat shape the Responses API takes', async () => {
    const bodies: Record<string, unknown>[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body))
        return new Response(JSON.stringify({ choices: [{ message: { tool_calls: [{ id: 'a', type: 'function', function: { name: 'final_answer', arguments: '{}' } }] } }], output: [{ type: 'function_call', call_id: 'a', name: 'final_answer', arguments: '{}' }] }), { status: 200 })
      }),
    )
    await new AzureLlm(cfg).chat(forced)
    expect(bodies[0].tool_choice).toEqual({ type: 'function', function: { name: 'final_answer' } })
    await new AzureLlm({ ...cfg, model: 'gpt-5-pro' }).chat(forced)
    expect(bodies[1].tool_choice).toEqual({ type: 'function', name: 'final_answer' })
  })
})
