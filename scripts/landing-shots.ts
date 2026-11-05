// Product screenshots for the landing page (landing.html): real ImpactLoop screens on the synthetic sample data, taken
// headless in Chromium on the design-review server (design-review/shoot.ts): the production build on its own database,
// prepared as the parity database is (stored Ask answers; an AI service configured but never reached).
//   npm run landing:shots          the product shots, into src/landing/img/ as WebP
//   npm run landing:shots -- <name> only the named shots (hero-verdict, role-leader ...)
//   npm run landing:shots -- og    the Open Graph image (public/og-image.png): the landing page itself at 1200 x 630
//   npm run landing:shots -- icons the favicon's PNG copies (public/favicon-32.png, public/apple-touch-icon.png), drawn
//                                  from public/favicon.svg, ImpactLoop's own mark; no server is needed
// Each shot is a part of a real screen, cut to the part a section is about (never the app's own header), found by the
// screen's own content rather than fixed pixels. A screen is taken at the width the landing page shows it at, so the
// picture appears at its real size: 1x and 2x for computers, and a 390 px phone screen at 2x where the computer crop
// would be too small to read on a phone.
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

type Rect = [left: number, top: number, width: number, height: number]
interface Box {
  x: number
  y: number
  width: number
  height: number
  bottom: number
}
/**
 * Finds a box on the screen: the first visible element whose own text starts with `text`, or its parent, or its nearest
 * ancestor of a kind (a card, a 3 px rail or rule, a filled chat bubble).
 */
type Find = (text: string, kind?: 'self' | 'parent' | 'card' | 'rail' | 'rule' | 'bubble') => Promise<Box>

interface Capture {
  /** The file name's suffix: 1x and 2x, or phone for a 390 px phone screen at 2x shown below 48rem. */
  suffix: '1x' | '2x' | 'phone'
  /** The screen's width in CSS pixels: the width at which the cropped part is as wide as the landing page shows it. Below
      640 px the screen is a phone's (touch, no hover). */
  width: number
  /** The part kept, in CSS pixels, found from the screen's content. */
  rect: (find: Find) => Promise<Rect>
}

interface Shot {
  name: string
  role: Role
  path: string
  /** Anything to do before the shot, such as closing Home's first-run card or opening Show your work. */
  before?: (page: Page) => Promise<void>
  captures: Capture[]
}

/** The stored Ask conversation about Team H's work-schedule redesign (tests/parity/fixtures/ask-conversations.json). */
const TEAM_H_ANSWER = 'e3a6bbe2-645d-43dd-b7ab-47950da7139c'

/** The same part at 1x and 2x. */
const both = (width: number, rect: Capture['rect']): Capture[] => [
  { suffix: '1x', width, rect },
  { suffix: '2x', width, rect },
]
/** From a top edge to a bottom edge across the whole screen, so the picture keeps the app's own 24 px margins. */
const span = (width: number, top: number, bottom: number): Rect => [0, top, width, bottom - top]
/** A role picture: a phone screen 390 px wide, from just above one element to just below another, each ending where a
    part of the screen ends; the landing page sets the three in gray panels of one height. */
const role = (from: string, above: number, to: string, kind: 'self' | 'card' = 'self', below = 24) => async (find: Find) => span(390, (await find(from)).y - above, (await find(to, kind)).bottom + below)

/**
 * Show your work, from the rule above its comparison group to the end of what would change the result (on a phone, to
 * the end of its method, above the next row's rule), so the landing page's own 1 px frame lies on the app's rules.
 */
const work = (last: string) => async (find: Find): Promise<Rect> => {
  const from = await find('Comparison group', 'parent')
  const to = await find(last, 'parent')
  const card = await find('Meaningful improvement', 'card')
  return [card.x, from.y, card.width, to.bottom - from.y]
}

/** A question on Ask and its answer, down to the rule under the AI's explanation, which closes the picture's card. */
const askAnswer = (width: number) => async (find: Find) => span(width, (await find('Absenteeism fell on Team H', 'bubble')).y - 24, (await find('AI-written explanation', 'parent')).bottom + 1)

/** The screens the landing page shows, each in the role that uses it. */
const SHOTS: Shot[] = [
  // The hero: the final verdict on a work-schedule redesign for Team V (IL-0961): Meaningful improvement, Tier 3, High
  // confidence against 25 similar teams, and its two measures. At 1131 px the card is as wide as the hero's picture
  // column (about 690 px); on a phone, the card down to the rule under its explanation, which the hero shows between
  // title and text.
  {
    name: 'hero-verdict',
    role: 'hrbp',
    path: '/interventions/IL-0961',
    captures: [
      ...both(1131, async (find) => {
        const card = await find('Meaningful improvement', 'card')
        return [card.x, card.y, card.width, card.height]
      }),
      {
        suffix: 'phone',
        width: 390,
        rect: async (find) => {
          const card = await find('Meaningful improvement', 'card')
          const head = await find('Rule-based explanation', 'parent')
          return [card.x, card.y, card.width, head.bottom + 1 - card.y]
        },
      },
    ],
  },
  // The roles, each a phone screen. People managers: the Log intervention form, from "Prefer to describe it?" to the
  // menu's second intervention (8 px below it: the third starts 12 px below).
  { name: 'role-manager', role: 'manager', path: '/log', captures: both(390, role('Prefer to describe it?', 40, 'Specific weekly recognition', 'card', 8)) },
  // HR business partners: Home, its title and key figures (the first-run card closed).
  {
    name: 'role-hrbp',
    role: 'hrbp',
    path: '/app',
    before: async (page) => {
      const dismiss = page.getByRole('button', { name: 'Dismiss' })
      if (await dismiss.isVisible()) await dismiss.click()
    },
    captures: both(390, role('Interventions across your units', 48, 'View the 18 improvements')),
  },
  // Leaders: the approved leadership summary, its title, approval and first two key figures.
  { name: 'role-leader', role: 'leader', path: '/summary', captures: both(390, role('Engagement interventions', 48, 'teams with no meaningful change')) },
  // The rules: Show your work for Team V's verdict, from its comparison group to what would change the result.
  {
    name: 'rules-work',
    role: 'hrbp',
    path: '/interventions/IL-0961',
    before: async (page) => {
      await page.getByText('Data, method and rules behind this result').click()
      await page.getByText('What would change the result').waitFor()
    },
    captures: [...both(1131, work('A likely range that includes zero')), { suffix: 'phone', width: 390, rect: work('Season-paired difference-in-differences') }],
  },
  // The AI band: a question in plain words, its restatement, and the answer No meaningful change (the fall matched
  // similar teams) with the AI's explanation, which passed the answer check. At 560 px it fits the band's picture
  // column at its real size; on a phone the screen is 342 px wide, the width of a 390 px phone's content column.
  { name: 'ai-ask', role: 'hrbp', path: `/ask?c=${TEAM_H_ANSWER}`, captures: [...both(560, askAnswer(560)), { suffix: 'phone', width: 342, rect: askAnswer(342) }] },
]

const healthy = () => fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false)

async function startServer(): Promise<ChildProcess> {
  const run = (cmd: string) => {
    if (spawnSync(cmd, { shell: true, stdio: 'inherit' }).status !== 0) throw new Error(`${cmd} failed`)
  }
  run(`npx tsx tests/parity/prepare-db.ts ${DESIGN_REVIEW_DATABASE}`)
  run('npx vite build --logLevel warn')
  const server: ChildProcess = spawn('npx tsx server/index.ts --prod', {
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
  if (!(await healthy())) {
    stop(server)
    throw new Error(`The server did not start on ${BASE}`)
  }
  return server
}

/** Stops a server this script started: npx starts it in a child process, so on Windows the whole tree has to go. */
function stop(server: ChildProcess) {
  if (process.platform === 'win32') spawnSync(`taskkill /pid ${server.pid} /T /F`, { shell: true, stdio: 'ignore' })
  else server.kill('SIGTERM')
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

/** The box of the first element whose own text starts with `text`, or of its nearest ancestor of a kind. */
function finder(page: Page): Find {
  return async (text, kind = 'self') => {
    const box = await page.evaluate(
      ({ text, kind }) => {
        const owns = (e: Element) => [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().startsWith(text))
        // Visible text only: never a screen reader's copy (a chart's table) or the inside of a closed disclosure.
        const shown = (e: Element) => e.getClientRects().length > 0 && !e.closest('.sr-only') && e.checkVisibility()
        const start = [...document.body.querySelectorAll('*')].find((e) => owns(e) && shown(e))
        const fits = (e: Element) => {
          const s = getComputedStyle(e)
          if (kind === 'card') return s.borderTopWidth === '1px' && s.borderLeftWidth === '1px' && s.borderTopStyle === 'solid'
          if (kind === 'rail') return s.borderLeftWidth === '3px'
          if (kind === 'rule') return s.borderTopWidth === '3px'
          // A chat bubble: the question's filled box.
          if (kind === 'bubble') return s.backgroundColor !== 'rgba(0, 0, 0, 0)'
          return true
        }
        for (let e = (kind === 'parent' ? start?.parentElement : start) ?? null; e; e = e.parentElement) {
          if (fits(e)) {
            const r = e.getBoundingClientRect()
            return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height, bottom: r.bottom + window.scrollY }
          }
        }
        return null
      },
      { text, kind },
    )
    if (!box) throw new Error(`No ${kind} found for "${text}" on ${page.url()}`)
    return box
  }
}

/** The alt text landing.html gives a shot's picture: one alt serves its 1x, 2x and phone files. */
function altFor(name: string): string {
  const page = readFileSync('landing.html', 'utf8')
  const at = page.indexOf(`/src/landing/img/${name}-`)
  if (at < 0) throw new Error(`landing.html does not show ${name}.`)
  const tag = page.lastIndexOf('<', at)
  const img = page.startsWith('<img', tag) ? tag : page.indexOf('<img', tag)
  const alt = /\salt="([^"]*)"/.exec(page.slice(img, page.indexOf('>', img) + 1))?.[1]
  if (!alt) throw new Error(`The picture ${name} has no alt text in landing.html.`)
  return alt
}

/** The text drawn inside a part of the screen: every visible text node with a line in the rectangle. */
async function textIn(page: Page, [left, top, width, height]: Rect): Promise<string> {
  return page.evaluate(
    ({ left, top, width, height }) => {
      const out: string[] = []
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement?.closest('.sr-only')) continue
        const range = document.createRange()
        range.selectNodeContents(n)
        for (const r of range.getClientRects()) {
          const x = r.left + window.scrollX
          const y = r.top + window.scrollY
          if (r.width > 0 && x < left + width && x + r.width > left && y < top + height && y + r.height > top) {
            out.push(n.textContent ?? '')
            break
          }
        }
      }
      return out.join(' ').replace(/\u2212/g, '-')
    },
    { left, top, width, height },
  )
}

async function capture(browser: Browser, shot: Shot, c: Capture) {
  const page = await newPage(browser, c.width, 900, c.suffix === '1x' ? 1 : 2, c.width < 640)
  await signIn(page)
  await useRole(page, shot.role)
  await page.goto(shot.path)
  await settle(page)
  await shot.before?.(page)
  await page.addStyleTag({ content: STILL })
  // Ask scrolls to its latest answer; every shot is measured and taken from the top of the page.
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.mouse.move(0, 0)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const [left, top, width, height] = (await c.rect(finder(page))).map(Math.round) as Rect
  const file = `${shot.name}-${c.suffix}.webp`
  // The picture's alt text names no number the picture does not show (numbers come from the app, never typed in).
  const shown = await textIn(page, [left, top, width, height])
  const missing = (altFor(shot.name).replace(/\u2212/g, '-').match(/\d+(?:\.\d+)?/g) ?? []).filter((n) => !shown.includes(n))
  if (missing.length) throw new Error(`${file}: its alt text in landing.html names ${missing.join(', ')}, which the picture does not show.`)
  // The screen reaches just past the part kept, so the shot is what a reader scrolled to the top would see.
  await page.setViewportSize({ width: c.width, height: top + height })
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const png = await page.screenshot({ clip: { x: left, y: top, width, height }, animations: 'disabled' })
  const out = await webp(page, png)
  writeFileSync(join(IMG, file), out)
  console.log(`  ${file}  ${width} x ${height} CSS px at ${c.width} px  ${Math.round(out.length / 1024)} KB`)
  await page.context().close()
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
// Named shots only, checked before any server starts, so a misspelled name fails at once.
const only = og ? [] : process.argv.slice(2).filter((a) => !a.startsWith('-'))
const unknown = only.filter((name) => !SHOTS.some((s) => s.name === name))
if (unknown.length) throw new Error(`No shot is named ${unknown.join(', ')}; the shots are ${SHOTS.map((s) => s.name).join(', ')}.`)
const reused = await healthy()
const server = reused ? null : await startServer()
let browser: Browser | undefined
try {
  browser = await chromium.launch()
  if (og) {
    // The landing page as a link preview shows it, 1200 x 630: its kicker and headline over the hero's verdict, down to
    // the verdict's "Synthetic sample data" caption, so a shared link never shows the verdict without it.
    const page = await newPage(browser, 1200, 1000, 1, false)
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await page.addStyleTag({ content: STILL })
    const caption = await page.locator('figcaption').first().boundingBox()
    const kicker = await page.locator('.eyebrow').first().boundingBox()
    if (!caption || !kicker) throw new Error('The landing page has no kicker above its title or no caption under its picture.')
    // Ending 16 px below the caption; where that would cut through the kicker, starting just below it instead.
    let y = Math.max(0, Math.round(caption.y + caption.height + 16 - 630))
    if (y > kicker.y - 4 && y < kicker.y + kicker.height + 4) y = Math.ceil(kicker.y + kicker.height + 4)
    await page.screenshot({ path: join('public', 'og-image.png'), clip: { x: 0, y, width: 1200, height: 630 } })
    console.log(`  public/og-image.png (from y ${y})`)
  } else {
    mkdirSync(IMG, { recursive: true })
    for (const shot of SHOTS.filter((s) => only.length === 0 || only.includes(s.name))) for (const c of shot.captures) await capture(browser, shot, c)
  }
} finally {
  await browser?.close()
  if (server) stop(server)
}
