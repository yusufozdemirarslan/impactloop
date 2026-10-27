import type { ReactNode } from 'react'
import { AlertCircle, Inbox, Loader2 } from 'lucide-react'
import type { ApiError } from '../../lib/api'
import { Button, Container, cx } from './primitives'

/** Loading state for a page or a card. */
export function LoadingState({ label = 'Loading', className }: { label?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cx('flex items-center gap-3 py-16 text-sm text-muted', className)}>
      <Loader2 className="h-5 w-5 animate-spin text-brand-strong" aria-hidden />
      {label}…
    </div>
  )
}

/** Error state with a retry. */
export function ErrorState({ error, onRetry, className }: { error?: ApiError | Error; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cx('flex items-start gap-3 rounded-sm border border-danger-tint bg-canvas p-5', className)}>
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
      <div>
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

/** Empty state: says why it is empty and suggests a next step. */
export function EmptyState({ title, text, action, className }: { title: string; text: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-start gap-3 rounded-sm border border-dashed border-line-strong bg-surface-raised p-6', className)}>
      <Inbox className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-ink">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">{text}</p>
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  )
}

/** Renders loading and error states for a useApi result, then the page. */
export function Loadable<T>({ state, label, children }: { state: { data?: T; error?: ApiError; loading: boolean; reload: () => void }; label?: string; children: (data: T) => ReactNode }) {
  if (state.error)
    return (
      <Container className="py-10">
        <ErrorState error={state.error} onRetry={state.reload} />
      </Container>
    )
  if (state.loading && !state.data)
    return (
      <Container>
        <LoadingState label={label} />
      </Container>
    )
  if (!state.data) return null
  return <>{children(state.data)}</>
}
