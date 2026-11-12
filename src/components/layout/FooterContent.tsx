import { useAuth } from './AuthContext'
import { Wordmark } from './Logo'
import { cx } from '../ui/primitives'

/** The synthetic-data statement, in one place for the footer and Loopy's note. */
const SYNTHETIC = 'All data shown is synthetic: a fictional bank’s contact centers with no real employees.'

/**
 * The footer's content: the logo, the synthetic-data statement and Gallup's notice (D67). The app's footer shows it on
 * every screen, and the Ask widget's expanded view (D165), which covers that footer, ends with it too.
 */
export function FooterContent() {
  const { meta } = useAuth()
  return (
    <>
      <Wordmark />
      {/* About 80 characters a line, the reading measure. */}
      <div className="mt-6 border-t border-line pt-6 text-sm leading-relaxed">
        <p className="max-w-xl text-pretty font-semibold text-ink">{SYNTHETIC}</p>
        <p className="mt-1 max-w-xl text-pretty">ImpactLoop reports at team level only, never claims proof of causation, and leaves decisions to people. {meta.gallupNotice}</p>
      </div>
    </>
  )
}

/** Loopy's full screen ends with this one 12 px note instead of the footer (X17): the synthetic-data statement and
 *  Gallup's notice, which Gallup content needs beside it (PRD, D67). */
export function FooterNote({ className }: { className?: string }) {
  const { meta } = useAuth()
  return <p className={cx('max-w-md text-pretty text-xs leading-normal text-muted', className)}>{SYNTHETIC} {meta.gallupNotice}</p>
}
