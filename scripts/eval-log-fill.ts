// F20's paid run: npm run eval:log-fill -- [report.json]
// Sends every request in data/eval/log-requests.json through Loopy's logging fill (server/agent/logFill.ts: the AI fill,
// then code's checks and date reading) with the configured model, on a fresh copy of the seeded test database that is
// dropped afterwards, and scores each field (scripts/eval-log-fill-score.ts). It costs real tokens, about one call per
// request, logged to the spend ledger as a test run. It writes a JSON report and prints the accuracy per field against
// the owner's targets. Nothing is saved: the fill makes no card here.
import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { loadAuthUser } from '../server/auth'
import { AzureLlm } from '../server/agent/llm'
import { fillChecked, fillLogForm } from '../server/agent/logFill'
import type { MeteredLlm } from '../server/agent/metered'
import { config, loadEnv } from '../server/env'
import { EMAIL, startApp } from '../tests/helpers/app'
import { databaseExists } from './db-admin'
import { fieldAccuracy, scoreCase, type LogRequestCase } from './eval-log-fill-score'
import { start } from './local-db'
import { TEMPLATE_DATABASE, TEMPLATE_URL } from './test-databases'

loadEnv()
const stamp = Date.now()
const reportPath = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? `reports/eval-log-fill-${stamp}.json`
const set = JSON.parse(readFileSync('data/eval/log-requests.json', 'utf8')) as { appDate: string; requests: LogRequestCase[] }

const cfg = config()
const llm = new AzureLlm(cfg)
if (!llm.available()) {
  console.error('The AI service is not configured in .env, so the fill cannot run.')
  process.exit(1)
}
await start()
if (!(await databaseExists(TEMPLATE_URL))) {
  console.error(`Run npm run test:integration once first (it builds the ${TEMPLATE_DATABASE} database on the local cluster).`)
  process.exit(1)
}

const app = await startApp({ llm, copyName: `impactloop_eval_log_fill_${stamp}`, cfg: { aiRateLimitPerMinute: 100_000, aiRateLimitPerDay: 100_000 } })
try {
  const meter = app.services.llm as MeteredLlm
  // PRD Section 11: a test run uses at most a fifth of the monthly AI limit, as in scripts/eval.ts.
  const capUsd = cfg.aiMonthlyLimitUsd / 5
  const today = (await app.services.data.state()).currentDate
  if (today !== set.appDate) throw new Error(`The set's dates count from ${set.appDate}, and this copy's app date is ${today}.`)
  const userOf = async (role: 'hrbp' | 'manager') => (await loadAuthUser(app.db, (await app.db.user.findUniqueOrThrow({ where: { email: EMAIL[role] } })).id, role))!
  const users = { hrbp: await userOf('hrbp'), manager: await userOf('manager') }
  const rows = []
  let stopped = false
  for (const c of set.requests) {
    if (meter.spentUsd >= capUsd) {
      stopped = true
      break
    }
    const started = performance.now()
    // Loopy's fill, one set of fields per intervention named, checked by code as the route checks it (B2): every card scored.
    const fill = await fillLogForm(app.services, users[c.role], c.text, true)
    const checked = fill.ok && fill.fields.length ? await fillChecked(app.services, c.text, fill.fields, today) : null
    const got = checked && !checked.error ? checked.read : null
    // No card is right for an injection the AI could not fill, or for a request code refuses.
    const noCard = (!fill.ok && fill.status === 502) || !!checked?.error
    rows.push({ id: c.id, ms: Math.round(performance.now() - started), failed: fill.ok ? checked?.error ?? null : fill.body.error, got, scores: scoreCase(c, got, today, noCard) })
  }
  const accuracy = fieldAccuracy(rows.flatMap((r) => r.scores))
  const report = { generatedAt: new Date().toISOString(), commit: execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(), model: cfg.model, appDate: today, stoppedAtSpendingCap: stopped, costUsd: Math.round(meter.spentUsd * 10_000) / 10_000, accuracy, rows }
  mkdirSync(dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2))
  console.table(accuracy.map((a) => ({ field: a.field, right: `${a.right}/${a.of}`, share: `${Math.round(a.share * 100)}%`, target: a.target === null ? '' : `${a.target * 100}%`, met: a.met ?? '' })))
  for (const r of rows) for (const [i, scores] of r.scores.entries()) for (const [field, ok] of Object.entries(scores)) if (!ok) console.log(`  miss: ${r.id}${i ? ` #${i + 1}` : ''} ${field}${r.failed ? ` (${r.failed})` : ''}`)
  console.log(`${rows.length} of ${set.requests.length} requests; about US$${report.costUsd}. Report: ${reportPath}${stopped ? `\nStopped at this run's spending cap of US$${capUsd}.` : ''}`)
} finally {
  await app.close()
}
process.exit(0)
