// Number and list formatting shared by the screens and the downloadable leadership summary, so both read the same.

/** A signed change with its unit: "+0.40", "−23.4 pp" (Unicode minus). */
export function formatChange(value: number, decimals: number, unit: string) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value).toFixed(decimals)}${unit ? ` ${unit}` : ''}`
}

/** "A", "A and B", "A, B and C". */
export const andList = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
