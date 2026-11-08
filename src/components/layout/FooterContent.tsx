import { useAuth } from './AuthContext'
import { Wordmark } from './Logo'

/**
 * The footer's content: the logo, the synthetic-data statement and Gallup's notice (D67). The app's footer shows it on
 * every screen, and the Ask widget's full views (D165), which cover that footer, end with it too.
 */
export function FooterContent() {
  const { meta } = useAuth()
  return (
    <>
      <Wordmark />
      {/* About 80 characters a line, the reading measure. */}
      <div className="mt-6 border-t border-line pt-6 text-sm leading-relaxed">
        <p className="max-w-xl text-pretty font-semibold text-ink">All data shown is synthetic: a fictional bank&rsquo;s contact centers with no real employees.</p>
        <p className="mt-1 max-w-xl text-pretty">ImpactLoop reports at team level only, never claims proof of causation, and leaves decisions to people. {meta.gallupNotice}</p>
      </div>
    </>
  )
}
