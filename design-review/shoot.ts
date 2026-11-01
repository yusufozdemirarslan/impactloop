// Design-review screenshots: every screen of every role (tests/parity/support.ts), the sign-in page and the data-use
// notice, full page at 1440 and 390 wide, into design-review/before/ or design-review/after/.
//   npm run design:shoot -- after [filter]      e.g. npm run design:shoot -- after hrbp-home
// With BASE set (BASE=http://localhost:3300) it reuses that server; otherwise it builds the app and serves it on its
// own copy of the parity database (port 3310, dummy AI key, so nothing reaches the model) and stops it afterwards.
// Each shot waits for the network, the fonts and loading states, with animations off.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, type Browser, type Page } from '@playwright/test'
import { DEMO, SCREENS, settle, useRole, VIEWPORTS } from '../tests/parity/support'

const [folder = 'after', filter = ''] = process.argv.slice(2)
if (folder !== 'before' && folder !== 'after') {
  console.error('Usage: npm run design:shoot -- before|after [filter]')
  process.exit(1)
}
const OUT = `design-review/${folder}`
const PORT = 3310
const BASE = process.env.BASE ?? `http://localhost:${PORT}`
const STILL = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }'

const healthy = () => fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false)

async function startServer(): Promise<ChildProcess> {
  const run = (cmd: string) => {
    if (spawnSync(cmd, { shell: true, stdio: 'inherit' }).status !== 0) throw new Error(`${cmd} failed`)
  }
  run('npx tsx tests/parity/prepare-db.ts db/design-review.db')
  run('npx vite build --logLevel warn')
  const server = spawn('npx tsx server/index.ts --prod', {
    shell: true,
    stdio: 'ignore',
    env: { ...process.env, APP_ENV: 'development', DATABASE_URL: 'file:./db/design-review.db', PORT: String(PORT), SESSION_SECRET: 'design-review-session-secret-0123456789', GW_AZURE_OPENAI_KEY: 'dummy-key-design-review-never-calls-the-model' },
  })
  for (let i = 0; i < 120 && !(await healthy()); i++) await new Promise((r) => setTimeout(r, 500))
  if (!(await healthy())) throw new Error(`The server did not start on ${BASE}`)
  return server
}

async function shoot(page: Page, name: string) {
  if (filter && !name.includes(filter)) return
  await page.addStyleTag({ content: STILL })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, animations: 'disabled' })
  console.log(`  ${name}`)
}

async function newPage(browser: Browser, size: keyof typeof VIEWPORTS) {
  const context = await browser.newContext({ ...VIEWPORTS[size], baseURL: BASE, deviceScaleFactor: 1, reducedMotion: 'reduce', bypassCSP: true })
  // tsx keeps function names through a __name helper, which page.evaluate callbacks may reference.
  await context.addInitScript('window.__name = (f) => f')
  return context.newPage()
}

const reused = await healthy()
const server = reused ? null : await startServer()
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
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
      if (filter && !`${screen.key}-${size}`.includes(filter)) continue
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
console.log(`Saved to ${OUT}/`)
