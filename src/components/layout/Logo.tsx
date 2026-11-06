/**
 * The ImpactLoop brand package's logo files (public/brand/, D163), shown as images rather than inline: each gradient SVG
 * defines the same ids, which would clash when a page showed two. The images are decorative (alt=""); the name is
 * visually hidden text beside them, so screen readers, the parity records and page translation (UX-15) still read
 * "ImpactLoop" as one word.
 */
export const LOGO_SRC = '/brand/logos/impactloop-horizontal-light.svg'
export const SYMBOL_SRC = '/brand/logos/impactloop-symbol-gradient.svg'
/** The symbol for dark surfaces (the package's flat bright version): the Ask launcher's navy disc (D165) and the navy bar of
 *  the small Ask window and the full screen (D168). */
export const FLAT_SYMBOL_SRC = '/brand/logos/impactloop-symbol-flat.svg'

/** The symbol alone beside Ask's replies, where the name does not fit: 48 px wide (24 px tall), the package's smallest
 *  recommended size for it. Its box must not stretch it: the parent aligns it to the reply's first line. */
export function LoopMark() {
  return <img src={SYMBOL_SRC} alt="" width={1008} height={500} className="block h-auto w-12 shrink-0" />
}

/**
 * The horizontal logo for light surfaces, 200 px wide (26 px tall), within the package's recommended 194 to 260 px.
 * `compact` is for the app's header, whose first row on a phone also holds the actions: there it is 150 px wide (20 px
 * tall) below 640 px, so the logo and the actions share one row down to 352 px; at 194 px they would wrap on 360 to
 * 390 px phones.
 */
export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center">
      <img src={LOGO_SRC} alt="" width={1940} height={256} className={compact ? 'block h-auto w-37.5 shrink-0 sm:w-50' : 'block h-auto w-50 shrink-0'} />
      <span translate="no" className="sr-only">
        ImpactLoop
      </span>
    </span>
  )
}
