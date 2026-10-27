interface Props {
  inverted?: boolean
  size?: number
}

/** ImpactLoop loop mark: an open loop closing on its starting point, around a team dot. */
export function LoopMark({ size = 28, inverted = false }: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="7" className={inverted ? 'fill-on-dark' : 'fill-brand-strong'} />
      <g transform="translate(4 4)" className={inverted ? 'stroke-brand-strong fill-brand-strong' : 'stroke-on-dark fill-on-dark'}>
        <path d="M17.66 6.34A8 8 0 1 0 20 12" fill="none" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M17.2 12.4h5.6L20 8.6z" stroke="none" />
        <circle cx="12" cy="12" r="2.4" stroke="none" />
      </g>
    </svg>
  )
}

export function Wordmark({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <LoopMark inverted={inverted} />
      <span className={`text-[21px] leading-none tracking-tight ${inverted ? 'text-on-dark' : 'text-ink'}`}>
        <span className="font-bold">Impact</span>
        <span className={`font-normal ${inverted ? 'text-on-dark-muted' : 'text-brand-strong'}`}>Loop</span>
      </span>
    </span>
  )
}
