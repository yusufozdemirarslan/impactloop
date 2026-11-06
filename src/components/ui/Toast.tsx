import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'
import { cx } from './primitives'

export type ToastTone = 'success' | 'error'
type Show = (message: string, tone?: ToastTone) => void
const Ctx = createContext<Show>(() => {})

/** How long a toast stays, unless dismissed sooner. */
const TOAST_MS = 5000

/** One toast as the reader sees it: navy, with a mint check or a pale red alert, and Dismiss. */
export function ToastCard({ message, tone, onDismiss, edged = false }: { message: string; tone: ToastTone; onDismiss: () => void; edged?: boolean }) {
  return (
    // Edged with the page's white where it hangs under the Ask window's navy bar, so the two never read as one shape.
    <div role="status" className={cx('pointer-events-auto flex max-w-lg items-start gap-3 rounded-md bg-utility px-4 py-3 text-sm text-on-dark shadow-pop', edged && 'ring-2 ring-canvas')}>
      {tone === 'error' ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger-tint" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent-on-dark" aria-hidden />}
      <p className="min-w-0 break-words">{message}</p>
      <button onClick={onDismiss} className="-m-1 ml-1 rounded-sm p-1 text-on-dark-muted hover:text-on-dark focus-visible:outline-focus-on-dark active:text-on-dark" aria-label="Dismiss">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

/** One toast at a time, replaced by the next and gone after TOAST_MS. */
function useToastState() {
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const show = useCallback<Show>((message, tone = 'success') => {
    setToast({ message, tone })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(null), TOAST_MS)
  }, [])
  const dismiss = useCallback(() => setToast(null), [])
  return { toast, show, dismiss }
}

// The side the Ask widget's compact window takes while it is open (D165). Where the window is wide enough for both, the
// app's toast moves to the other side, so it never sits half over the window.
let avoid: 'left' | 'right' | null = null
const avoidListeners = new Set<() => void>()
/** Called by the Ask widget: the side its compact window takes, or null while it is closed or covers the page. */
export function setToastAvoid(side: 'left' | 'right' | null) {
  if (avoid === side) return
  avoid = side
  for (const listener of avoidListeners) listener()
}
const subscribeAvoid = (listener: () => void) => {
  avoidListeners.add(listener)
  return () => avoidListeners.delete(listener)
}

/** Small confirmation or error message after an action. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { toast, show, dismiss } = useToastState()
  const side = useSyncExternalStore(subscribeAvoid, () => avoid)
  return (
    <Ctx.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className={cx(
          'no-print pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4',
          side === 'right' && 'min-[62.5rem]:justify-start min-[62.5rem]:pl-6',
          side === 'left' && 'min-[62.5rem]:justify-end min-[62.5rem]:pr-6',
        )}
      >
        {toast && <ToastCard message={toast.message} tone={toast.tone} onDismiss={dismiss} />}
      </div>
    </Ctx.Provider>
  )
}

/**
 * Toasts raised inside a part of the app that shows them itself (the Ask widget, D165, where the app's toast at the
 * bottom of the window would cover its question box): the same messages, look and timing, drawn where `outlet` says.
 * While `forward` is on (the widget is closed), they go to the app's toast instead, so none is lost unseen.
 */
export function ToastScope({ forward = false, children }: { forward?: boolean; children: (outlet: ReactNode) => ReactNode }) {
  const outer = useContext(Ctx)
  const { toast, show, dismiss } = useToastState()
  const forwarding = useRef(forward)
  forwarding.current = forward
  const scoped = useCallback<Show>((message, tone) => (forwarding.current ? outer(message, tone) : show(message, tone)), [outer, show])
  // A toast still showing when the widget closes goes with it.
  useEffect(() => {
    if (forward) dismiss()
  }, [forward, dismiss])
  const outlet = (
    <div aria-live="polite" className="no-print">
      {toast && <ToastCard message={toast.message} tone={toast.tone} onDismiss={dismiss} edged />}
    </div>
  )
  return <Ctx.Provider value={scoped}>{children(outlet)}</Ctx.Provider>
}

export const useToast = () => useContext(Ctx)
