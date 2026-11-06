// The brand palette everywhere (the owner's request of November 5, 2026, D169): every color the app draws on the key
// screens of each role, at rest, with a line chart's hover line showing and with the small Ask window open, is one of the
// brand package's colors (src/styles/impactloop.css, its palette and light theme), at any opacity. Images (the logo files)
// and the parts of native controls the browser draws itself are outside computed styles, so outside this check.
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import type { Role } from '../../shared/domain'
import { allowed, expect, signIn, test } from './fixtures'

/** The package's colors, from its palette block and light theme (the app is light only), as upper-case hex. */
const PALETTE = (() => {
  const css = readFileSync('src/styles/impactloop.css', 'utf8')
  return [...new Set([...css.slice(0, css.indexOf('.dark')).matchAll(/#[0-9a-f]{6}\b/gi)].map((m) => m[0].toUpperCase()))]
})()

/** Every color drawn on the page that is not a palette color: the property, the value and the element. */
async function offPalette(page: Page) {
  // Colors are read where they end: a color still fading (a focus rule as the box takes focus) is a blend of two tokens.
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' })
  return page.evaluate((palette) => {
    const ok = new Set(palette)
    const out: string[] = []
    const hex = (n: string) => Number(n).toString(16).padStart(2, '0').toUpperCase()
    const check = (el: Element, property: string, value: string) => {
      if (!value || value === 'none') return
      // Computed colors are rgb()/rgba() in sRGB; any other syntax (a color-mix, an oklch) is reported as it stands.
      const fns = value.match(/[a-z-]+\([^()]*\)/gi) ?? []
      for (const fn of fns) {
        const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/i.exec(fn)
        if (!m) {
          if (/^(?:color|oklch|oklab|lab|lch|hsl|hsla|hwb)\(/i.test(fn)) out.push(`${property}: ${fn}`)
          continue
        }
        if (m[4] !== undefined && Number(m[4]) === 0) continue
        const color = `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`
        if (!ok.has(color)) {
          const tag = el.tagName.toLowerCase()
          const cls = (el.getAttribute('class') ?? '').split(/\s+/).slice(0, 4).join('.')
          const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
          out.push(`${property} ${color}${m[4] !== undefined ? `@${m[4]}` : ''} on ${tag}${cls ? `.${cls}` : ''} "${text}"`)
        }
      }
    }
    for (const el of document.querySelectorAll('body *')) {
      if (!el.checkVisibility({ checkVisibilityCSS: true })) continue
      const s = getComputedStyle(el)
      check(el, 'color', s.color)
      check(el, 'background-color', s.backgroundColor)
      for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
        if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') check(el, `border-${side.toLowerCase()}-color`, s[`border${side}Color`])
      }
      if (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) check(el, 'outline-color', s.outlineColor)
      if (s.textDecorationLine !== 'none') check(el, 'text-decoration-color', s.textDecorationColor)
      check(el, 'box-shadow', s.boxShadow)
      // SVG: only the shapes that paint, outside definitions and clip paths; a group's or a clip rect's computed fill is
      // the initial black, which nothing draws. A line has no area to fill.
      if (el instanceof SVGGeometryElement || el instanceof SVGTextContentElement) {
        if (el.closest('defs, clipPath, mask, marker, pattern, symbol')) continue
        if (!(el instanceof SVGLineElement)) check(el, 'fill', s.fill)
        check(el, 'stroke', s.stroke)
      }
    }
    return [...new Set(out)]
  }, PALETTE)
}

const useRole = async (page: Page, role: Role) => expect((await page.request.post('/api/auth/role', { data: { role } })).status()).toBe(200)

async function expectPalette(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('heading', { level: 1 }).first(), path).toBeVisible()
  expect(await offPalette(page), path).toEqual([])
}

test('every color on the key screens of each role is a brand palette color', async ({ page }) => {
  allowed.statuses.add('404 /no-such-page')
  // Signed out: the landing page and sign-in.
  for (const path of ['/', '/login']) await expectPalette(page, path)
  await signIn(page, 'jordan')
  const screens: [Role, string[]][] = [
    ['hrbp', ['/app', '/interventions', '/interventions/IL-1042', '/teams/C', '/check-ins', '/log', '/playbook', '/summary', '/library', '/menu', '/no-such-page']],
    ['leader', ['/app', '/summary']],
    ['reviewer', ['/review', '/data-guide']],
    ['admin', ['/admin']],
  ]
  for (const [role, paths] of screens) {
    await useRole(page, role)
    for (const path of paths) await expectPalette(page, `${path}`)
  }
})

test('a line chart’s hover line and the small Ask window keep to the palette', async ({ page }) => {
  await signIn(page, 'jordan')
  await page.goto('/interventions/IL-1042')
  const chart = page.locator('.recharts-wrapper').first()
  await expect(chart).toBeVisible()
  // Over the plot, about where the after quarters are (hover scrolls the chart into view first).
  const box = (await chart.boundingBox())!
  await chart.hover({ position: { x: box.width * 0.6, y: box.height / 2 } })
  // A vertical line has no width, so Playwright calls it hidden; it is drawn, and the check reads it.
  await expect(page.locator('.recharts-tooltip-cursor').first()).toBeAttached()
  expect(await offPalette(page), 'the chart hovered').toEqual([])

  await page.goto('/app')
  await page.getByRole('button', { name: /^Open Ask ImpactLoop/ }).click()
  await expect(page.getByRole('dialog', { name: 'Ask ImpactLoop' })).toBeVisible()
  expect(await offPalette(page), 'the small Ask window open').toEqual([])
})
