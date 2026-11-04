// Design-review screenshots: every screen of every role (tests/parity/support.ts), the sign-in page and the data-use
// notice, full page at 1440 and 390 wide, into design-review/before/ or design-review/after/.
//   npm run design:shoot -- after [filters]     e.g. npm run design:shoot -- after hrbp-home,leader-summary
// Filters are comma-separated parts of a shot's name. A look in WebKit, or at the print style sheet (page.emulateMedia:
// print CSS, not page breaks), goes to a folder outside the repo, since before/ and after/ hold the Chromium screen
// shots the redesign is compared by (DESIGN.md, Charts):
//   npm run design:shoot -- <folder outside the repo> [filters] --browser=webkit --media=print
// With BASE set (BASE=http://localhost:3300) it reuses that server; otherwise it builds the app and serves it on its
// own database, built as the parity database is (impactloop_design_review on the local cluster; port 3310, an AI
// service configured but never reached) and stops it afterwards.
// Each shot waits for the network, the fonts and loading states, with animations off.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { chromium, webkit, type Browser, type Page } from '@playwright/test'
import { withDatabase } from '../scripts/db-admin'
import { DESIGN_REVIEW_DATABASE } from '../scripts/test-databases'
import { LOCAL_DATABASE_URL } from '../server/env'
import { unreachedModel } from '../tests/parity/server-env'
import { DEMO, SCREENS, settle, useRole, VIEWPORTS } from '../tests/parity/support'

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
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, animations: 'disabled' })
  console.log(`  ${name}`)
}

async function newPage(browser: Browser, size: keyof typeof VIEWPORTS) {
  const context = await browser.newContext({ ...VIEWPORTS[size], baseURL: BASE, deviceScaleFactor: 1, reducedMotion: 'reduce', bypassCSP: true })
  // tsx keeps function names through a __name helper, which page.evaluate callbacks may reference.
  await context.addInitScript('window.__name = (f) => f')
  const page = await context.newPage()
  if (media === 'print') await page.emulateMedia({ media: 'print' })
  return page
}

const reused = await healthy()
const server = reused ? null : await startServer()
mkdirSync(OUT, { recursive: true })
const browser = await (engine === 'webkit' ? webkit : chromium).launch()
try {
  // Both sizes reach the data-use notice before either accepts it.
  const pages = { desktop: await newPage(browser, 'desktop'), phone: await newPage(browser, 'phone') }
  for (const [size, page] of Object.entries(pages)) {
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
  }
} finally {
  await browser.close()
  if (server) {
    // npx starts the server in a child process; on Windows the whole tree has to go.
    if (process.platform === 'win32') spawnSync(`taskkill /pid ${server.pid} /T /F`, { shell: true, stdio: 'ignore' })
    else server.kill('SIGTERM')
  }
}
console.log(`Saved to ${OUT}/ (${engine}, ${media} media)`)
