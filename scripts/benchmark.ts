// Speed baseline: npm run benchmark -- [--repeats=10] [report.json]
// Builds the app, runs it as in production (server/index.ts --prod on a free port and a fresh copy of the seeded test
// database, dropped afterwards), and measures for each of the five roles the median and p95 of the main page loads
// (Playwright Chromium, one page at a time, navigation start to the last response) and of the main API reads, and for
// the roles that have Loopy the time of an answer from a stubbed model, so it costs nothing. The first of each round's
// repeats only warms the server and the browser's cache and is not counted.
import { execSync, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname } from 'node:path'
import { chromium, type Page } from '@playwright/test'
import { loadEnv } from '../server/env'
import { CAN_ASK } from '../shared/access'
import type { Role } from '../shared/domain'
import { Client, EMAIL } from '../tests/helpers/app'
import { defaultScript } from '../tests/helpers/fake-llm'
import { databaseExists, dropDatabase } from './db-admin'
import { percentile } from './eval-loopy-score'
import { start } from './local-db'
import { copyTemplate, TEMPLATE_DATABASE, TEMPLATE_URL } from './test-databases'

/** The main screens of each role and the API reads behind them (shared/access.ts, src/pages). */
const TARGETS: Record<Role, { pages: string[]; api: string[] }> = {
  hrbp: { pages: ['/app', '/interventions', '/check-ins', '/teams', '/playbook', '/summary'], api: ['/api/meta', '/api/dashboard', '/api/interventions', '/api/check-ins', '/api/teams', '/api/playbook', '/api/summaries'] },
  manager: { pages: ['/app', '/interventions', '/check-ins', '/teams', '/playbook'], api: ['/api/meta', '/api/dashboard', '/api/interventions', '/api/check-ins', '/api/teams', '/api/playbook'] },
  leader: { pages: ['/app', '/summary'], api: ['/api/meta', '/api/dashboard', '/api/summaries'] },
  reviewer: { pages: ['/review', '/data-guide', '/playbook'], api: ['/api/meta', '/api/review', '/api/risks', '/api/data-guide', '/api/playbook'] },
  admin: { pages: ['/admin', '/menu'], api: ['/api/meta', '/api/admin/data', '/api/admin/users', '/api/menu'] },
}
const QUESTION = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'

loadEnv()
const repeats = Number(process.argv.find((a) => a.startsWith('--repeats='))?.split('=')[1] ?? 10)
const stamp = Date.now()
const reportPath = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? `reports/benchmark-${stamp}.json`

const listening = (s: Server) => new Promise<number>((resolve) => s.listen(0, '127.0.0.1', () => resolve((s.address() as AddressInfo).port)))
const freePort = async () => {
  const s = createServer()
  const port = await listening(s)
  await new Promise((r) => s.close(r))
  return port
}

await start()
if (!(await databaseExists(TEMPLATE_URL))) {
  console.error(`Run npm run test:integration once first (it builds the ${TEMPLATE_DATABASE} database on the local cluster).`)
  process.exit(1)
}
execSync('npx vite build --logLevel warn', { stdio: 'inherit' })

// A stand-in for the Azure endpoint, answering with the integration tests' script. It reports no usage, so nothing is metered.
const stub = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = JSON.parse(raw)
  const r = await defaultScript({ messages: body.messages, tools: body.tools, jsonSchema: body.response_format?.json_schema }, 0)
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify({ choices: [{ message: { content: r.content, tool_calls: r.toolCalls } }] }))
})
const stubPort = await listening(stub)
const port = await freePort()
const base = `http://127.0.0.1:${port}`
// Before the server starts, so a browser that cannot launch leaves no server behind.
const browser = await chromium.launch()
const databaseUrl = await copyTemplate(`impactloop_benchmark_${stamp}`)
// One process with no shell in front, so killing it leaves nothing behind.
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts', '--prod'], {
  stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, APP_ENV: 'test', SEED_PROFILE: 'test', DATABASE_URL: databaseUrl, SESSION_SECRET: 'benchmark-session-secret-0123456789abcdef', PORT: String(port), AZURE_OPENAI_ENDPOINT: `http://127.0.0.1:${stubPort}`, GW_AZURE_OPENAI_KEY: 'stub', AI_RATE_LIMIT_PER_MINUTE: '100000', AI_RATE_LIMIT_PER_DAY: '100000' },
})

async function measure(once: () => Promise<number>) {
  const samples: number[] = []
  for (let i = 0; i <= repeats; i++) {
    const ms = await once()
    if (i) samples.push(ms)
  }
  return { medianMs: percentile(samples, 50), p95Ms: percentile(samples, 95) }
}

async function timed(fn: () => Promise<void>) {
  const started = performance.now()
  await fn()
  return Math.round(performance.now() - started)
}

async function pageLoad(page: Page, path: string) {
  const res = await page.goto(base + path, { waitUntil: 'networkidle' })
  // The address too: a lost session would land on the sign-in page, which loads fast and answers 200.
  if (!res?.ok() || new URL(page.url()).pathname !== path) throw new Error(`${path} answered ${res?.status()} at ${page.url()}`)
  return page.evaluate(() => {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    return Math.round(Math.max(nav.loadEventEnd, ...(performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((r) => r.responseEnd)))
  })
}

async function apiRead(client: Client, path: string) {
  return timed(async () => {
    const r = await client.get(path)
    if (r.status !== 200) throw new Error(`${path} answered ${r.status}`)
  })
}

async function loopyAnswer(client: Client) {
  let id = ''
  const ms = await timed(async () => {
    const r = await client.req('POST', '/api/ask', { question: QUESTION }, { accept: 'application/json' })
    if (r.status !== 200 || r.json.fromCache) throw new Error(`/api/ask answered ${r.status}${r.json?.fromCache ? ' from storage' : ''}`)
    id = r.json.conversationId
  })
  // Deleting the conversation takes its answer out of the stored answers (FR-19, D171), so the next round is a full answer too.
  await client.delete(`/api/ask/conversations/${id}`)
  return ms
}

let failed = false
try {
  for (let waited = 0; !(await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false)); waited += 500) {
    if (server.exitCode !== null || waited > 120_000) throw new Error('The server did not start.')
    await new Promise((r) => setTimeout(r, 500))
  }
  const roles = {} as Record<Role, { pages: Record<string, unknown>; api: Record<string, unknown>; loopy: unknown }>
  for (const role of Object.keys(TARGETS) as Role[]) {
    const client = new Client(base)
    await client.login(EMAIL[role])
    const pages: Record<string, unknown> = {}
    const api: Record<string, unknown> = {}
    for (const path of TARGETS[role].api) api[path] = await measure(() => apiRead(client, path))
    const context = await browser.newContext()
    await context.addCookies([{ name: 'impactloop.sid', value: client.cookie.slice(client.cookie.indexOf('=') + 1), url: base }])
    const page = await context.newPage()
    for (const path of TARGETS[role].pages) pages[path] = await measure(() => pageLoad(page, path))
    await context.close()
    roles[role] = { pages, api, loopy: CAN_ASK[role] ? await measure(() => loopyAnswer(client)) : null }
    console.log(`${role} done.`)
  }
  const report = { generatedAt: new Date().toISOString(), commit: execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(), repeats, loopyQuestion: QUESTION, loopyModel: 'stub (the integration tests\' script, instant)', roles }
  mkdirSync(dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2))
  console.table(Object.entries(roles).flatMap(([role, r]) => [...Object.entries(r.pages), ...Object.entries(r.api), ...(r.loopy ? [['POST /api/ask (stub)', r.loopy] as const] : [])].map(([what, m]) => ({ role, what, ...(m as object) }))))
  console.log(`Report: ${reportPath}`)
} catch (e) {
  failed = true
  console.error(e)
} finally {
  await browser.close()
  const exited = new Promise((r) => server.once('exit', r))
  if (server.kill()) await exited
  stub.close()
  await dropDatabase(databaseUrl)
}
process.exit(failed ? 1 : 0)
