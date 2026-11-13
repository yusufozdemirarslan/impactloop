import { useAuth } from './AuthContext'
import { Wordmark } from './Logo'
import { cx } from '../ui/primitives'

/** The synthetic-data statement, in one place for the footer and Loopy's note. */
const SYNTHETIC = 'All data shown is synthetic: a fictional bank’s contact centers with no real employees.'

/**
 * The footer's content: the logo, then one statement, the synthetic-data sentence and Gallup's notice (D67, D193); from
 * lg the logo sits beside it. The app's footer shows it on every screen, and the Ask widget's expanded view (D165), which
 * covers that footer, ends with it too.
 */
export function FooterContent() {
  const { meta } = useAuth()
  return (
    <div className="lg:flex lg:items-start lg:gap-16">
      <Wordmark />
      {/* About 80 characters a line, the reading measure. The synthetic sentence keeps an element of its own, so it is
          found as one. */}
      <p className="mt-6 max-w-xl text-pretty text-sm leading-relaxed lg:mt-0">
        <span className="font-semibold text-ink">{SYNTHETIC}</span> {meta.gallupNotice}
      </p>
    </div>
  )
}

/** Loopy's full screen ends with this one 12 px note instead of the footer (X17): the synthetic-data statement and
 *  Gallup's notice, which Gallup content needs beside it (PRD, D67). */
export function FooterNote({ className }: { className?: string }) {
  const { meta } = useAuth()
  return <p className={cx('max-w-md text-pretty text-xs leading-normal text-muted', className)}>{SYNTHETIC} {meta.gallupNotice}</p>
}
