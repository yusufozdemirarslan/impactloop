// The ImpactLoop brand package in the app (D163): one token source (src/styles/impactloop.css, with its TypeScript twin
// shared/impactloop.tokens.ts) that theme.css names for Tailwind; no color written anywhere else; every pair the
// screens draw at the contrast WCAG asks; and every brand file the pages name present in public/.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { impactLoopTokens } from '../../shared/impactloop.tokens'
import { VERDICT_LABELS } from '../../shared/domain'
import { VERDICT_PAINT } from '../../shared/verdictPaint'
import { BRAND, BRAND_DARK, colorDifference, contrast, THEME, themeColor, VISIONS } from './theme-colors'

const lower = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toLowerCase()]))
const files = (dir: string, ext: RegExp): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f), ext) : ext.test(f) ? [join(dir, f)] : []))

describe('the token source', () => {
  it('has the CSS and TypeScript tokens agree, value for value, in the palette and both themes', () => {
    const palette = Object.fromEntries(Object.entries(BRAND).filter(([k]) => k.startsWith('brand-') && k !== 'brand-gradient').map(([k, v]) => [k.slice('brand-'.length), v]))
    expect(lower(palette)).toEqual(lower(impactLoopTokens.palette))
    const colors = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !k.startsWith('brand-') && !k.endsWith('-rgb') && v.startsWith('#')))
    expect(lower(colors(BRAND))).toEqual(lower(impactLoopTokens.themes.light))
    expect(lower(colors(BRAND_DARK))).toEqual(lower(impactLoopTokens.themes.dark))
    expect(BRAND['brand-gradient']).toBe(impactLoopTokens.gradients.brand)
  })

  it('gives every color its RGB companion, the same color', () => {
    for (const [k, v] of Object.entries(BRAND).filter(([k, v]) => !k.startsWith('brand-') && v.startsWith('#'))) {
      const rgb = [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)).join(' ')
      expect(BRAND[`${k}-rgb`], k).toBe(rgb)
    }
  })

  it('names every theme color by a brand token, so impactloop.css is the one place a color value is written', () => {
    expect(Object.keys(THEME).length).toBeGreaterThan(40)
    for (const [name, value] of Object.entries(THEME)) {
      const token = /^var\(--il-([\w-]+)\)$/.exec(value)?.[1] ?? /^rgb\(var\(--il-([\w-]+-rgb)\)\s*\/\s*[\d.]+\)$/.exec(value)?.[1]
      expect(token, `--color-${name}: ${value}`).toBeDefined()
      expect(BRAND[token!], `--color-${name} names --il-${token}`).toBeDefined()
    }
  })

  it('writes no color value in the app, server or shared code outside the token files', () => {
    const code = [...files('src', /\.(ts|tsx|css)$/), ...files('server', /\.ts$/), ...files('shared', /\.ts$/)]
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => f !== 'src/styles/impactloop.css' && f !== 'shared/impactloop.tokens.ts')
    expect(code.length).toBeGreaterThan(50)
    for (const f of code) expect(readFileSync(f, 'utf8').match(/#[0-9a-f]{6}\b/gi) ?? [], f).toEqual([])
  })

  it('writes no rgb() or hsl() color literal either outside the token files: shadows and fades take a token’s RGB companion (D169)', () => {
    const code = [...files('src', /\.(ts|tsx|css)$/), ...files('server', /\.ts$/), ...files('shared', /\.ts$/)]
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => f !== 'src/styles/impactloop.css' && f !== 'shared/impactloop.tokens.ts')
    for (const f of code) expect(readFileSync(f, 'utf8').match(/\b(?:rgba?|hsla?)\(\s*[\d.]/gi) ?? [], f).toEqual([])
  })

  it('takes the pages’ metadata colors and the manifest’s from the tokens', () => {
    for (const page of ['landing.html', 'index.html']) {
      const html = readFileSync(page, 'utf8')
      expect(html.match(/#[0-9a-f]{6}\b/gi)?.sort(), page).toEqual([BRAND.primary, BRAND.secondary].sort())
      expect(html, page).toContain(`<meta name="theme-color" content="${BRAND.secondary}" />`)
      expect(html, page).toContain(`<link rel="mask-icon" href="/brand/icons/safari-pinned-tab.svg" color="${BRAND.primary}" />`)
    }
    const manifest = JSON.parse(readFileSync(join('public', 'site.webmanifest'), 'utf8')) as { theme_color: string; background_color: string; icons: { src: string }[] }
    expect(manifest.theme_color).toBe(BRAND.secondary)
    expect(manifest.background_color).toBe(BRAND.bg)
  })
})

describe('contrast, as the screens draw it', () => {
  const text = (fg: string, bgs: string[]) => {
    for (const bg of bgs) expect(contrast(themeColor(fg, bg), themeColor(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
  }
  const part = (fg: string, bgs: string[]) => {
    for (const bg of bgs) expect(contrast(themeColor(fg, bg), themeColor(bg)), `${fg} against ${bg}`).toBeGreaterThanOrEqual(3)
  }

  it('reads every text color on every surface it sits on (4.5:1)', () => {
    // A solid teal button's label at rest; under the pointer and pressed it is brand-strong on white (D166).
    text('on-primary', ['brand'])
    text('ink', ['canvas', 'surface', 'brand-tint', 'caution-tint', 'danger-tint'])
    text('ink-soft', ['canvas', 'surface', 'brand-tint', 'caution-tint'])
    text('muted', ['canvas', 'surface', 'brand-tint', 'caution-tint'])
    text('brand-strong', ['canvas', 'surface', 'brand-tint'])
    text('brand-hover', ['canvas', 'surface', 'brand-tint'])
    text('on-brand-tint', ['brand-tint', 'surface'])
    text('danger', ['canvas', 'surface', 'brand-tint', 'caution-tint', 'danger-tint'])
    text('caution', ['canvas', 'caution-tint'])
    text('info', ['canvas', 'info-tint'])
    text('success', ['canvas', 'success-tint'])
    text('on-dark', ['brand-deep', 'utility', 'danger', 'ink'])
    text('on-dark-muted', ['brand-deep', 'utility'])
    text('accent-on-dark', ['brand-deep', 'utility'])
    text('on-selection', ['selection'])
  })

  it('shows every focus ring, control boundary and state mark against its surface (3:1)', () => {
    part('focus', ['canvas', 'surface', 'brand-tint', 'caution-tint'])
    part('focus-on-dark', ['brand-deep', 'utility'])
    // line-strong is the package's border-control: every field's underline (on its gray and on the white below it),
    // unselected toggles and the outline chip.
    part('line-strong', ['canvas', 'surface', 'brand-tint'])
    part('subtle', ['canvas', 'surface'])
    part('brand', ['canvas', 'surface', 'brand-tint'])
    // ink-soft borders are hover states: toggles and team cards darken their edge on hover.
    part('ink-soft', ['canvas', 'surface'])
    part('danger', ['surface'])
    part('accent-on-dark', ['brand-deep'])
  })

  it('keeps a disabled control’s label legible on its gray, and a disabled text action on white (3:1)', () => {
    // WCAG exempts disabled controls; the package's pair still reads at 3.75:1, where a half-faded label was 2.1:1.
    expect(contrast(themeColor('on-disabled'), themeColor('disabled-fill'))).toBeGreaterThanOrEqual(3)
    expect(contrast(themeColor('on-disabled'), themeColor('canvas'))).toBeGreaterThanOrEqual(3)
  })

  it('keeps links distinct from the text around them (axe’s link-in-text-block, 3:1)', () => {
    expect(contrast(themeColor('brand-strong'), themeColor('ink'))).toBeGreaterThanOrEqual(3)
  })

  it('draws every chart mark against the white canvas and the after-start band (3:1)', () => {
    part('chart-team', ['canvas', 'brand-tint'])
    part('chart-comparison', ['canvas', 'brand-tint'])
    part('chart-baseline', ['canvas', 'brand-tint'])
    part('ink', ['canvas', 'brand-tint'])
  })

  it('paints every verdict so its bar shows on white and its count reads on its bar', () => {
    for (const l of VERDICT_LABELS) {
      const p = VERDICT_PAINT[l]
      expect(contrast(themeColor(p.label), themeColor(p.fill)), `${l}: count on bar`).toBeGreaterThanOrEqual(4.5)
      const visible = Math.max(contrast(themeColor(p.fill), themeColor('canvas')), contrast(themeColor(p.edge), themeColor('canvas')))
      expect(visible, `${l}: bar or its edge on white`).toBeGreaterThanOrEqual(3)
    }
    // The four fills stay apart from one another (beside one another in a stacked bar).
    const fills = VERDICT_LABELS.map((l) => themeColor(VERDICT_PAINT[l].fill))
    expect(new Set(fills).size).toBe(4)
  })

  it('keeps every two verdict colors apart for color-blind readers too (CIEDE2000 of 15 or more in each vision)', () => {
    // The measure, checked against the amber and red of the first brand pass, which protanopia nearly merged (4.7).
    expect(colorDifference(BRAND.warning, BRAND['error-border'], 'protanopia')).toBeCloseTo(4.7, 1)
    for (const vision of VISIONS) {
      for (const [i, a] of VERDICT_LABELS.entries()) {
        for (const b of VERDICT_LABELS.slice(i + 1)) {
          const d = colorDifference(themeColor(VERDICT_PAINT[a].fill), themeColor(VERDICT_PAINT[b].fill), vision)
          expect(d, `${a} and ${b}, ${vision}`).toBeGreaterThanOrEqual(15)
        }
      }
    }
  })
})

describe('the brand files', () => {
  it('serves every brand file the pages, the logo component and the manifest name', () => {
    const named = [
      ...['landing.html', 'index.html', join('src', 'components', 'layout', 'Logo.tsx')].flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/["'](\/(?:brand\/[\w./-]+|site\.webmanifest|favicon\.ico|apple-touch-icon\.png))["']/g)].map((m) => m[1])),
      ...(JSON.parse(readFileSync(join('public', 'site.webmanifest'), 'utf8')) as { icons: { src: string }[] }).icons.map((i) => i.src),
    ]
    expect(new Set(named).size).toBeGreaterThan(8)
    for (const path of new Set(named)) expect(existsSync(join('public', path)), path).toBe(true)
  })

  it('keeps the browsers’ default icon requests answered with the brand’s icons', () => {
    expect(readFileSync(join('public', 'favicon.ico'))).toEqual(readFileSync(join('public', 'brand', 'icons', 'favicon.ico')))
    expect(readFileSync(join('public', 'apple-touch-icon.png'))).toEqual(readFileSync(join('public', 'brand', 'icons', 'apple-touch-icon.png')))
  })
})
