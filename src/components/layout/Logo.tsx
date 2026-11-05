/**
 * The ImpactLoop brand package's logo files (public/brand/, D163), shown as images rather than inline: each gradient SVG
 * defines the same ids, which would clash when a page showed two. The images are decorative (alt=""); the name is
 * visually hidden text beside them, so screen readers, the parity records and page translation (UX-15) still read
 * "ImpactLoop" as one word.
 */
export const LOGO_SRC = '/brand/logos/impactloop-horizontal-light.svg'
export const SYMBOL_SRC = '/brand/logos/impactloop-symbol-gradient.svg'

/** The symbol alone, 32 px wide, beside Ask's replies, where the name does not fit. */
export function LoopMark() {
  return <img src={SYMBOL_SRC} alt="" width={1008} height={500} className="block h-auto w-8 shrink-0" />
}

/** The horizontal logo for light surfaces: 150 px wide (20 px tall) on phones, 200 px (26 px) from 640 px. */
export function Wordmark() {
  return (
    <span className="flex items-center">
      <img src={LOGO_SRC} alt="" width={1940} height={256} className="block h-auto w-37.5 shrink-0 sm:w-50" />
      <span translate="no" className="sr-only">
        ImpactLoop
      </span>
    </span>
  )
}
