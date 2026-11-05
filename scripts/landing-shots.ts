// Product screenshots for the landing page (landing.html): real ImpactLoop screens on the synthetic sample data, taken
// headless in Chromium on the design-review server (design-review/shoot.ts): the production build on its own database,
// prepared as the parity database is (stored Ask answers; an AI service configured but never reached).
//   npm run landing:shots          the product shots, into src/landing/img/ as WebP
//   npm run landing:shots -- og    the Open Graph image (public/og-image.png): the landing page itself at 1200 x 630
//   npm run landing:shots -- icons the favicon's PNG copies (public/favicon-32.png, public/apple-touch-icon.png), drawn
//                                  from public/favicon.svg, ImpactLoop's own mark; no server is needed
// Each shot is a part of a real screen, cut to the answer the section is about (never the app's own header): on a 1440 px
// wide screen, saved at 1x and 2x; for the hero also on a 1024 px tablet screen at 1x and 2x; and on a 390 px phone at 2x.
// With BASE set (BASE=http://localhost:3310) it reuses that server; otherwise it starts one and stops it afterwards.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from '@playwright/test'
import type { Role } from '../shared/domain'
import { LOCAL_DATABASE_URL } from '../server/env'
import { unreachedModel } from '../tests/parity/server-env'
import { settle, signIn, useRole } from '../tests/parity/support'
import { withDatabase } from './db-admin'
import { DESIGN_REVIEW_DATABASE } from './test-databases'

const PORT = 3310
const BASE = process.env.BASE ?? `http://localhost:${PORT}`
const IMG = join('src', 'landing', 'img')
const STILL = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }'
/** WebP quality: text stays crisp at 2x and the files stay small. */
const QUALITY = 0.86

interface Shot {
  name: string
  role: Role
  path: string
  /** The part of the page kept, in CSS pixels: [left, top, width, height] on a computer and on a tablet, [top, height] on a phone. */
  desktop: [number, number, number, number]
  tablet?: [number, number, number, number]
  phone: [number, number]
}

/** The stored Ask conversation about Team H's work-schedule redesign (tests/parity/fixtures/ask-conversations.json). */
const TEAM_H_ANSWER = 'e3a6bbe2-645d-43dd-b7ab-47950da7139c'

/** The screens the landing page shows, each in the role a people manager or HR business partner would use. */
const SHOTS: Shot[] = [
  // The hero: a verdict (High confidence, against 25 similar teams), its two measures, the next step and the chart of the
  // team against similar teams across the start date. On a phone, the verdict and its two measures.
  { name: 'verdict', role: 'hrbp', path: '/interventions/IL-0961', desktop: [96, 315, 1248, 1020], tablet: [16, 312, 992, 1090], phone: [455, 770] },
  // A question in plain words whose answer is No meaningful change: the fall matched similar teams. From the question to
  // why confidence was lowered; on a phone, to the note that the AI's wording passed the answer check.
  { name: 'ask', role: 'hrbp', path: `/ask?c=${TEAM_H_ANSWER}`, desktop: [440, 225, 920, 750], phone: [672, 738] },
  // Check-ins: the overdue check-in with its three one-tap choices.
  { name: 'check-ins', role: 'manager', path: '/check-ins', desktop: [80, 456, 848, 232], phone: [735, 285] },
]

const healthy = () => fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false)

async function startServer(): Promise<ChildProcess> {
  const run = (cmd: string) => {
    if (spawnSync(cmd, { shell: true, stdio: 'inherit' }).status !== 0) throw new Error(`${cmd} failed`)
  }
  run(`npx tsx tests/parity/prepare-db.ts ${DESIGN_REVIEW_DATABASE}`)
  run('npx vite build --logLevel warn')
  const server = spawn('npx tsx server/index.ts --prod', {
    shell: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      APP_ENV: 'development',
      SEED_PROFILE: 'development',
      DATABASE_URL: withDatabase(LOCAL_DATABASE_URL, DESIGN_REVIEW_DATABASE),
      PORT: String(PORT),
      SESSION_SECRET: 'design-review-session-secret-0123456789',
      ...unreachedModel('design-review'),
    },
  })
  for (let i = 0; i < 120 && !(await healthy()); i++) await new Promise((r) => setTimeout(r, 500))
  if (!(await healthy())) throw new Error(`The server did not start on ${BASE}`)
  return server
}

/** Encodes a PNG as WebP in the browser, so no image library is needed. */
async function webp(page: Page, png: Buffer): Promise<Buffer> {
  const url = await page.evaluate(
    async ({ b64, quality }) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      canvas.getContext('2d')!.drawImage(img, 0, 0)
      return canvas.toDataURL('image/webp', quality)
    },
    { b64: png.toString('base64'), quality: QUALITY },
  )
  if (!url.startsWith('data:image/webp')) throw new Error('This Chromium cannot encode WebP.')
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
}

async function newPage(browser: Browser, width: number, height: number, scale: number, mobile: boolean) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: mobile, hasTouch: mobile, baseURL: BASE, reducedMotion: 'reduce', bypassCSP: true })
  // tsx keeps function names through a __name helper, which page.evaluate callbacks may reference.
  await context.addInitScript('window.__name = (f) => f')
  return context.newPage()
}

async function capture(page: Page, shot: Shot, [left, top, width, height]: [number, number, number, number], file: string) {
  // The screen reaches just past the part kept, so the shot is what a reader scrolled to the top would see.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: top + height })
  await useRole(page, shot.role)
  await page.goto(shot.path)
  await settle(page)
  await page.addStyleTag({ content: STILL })
  // Ask scrolls to its latest answer; every shot starts at the top of the page.
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.mouse.move(0, 0)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const png = await page.screenshot({ clip: { x: left, y: top, width, height }, animations: 'disabled' })
  const out = await webp(page, png)
  writeFileSync(join(IMG, file), out)
  console.log(`  ${file}  ${Math.round(out.length / 1024)} KB`)
}

const mode = process.argv.slice(2).find((a) => a === 'og' || a === 'icons') ?? 'shots'

if (mode === 'icons') {
  // The tab icon at 32 px, and the home-screen icon at 180 px, square: iOS rounds its corners itself.
  const svg = readFileSync(join('public', 'favicon.svg'), 'utf8')
  const browser = await chromium.launch()
  try {
    for (const { file, size, square } of [
      { file: 'favicon-32.png', size: 32, square: false },
      { file: 'apple-touch-icon.png', size: 180, square: true },
    ]) {
      const page = await browser.newPage({ viewport: { width: size, height: size } })
      const drawn = (square ? svg.replace(' rx="7"', '') : svg).replace('<svg ', `<svg width="${size}" height="${size}" `)
      await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${drawn}</body></html>`)
      await page.screenshot({ path: join('public', file), omitBackground: !square, clip: { x: 0, y: 0, width: size, height: size } })
      console.log(`  public/${file}`)
      await page.close()
    }
  } finally {
    await browser.close()
  }
  process.exit(0)
}

const og = mode === 'og'
const reused = await healthy()
const server = reused ? null : await startServer()
const browser = await chromium.launch()
try {
  if (og) {
    // The landing page as a link preview shows it: its header, headline and the top of the product shot.
    const page = await newPage(browser, 1200, 630, 1, false)
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await page.addStyleTag({ content: STILL })
    await page.screenshot({ path: join('public', 'og-image.png'), clip: { x: 0, y: 0, width: 1200, height: 630 } })
    console.log('  public/og-image.png')
  } else {
    mkdirSync(IMG, { recursive: true })
    const sizes = [
      { suffix: '1x', width: 1440, height: 900, scale: 1, kind: 'desktop' },
      { suffix: '2x', width: 1440, height: 900, scale: 2, kind: 'desktop' },
      { suffix: 'tablet-1x', width: 1024, height: 900, scale: 1, kind: 'tablet' },
      { suffix: 'tablet-2x', width: 1024, height: 900, scale: 2, kind: 'tablet' },
      { suffix: 'phone', width: 390, height: 844, scale: 2, kind: 'phone' },
    ] as const
    for (const size of sizes) {
      const page = await newPage(browser, size.width, size.height, size.scale, size.kind === 'phone')
      await signIn(page)
      for (const shot of SHOTS) {
        const rect = size.kind === 'phone' ? ([0, shot.phone[0], size.width, shot.phone[1]] as [number, number, number, number]) : shot[size.kind]
        if (rect) await capture(page, shot, rect, `${shot.name}-${size.suffix}.webp`)
      }
      await page.context().close()
    }
  }
} finally {
  await browser.close()
  if (server) {
    // npx starts the server in a child process; on Windows the whole tree has to go.
    if (process.platform === 'win32') spawnSync(`taskkill /pid ${server.pid} /T /F`, { shell: true, stdio: 'ignore' })
    else server.kill('SIGTERM')
  }
}
