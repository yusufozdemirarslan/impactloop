// Design-review screenshots: every screen of every role (tests/parity/support.ts), the landing page, the sign-in page,
// the data-use notice and the loading, error and empty states, full page at 1440 and 390 wide, into
// design-review/before/ or design-review/after/.
//   npm run design:shoot -- after [filters]     e.g. npm run design:shoot -- after hrbp-home,leader-summary
// --widths=1440,1024,768,390 shoots those widths instead (named <shot>-<width>.png; 480 and under is a phone, with touch).
// --review=<folder outside the repo> also saves each shot cut into window-sized tiles there (<shot>-<width>-t<n>.png),
// small enough to read at full size.
// --inventory=<file outside the repo> writes each shot's interactive elements and axe results (parity's own functions)
// to that JSON file, so two runs can be compared at widths the parity records do not cover.
// Filters are comma-separated parts of a shot's name. A look in WebKit, or at the print style sheet (page.emulateMedia:
// print CSS, not page breaks), goes to a folder outside the repo, since before/ and after/ hold the Chromium screen
// shots the redesign is compared by (DESIGN.md, Charts):
//   npm run design:shoot -- <folder outside the repo> [filters] --browser=webkit --media=print
// With BASE set (BASE=http://localhost:3300) it reuses that server; otherwise it builds the app and serves it on its
// own database, built as the parity database is (impactloop_design_review on the local cluster; port 3310, an AI
// service configured but never reached) and stops it afterwards.
// Each shot waits for the network, the fonts and loading states, with animations off.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { chromium, webkit, type Browser, type Page } from '@playwright/test'
import { withDatabase } from '../scripts/db-admin'
import { DESIGN_REVIEW_DATABASE } from '../scripts/test-databases'
import { LOCAL_DATABASE_URL } from '../server/env'
import { unreachedModel } from '../tests/parity/server-env'
import { axeViolations, DEMO, freeze, inventory, SCREENS, settle, useRole, VIEWPORTS } from '../tests/parity/support'

const args = process.argv.slice(2)
const option = (name: string, fallback: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const [folder = 'after', filter = ''] = args.filter((a) => !a.startsWith('--'))
const engine = option('browser', 'chromium')
const media = option('media', 'screen')
const comparison = folder === 'before' || folder === 'after'
const outsideRepo = (dir: string) => {
  const r = relative(process.cwd(), resolve(dir))
  return r.startsWith('..') || isAbsolute(r)
}
if (!['chromium', 'webkit'].includes(engine) || !['screen', 'print'].includes(media) || (comparison ? engine !== 'chromium' || media !== 'screen' : !outsideRepo(folder))) {
  console.error(
    [
      'Usage: npm run design:shoot -- before|after [filters]',
      '       npm run design:shoot -- <folder outside the repo> [filters] [--browser=webkit] [--media=print]',
      'before/ and after/ hold Chromium screen shots only; a WebKit or print look goes to its own folder outside the repo.',
    ].join('\n'),
  )
  process.exit(1)
}
const OUT = comparison ? `design-review/${folder}` : folder
const widths = option('widths', '')
  .split(',')
  .filter(Boolean)
  .map(Number)
const REVIEW = option('review', '')
const INVENTORY = option('inventory', '')
const inventories: Record<string, { controls: unknown; axe: { id: string; nodes: number }[] }> = {}
if (widths.some((w) => !Number.isInteger(w) || w < 320) || (REVIEW && !outsideRepo(REVIEW)) || (INVENTORY && !outsideRepo(INVENTORY))) {
  console.error('--widths takes whole widths of 320 or more; --review and --inventory take a place outside the repo.')
  process.exit(1)
}
const filters = filter.split(',').filter(Boolean)
const wanted = (name: string) => !filters.length || filters.some((f) => name.includes(f))
const PORT = 3310
const BASE = process.env.BASE ?? `http://localhost:${PORT}`
const STILL = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }'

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

async function shoot(page: Page, name: string) {
  if (!wanted(name)) return
  await page.addStyleTag({ content: STILL })
  // A full-page capture never scrolls, so lazy pictures (the landing page's) would stay blank: scroll through first.
  if (await page.locator('img[loading="lazy"]').count()) {
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
        window.scrollTo(0, y)
        await new Promise((r) => setTimeout(r, 60))
      }
      window.scrollTo(0, 0)
    })
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => undefined))))
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, animations: 'disabled' })
  if (REVIEW) {
    const { width, height } = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }))
    // Phone tiles are taller, so a phone screen takes about as many tiles as a computer's.
    const tile = width <= 480 ? 1400 : 1000
    for (let i = 0, y = 0; y < height && i < 10; i++, y += tile) {
      await page.screenshot({ path: `${REVIEW}/${name}-t${i + 1}.png`, fullPage: true, animations: 'disabled', clip: { x: 0, y, width, height: Math.min(tile, height - y) } })
    }
  }
  if (INVENTORY) {
    // As parity reads them: letter case set by CSS is a look, not content.
    await freeze(page)
    inventories[name] = { controls: await inventory(page), axe: (await axeViolations(page)).map((v) => ({ id: v.id, nodes: v.nodes })) }
  }
  console.log(`  ${name}`)
}

/** The contexts to shoot in: the two parity sizes by name, or the widths asked for (480 and under is a phone). */
type Size = { name: string; options: (typeof VIEWPORTS)[keyof typeof VIEWPORTS] | { viewport: { width: number; height: number } } }
const SIZES: Size[] = widths.length
  ? widths.map((w) => ({ name: String(w), options: w <= 480 ? { ...VIEWPORTS.phone, viewport: { width: w, height: 844 } } : { viewport: { width: w, height: w >= 1024 ? 900 : 1024 } } }))
  : (Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[]).map((k) => ({ name: k, options: VIEWPORTS[k] }))

async function newPage(browser: Browser, size: Size) {
  const context = await browser.newContext({ ...size.options, baseURL: BASE, deviceScaleFactor: 1, reducedMotion: 'reduce', bypassCSP: true })
  // tsx keeps function names through a __name helper, which page.evaluate callbacks may reference.
  await context.addInitScript('window.__name = (f) => f')
  const page = await context.newPage()
  if (media === 'print') await page.emulateMedia({ media: 'print' })
  return page
}

/**
 * The states a settled screen never shows, as the HR business partner sees them: Home while its data loads and after its
 * request fails (a 500 with no message, so the app's own words show), and the interventions list with a team search that
 * matches nothing. Screenshots only: the parity records hold the settled screens.
 */
async function shootStates(page: Page, size: string) {
  await useRole(page, 'hrbp')
  if (wanted(`hrbp-home-loading-${size}`)) {
    const held: { abort: () => Promise<void> }[] = []
    await page.route('**/api/dashboard*', (route) => void held.push(route))
    await page.goto('/app')
    await page.locator('[role="status"]').filter({ hasText: 'Loading your home', visible: true }).waitFor()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await shoot(page, `hrbp-home-loading-${size}`)
    await page.unroute('**/api/dashboard*')
    await Promise.all(held.map((r) => r.abort().catch(() => undefined)))
  }
  if (wanted(`hrbp-home-error-${size}`)) {
    await page.route('**/api/dashboard*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }))
    await page.goto('/app')
    await page.getByRole('alert').filter({ hasText: 'This could not be loaded' }).waitFor()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await shoot(page, `hrbp-home-error-${size}`)
    await page.unroute('**/api/dashboard*')
  }
  if (wanted(`hrbp-interventions-empty-${size}`)) {
    await page.goto('/interventions?team=zzzz')
    await settle(page)
    await shoot(page, `hrbp-interventions-empty-${size}`)
  }
}

const reused = await healthy()
const server = reused ? null : await startServer()
mkdirSync(OUT, { recursive: true })
if (REVIEW) mkdirSync(REVIEW, { recursive: true })
const browser = await (engine === 'webkit' ? webkit : chromium).launch()
try {
  // Every size reaches the data-use notice before any accepts it.
  const pages: Record<string, Page> = {}
  for (const size of SIZES) pages[size.name] = await newPage(browser, size)
  for (const [size, page] of Object.entries(pages)) {
    // The public landing page, signed out.
    if (wanted(`landing-${size}`)) {
      await page.goto('/')
      await settle(page)
      await shoot(page, `landing-${size}`)
    }
    await page.goto('/login')
    await settle(page)
    await shoot(page, `login-${size}`)
    await page.getByLabel('Email').fill(DEMO.email)
    await page.getByLabel('Password').fill(DEMO.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL((u) => !u.pathname.startsWith('/login'))
    if (new URL(page.url()).pathname.startsWith('/welcome')) {
      await settle(page)
      await shoot(page, `welcome-${size}`)
    }
  }
  for (const [size, page] of Object.entries(pages)) {
    if (new URL(page.url()).pathname.startsWith('/welcome')) {
      await page.getByRole('button', { name: 'I understand and agree' }).click()
      await page.waitForURL((u) => !u.pathname.startsWith('/welcome'))
    }
    for (const screen of SCREENS) {
      if (!wanted(`${screen.key}-${size}`)) continue
      await useRole(page, screen.role)
      await page.goto(screen.path)
      await settle(page)
      if (screen.act) {
        await screen.act(page)
        await settle(page)
      }
      await shoot(page, `${screen.key}-${size}`)
    }
    await shootStates(page, size)
    // Every context opens at the start (each must reach the data-use notice before any accepts it) and each closes as soon
    // as its own screens are done, so the run holds fewer and fewer of them (memory is tight here).
    await page.context().close()
  }
} finally {
  await browser.close()
  if (server) {
    // npx starts the server in a child process; on Windows the whole tree has to go.
    if (process.platform === 'win32') spawnSync(`taskkill /pid ${server.pid} /T /F`, { shell: true, stdio: 'ignore' })
    else server.kill('SIGTERM')
  }
}
if (INVENTORY) writeFileSync(INVENTORY, `${JSON.stringify(inventories, null, 1)}\n`)
console.log(`Saved to ${OUT}/ (${engine}, ${media} media)`)
