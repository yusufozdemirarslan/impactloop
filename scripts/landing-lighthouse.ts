// Lighthouse on the public landing page, headless in the Chromium that Playwright installed: the mobile run (Lighthouse's
// default: a mid-range phone on a slow 4G network with a 4x slower CPU) and the desktop run. Lighthouse comes through npx
// at a fixed version, so nothing is added to package.json; the first run downloads it.
//   npm run landing:lighthouse                                   against http://localhost:3000 (npm start or npm run dev)
//   $env:BASE='http://localhost:3310'; npm run landing:lighthouse   (PowerShell) against another server
// The reports go to design-review/website/lighthouse-<run>.report.html and .json (gitignored). It prints every category's
// score and exits 1 when one is under 90 or a run fails.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const BASE = (process.env.BASE ?? 'http://localhost:3000').replace(/\/+$/, '')
const OUT = 'design-review/website'
const LIGHTHOUSE = 'lighthouse@13.5.0'
const TARGET = 90

interface Report {
  categories: Record<string, { title: string; score: number }>
  audits: Record<string, { displayValue?: string }>
}

mkdirSync(OUT, { recursive: true })
let ok = true
for (const run of ['mobile', 'desktop'] as const) {
  const path = `${OUT}/lighthouse-${run}`
  const args = [
    '-y',
    LIGHTHOUSE,
    `${BASE}/`,
    `--chrome-path=${chromium.executablePath()}`,
    '--chrome-flags=--headless=new',
    '--only-categories=performance,accessibility,best-practices,seo',
    '--output=json',
    '--output=html',
    `--output-path=${path}`,
    '--quiet',
    ...(run === 'desktop' ? ['--preset=desktop'] : []),
  ]
  const r = spawnSync('npx', args, { shell: true, stdio: 'inherit' })
  if (r.status !== 0) {
    console.error(`Lighthouse (${run}) did not finish (exit ${r.status}).`)
    ok = false
    continue
  }
  const report = JSON.parse(readFileSync(`${path}.report.json`, 'utf8')) as Report
  const scores = Object.values(report.categories).map((c) => ({ title: c.title, score: Math.round(c.score * 100) }))
  const metrics = ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index'].map((id) => `${id} ${report.audits[id]?.displayValue ?? '?'}`)
  console.log(`\n${run}: ${scores.map((s) => `${s.title} ${s.score}`).join(', ')}\n  ${metrics.join(', ')}\n  ${path}.report.html`)
  if (scores.some((s) => s.score < TARGET)) ok = false
}
process.exit(ok ? 0 : 1)
