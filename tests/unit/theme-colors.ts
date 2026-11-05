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

// Color blindness: the dichromacies at full strength (Machado, Oliveira and Fernandes 2009), applied in linear RGB.
const MACHADO = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
} as const
export type Vision = 'normal' | keyof typeof MACHADO
export const VISIONS: Vision[] = ['normal', 'protanopia', 'deuteranopia', 'tritanopia']

const linear = (hex: string) =>
  channels(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))

/** CIELAB (D65) of a color as one vision sees it. */
function lab(hex: string, vision: Vision): [number, number, number] {
  const rgb = linear(hex)
  const [r, g, b] = vision === 'normal' ? rgb : MACHADO[vision].map((row) => Math.min(1, Math.max(0, row.reduce((sum, k, i) => sum + k * rgb[i], 0))))
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047)
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b)
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/**
 * The CIEDE2000 difference between two #rrggbb colors as one vision sees them: about 10 or more reads as clearly
 * different side by side, under about 5 is easily confused.
 */
export function colorDifference(a: string, b: string, vision: Vision = 'normal'): number {
  const [L1, a1, b1] = lab(a, vision)
  const [L2, a2, b2] = lab(b, vision)
  const rad = Math.PI / 180
  const hue = (y: number, x: number) => ((((Math.atan2(y, x) / rad) % 360) + 360) % 360)
  const C = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
  const G = 0.5 * (1 - Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)))
  const [a1p, a2p] = [(1 + G) * a1, (1 + G) * a2]
  const [C1p, C2p] = [Math.hypot(a1p, b1), Math.hypot(a2p, b2)]
  const [h1p, h2p] = [hue(b1, a1p), hue(b2, a2p)]
  const chroma = C1p * C2p !== 0
  const dhp = !chroma ? 0 : Math.abs(h2p - h1p) <= 180 ? h2p - h1p : h2p > h1p ? h2p - h1p - 360 : h2p - h1p + 360
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad)
  const Lbp = (L1 + L2) / 2
  const Cbp = (C1p + C2p) / 2
  const hbp = !chroma ? h1p + h2p : Math.abs(h1p - h2p) <= 180 ? (h1p + h2p) / 2 : h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2
  const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad) + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.2 * Math.cos((4 * hbp - 63) * rad)
  const RT = -Math.sin(2 * 30 * Math.exp(-(((hbp - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7))
  const SL = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2)
  const SC = 1 + 0.045 * Cbp
  const SH = 1 + 0.015 * Cbp * T
  const [l, c, h] = [(L2 - L1) / SL, (C2p - C1p) / SC, dHp / SH]
  return Math.sqrt(l * l + c * c + h * h + RT * c * h)
}
