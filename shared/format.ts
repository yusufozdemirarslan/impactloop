// Number and list formatting shared by the screens and the downloadable leadership summary, so both read the same.

/**
 * A number to fixed decimals with its sign: "+0.40", "−23.4" (Unicode minus). The sign follows the rounded figure, so a
 * value that rounds to zero reads "0.0", never "−0.0" or "+0.0" (B14). `plus` false leaves positive figures unsigned.
 */
export function signedFixed(value: number, decimals: number, plus = true) {
  const digits = Math.abs(value).toFixed(decimals)
  const sign = Number(digits) === 0 ? '' : value < 0 ? '−' : plus ? '+' : ''
  return `${sign}${digits}`
}

/** A signed change with its unit: "+0.40", "−23.4 pp" (Unicode minus). */
export function formatChange(value: number, decimals: number, unit: string) {
  return `${signedFixed(value, decimals)}${unit ? ` ${unit}` : ''}`
}

/** "A", "A and B", "A, B and C". */
export const andList = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
