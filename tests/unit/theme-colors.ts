// The theme's colors as values, for tests: src/styles/theme.css names each color for Tailwind by an --il-* token of the
// brand package (D163), and src/styles/impactloop.css gives the tokens their values. Light theme only, as the app is.
import { readFileSync } from 'node:fs'

const BRAND_CSS = readFileSync('src/styles/impactloop.css', 'utf8')
const THEME_CSS = readFileSync('src/styles/theme.css', 'utf8')

const declarations = (css: string, prefix: string) => Object.fromEntries([...css.matchAll(new RegExp(`--${prefix}-([\\w-]+):\\s*([^;]+);`, 'g'))].map((m) => [m[1], m[2].trim()]))

/** The brand package's --il-* tokens in the light theme (and its palette), as written: before its dark block. */
export const BRAND: Record<string, string> = declarations(BRAND_CSS.slice(0, BRAND_CSS.indexOf('.dark,')), 'il')

/** The brand package's --il-* tokens in its dark block, which the app never applies. */
export const BRAND_DARK: Record<string, string> = declarations(BRAND_CSS.slice(BRAND_CSS.indexOf('.dark,')), 'il')

/** theme.css's --color-* declarations, as written. */
export const THEME: Record<string, string> = declarations(THEME_CSS, 'color')

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

/**
 * A theme color as #rrggbb (lowercase): `var(--il-x)` is the token's value; `rgb(var(--il-x-rgb) / a)` is the token at
 * that opacity over `over`, a #rrggbb value or another theme color's name (white unless said otherwise), as the browser
 * draws it.
 */
export function themeColor(name: string, over = '#ffffff'): string {
  const value = THEME[name]
  if (!value) throw new Error(`theme.css names no --color-${name}`)
  const token = /^var\(--il-([\w-]+)\)$/.exec(value)
  if (token) {
    const hex = BRAND[token[1]]
    if (!/^#[0-9a-f]{6}$/i.test(hex ?? '')) throw new Error(`--il-${token[1]} is not a color`)
    return hex.toLowerCase()
  }
  const alpha = /^rgb\(var\(--il-([\w-]+-rgb)\)\s*\/\s*([\d.]+)\)$/.exec(value)
  if (alpha) {
    const rgb = BRAND[alpha[1]].split(/\s+/).map(Number)
    const a = Number(alpha[2])
    const under = channels(over.startsWith('#') ? over : themeColor(over))
    return toHex(rgb.map((c, i) => c * a + under[i] * (1 - a)))
  }
  throw new Error(`--color-${name} is neither var(--il-*) nor rgb(var(--il-*-rgb) / n): ${value}`)
}

const luminance = (hex: string) =>
  channels(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)

/** WCAG contrast ratio between two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
