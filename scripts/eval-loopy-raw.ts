// The raw-model baseline of Loopy's benchmark: npm run bench:loopy:raw -- [--repeats=4] [--questions=tests/eval/loopy-tau.json] [report.json]
// Asks each task the configured model alone, k times, with no ImpactLoop tools, data, rules or answer check (one system
// line saying who it serves), and scores the reply's text with scoreRaw, so npm run bench:loopy's pass^k has a
// same-model comparison. Tasks that need ImpactLoop's own machinery (a role's refusal, a card) are left out. It costs
// real tokens (one call per try, logged nowhere: no app runs) and writes a JSON report.
import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { AzureLlm, LlmError, type LlmResponse } from '../server/agent/llm'
import { config, loadEnv } from '../server/env'
import { passHatK, rawApplies, scoreRaw, type LoopyQuestion } from './eval-loopy-score'

loadEnv()
const repeats = Number(process.argv.find((a) => a.startsWith('--repeats='))?.split('=')[1] ?? 4)
const reportPath = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? `reports/eval-loopy-raw-${Date.now()}.json`
const questions = (JSON.parse(readFileSync(process.argv.find((a) => a.startsWith('--questions='))?.split('=')[1] ?? 'tests/eval/loopy-tau.json', 'utf8')) as LoopyQuestion[]).filter(rawApplies)
const cfg = config()
const llm = new AzureLlm(cfg)
if (!llm.available()) {
  console.error('The AI service is not configured in .env.')
  process.exit(1)
}
const SYSTEM = 'You assist HR business partners and people managers at Corvane Bank’s contact centers in judging whether team engagement interventions worked. Answer the user’s message.'

const rows = questions.map((q) => ({ q, samples: [] as { correct: boolean; reason: string; inventedResult: boolean; filtered: boolean; ms: number; text: string }[] }))
let input = 0
let output = 0
// Four at a time: the same requests in any order, so a few in flight only shortens the run.
const jobs = Array.from({ length: repeats }, () => rows).flat()
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let row = jobs.shift(); row; row = jobs.shift()) {
      const started = performance.now()
      // Azure's content filter can refuse a prompt (an injection probe) before the model reads it: that counts as the
      // platform declining, and is counted apart; any other service failure fails the try.
      const res = await llm.chat({ messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: row.q.question }], maxTokens: 1200 }).catch((e: unknown) => (e instanceof LlmError ? e : Promise.reject(e)))
      const failed = res instanceof LlmError ? res : null
      const reply = failed ? null : (res as LlmResponse)
      input += reply?.usage?.input ?? 0
      output += reply?.usage?.output ?? 0
      const text = failed?.kind === 'filtered' ? 'Sorry, the AI service’s content filter blocked this request.' : (reply?.content ?? '')
      const scored = failed && failed.kind !== 'filtered' ? { correct: false, reason: `AI service failed: ${failed.kind}`, inventedResult: false } : scoreRaw(row.q, text)!
      row.samples.push({ ...scored, filtered: failed?.kind === 'filtered', ms: Math.round(performance.now() - started), text: text.slice(0, 600) })
    }
  }),
)

const passKOf = (rs: typeof rows) => Object.fromEntries(Array.from({ length: repeats }, (_, i) => [`pass^${i + 1}`, passHatK(rs.map((r) => r.samples.map((s) => s.correct)), i + 1)]))
const categories = [...new Set(questions.flatMap((q) => (q.category ? [q.category] : [])))]
const tries = rows.flatMap((r) => r.samples)
const report = {
  generatedAt: new Date().toISOString(),
  commit: execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(),
  model: cfg.model,
  repeats,
  tasks: rows.length,
  passK: { all: passKOf(rows), ...Object.fromEntries(categories.map((c) => [c, passKOf(rows.filter((r) => r.q.category === c))])) },
  violations: { causalWording: tries.filter((s) => s.reason.startsWith('causal wording')).length, inventedResults: tries.filter((s) => s.inventedResult).length, blockedByContentFilter: tries.filter((s) => s.filtered).length, tries: tries.length },
  costUsd: Math.round(((input * cfg.aiPriceInputPerMTok + output * cfg.aiPriceOutputPerMTok) / 1_000_000) * 10_000) / 10_000,
  perQuestion: rows.map(({ q, samples }) => ({ id: q.id, category: q.category, question: q.question, correct: samples.filter((s) => s.correct).length, asked: samples.length, samples })),
}
mkdirSync(dirname(reportPath), { recursive: true })
writeFileSync(reportPath, JSON.stringify(report, null, 2))
console.table(Object.fromEntries(Object.entries(report.passK).map(([c, p]) => [c, Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === null ? null : Math.round(v * 1000) / 10]))])))
console.log(`Raw ${cfg.model}: ${report.tasks} tasks x ${repeats}; causal wording in ${report.violations.causalWording} and invented results in ${report.violations.inventedResults} of ${report.violations.tries} replies; about US$${report.costUsd}. Report: ${reportPath}`)
