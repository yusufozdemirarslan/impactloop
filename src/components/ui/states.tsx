import type { ReactNode } from 'react'
import { AlertCircle, Inbox, Loader2 } from 'lucide-react'
import type { ApiError } from '../../lib/api'
import { Button, Container, cx } from './primitives'

/**
 * Loading state for a page or a card. A caller's `className` takes the place of the page's 64 px of vertical padding
 * (py-16), so it sets its own: in one class list, the style sheet's order would choose, and py-16 comes after the
 * smaller paddings there (K6).
 */
export function LoadingState({ label = 'Loading', className = 'py-16' }: { label?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cx('flex items-center gap-3 text-sm text-muted', className)}>
      <Loader2 className="h-5 w-5 animate-spin text-muted" aria-hidden />
      {label}…
    </div>
  )
}

/** Error state with a retry. */
export function ErrorState({ error, onRetry, className }: { error?: ApiError | Error; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cx('flex items-start gap-3 border-l-3 border-danger bg-canvas p-5', className)}>
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
      <div className="min-w-0 break-words">
        <p className="text-sm font-semibold text-ink">This could not be loaded</p>
        <p className="mt-1 text-sm text-ink-soft">{error?.message ?? 'Something went wrong. Try again.'}</p>
        {onRetry && (
          <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    </div>
  )
}

/** Empty state: says why it is empty and suggests a next step; `text` may go where the title and the action say it all (D193). */
export function EmptyState({ title, text, action, className }: { title: string; text?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-start gap-3 bg-surface p-6', className)}>
      <Inbox className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div className="min-w-0 break-words">
        <p className="text-balance text-sm font-semibold text-ink">{title}</p>
        {text && <p className="mt-1 max-w-xl text-pretty text-sm leading-relaxed text-ink-soft">{text}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  )
}

/**
 * The page header's shape while a page loads: a kicker, a title and a lede, in plain gray blocks at their real sizes
 * and places (PageHeader's spacing), so the page's start does not jump when its content arrives; the title block is two
 * lines tall on a phone and one from 640 px, and the lede block one short line, as ledes are one line or none (D193). A
 * detail page (`crumb`: Team results, an intervention) starts with its breadcrumb row, then its header 16 px lower.
 * Still, never pulsing, and hidden from screen readers, which hear the loading state's status line instead. Only for a
 * page whose header is part of what loads (Loadable's skeleton); a page that draws its header first keeps the plain
 * loading note under it.
 */
function PageSkeleton({ crumb }: { crumb: boolean }) {
  return (
    <div aria-hidden className={cx('pb-8', crumb ? 'pt-8' : 'pt-10')}>
      {crumb && (
        <div className="mb-4 flex h-6 items-center">
          <div className="h-3 w-40 bg-surface" />
        </div>
      )}
      <div className="h-3 w-24 bg-surface" />
      <div className={cx('h-17 w-3/4 max-w-xl bg-surface sm:h-10', crumb ? 'mt-2' : 'mt-3')} />
      <div className="mt-4 h-5 w-1/2 max-w-sm bg-surface" />
    </div>
  )
}

/**
 * Renders loading and error states for a useApi result, then the page. A page-level load (with a skeleton) holds 60% of
 * the screen's height, so the footer sits low on the screen, not mid-screen, until the page arrives; an inline one, such
 * as a tab's, does not.
 */
export function Loadable<T>({ state, label, skeleton = false, children }: { state: { data?: T; error?: ApiError; loading: boolean; reload: () => void }; label?: string; skeleton?: boolean | 'crumb'; children: (data: T) => ReactNode }) {
  const page = skeleton && 'min-h-[60vh]'
  if (state.error)
    return (
      <Container className={cx('py-10', page)}>
        <ErrorState error={state.error} onRetry={state.reload} className="max-w-2xl" />
      </Container>
    )
  if (state.loading && !state.data)
    return (
      <Container className={cx(page)}>
        {skeleton && <PageSkeleton crumb={skeleton === 'crumb'} />}
        {/* DESIGN's quiet note: a gray panel with one muted icon, as wide as the error state's box. Without a skeleton it
            keeps 32 px from what is above it, such as a row of tabs. */}
        <LoadingState label={label} className={cx('max-w-2xl bg-surface p-4', !skeleton && 'mt-8')} />
      </Container>
    )
  if (!state.data) return null
  return <>{children(state.data)}</>
}
