/** ImpactLoop loop mark: an open loop closing on its starting point, around a team dot, in Gallup green. */
export function LoopMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0 fill-brand stroke-brand">
      <path d="M17.66 6.34A8 8 0 1 0 20 12" fill="none" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M17.2 12.4h5.6L20 8.6z" stroke="none" />
      <circle cx="12" cy="12" r="2.4" stroke="none" />
    </svg>
  )
}

/** The mark beside the name, set in the headline serif in one color, as Gallup sets its own wordmark. A name, so page
 *  translation leaves it whole (UX-15). */
export function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <LoopMark />
      <span translate="no" className="font-serif text-xl font-semibold leading-none text-ink sm:text-2xl">
        <span>Impact</span>
        <span>Loop</span>
      </span>
    </span>
  )
}
