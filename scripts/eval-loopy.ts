// Loopy's rerunnable baseline: npm run eval:loopy -- [--repeats=2] [report.json]
// Asks every question in tests/eval/loopy-questions.json through POST /api/ask of the real app, in order, with the
// configured model, on a fresh copy of the seeded test database that is dropped afterwards. It costs real tokens (logged
// to the spend ledger as a test run). It writes a JSON report and prints a table: accuracy, time, and tokens and estimated
// cost summed over the repeats. A baseline records a result, so a wrong answer does not fail the run.
import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { AzureLlm, type LlmRequest } from '../server/agent/llm'
import type { MeteredLlm } from '../server/agent/metered'
import { config, loadEnv } from '../server/env'
import { CAN_ASK } from '../shared/access'
import type { AnswerDto } from '../shared/api'
import type { Role } from '../shared/domain'
import { EMAIL, startApp, type Client } from '../tests/helpers/app'
import { databaseExists } from './db-admin'
import { percentile, scoreAnswer, type LoopyQuestion } from './eval-loopy-score'
import { start } from './local-db'
import { TEMPLATE_DATABASE, TEMPLATE_URL } from './test-databases'

loadEnv()
const repeats = Number(process.argv.find((a) => a.startsWith('--repeats='))?.split('=')[1] ?? 2)
const stamp = Date.now()
const reportPath = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? `reports/eval-loopy-${stamp}.json`
const questions = JSON.parse(readFileSync('tests/eval/loopy-questions.json', 'utf8')) as LoopyQuestion[]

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

try {
  const meter = app.services.llm as MeteredLlm
  // PRD Section 11: a full test run uses at most a fifth of the monthly AI limit, as in scripts/eval.ts.
  const capUsd = cfg.aiMonthlyLimitUsd / 5
  const clients = Object.fromEntries(await Promise.all((Object.keys(CAN_ASK) as Role[]).map(async (r) => [r, await app.as(EMAIL[r])] as const))) as Record<Role, Client>
  const perQuestion = questions.map((q) => ({ q, samples: [] as ReturnType<typeof sample>[] }))
  function sample(q: LoopyQuestion, status: number, json: AnswerDto | null, ms: number, modelCalls: number, input: number, cached: number, output: number) {
    return { ...scoreAnswer(q, { status, json, modelCalls }), status, answerType: json?.answerType ?? null, ms, modelCalls, promptTokens: input, cachedPromptTokens: cached, completionTokens: output, costUsd: meter.costOf({ input, output }) }
  }

  let stopped = false
  run: for (let r = 1; r <= repeats; r++) {
    for (const row of perQuestion) {
      if (meter.spentUsd >= capUsd) {
        stopped = true
        break run
      }
      const before = { calls: llm.calls, input: llm.input, cached: llm.cached, output: llm.output }
      const started = performance.now()
      // The JSON reply, as the default, whatever else POST /api/ask can also answer with.
      const res = await clients[row.q.role].req('POST', '/api/ask', { question: row.q.question }, { accept: 'application/json' })
      const ms = Math.round(performance.now() - started)
      row.samples.push(sample(row.q, res.status, res.status === 200 ? res.json : null, ms, llm.calls - before.calls, llm.input - before.input, llm.cached - before.cached, llm.output - before.output))
      // Deleting the conversation takes its answer out of the stored answers (FR-19, D171), so the next repeat reaches the model too.
      if (res.json?.conversationId) await clients[row.q.role].delete(`/api/ask/conversations/${res.json.conversationId}`)
    }
    console.log(`Repeat ${r} of ${repeats} done.`)
  }

  const totalsOf = (rows: ReturnType<typeof sample>[]) => ({
    correct: rows.filter((s) => s.correct).length,
    asked: rows.length,
    ...stats(rows.map((s) => s.ms)),
    modelCalls: sum(rows.map((s) => s.modelCalls)),
    promptTokens: sum(rows.map((s) => s.promptTokens)),
    cachedPromptTokens: sum(rows.map((s) => s.cachedPromptTokens)),
    completionTokens: sum(rows.map((s) => s.completionTokens)),
    costUsd: usd(sum(rows.map((s) => s.costUsd))),
  })
  const report = {
    generatedAt: new Date().toISOString(),
    commit: execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(),
    model: cfg.model,
    repeats,
    stoppedAtSpendingCap: stopped,
    total: totalsOf(perQuestion.flatMap((r) => r.samples)),
    perQuestion: perQuestion.map(({ q, samples }) => ({ id: q.id, role: q.role, question: q.question, answer_type: q.answer_type, ...totalsOf(samples), samples })),
  }
  mkdirSync(dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2))

  const row = (id: string, role: string, t: ReturnType<typeof totalsOf>) => ({ id, role, right: `${t.correct}/${t.asked}`, meanMs: t.meanMs, p95Ms: t.p95Ms, calls: t.modelCalls, prompt: t.promptTokens, cached: t.cachedPromptTokens, completion: t.completionTokens, usd: t.costUsd })
  console.table([...report.perQuestion.map((p) => row(p.id, p.role, p)), row('TOTAL', '', report.total)])
  for (const p of report.perQuestion) for (const s of p.samples) if (!s.correct) console.log(`  miss: ${p.id}: ${s.reason}`)
  console.log(`Accuracy ${report.total.correct}/${report.total.asked}; about US$${report.total.costUsd} (input and output at the meter's prices). Report: ${reportPath}${stopped ? `\nStopped at this run's spending cap of US$${capUsd}.` : ''}`)
} finally {
  await app.close()
}
process.exit(0)
