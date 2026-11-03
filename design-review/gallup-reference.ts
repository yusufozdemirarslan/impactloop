// Gallup reference for the redesign: opens gallup.com, a Gallup News poll article with charts and Gallup Access in
// headless Chromium at 1440 and 390 wide, saves screenshots to design-review/gallup-ref/ and writes the computed styles
// of their main elements, font faces, logo fills and most-used colors to design-review/gallup-ref/computed-styles.json.
// Read-only: nothing is submitted, and the cookie banner is hidden rather than answered. Run: npx tsx design-review/gallup-reference.ts
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, type Page } from '@playwright/test'

const OUT = 'design-review/gallup-ref'
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
const HIDE = '#onetrust-consent-sdk, #onetrust-banner-sdk, .onetrust-pc-dark-filter { display: none !important; }'

/** Selectors per element kind; the first visible match is measured. */
const TARGETS: Record<string, string[]> = {
  body: ['body'],
  h1: ['h1'],
  h2: ['h2'],
  h3: ['h3'],
  h4: ['h4'],
  paragraph: ['main p', 'article p', 'p'],
  link: ['main p a', 'article p a', 'main a', 'a'],
  header: ['header', '[class*="header" i]'],
  utilityBar: ['[class*="utility" i]', '[class*="top-bar" i]', '[class*="topbar" i]', 'header > div:first-child'],
  nav: ['nav', '[role="navigation"]'],
  navLink: ['nav a', 'header a'],
  subNav: ['[class*="subnav" i]', '[class*="sub-nav" i]', '[class*="secondary-nav" i]'],
  footer: ['footer', '[class*="footer" i]'],
  footerLink: ['footer a'],
  button: ['button:not([aria-hidden="true"])', '[class*="btn" i]', '[class*="button" i]'],
  primaryButton: ['[class*="btn--primary" i]', '[class*="btn-primary" i]', '[class*="cta" i] a', 'a[class*="btn" i]'],
  card: ['[class*="card" i]', 'article', '[class*="tile" i]'],
  input: ['input[type="text"]', 'input[type="search"]', 'input:not([type="hidden"])'],
  select: ['select'],
  label: ['label'],
  eyebrow: ['[class*="eyebrow" i]', '[class*="kicker" i]', '[class*="category" i]', '[class*="topic" i]'],
  byline: ['[class*="byline" i]', '[class*="author" i]', 'time'],
  figure: ['figure', '[class*="chart" i]', '[class*="figure" i]'],
  figcaption: ['figcaption', '[class*="caption" i]', '[class*="source" i]'],
  chartTitle: ['figure h2', 'figure h3', 'figure h4', '[class*="chart" i] h3', '[class*="chart" i] [class*="title" i]'],
  chartText: ['figure svg text', '[class*="chart" i] svg text', 'svg text'],
  chartGridline: ['figure svg line', '[class*="chart" i] svg line', 'svg line', 'svg path[class*="grid" i]'],
  chartBar: ['figure svg rect', '[class*="chart" i] svg rect', 'svg rect'],
  table: ['table'],
  tableHeader: ['th'],
  tableCell: ['td'],
  container: ['main > div', '[class*="container" i]', '[class*="wrapper" i]', 'main'],
}
const PROPS = ['font-family', 'font-size', 'line-height', 'font-weight', 'font-style', 'letter-spacing', 'text-transform', 'color', 'background-color', 'border-top', 'border-bottom', 'border-left', 'border-radius', 'box-shadow', 'max-width', 'width', 'padding', 'margin', 'gap', 'text-decoration', 'fill', 'stroke', 'stroke-width', 'height']

async function measure(page: Page) {
  return page.evaluate(
    ({ targets, props }) => {
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
      }
      const styles: Record<string, unknown> = {}
      for (const [kind, selectors] of Object.entries(targets)) {
        let found: Element | undefined
        let used = ''
        for (const sel of selectors) {
          found = [...document.querySelectorAll(sel)].find(visible)
          if (found) {
            used = sel
            break
          }
        }
        if (!found) continue
        const cs = getComputedStyle(found)
        const r = found.getBoundingClientRect()
        styles[kind] = {
          selector: used,
          className: String(found.getAttribute('class') ?? '').slice(0, 120),
          text: (found.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 80),
          box: { width: Math.round(r.width), height: Math.round(r.height), left: Math.round(r.left) },
          ...Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)])),
        }
      }
      // Font faces the page declared (and whether each loaded).
      const fonts = [...document.fonts].map((f) => `${f.family} ${f.weight} ${f.style} ${f.status}`)
      // Fills and strokes of the logo's SVG, if the logo is drawn inline.
      const logo = document.querySelector('header a[href="/"] svg, a[class*="logo" i] svg, [class*="logo" i] svg, header svg')
      const logoPaints = logo ? [...new Set([...logo.querySelectorAll('*')].flatMap((n) => [getComputedStyle(n).fill, getComputedStyle(n).stroke, n.getAttribute('fill') ?? '']).filter((v) => v && v !== 'none'))] : []
      const logoImg = document.querySelector<HTMLImageElement>('header img[alt*="Gallup" i], a[class*="logo" i] img, header img')
      // Colors used most, weighted by visible area (text colors weighted by text length).
      const tally = new Map<string, number>()
      const add = (k: string, n: number) => tally.set(k, (tally.get(k) ?? 0) + n)
      for (const el of document.querySelectorAll('body *')) {
        if (!visible(el)) continue
        const cs = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)') add(`bg ${cs.backgroundColor}`, Math.round((r.width * r.height) / 1000))
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim().length
        if (own) add(`text ${cs.color}`, own)
        for (const side of ['Top', 'Bottom', 'Left', 'Right'] as const) {
          const w = parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`))
          if (w > 0 && cs.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none') add(`border ${cs.getPropertyValue(`border-${side.toLowerCase()}-color`)}`, 1)
        }
      }
      const colors = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)
      // Font sizes in use, by amount of text.
      const sizes = new Map<string, number>()
      for (const el of document.querySelectorAll('body *')) {
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim().length
        if (!own || !visible(el)) continue
        const cs = getComputedStyle(el)
        const k = `${cs.fontSize} / ${cs.lineHeight} / ${cs.fontWeight} / ${cs.fontFamily.split(',')[0]}`
        sizes.set(k, (sizes.get(k) ?? 0) + own)
      }
      return {
        title: document.title,
        url: location.href,
        styles,
        fonts: [...new Set(fonts)],
        logo: { paints: logoPaints, img: logoImg?.src ?? null },
        colors,
        typeScale: [...sizes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30),
        pageWidth: document.documentElement.scrollWidth,
      }
    },
    { targets: TARGETS, props: PROPS },
  )
}

/** The first news.gallup.com poll article whose page shows a chart (an SVG or a chart image inside a figure). */
async function findChartArticle(page: Page) {
  await page.goto('https://news.gallup.com/home.aspx', { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.waitForTimeout(2500)
  const links = await page.$$eval('a[href*="/poll/"]', (as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).href).filter((h) => /\/poll\/\d+\//.test(h)))].slice(0, 12))
  for (const href of links) {
    await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForTimeout(2500)
    const charts = await page.$$eval('figure, [class*="chart" i]', (els) => els.filter((e) => e.querySelector('svg, canvas, img, table')).length)
    if (charts > 0) return href
  }
  return links[0] ?? null
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const report: Record<string, unknown> = { capturedAt: new Date().toISOString(), pages: {} }
const pages = report.pages as Record<string, unknown>
try {
  const scout = await (await browser.newContext({ userAgent: UA, viewport: SIZES.desktop })).newPage()
  const article = await findChartArticle(scout).catch((e: Error) => {
    console.log(`news.gallup.com: ${e.message.split('\n')[0]}`)
    return null
  })
  await scout.context().close()
  const targets: [string, string | null][] = [
    ['gallup-home', 'https://www.gallup.com/home.aspx'],
    ['gallup-news-article', article],
    ['gallup-access', 'https://www.gallup.com/access/home.aspx'],
  ]
  for (const [name, url] of targets) {
    if (!url) {
      pages[name] = { error: 'no URL found' }
      continue
    }
    for (const [size, viewport] of Object.entries(SIZES)) {
      const context = await browser.newContext({ userAgent: UA, viewport, isMobile: size === 'phone', hasTouch: size === 'phone' })
      // tsx keeps function names through a __name helper, which page.evaluate callbacks then reference.
      await context.addInitScript('window.__name = (f) => f')
      const page = await context.newPage()
      try {
        const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined)
        await page.addStyleTag({ content: HIDE }).catch(() => undefined)
        // Gallup's own cookie dialog: hide it and its dimming overlay (fixed layers), leaving the choice unanswered.
        await page.evaluate(() => {
          for (const el of document.querySelectorAll<HTMLElement>('body *')) {
            const cs = getComputedStyle(el)
            if (cs.position !== 'fixed') continue
            if (/uses cookies/i.test(el.textContent ?? '') || cs.backgroundColor === 'rgba(0, 0, 0, 0.75)') el.style.setProperty('display', 'none', 'important')
          }
          document.documentElement.style.overflow = 'auto'
          document.body.style.overflow = 'auto'
        })
        await page.evaluate(() => document.fonts.ready.then(() => undefined))
        await page.screenshot({ path: `${OUT}/${name}-${size}.png`, fullPage: true })
        const m = await measure(page)
        pages[`${name}-${size}`] = { status: res?.status() ?? null, ...m }
        console.log(`${name} ${size}: HTTP ${res?.status()} "${m.title}" ${m.url}`)
      } catch (e) {
        pages[`${name}-${size}`] = { error: (e as Error).message.split('\n')[0] }
        console.log(`${name} ${size}: ${(e as Error).message.split('\n')[0]}`)
      }
      await context.close()
    }
  }
} finally {
  await browser.close()
}
writeFileSync(`${OUT}/computed-styles.json`, `${JSON.stringify(report, null, 1)}\n`)
console.log(`Wrote ${OUT}/computed-styles.json`)
