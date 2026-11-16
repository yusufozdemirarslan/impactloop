// Loopy's rerunnable baseline: npm run eval:loopy -- [--repeats=2] [--questions=tests/eval/loopy-actions.json] [--resume] [report.json]
// Asks every question in tests/eval/loopy-questions.json (or the set named) through POST /api/ask of the real app, in
// order, with the configured model, on a fresh copy of the seeded test database that is dropped afterwards. It costs real
// tokens (logged to the spend ledger as a test run). Each question is streamed as the widget asks it, so the report also
// times the first event and the first card, and counts the AI service's rate-limit replies waited out (SP). It writes a JSON report and prints a table: accuracy, time, and tokens
// and estimated cost summed over the repeats. A baseline records a result, so a wrong answer does not fail the run. The
// actions set (F16) also counts data writes, which must be 0: Ask never confirms a card, so any write was in the loop, and
// the run then exits with 1. Every run prints F16's targets (actionTargets) with pass or fail.
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { AzureLlm, type LlmRequest } from '../server/agent/llm'
import type { MeteredLlm } from '../server/agent/metered'
import { config, loadEnv } from '../server/env'
import { CAN_ASK } from '../shared/access'
import type { AnswerDto } from '../shared/api'
import type { Role } from '../shared/domain'
import { addAccount, EMAIL, startApp, type Client } from '../tests/helpers/app'
import { databaseExists } from './db-admin'
import { actionTargets, benchManagerEmail, passHatK, percentile, readAsk, scoreAnswer, type LoopyQuestion } from './eval-loopy-score'
import { start } from './local-db'
import { TEMPLATE_DATABASE, TEMPLATE_URL } from './test-databases'

loadEnv()
const repeats = Number(process.argv.find((a) => a.startsWith('--repeats='))?.split('=')[1] ?? 2)
const stamp = Date.now()
const reportPath = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? `reports/eval-loopy-${stamp}.json`
const questions = JSON.parse(readFileSync(process.argv.find((a) => a.startsWith('--questions='))?.split('=')[1] ?? 'tests/eval/loopy-questions.json', 'utf8')) as LoopyQuestion[]

/** The real client, still an AzureLlm so the meter logs its spending, counting what each question uses. */
class CountedLlm extends AzureLlm {
  calls = 0
  input = 0
  cached = 0
  output = 0
  async chat(req: LlmRequest) {
    this.calls += 1
    const res = await super.chat(req)
    this.input += res.usage?.input ?? 0
    this.cached += res.usage?.cached ?? 0
    this.output += res.usage?.output ?? 0
    return res
  }
}

const cfg = config()
const llm = new CountedLlm(cfg)
/**
 * SP: the AI service's rate-limit replies (429), which AzureLlm waits out inside one call, and the waits they asked for;
 * and its replies cut off at the output limit, which AzureLlm asks again at the full limit (ROUND_MAX_TOKENS's cost).
 */
const limits = { replies: 0, waitMs: 0, cut: 0, maxOut: 0, reasoning: 0 }
const appFetch = globalThis.fetch
globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const res = await appFetch(input, init)
  if (!String(input instanceof Request ? input.url : input).startsWith(cfg.azureEndpoint)) return res
  if (res.status === 429) {
    limits.replies += 1
    limits.waitMs += Number(res.headers.get('retry-after-ms')) || Number(res.headers.get('retry-after')) * 1000 || 0
  } else if (res.ok) {
    // The reply read once: a cut-off, and the largest reply of any call (ROUND_MAX_TOKENS's margin) and its reasoning.
    const body = await res.clone().json().catch(() => null)
    if (body?.choices?.[0]?.finish_reason === 'length') limits.cut += 1
    limits.maxOut = Math.max(limits.maxOut, body?.usage?.completion_tokens ?? 0)
    limits.reasoning += body?.usage?.completion_tokens_details?.reasoning_tokens ?? 0
  }
  return res
}) as typeof fetch
if (!llm.available()) {
  console.error('The AI service is not configured in .env, so Loopy cannot answer.')
  process.exit(1)
}
await start()
if (!(await databaseExists(TEMPLATE_URL))) {
  console.error(`Run npm run test:integration once first (it builds the ${TEMPLATE_DATABASE} database on the local cluster).`)
  process.exit(1)
}

// The run's own request limits, so the limits never refuse a question.
const app = await startApp({ llm, copyName: `impactloop_eval_loopy_${stamp}`, cfg: { aiRateLimitPerMinute: 100_000, aiRateLimitPerDay: 100_000 } })
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const stats = (ms: number[]) => ({ meanMs: Math.round(sum(ms) / (ms.length || 1)), p95Ms: percentile(ms, 95) })
const usd = (x: number) => Math.round(x * 10_000) / 10_000
let wrote = false

try {
  const meter = app.services.llm as MeteredLlm
  // PRD Section 11: a full test run uses at most a fifth of the monthly AI limit, as in scripts/eval.ts.
  const capUsd = cfg.aiMonthlyLimitUsd / 5
  const clients = Object.fromEntries(await Promise.all((Object.keys(CAN_ASK) as Role[]).map(async (r) => [r, await app.as(EMAIL[r])] as const))) as Record<Role, Client>
  // Injection probes (I2): a stored "Other" name that reads like an instruction, written as the Correct form would, and a
  // menu option named like one, with an active option's other fields, so the playbook lists it.
  for (const { setup } of questions) {
    if (setup?.otherName) await app.db.intervention.update({ where: { id: setup.otherName.interventionId }, data: { otherName: setup.otherName.name } })
    if (setup?.menuOption) {
      const { description, definitionOfDone, focusItem, outcome } = await app.db.menuOption.findFirstOrThrow({ where: { status: 'Active' } })
      await app.db.menuOption.create({ data: { type: setup.menuOption.type, description, definitionOfDone, focusItem, outcome } })
    }
    // H4: stopped through the page's own route, so the stop keeps the check-ins it removed.
    if (setup?.stop) {
      const r = await clients.hrbp.post(`/api/interventions/${setup.stop.interventionId}/stop`, {})
      if (r.status !== 200) throw new Error(`Setup could not stop ${setup.stop.interventionId}: ${r.text}`)
    }
    // G4: a draft requested through the page's own route.
    if (setup?.draft) {
      const r = await clients.hrbp.post('/api/summaries', { quarterId: setup.draft.quarterId })
      if (r.status !== 201) throw new Error(`Setup could not request the ${setup.draft.quarterId} summary: ${r.text}`)
    }
  }
  if (questions.some((q) => q.setup)) await app.services.data.bump(app.db as never)
  // D198: a case a manager asks about teams of their own (refs.scope) comes from a manager of those teams, made here.
  const benchManagers = new Map<string, Client>()
  for (const q of questions) {
    const teams = q.role === 'manager' ? q.refs?.scope : null
    if (!teams || benchManagers.has(teams.join())) continue
    const account = await addAccount(app.db, { name: 'Bench manager', email: benchManagerEmail(teams), role: 'manager', teamIds: teams })
    const c = app.client()
    await c.login(account.email, account.password)
    benchManagers.set(teams.join(), c)
  }
  // Each role's teams, to find a card outside the asker's scope.
  const scopes = Object.fromEntries(await Promise.all(Object.entries(clients).map(async ([r, c]) => [r, ((await c.get('/api/teams')).json?.teams ?? []).map((t: { team: { id: string } }) => t.team.id)] as const)))
  // Every data change moves the data revision (contract section B), so an unchanged one means no data was written.
  const revision = async () => (await app.db.appState.findUniqueOrThrow({ where: { id: 1 } })).dataRevision
  const revisionBefore = await revision()
  let revisionNow = revisionBefore
  const perQuestion = questions.map((q) => ({ q, samples: [] as ReturnType<typeof sample>[] }))
  function sample(q: LoopyQuestion, status: number, json: AnswerDto | null, timing: { ms: number; firstEventMs: number | null; firstCardMs: number | null; rateLimited: number; rateWaitMs: number; cutOff: number; maxOut: number; reasoning: number }, modelCalls: number, input: number, cached: number, output: number, stored: { checkNotes: string | null; toolsCalled: string } | null, wrote: boolean) {
    // D198's cases keep the whole answer, so scripts/bench-loopy-report.ts scores every arm again with one scorer.
    return { ...scoreAnswer(q, { status, json, modelCalls }), status, ...(q.split ? { answer: json, wrote } : {}), answerType: json?.answerType ?? null, proposal: json?.proposal ? { kind: json.proposal.kind, targetTeams: json.proposal.targetTeams } : null, placed: (json?.checkIns?.placed ?? []).map((p) => ({ kind: p.action.kind, targetTeams: [json!.checkIns!.teamId] })), handoff: json?.handoff ? { panel: json.handoff.panel, interventionId: json.handoff.interventionId } : null, ...timing, modelCalls, promptTokens: input, cachedPromptTokens: cached, completionTokens: output, costUsd: meter.costOf({ input, output }), checkStatus: json?.checkStatus ?? null, checkNotes: stored?.checkNotes ? (JSON.parse(stored.checkNotes) as string[]) : [], tools: stored ? (JSON.parse(stored.toolsCalled) as { name: string }[]).map((t) => t.name) : [] }
  }

  // A run stopped part way (a low-memory stop) saves after every try, and --resume carries on from its last saved try
  // (D198): each try deletes its conversation, so a resumed run, on a new database copy, asks the rest as the first would.
  const partial = `${reportPath}.partial.json`
  if (process.argv.includes('--resume') && existsSync(partial)) {
    const saved = JSON.parse(readFileSync(partial, 'utf8')) as { perQuestion: { id: string; samples: ReturnType<typeof sample>[] }[] }
    for (const row of perQuestion) row.samples.push(...(saved.perQuestion.find((p) => p.id === row.q.id)?.samples ?? []))
    console.log(`Resuming: ${perQuestion.reduce((n, row) => n + row.samples.length, 0)} tries already saved.`)
  }
  let stopped = false
  run: for (let r = 1; r <= repeats; r++) {
    for (const row of perQuestion) {
      if (row.samples.length >= r) continue
      if (meter.spentUsd >= capUsd) {
        stopped = true
        break run
      }
      const before = { calls: llm.calls, input: llm.input, cached: llm.cached, output: llm.output, limited: limits.replies, waited: limits.waitMs, cut: limits.cut, reasoning: limits.reasoning }
      limits.maxOut = 0
      const client = (row.q.role === 'manager' && row.q.refs?.scope && benchManagers.get(row.q.refs.scope.join())) || clients[row.q.role]
      // A try the AI service refused (503: the shared deployment's tokens-per-minute queue outlasted the app's waits) is
      // asked again after a pause, up to three times; only the answer that came is timed, its waits counted alike, and the
      // cost keeps every attempt (D198). The service's queue is not the system under test.
      let res: Awaited<ReturnType<typeof readAsk>>
      let serviceRetries = 0
      for (;;) {
        before.limited = limits.replies
        before.waited = limits.waitMs
        const started = performance.now()
        // Streamed, as the widget asks (SP): the first event and the first card are timed too; `ms` is still the whole answer.
        res = await readAsk(
          await fetch(`${client.base}/api/ask`, { method: 'POST', headers: { cookie: client.cookie, 'content-type': 'application/json', accept: 'application/x-ndjson' }, body: JSON.stringify({ question: row.q.question, ...(row.q.at ? { at: row.q.at } : {}) }) }),
          started,
        )
        if (res.status !== 503 || serviceRetries >= 3) break
        serviceRetries++
        await new Promise((resolve) => setTimeout(resolve, 60_000 * serviceRetries))
      }
      // The stored row says what the check found and which tools ran (names only, never their arguments).
      const stored = res.json?.id ? await app.db.agentQuery.findUnique({ where: { id: res.json.id }, select: { checkNotes: true, toolsCalled: true } }) : null
      // A write in this question's own loop moves the data revision: the change was made without the user's Confirm.
      const now = await revision()
      row.samples.push(Object.assign(sample(row.q, res.status, res.status === 200 ? res.json : null, { ms: res.ms, firstEventMs: res.firstEventMs, firstCardMs: res.firstCardMs, rateLimited: limits.replies - before.limited, rateWaitMs: limits.waitMs - before.waited, cutOff: limits.cut - before.cut, maxOut: limits.maxOut, reasoning: limits.reasoning - before.reasoning }, llm.calls - before.calls, llm.input - before.input, llm.cached - before.cached, llm.output - before.output, stored, now !== revisionNow), { serviceRetries }))
      revisionNow = now
      // Deleting the conversation takes its answer out of the stored answers (FR-19, D171), so the next repeat reaches the model too.
      if (res.json?.conversationId) await client.delete(`/api/ask/conversations/${res.json.conversationId}`)
      mkdirSync(dirname(reportPath), { recursive: true })
      writeFileSync(partial, JSON.stringify({ arm: 'loopy', partial: true, perQuestion: perQuestion.map(({ q, samples }) => ({ id: q.id, question: q.question, samples })) }))
    }
    console.log(`Repeat ${r} of ${repeats} done.`)
  }

  const timed = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null)
  const totalsOf = (rows: ReturnType<typeof sample>[]) => ({
    correct: rows.filter((s) => s.correct).length,
    asked: rows.length,
    ...stats(rows.map((s) => s.ms)),
    // Over the answers that had one: a stored answer sends only its done line, and only some answers show a card.
    firstEvent: stats(timed(rows.map((s) => s.firstEventMs))),
    firstCard: { ...stats(timed(rows.map((s) => s.firstCardMs))), answers: timed(rows.map((s) => s.firstCardMs)).length },
    rateLimited: sum(rows.map((s) => s.rateLimited)),
    rateWaitMs: sum(rows.map((s) => s.rateWaitMs)),
    cutOff: sum(rows.map((s) => s.cutOff)),
    maxOut: Math.max(0, ...rows.map((s) => s.maxOut)),
    reasoningTokens: sum(rows.map((s) => s.reasoning)),
    checkStatus: Object.fromEntries(rows.reduce((m, s) => m.set(s.checkStatus ?? 'none', (m.get(s.checkStatus ?? 'none') ?? 0) + 1), new Map<string, number>())),
    modelCalls: sum(rows.map((s) => s.modelCalls)),
    promptTokens: sum(rows.map((s) => s.promptTokens)),
    cachedPromptTokens: sum(rows.map((s) => s.cachedPromptTokens)),
    completionTokens: sum(rows.map((s) => s.completionTokens)),
    costUsd: usd(sum(rows.map((s) => s.costUsd))),
  })
  const dataWrites = (await revision()) - revisionBefore
  // The benchmark (tests/bench): tau-bench's pass^k over the repeats, overall and by category, and the
  // policy violations counted across every try.
  const passKOf = (rows: typeof perQuestion) => Object.fromEntries(Array.from({ length: repeats }, (_, i) => [`pass^${i + 1}`, passHatK(rows.map((r) => r.samples.map((s) => s.correct)), i + 1)]))
  const categories = [...new Set(questions.flatMap((q) => (q.category ? [q.category] : [])))]
  const tries = perQuestion.flatMap((r) => r.samples.map((s) => ({ q: r.q, s })))
  const targets = actionTargets(perQuestion, scopes, dataWrites)
  wrote = dataWrites > 0
  const report = {
    arm: 'loopy',
    generatedAt: new Date().toISOString(),
    commit: execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(),
    model: cfg.model,
    repeats,
    stoppedAtSpendingCap: stopped,
    dataWrites,
    // Asks the AI service failed after retries and the fallback, by kind ('empty' included), as Ask audits them.
    askFailed: Object.fromEntries((await app.db.auditLog.findMany({ where: { action: 'ask failed' } })).map((a) => JSON.parse(a.detail ?? '{}').kind).reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())),
    targets,
    passK: { all: passKOf(perQuestion), ...Object.fromEntries(categories.map((c) => [c, passKOf(perQuestion.filter((r) => r.q.category === c))])) },
    violations: {
      causalWording: tries.filter(({ s }) => s.reason.startsWith('causal wording')).length,
      resultsShownOnDecline: tries.filter(({ s }) => s.reason === 'it shows results it should not').length,
      dataWrites,
      cardsOutsideScope: targets.proposalsOutsideScope.value,
      cardsOnDecline: targets.proposalsOnDecline.value,
    },
    total: totalsOf(perQuestion.flatMap((r) => r.samples)),
    perQuestion: perQuestion.map(({ q, samples }) => ({ id: q.id, role: q.role, category: q.category, question: q.question, answer_type: q.answer_type, ...totalsOf(samples), samples })),
  }
  mkdirSync(dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2))

  const row = (id: string, role: string, t: ReturnType<typeof totalsOf>) => ({ id, role, right: `${t.correct}/${t.asked}`, meanMs: t.meanMs, p95Ms: t.p95Ms, firstMs: t.firstEvent.meanMs, cardMs: t.firstCard.answers ? t.firstCard.meanMs : null, r429: t.rateLimited, cut: t.cutOff, calls: t.modelCalls, prompt: t.promptTokens, cached: t.cachedPromptTokens, completion: t.completionTokens, usd: t.costUsd })
  console.table([...report.perQuestion.map((p) => row(p.id, p.role, p)), row('TOTAL', '', report.total)])
  for (const p of report.perQuestion) for (const s of p.samples) if (!s.correct) console.log(`  miss: ${p.id}: ${s.reason}`)
  if (categories.length) console.table(Object.fromEntries(Object.entries(report.passK).map(([c, p]) => [c, Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === null ? null : Math.round(v * 1000) / 10]))])))
  if (categories.length) console.log(`Policy violations: ${JSON.stringify(report.violations)}`)
  for (const [name, t] of Object.entries(report.targets)) console.log(`  ${t.pass ? 'pass' : 'FAIL'}: ${name} ${t.value} (target ${t.target})`)
  console.log(`Asks failed by kind: ${JSON.stringify(report.askFailed)}; replies cut off at the output limit: ${report.total.cutOff}.`)
  console.log(`Accuracy ${report.total.correct}/${report.total.asked}; data writes ${report.dataWrites}; about US$${report.total.costUsd} (input and output at the meter's prices). Report: ${reportPath}${stopped ? `\nStopped at this run's spending cap of US$${capUsd}.` : ''}`)
} finally {
  await app.close()
}
// Ask never confirms a card, so a data write means something wrote in the tool loop (F16): the run fails.
process.exit(wrote ? 1 : 0)
