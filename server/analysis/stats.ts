// Small statistics helpers for the fixed rules. No AI-generated code runs at analysis time.

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
export const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : NaN)

export function variance(xs: number[]) {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1)
}

// Two-sided 10% critical values of Student's t by degrees of freedom.
const T90 = [Infinity, 6.314, 2.92, 2.353, 2.132, 2.015, 1.943, 1.895, 1.86, 1.833, 1.812]

/** True when an OLS slope over equally spaced points is significant at the 10% level. */
export function slopeSignificant(ys: number[]): boolean {
  const n = ys.length
  if (n < 3) return false
  const xs = ys.map((_, i) => i)
  const mx = mean(xs)
  const my = mean(ys)
  const sxx = sum(xs.map((x) => (x - mx) ** 2))
  const b = sum(xs.map((x, i) => (x - mx) * (ys[i] - my))) / sxx
  const a = my - b * mx
  const sse = sum(xs.map((x, i) => (ys[i] - a - b * x) ** 2))
  const df = n - 2
  const se = Math.sqrt(sse / df / sxx)
  if (se < 1e-12) return Math.abs(b) > 1e-9
  return Math.abs(b / se) > (T90[df] ?? 1.645)
}

export const round = (x: number, d: number) => {
  const f = 10 ** d
  return Math.round(x * f) / f
}
