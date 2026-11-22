// S3 with scripted models (never the live one): the fixed prefix and the one data message after it, the memoized scope
// summary and what refreshes it, focus facts, what the answer check may allow from them, the fixed format, streaming and
// failure. Model calls are observed through FakeLlm; nothing here reaches the AI service.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ASK_PAUSED } from '../../shared/ai'
import { VERDICT_LABELS } from '../../shared/domain'
import * as reports from '../../server/analysis/reports'
import { ROUND_MAX_TOKENS } from '../../server/agent/agent'
import { LlmError, type LlmRequest } from '../../server/agent/llm'
import { FIXED_PROMPT } from '../../server/agent/prompt'
import type { SummaryTable } from '../../server/agent/tools'
import type { Db } from '../../server/db'
import { EMAIL, addAccount, startApp, type Client } from '../helpers/app'
import { FakeLlm, final, reply, toolCall, type Script } from '../helpers/fake-llm'

type Who = 'hrbp' | 'hrbp2' | 'manager' | 'managerD' | 'managerQQ' | 'reviewer'

let script: Script
const llm = new FakeLlm((req, n) => script(req, n))
let app: Awaited<ReturnType<typeof startApp>>
const c = {} as Record<Who, Client>
let twoUnits: Client

interface Plan {
  tools?: [string, Record<string, unknown>][]
  answer: Partial<Record<string, unknown>> | ((req: LlmRequest) => Partial<Record<string, unknown>>)
  review?: { pass: boolean; issues: string[] } | Promise<{ pass: boolean; issues: string[] }>
  rewrite?: string
}
const isAgent = (r: LlmRequest) => !!r.tools?.length
const isReview = (r: LlmRequest) => r.jsonSchema?.name === 'review'
const isRewrite = (r: LlmRequest) => !r.tools?.length && !r.jsonSchema
function scripted(p: Plan): Script {
  return async (req) => {
    if (isReview(req)) return reply([], JSON.stringify((await p.review) ?? { pass: true, issues: [] }))
    if (req.jsonSchema) return reply([], '{}')
    if (isRewrite(req)) return reply([], p.rewrite ?? null)
    const answered = req.messages.some((m) => m.role === 'tool')
    if (p.tools?.length && !answered) return reply(p.tools.map(([name, args]) => toolCall(name, args)))
    return reply([toolCall('final_answer', final(typeof p.answer === 'function' ? p.answer(req) : p.answer))])
  }
}
const GENERAL = scripted({ answer: { explanation: 'ImpactLoop tracks interventions.' } })

/** A question's request_data, as a scripted model is handed it, with the summary's tables read into one object per row. */
const rowsOf = (t: SummaryTable) => t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])))
const dataOf = (req: LlmRequest) => {
  const data = JSON.parse(req.messages[1].content!).request_data
  return { ...data, teams: rowsOf(data.teams), interventions: rowsOf(data.interventions) }
}
async function ask(client: Client, question: string, conversationId?: string) {
  const from = llm.calls.length
  const r = await client.post('/api/ask', conversationId ? { question, conversationId } : { question })
  return { ...r, calls: llm.calls.slice(from) }
}
const agentCall = (calls: LlmRequest[]) => calls.find(isAgent)!
const revision = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
const storedAnswer = async (id: number) => JSON.parse((await app.db.agentQuery.findUniqueOrThrow({ where: { id } })).answer)
const storedNotes = async (id: number) => JSON.parse((await app.db.agentQuery.findUniqueOrThrow({ where: { id } })).checkNotes ?? '[]') as string[]

/** The next query of this kind fails, once, as a database going away during a turn does. */
let failNext: string | null = null
const wrapDb = (db: Db) =>
  db.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (`${model}.${operation}` !== failNext) return query(args)
          failNext = null
          throw new Error('database went away')
        },
      },
    },
  }) as unknown as Db

beforeAll(async () => {
  app = await startApp({ llm, wrapDb, cfg: { aiRateLimitPerMinute: 500 } })
  for (const k of Object.keys({ hrbp: 1, hrbp2: 1, manager: 1, managerD: 1, managerQQ: 1, reviewer: 1 }) as Who[]) c[k] = await app.as(EMAIL[k])
  const added = await addAccount(app.db, { name: 'Alex Brightwater', email: 'alex.brightwater@example.com', role: 'hrbp', unitIds: ['ashford', 'bellmont'] })
  twoUnits = app.client()
  await twoUnits.login(added.email, added.password)
})
afterAll(async () => app?.close())
beforeEach(() => {
  script = GENERAL
  // No 1-in-10 spot check adding a review call.
  vi.spyOn(Math, 'random').mockReturnValue(0.99)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('the fixed prefix', () => {
  const prefix = (r: LlmRequest) => JSON.stringify({ tools: r.tools, system: r.messages[0] })

  it('is byte-identical for an HR business partner and a manager, and across data revisions', async () => {
    const hrbp = agentCall((await ask(c.hrbp, 'What does Tier 2 mean?')).calls)
    const manager = agentCall((await ask(c.manager, 'What does Tier 2 mean?')).calls)
    expect(prefix(manager)).toBe(prefix(hrbp))
    expect(hrbp.messages[0].content).toBe(FIXED_PROMPT)
    await app.services.data.bump()
    const later = agentCall((await ask(c.manager, 'What does Tier 2 mean again?')).calls)
    expect(prefix(later)).toBe(prefix(hrbp))
    // What differs moved to the one data message directly after it, and the question comes last.
    expect(hrbp.messages[1].role).toBe('user')
    expect(manager.messages.filter((m) => m.role === 'user').at(-1)).toEqual({ role: 'user', content: 'What does Tier 2 mean?' })
    expect(dataOf(hrbp)).toMatchObject({ role: 'HR business partner' })
    expect(dataOf(manager)).toMatchObject({ role: 'People manager', scope: 'Mortgage Servicing and Deposit Account Services' })
    expect(FIXED_PROMPT).not.toMatch(/People manager|Mortgage Servicing and Deposit Account Services|verdicts_paused: true/)
  })

  it('sends one tool list on every round, and forces final_answer on the last', async () => {
    script = (req) => {
      if (isReview(req)) return reply([], JSON.stringify({ pass: true, issues: [] }))
      if (typeof req.toolChoice === 'object') return reply([toolCall('final_answer', final({ explanation: 'Done.' }))])
      return reply([toolCall('list_teams', {})], null)
    }
    const { status, json, calls } = await ask(c.manager, 'List my teams')
    const rounds = calls.filter(isAgent)
    expect(status).toBe(200)
    expect(rounds.length).toBe(6)
    expect(rounds.every((r) => JSON.stringify(r.tools) === JSON.stringify(rounds[0].tools))).toBe(true)
    expect(rounds.slice(0, 5).every((r) => r.toolChoice === 'required')).toBe(true)
    expect(rounds[5].toolChoice).toEqual({ type: 'function', function: { name: 'final_answer' } })
    // SP: each round reserves a bounded output, which the AI service counts against its token rate.
    expect(rounds.map((r) => r.maxTokens)).toEqual(rounds.map(() => ROUND_MAX_TOKENS))
    expect(json.explanation).toBe('Done.')
  })
})

describe('the scope summary', () => {
  it('is not rebuilt, and the raw data not read again, for a repeated question or a second question in one revision', async () => {
    const raw = vi.spyOn(app.services.data, 'raw')
    const built = vi.spyOn(reports, 'teamSummary')
    await app.services.data.bump()
    await ask(c.manager, 'What is a likely range?')
    expect(raw).toHaveBeenCalledTimes(1)
    expect(built.mock.calls.length).toBeGreaterThan(0)
    raw.mockClear()
    built.mockClear()
    const repeated = await ask(c.manager, 'What is a likely range?')
    expect(repeated.json.fromCache).toBe(true)
    expect(repeated.calls).toHaveLength(0)
    expect(raw).not.toHaveBeenCalled()
    expect(built).not.toHaveBeenCalled()
    const second = await ask(c.manager, 'What does the privacy minimum mean?')
    expect(second.calls.filter(isAgent)).toHaveLength(1)
    expect(raw).not.toHaveBeenCalled()
    expect(built).not.toHaveBeenCalled()
  })

  it('refreshes after a change through a page route, moving the revision, and not after anything else', async () => {
    const before = await revision()
    const seen = dataOf(agentCall((await ask(c.manager, 'What does confidence mean here?')).calls))
    expect(seen.interventions.map((i: { team_id: string }) => i.team_id)).not.toContain('X')
    const raw = vi.spyOn(app.services.data, 'raw')
    // A rating and a read change nothing the summary reads: no new revision, no rebuild.
    const answerId = (await ask(c.manager, 'Is that the same for every team?')).json.id
    expect((await c.manager.post(`/api/answers/${answerId}/rate`, { helpful: true })).status).toBe(200)
    expect((await c.manager.get('/api/teams')).status).toBe(200)
    expect(await revision()).toBe(before)
    expect(raw).not.toHaveBeenCalled()
    const logged = await c.manager.post('/api/interventions', { teamIds: ['G'], type: 'Other', otherName: 'Pairing hour', focusItem: 'Q12', outcome: 'turnover', startDate: seen.current_date, owner: 'Manager', checkInWeeks: 2 })
    expect(logged.status, logged.text).toBe(201)
    expect(await revision()).toBe(before + 1)
    const after = dataOf(agentCall((await ask(c.manager, 'What about now?')).calls))
    expect(raw).toHaveBeenCalledTimes(1)
    expect(after.interventions.length).toBe(seen.interventions.length + 1)
    expect(after.interventions.some((i: { stored_name: string }) => i.stored_name === 'Pairing hour')).toBe(true)
  })

  it('refreshes after a confirmed Loopy action, and shows the record it changed', async () => {
    const answers = await c.manager.get('/api/check-ins')
    const due = (answers.json.due as { id: number; intervention: { id: string } }[]).filter((d) => d.intervention.id === 'IL-1050')
    expect(due.length).toBeGreaterThan(0)
    const row = (d: { interventions: { intervention_id: string; result: string }[] }) => d.interventions.find((i) => i.intervention_id === 'IL-1050')!
    const before = row(dataOf(agentCall((await ask(c.manager, 'Tell me about something else')).calls)))
    expect(before.result).toMatch(/unknown/i)
    const r0 = await revision()
    for (const d of due) {
      const card = await c.manager.post('/api/ask/actions', { kind: 'check-in.record', input: { checkInId: d.id, response: 'Done as planned' } })
      expect(card.status, card.text).toBe(201)
      expect((await c.manager.post(`/api/ask/actions/${card.json.action.id}/confirm`)).status).toBe(200)
    }
    expect(await revision()).toBe(r0 + due.length)
    const after = row(dataOf(agentCall((await ask(c.manager, 'Now tell me about something else')).calls)))
    expect(after.result).not.toBe(before.result)
  })

  it('serves the same question again from the store only until a page’s save or a confirmed card changes the data (gap-8)', async () => {
    const q = 'Which of my entries are still running?'
    const names = (calls: LlmRequest[]) => dataOf(agentCall(calls)).interventions.map((i: { stored_name: string }) => i.stored_name)
    const first = await ask(c.manager, q)
    expect(first.json.fromCache).toBe(false)
    const today = dataOf(agentCall(first.calls)).current_date
    expect((await ask(c.manager, q)).json.fromCache).toBe(true)
    // A page's save: the same question reaches the model again, which is sent the new entry.
    const body = { teamIds: ['G'], type: 'Other', focusItem: 'Q11', outcome: 'turnover', startDate: today, owner: 'Manager', checkInWeeks: 2 }
    const logged = await c.manager.post('/api/interventions', { ...body, otherName: 'Walking hour' })
    expect(logged.status).toBe(201)
    const afterPage = await ask(c.manager, q)
    expect(afterPage.json.fromCache).toBe(false)
    expect(afterPage.calls.filter(isAgent).length).toBeGreaterThan(0)
    expect(names(afterPage.calls)).toContain('Walking hour')
    expect((await ask(c.manager, q)).json.fromCache).toBe(true)
    // A confirmed Loopy card: the same again.
    const card = await c.manager.post('/api/ask/actions', { kind: 'log', input: { ...body, focusItem: 'Q10', otherName: 'Standing hour' } })
    expect(card.status, card.text).toBe(201)
    const confirmed = await c.manager.post(`/api/ask/actions/${card.json.action.id}/confirm`)
    expect(confirmed.status).toBe(200)
    const afterCard = await ask(c.manager, q)
    expect(afterCard.json.fromCache).toBe(false)
    expect(afterCard.calls.filter(isAgent).length).toBeGreaterThan(0)
    expect(names(afterCard.calls)).toContain('Standing hour')
    // Both removed the same day, so the tests after this one see Deposit Account Services as it was.
    for (const id of [logged.json.created[0].id, confirmed.json.created[0].id]) expect((await c.manager.post('/api/interventions/remove', { ids: [id] })).status).toBe(200)
  })

  it.each([
    ['an HR business partner', 'hrbp'],
    ['a manager', 'manager'],
    ['a manager of a different team', 'managerD'],
    ['an HR business partner of two units', 'hrbp2'],
  ] as [string, Who][])('gives %s only the rows of their own scope', async (_who, who) => {
    const mine = ((await c[who].get('/api/teams')).json.teams as { team: { id: string } }[]).map((t) => t.team.id).sort()
    const data = dataOf(agentCall((await ask(c[who], 'Which teams can you see?')).calls))
    expect(data.teams.map((t: { team_id: string }) => t.team_id).sort()).toEqual(mine)
    expect(data.interventions.every((i: { team_id: string }) => mine.includes(i.team_id))).toBe(true)
    expect(data.interventions.length).toBeGreaterThan(0)
    // Team rows carry no members, and the block no figures.
    expect(JSON.stringify(data.teams)).not.toContain('members')
    expect(data.focus_facts).toEqual([])
  })

  it('never carries a row of the units outside an HR business partner’s two', async () => {
    const data = dataOf(agentCall((await ask(twoUnits, 'Which units do I have?')).calls))
    const allowed = (await app.db.team.findMany({ where: { unitId: { in: ['ashford', 'bellmont'] } }, select: { id: true } })).map((t) => t.id).sort()
    expect(data.teams.map((t: { team_id: string }) => t.team_id).sort()).toEqual(allowed)
    expect(data.interventions.every((i: { team_id: string }) => allowed.includes(i.team_id))).toBe(true)
  })

  it('honours the reviewer modes in the summary and the focus facts, and goes back when they end', async () => {
    const modes = async (body: Record<string, boolean>) => expect((await c.reviewer.patch('/api/reviewer-modes', body)).status).toBe(200)
    const open = dataOf(agentCall((await ask(c.manager, 'How did Mortgage Servicing do overall?')).calls))
    expect(open.reviewer_modes).toEqual({ verdicts_paused: false, limited_to_descriptions: false })
    expect(open.interventions.some((i: { result: string }) => /Meaningful improvement/.test(i.result))).toBe(true)
    await modes({ limitToDescriptions: true })
    try {
      const limited = (await ask(c.manager, 'How did Mortgage Servicing do overall, please?')).calls
      const text = limited.find(isAgent)!.messages[1].content!
      expect(text).toContain('Descriptive only: reviewers limited answers to descriptions')
      expect(text).not.toMatch(/Meaningful improvement/)
      expect(dataOf(limited.find(isAgent)!).reviewer_modes).toEqual({ verdicts_paused: false, limited_to_descriptions: true })
      expect(dataOf(limited.find(isAgent)!).focus_facts[0].label).toBeNull()
    } finally {
      await modes({ limitToDescriptions: false })
    }
    await modes({ pauseVerdicts: true })
    try {
      const paused = dataOf(agentCall((await ask(c.manager, 'And how did Mortgage Servicing do now?')).calls))
      expect(paused.interventions.some((i: { result: string }) => i.result === 'Verdicts paused by reviewers')).toBe(true)
      expect(JSON.stringify(paused)).not.toMatch(/Meaningful improvement/)
      expect(paused.focus_facts[0].label).toBeNull()
    } finally {
      await modes({ pauseVerdicts: false })
    }
    const again = dataOf(agentCall((await ask(c.manager, 'One more time, how did Mortgage Servicing do?')).calls))
    expect(again.interventions.some((i: { result: string }) => /Meaningful improvement/.test(i.result))).toBe(true)
  })
})

describe('focus facts', () => {
  /** A verdict from the focus facts of the asked entry, as the model would write it. */
  const fromFacts = (id: string) => (req: LlmRequest) => {
    const f = dataOf(req).focus_facts.find((x: { intervention_id: string }) => x.intervention_id === id)
    const line = f.result_lines[1]
    return { answer_type: 'verdict', restatement: 'You asked about it.', explanation: `The result is ${f.result}. ${line.measure} changed ${Math.abs(line.change)} ${line.unit}. Next step: ${f.next_step}.` }
  }

  it('lets a verdict be answered with no tool call and still shows its card, with its figures allowed', async () => {
    script = scripted({ answer: fromFacts('IL-1042') })
    const { json, calls } = await ask(c.manager, 'Did IL-1042 coincide with lower turnover?')
    expect(calls.filter(isAgent)).toHaveLength(1)
    expect(json.verdicts.map((v: { interventionId: string }) => v.interventionId)).toEqual(['IL-1042'])
    expect(json.verdicts[0].assessment.lines.length).toBeGreaterThan(0)
    expect(json.checkStatus).toBe('passed')
  })

  it('takes a follow-up’s entries from the last turn, by the conversation only', async () => {
    script = scripted({ answer: fromFacts('IL-1042') })
    const first = await ask(c.manager, 'Tell me about IL-1042')
    const follow = dataOf(agentCall((await ask(c.manager, 'And its confidence?', first.json.conversationId)).calls))
    expect(follow.focus_facts.map((f: { intervention_id: string }) => f.intervention_id)).toEqual(['IL-1042'])
    const other = dataOf(agentCall((await ask(c.manager, 'And its caveats?')).calls))
    expect(other.focus_facts).toEqual([])
  })

  it('shows only the entries a follow-up names for its cards, not the last turn’s', async () => {
    script = scripted({ answer: fromFacts('IL-1042') })
    const first = await ask(c.manager, 'Tell me about IL-1042, please')
    script = scripted({
      answer: (req) => {
        const g = dataOf(req).focus_facts.find((x: { team_id: string }) => x.team_id === 'G')
        return { answer_type: 'verdict', restatement: 'You asked about Deposit Account Services.', explanation: `The result is ${g.result}. Next step: ${g.next_step}.` }
      },
    })
    const { json, calls } = await ask(c.manager, "Did Deposit Account Services's interventions coincide with a change?", first.json.conversationId)
    // The last turn's entry still goes as context; only the cards and what the check allows are the question's own.
    expect(dataOf(agentCall(calls)).focus_facts.map((f: { intervention_id: string }) => f.intervention_id)).toContain('IL-1042')
    expect(json.verdicts.length).toBeGreaterThan(0)
    expect(json.verdicts.map((v: { teamId: string }) => v.teamId)).toEqual(json.verdicts.map(() => 'G'))
  })

  it('sends nothing for an entry or team outside the scope, and leaves the check to refuse it', async () => {
    const out = dataOf(agentCall((await ask(c.manager, 'What happened on IL-1060 and Digital Wallet Support?')).calls))
    expect(out.focus_facts).toEqual([])
    expect(JSON.stringify(out)).not.toMatch(/IL-1060|Digital Wallet Support/)
  })

  it('uses the focus ids only for a verdict or a completion answer', async () => {
    const seed = dataOf(agentCall((await ask(c.hrbp, 'Who is small here?')).calls))
    const small = seed.teams.find((t: { below_privacy_minimum: boolean }) => t.below_privacy_minimum)
    script = scripted({ answer: { answer_type: 'decline', explanation: 'That is not something to show.', decline_reason: 'Below the minimum.', alternative: 'Ask about another team.' } })
    const { json } = await ask(c.hrbp, `What is the number for ${small.name}?`)
    expect(json.answerType).toBe('decline')
    expect(json.verdicts).toEqual([])
  })

  it('sends a team below the minimum with no figures', async () => {
    const seed = dataOf(agentCall((await ask(c.hrbp, 'Which teams are small?')).calls))
    const small = seed.teams.find((t: { below_privacy_minimum: boolean }) => t.below_privacy_minimum)
    expect(small, 'a team below the minimum exists in the test data').toBeDefined()
    const out = dataOf(agentCall((await ask(c.hrbp, `How is ${small.name} doing?`)).calls))
    for (const f of out.focus_facts) {
      expect(f.result_lines).toEqual([])
      expect(f.label ?? null).toBeNull()
      expect(JSON.stringify(f.result_lines)).not.toMatch(/\d/)
    }
    expect(JSON.stringify(out.teams.find((t: { team_id: string }) => t.team_id === small.team_id))).not.toContain('members')
  })
})

describe('the answer check on what was sent', () => {
  const idNotAsked = (data: { interventions: { intervention_id: string }[] }) => Number(data.interventions.find((i) => !/^IL-1042$/.test(i.intervention_id))!.intervention_id.slice(3))

  it('refuses a figure from the summary that was never sent as a fact', async () => {
    let figure = 0
    script = scripted({
      answer: (req) => {
        figure = idNotAsked(dataOf(req))
        return { explanation: `You have ${figure} entries.` }
      },
    })
    const { json } = await ask(c.manager, 'How many entries do I have?')
    expect(json.checkStatus).toBe('rule-based-only')
    expect(await storedNotes(json.id)).toContain(`Mentions a number (${figure}) that is not in the analysis.`)
  })

  it('still allows a figure that was sent as a focus fact', async () => {
    script = scripted({
      answer: (req) => {
        const line = dataOf(req).focus_facts[0].result_lines[0]
        return { explanation: `${line.measure} changed ${Math.abs(line.change)} ${line.unit}.`, intervention_ids: [dataOf(req).focus_facts[0].intervention_id] }
      },
    })
    const { json } = await ask(c.manager, 'What changed on IL-1042?')
    expect(json.checkStatus).toBe('passed')
    expect(json.explanation).toMatch(/changed/)
  })

  it('still withholds a scripted answer that names a team outside the scope', async () => {
    script = scripted({ answer: { explanation: 'Digital Wallet Support went up.' } })
    const { json } = await ask(c.manager, 'How is my team doing?')
    expect(json.checkStatus).toBe('withheld')
    expect(json.explanation).toBeNull()
    expect(await storedNotes(json.id)).toContain("Mentions Digital Wallet Support, which is outside this answer's scope.")
  })

  it('lets a general answer name one of the asker’s own teams from the scope list, unlike a verdict', async () => {
    script = scripted({ answer: { explanation: 'Deposit Account Services is one of your teams.' } })
    expect((await ask(c.manager, 'Which of my teams can you see?')).json.checkStatus).toBe('passed')
  })

  it('reviews an answer that states a team or a figure read from the data message, against what was sent', async () => {
    script = scripted({ answer: { explanation: 'Deposit Account Services is one of your teams.' } })
    let { calls } = await ask(c.manager, 'Tell me about Deposit Account Services please')
    const review = calls.find(isReview)!
    expect(review).toBeDefined()
    expect(review.messages[1].content).toContain('"focus_item"')
    script = scripted({ answer: { explanation: 'ImpactLoop tracks interventions.' } })
    ;({ calls } = await ask(c.manager, 'Hello there'))
    expect(calls.some(isReview)).toBe(false)
    script = scripted({ answer: { answer_type: 'decline', explanation: 'Deposit Account Services is yours.', decline_reason: 'No.', alternative: 'Ask about Deposit Account Services.' } })
    ;({ calls } = await ask(c.manager, 'Rank my teams please'))
    expect(calls.some(isReview)).toBe(false)
  })

  it('shows such an answer again only to a role that still sees the same teams', async () => {
    script = scripted({ answer: { explanation: 'Deposit Account Services is one of your teams.' } })
    const named = (await ask(c.hrbp, 'Tell me about Deposit Account Services now')).json.id
    expect((await storedAnswer(named)).scopeTeams.length).toBeGreaterThan(1)
    script = scripted({ answer: { explanation: 'There are 2 kinds.' } })
    expect((await storedAnswer((await ask(c.hrbp, 'How many kinds are there?')).json.id)).scopeTeams.length).toBeGreaterThan(1)
    script = scripted({ answer: { explanation: 'ImpactLoop tracks interventions.' } })
    expect((await storedAnswer((await ask(c.hrbp, 'What is ImpactLoop for?')).json.id)).scopeTeams).toBeUndefined()
  })

  it('hides an answer that cites entries by id and label, with no team or figure, from a role that does not see them all', async () => {
    let outside = ''
    script = scripted({
      answer: (req) => {
        const rows = dataOf(req).interventions as { intervention_id: string; team_id: string; result: string }[]
        const far = rows.find((i) => !['C', 'G'].includes(i.team_id) && (VERDICT_LABELS as string[]).includes(i.result))!
        outside = far.intervention_id
        return { explanation: `${far.intervention_id} was a ${far.result}; IL-1042 was a ${rows.find((i) => i.intervention_id === 'IL-1042')!.result}.`, intervention_ids: [far.intervention_id, 'IL-1042'] }
      },
    })
    const asked = await ask(c.hrbp, 'Which of my interventions show a meaningful improvement?')
    expect(asked.json.checkStatus).toBe('passed')
    expect(asked.json.explanation).toContain(outside)
    // The same person as a manager of Mortgage Servicing and Deposit Account Services (D35): neither the reopened conversation nor the AI's context has it.
    expect((await c.hrbp.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
    try {
      expect((await c.hrbp.get(`/api/ask/history?conversationId=${asked.json.conversationId}`)).json).toMatchObject({ turns: [], hidden: 1 })
      script = GENERAL
      const follow = await ask(c.hrbp, 'And which of those was it again?', asked.json.conversationId)
      expect(JSON.stringify(agentCall(follow.calls).messages)).not.toContain(outside)
    } finally {
      expect((await c.hrbp.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    }
  })

  it('hides a trend answer on a team still in scope whose words cite another entry by id and label, after a switch to a narrower role (S4)', async () => {
    let outside = ''
    script = scripted({
      answer: (req) => {
        const rows = dataOf(req).interventions as { intervention_id: string; team_id: string; result: string }[]
        const far = rows.find((i) => !['C', 'G'].includes(i.team_id) && (VERDICT_LABELS as string[]).includes(i.result))!
        outside = far.intervention_id
        return { answer_type: 'trend', team_ids: ['C'], trend_metric: 'engagement', explanation: `Engagement on this team moved; ${far.intervention_id} was a ${far.result}.` }
      },
    })
    const asked = await ask(c.hrbp, 'How has engagement moved on Mortgage Servicing this year?')
    expect(asked.json).toMatchObject({ answerType: 'trend', checkStatus: 'passed', trend: { teamId: 'C' } })
    expect(asked.json.explanation).toContain(outside)
    expect((await c.hrbp.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
    try {
      expect((await c.hrbp.get(`/api/ask/history?conversationId=${asked.json.conversationId}`)).json).toMatchObject({ turns: [], hidden: 1 })
    } finally {
      expect((await c.hrbp.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
    }
  })

  it('hides a decline or a clarifying question whose other words cite another entry by id and label, with no explanation, after a switch to a narrower role (S4)', async () => {
    let outside = ''
    const cite = (req: LlmRequest) => {
      const rows = dataOf(req).interventions as { intervention_id: string; team_id: string; result: string }[]
      const far = rows.find((i) => !['C', 'G'].includes(i.team_id) && (VERDICT_LABELS as string[]).includes(i.result))!
      outside = far.intervention_id
      return `${far.intervention_id} (${far.result})`
    }
    const turns = [
      { question: 'Rank Mortgage Servicing against Card Fraud Detection', type: 'decline', field: 'decline', answer: (req: LlmRequest) => ({ answer_type: 'decline', explanation: '', decline_reason: 'Teams are never ranked.', alternative: `Ask about ${cite(req)} on its own.` }) },
      { question: 'Which one on Mortgage Servicing?', type: 'clarify', field: 'clarifyingQuestion', answer: (req: LlmRequest) => ({ answer_type: 'clarify', explanation: '', clarifying_question: `Do you mean ${cite(req)}?` }) },
    ]
    for (const t of turns) {
      script = scripted({ answer: t.answer })
      const asked = await ask(c.hrbp, t.question)
      expect(asked.json.answerType).toBe(t.type)
      expect(JSON.stringify(asked.json[t.field]), t.field).toContain(outside)
      expect(asked.json.explanation ?? '').toBe('')
      expect((await c.hrbp.post('/api/auth/role', { role: 'manager' })).status).toBe(200)
      try {
        expect((await c.hrbp.get(`/api/ask/history?conversationId=${asked.json.conversationId}`)).json, t.question).toMatchObject({ turns: [], hidden: 1 })
      } finally {
        expect((await c.hrbp.post('/api/auth/role', { role: 'hrbp' })).status).toBe(200)
      }
    }
  })

  it('holds a general answer that cites an entry to its label and direction', async () => {
    const NOTE = 'Says "Decline", which the analysis does not give.'
    const notesFor = async (q: string, answer: Plan['answer']) => {
      script = scripted({ answer, rewrite: 'Reviewed.' })
      return storedNotes((await ask(c.manager, q)).json.id)
    }
    // Cited in the text, in the ids, by a team named, and in team_ids: all four are the same claim.
    script = scripted({ answer: { explanation: 'On IL-1042 the result was Decline.' }, rewrite: 'On IL-1042 the result was reviewed.' })
    const inText = await ask(c.manager, 'What did IL-1042 show overall?')
    expect(await storedNotes(inText.json.id)).toContain(NOTE)
    expect(inText.json.checkStatus).toBe('rewritten')
    expect(await notesFor('What did that entry show overall?', { explanation: 'The result was Decline.', intervention_ids: ['IL-1042'] })).toContain(NOTE)
    expect(await notesFor('What did Mortgage Servicing show overall?', { explanation: 'Mortgage Servicing showed Decline.' })).toContain(NOTE)
    expect(await notesFor('And in Mortgage Servicing, by the ids?', { explanation: 'The result was Decline.', team_ids: ['C'] })).toContain(NOTE)
    // An IL id in the words holds any answer that states a result, not only a general one.
    expect(await notesFor('A trend for IL-1042?', { answer_type: 'trend', explanation: 'On IL-1042 the result was Decline.' })).toContain(NOTE)
    // What the analysis does give passes, and a decline states no result to hold it to.
    script = scripted({ answer: { explanation: 'On IL-1042 the result was Meaningful improvement.', intervention_ids: ['IL-1042'] } })
    expect((await ask(c.manager, 'What did IL-1042 show in the end?')).json.checkStatus).toBe('passed')
    expect(await notesFor('Decline IL-1042 please', { answer_type: 'decline', explanation: 'IL-1042 was a Decline.', decline_reason: 'Declined.', alternative: 'Ask again.' })).not.toContain(NOTE)
  })

  it('does not hold a trend to an intervention’s results when it names only the team', async () => {
    // Mortgage Servicing's voluntary turnover line fell at IL-1042; a trend of the same team may still say it rose over a year.
    script = scripted({ answer: { answer_type: 'trend', explanation: 'Mortgage Servicing voluntary turnover rose this year.', team_ids: ['C'], trend_metric: 'turnover' } })
    expect((await ask(c.manager, 'How has Mortgage Servicing turnover moved?')).json.checkStatus).toBe('passed')
  })

  it('leaves a definition alone that names labels but no team or entry', async () => {
    script = scripted({ answer: { explanation: 'Decline means the measures moved in an unfavorable direction.' } })
    expect((await ask(c.manager, 'What does a Decline mean?')).json.checkStatus).toBe('passed')
  })
})

describe('the fixed answer format', () => {
  it('sends a verdict that does not end with a Next step sentence to the rewrite', async () => {
    script = scripted({ tools: [['compute_impact', { intervention_id: 'IL-1042', team_id: null, intervention_type: null }]], answer: { answer_type: 'verdict', explanation: 'It coincided with a change.', intervention_ids: ['IL-1042'] }, rewrite: 'It coincided with a change. Next step: Expand to similar teams, or continue.' })
    const { json } = await ask(c.manager, 'Did the one-on-ones help?')
    expect(json.checkStatus).toBe('rewritten')
    expect(json.explanation).toMatch(/Next step: Expand/)
    expect(await storedNotes(json.id)).toEqual(expect.arrayContaining(['Does not end with one sentence that begins "Next step:".']))
  })

  it('falls back to the rule-based text, in the same order, when the rewrite does not fix it', async () => {
    script = scripted({ tools: [['compute_impact', { intervention_id: 'IL-1042', team_id: null, intervention_type: null }]], answer: { answer_type: 'completion', explanation: 'It was carried out.', intervention_ids: ['IL-1042'] }, rewrite: 'It was carried out.' })
    const { json } = await ask(c.manager, 'Was the one-on-ones carried out?')
    expect(json.checkStatus).toBe('rule-based-only')
    const a = json.verdicts[0].assessment
    expect(json.explanation.startsWith(a.explanation)).toBe(true)
    expect(json.explanation.slice(a.explanation.length)).toContain(a.lines[0].measureName)
    expect(json.explanation.endsWith(`Next step: ${a.nextStep}.`)).toBe(true)
  })

  it('asks it of no other answer type', async () => {
    script = scripted({ answer: { answer_type: 'general', explanation: 'ImpactLoop tracks interventions.' } })
    expect((await ask(c.manager, 'What is this tool?')).json.checkStatus).toBe('passed')
  })
})

describe('streaming', () => {
  const NDJSON = 'application/x-ndjson'
  const post = (client: Client, body: unknown, accept = NDJSON) => fetch(`${client.base}/api/ask`, { method: 'POST', headers: { cookie: client.cookie, 'content-type': 'application/json', accept }, body: JSON.stringify(body) })
  const lines = async (res: Response) => (await res.text()).trim().split('\n').map((l) => JSON.parse(l))
  const verdictAnswer = (explanation: string): Plan['answer'] => ({ answer_type: 'verdict', restatement: 'You asked.', explanation, intervention_ids: ['IL-1042'] })

  it('streams steps, the rules-built card, then the same answer the JSON reply has', async () => {
    script = scripted({ tools: [['compute_impact', { intervention_id: 'IL-1042', team_id: null, intervention_type: null }]], answer: verdictAnswer('Coincided with a change. Next step: continue.') })
    const res = await post(c.manager, { question: 'Did it work on IL-1042?' })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/^application\/x-ndjson/)
    expect(res.headers.get('cache-control')).toContain('no-store')
    expect(res.headers.get('x-accel-buffering')).toBe('no')
    const events = await lines(res)
    expect(events.map((e) => e.type)).toEqual(['step', 'step', 'step', 'card', 'done'])
    expect(events.filter((e) => e.type === 'step').map((e) => e.label)).toEqual(['Reading your question', 'Looking up the results', 'Checking the answer'])
    const done = events.at(-1)
    const card = events[3]
    expect(card.verdicts).toEqual(done.answer.verdicts)
    expect(card).not.toHaveProperty('explanation')
    expect(JSON.stringify(events.slice(0, -1))).not.toContain('Coincided with a change')
    expect(done.answer).toMatchObject({ answerType: 'verdict', explanation: 'Coincided with a change. Next step: continue.', conversationId: expect.any(String) })
    expect(done.answer.allowedNumbers).toBeUndefined()
    expect(JSON.stringify(events)).not.toMatch(/compute_impact/)
  })

  it('sends no card while the code check has not passed, and the answer still carries it', async () => {
    script = scripted({ answer: verdictAnswer('Coincided with a change.'), rewrite: 'Coincided with a change. Next step: continue.' })
    const events = await lines(await post(c.manager, { question: 'Any card for IL-1042 yet?' }))
    expect(events.map((e) => e.type)).toEqual(['step', 'step', 'done'])
    expect(events.at(-1).answer.verdicts.length).toBeGreaterThan(0)
  })

  it('sends the card before the AI review, which holds the answer back', async () => {
    let release!: (v: { pass: boolean; issues: string[] }) => void
    script = scripted({ answer: verdictAnswer('Coincided with a change. Next step: continue.'), review: new Promise((r) => (release = r)) })
    const res = await post(c.manager, { question: 'What about IL-1042 now?' })
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let buffered = ''
    const read = async (until: string) => {
      for (;;) {
        const nl = buffered.indexOf('\n')
        if (nl >= 0) {
          const line = JSON.parse(buffered.slice(0, nl))
          buffered = buffered.slice(nl + 1)
          if (line.type === until) return line
          continue
        }
        const { done, value } = await reader.read()
        if (done) throw new Error('stream ended')
        buffered += decoder.decode(value)
      }
    }
    const card = await read('card')
    expect(card.verdicts.length).toBeGreaterThan(0)
    release({ pass: true, issues: [] })
    expect((await read('done')).answer.checkStatus).toBe('passed')
    await reader.cancel()
  })

  it('sends one done line for a stored answer, with no steps', async () => {
    await ask(c.manager, 'What is a baseline quarter?')
    const res = await post(c.manager, { question: 'What is a baseline quarter?' })
    const events = await lines(res)
    expect(events.map((e) => e.type)).toEqual(['done'])
    expect(events[0].answer.fromCache).toBe(true)
  })

  it('keeps the JSON reply for any other Accept, and sends no card or step', async () => {
    script = scripted({ answer: verdictAnswer('Coincided with a change. Next step: continue.') })
    for (const accept of ['*/*', 'application/json', '']) {
      const res = await post(c.manager, { question: `IL-1042 ${accept}?` }, accept)
      expect(res.headers.get('content-type')).toMatch(/^application\/json/)
      expect((await res.json()).answerType).toBe('verdict')
    }
  })

  it('keeps its status and JSON for an error before the first event', async () => {
    const res = await post(c.manager, { question: 'Hi' })
    expect(res.status).toBe(400)
    expect(res.headers.get('content-type')).toMatch(/^application\/json/)
    expect(await res.json()).toEqual({ error: 'Ask a question between 3 and 500 characters.', code: 'BAD_QUESTION' })
  })

  it('ends with an error line for a model failure after the first event, writes nothing, and the app keeps working', async () => {
    const before = await app.db.agentQuery.count()
    const r0 = await revision()
    script = () => {
      throw new LlmError('server', 'AI service error 500', 500)
    }
    const res = await post(c.manager, { question: 'Did anything change?' })
    expect(res.status).toBe(200)
    const events = await lines(res)
    expect(events.map((e) => e.type)).toEqual(['step', 'error'])
    expect(events[1]).toEqual({ type: 'error', status: 503, error: ASK_PAUSED.down, code: 'AI_UNAVAILABLE' })
    expect(await app.db.agentQuery.count()).toBe(before)
    expect(await revision()).toBe(r0)
    expect(await app.db.pendingAction.count({ where: { source: 'model' } })).toBe(0)
    script = GENERAL
    expect((await ask(c.manager, 'And now?')).status).toBe(200)
    expect((await c.manager.get('/api/teams')).status).toBe(200)
  })

  it('ends the stream with a generic line for any other failure, never leaving the response hanging', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    script = () => {
      throw new Error('boom')
    }
    const res = await post(c.manager, { question: 'Does this end?' })
    const events = await lines(res)
    expect(events.at(-1)).toEqual({ type: 'error', status: 500, error: 'Something went wrong on the server. Try again.', code: 'SERVER_ERROR' })
    expect(log).toHaveBeenCalled()
  }, 15_000)

  it('stores the turn even when the reader goes away', async () => {
    let release!: (v: { pass: boolean; issues: string[] }) => void
    script = scripted({ answer: verdictAnswer('Coincided with a change. Next step: continue.'), review: new Promise((r) => (release = r)) })
    const q = 'Is IL-1042 still the same today?'
    const res = await post(c.manager, { question: q })
    const reader = res.body!.getReader()
    await reader.read()
    await reader.cancel()
    release({ pass: true, issues: [] })
    await vi.waitFor(async () => expect(await app.db.agentQuery.count({ where: { question: q } })).toBe(1), { timeout: 10_000 })
    script = GENERAL
    expect((await ask(c.manager, 'Is anyone still there?')).status).toBe(200)
  })

  /** A model that does not answer until the test lets it. */
  const heldModel = () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    script = async (req, n) => {
      await held
      return GENERAL(req, n)
    }
    return release
  }
  const firstLine = async (res: Response) => {
    const reader = res.body!.getReader()
    const text = new TextDecoder().decode((await reader.read()).value)
    return { first: text.trim().split('\n').map((l) => JSON.parse(l)), reader }
  }
  const restOf = async (reader: ReadableStreamDefaultReader<Uint8Array>) => {
    const decoder = new TextDecoder()
    let text = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text.trim().split('\n').map((l) => JSON.parse(l))
      text += decoder.decode(value, { stream: true })
    }
  }

  it('sends the first line while the model is still running', async () => {
    const q = 'Does the first line come early?'
    const from = llm.calls.length
    const release = heldModel()
    const { first, reader } = await firstLine(await post(c.manager, { question: q }))
    expect(first).toEqual([{ type: 'step', label: 'Reading your question' }])
    await vi.waitFor(() => expect(llm.calls.length).toBe(from + 1))
    expect(await app.db.agentQuery.count({ where: { question: q } })).toBe(0)
    release()
    expect((await restOf(reader)).at(-1).type).toBe('done')
  })

  it('sends the paused line for a timeout mid-loop after a tool ran, with no card and no write, and the app keeps working', async () => {
    const before = await app.db.agentQuery.count()
    const r0 = await revision()
    script = (req) => {
      if (req.messages.some((m) => m.role === 'tool')) throw new LlmError('timeout', 'The AI service took too long to answer.')
      return reply([toolCall('compute_impact', { intervention_id: 'IL-1042', team_id: null, intervention_type: null })])
    }
    const res = await post(c.manager, { question: 'Did this hold up over time?' })
    expect(res.status).toBe(200)
    const events = await lines(res)
    expect(events.map((e) => e.type)).toEqual(['step', 'step', 'error'])
    expect(events.at(-1)).toEqual({ type: 'error', status: 503, error: ASK_PAUSED.down, code: 'AI_UNAVAILABLE' })
    expect(await app.db.agentQuery.count()).toBe(before)
    expect(await revision()).toBe(r0)
    script = GENERAL
    expect((await ask(c.manager, 'And after the timeout?')).status).toBe(200)
  })

  it('ends with the generic line when the database fails during the turn, stores nothing, and the next question works', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const q = 'Does the database hold up?'
    failNext = 'AgentQuery.create'
    const res = await post(c.manager, { question: q })
    expect(res.status).toBe(200)
    const events = await lines(res)
    expect(events.map((e) => e.type)).toEqual(['step', 'step', 'error'])
    expect(events.at(-1)).toEqual({ type: 'error', status: 500, error: 'Something went wrong on the server. Try again.', code: 'SERVER_ERROR' })
    expect(JSON.stringify(events)).not.toContain('database went away')
    expect(log).toHaveBeenCalled()
    expect(await app.db.agentQuery.count({ where: { question: q } })).toBe(0)
    expect((await ask(c.manager, 'And after the database?')).status).toBe(200)
  })

  it('keeps a 500 and JSON when the database fails before the first line', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    failNext = 'AgentQuery.findMany'
    const res = await post(c.manager, { question: 'Does it fail before the first line?' })
    expect(res.status).toBe(500)
    expect(res.headers.get('content-type')).toMatch(/^application\/json/)
    expect(await res.json()).toEqual({ error: 'Something went wrong on the server. Try again.' })
  })

  it('finishes and stores the turn when the session ends mid-stream, does not bring it back, and the next request is signed out', async () => {
    const me = await app.as(EMAIL.manager)
    const sid = decodeURIComponent(me.cookie.split('=')[1]).slice(2).split('.')[0]
    const q = 'Does a question outlive its session?'
    const release = heldModel()
    const { reader } = await firstLine(await post(me, { question: q }))
    await app.db.session.delete({ where: { sid } })
    release()
    expect((await restOf(reader)).at(-1).type).toBe('done')
    expect(await app.db.agentQuery.count({ where: { question: q } })).toBe(1)
    expect(await app.db.session.findUnique({ where: { sid } })).toBeNull()
    expect((await me.get('/api/teams')).status).toBe(401)
  })

  it('never sends the model’s words before they pass, nor ever the words that failed', async () => {
    const model = scripted({ answer: { ...(verdictAnswer('UNCHECKED words about IL-1042. Next step: continue.') as object), restatement: 'UNCHECKED restatement.' }, rewrite: 'Coincided with a change. Next step: continue.' })
    script = (req, n) => (isReview(req) && req.messages.at(-1)!.content!.includes('UNCHECKED') ? reply([], JSON.stringify({ pass: false, issues: ['Overstated.'] })) : model(req, n))
    const events = await lines(await post(c.manager, { question: 'Is IL-1042 doing well for the team?' }))
    expect(events.map((e) => e.type)).toEqual(['step', 'step', 'card', 'done'])
    expect(events[2].answerType).toBe('verdict')
    expect(JSON.stringify(events.slice(0, -1))).not.toContain('UNCHECKED')
    expect(events.at(-1).answer).toMatchObject({ checkStatus: 'rewritten', explanation: 'Coincided with a change. Next step: continue.' })
    expect(JSON.stringify(events)).not.toContain('UNCHECKED words')
  })

  it('leaves the JSON reply with exactly the fields of the done line', async () => {
    script = scripted({ answer: verdictAnswer('Coincided with a change. Next step: continue.') })
    const json = await (await post(c.manager, { question: 'Are the fields of IL-1042 the same?' }, 'application/json')).json()
    const events = await lines(await post(c.manager, { question: 'Are the fields of IL-1042 alike?' }))
    expect(Object.keys(events.at(-1).answer).sort()).toEqual(Object.keys(json).sort())
  })
})

describe('failure on the JSON path', () => {
  it('gives the paused message for a timeout after a tool ran, stores no turn and leaves the data alone', async () => {
    const before = await app.db.agentQuery.count()
    const r0 = await revision()
    script = (req) => {
      if (req.messages.some((m) => m.role === 'tool')) throw new LlmError('timeout', 'The AI service took too long to answer.')
      return reply([toolCall('compute_impact', { intervention_id: 'IL-1042', team_id: null, intervention_type: null })])
    }
    const r = await ask(c.manager, 'Did this keep working?')
    expect(r.status).toBe(503)
    expect(r.json).toEqual({ error: ASK_PAUSED.down, code: 'AI_UNAVAILABLE' })
    expect(await app.db.agentQuery.count()).toBe(before)
    expect(await revision()).toBe(r0)
    expect(await app.db.auditLog.count({ where: { action: 'ask failed' } })).toBeGreaterThan(0)
  })

  it('gives no answer, stores none and calls no outage for final_answer arguments cut off at the output limit (SP)', async () => {
    const before = await app.db.agentQuery.count()
    const failed = await app.db.auditLog.count({ where: { action: 'ask failed' } })
    script = (req) => (isAgent(req) ? reply([{ id: 'cut', type: 'function', function: { name: 'final_answer', arguments: '{"answer_type":"general","explanation":"","intervention_ids":["IL-0936","IL-09' } }]) : reply([], JSON.stringify({ pass: true, issues: [] })))
    const r = await ask(c.hrbp, 'List every active intervention on my teams')
    expect(r.status).toBe(502)
    expect(r.json.code).toBe('NO_ANSWER')
    expect(await app.db.agentQuery.count()).toBe(before)
    expect(await app.db.auditLog.count({ where: { action: 'ask failed' } })).toBe(failed)
  })
})
