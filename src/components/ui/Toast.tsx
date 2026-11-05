import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'

type Tone = 'success' | 'error'
const Ctx = createContext<(message: string, tone?: Tone) => void>(() => {})

/** Small confirmation or error message after an action. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; tone: Tone } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const show = useCallback((message: string, tone: Tone = 'success') => {
    setToast({ message, tone })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(null), 5000)
  }, [])
  return (
    <Ctx.Provider value={show}>
      {children}
      <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
        {toast && (
          <div role="status" className="pointer-events-auto flex max-w-lg items-start gap-3 rounded-md bg-utility px-4 py-3 text-sm text-on-dark shadow-pop">
            {toast.tone === 'error' ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger-tint" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent-on-dark" aria-hidden />}
            <p className="min-w-0 break-words">{toast.message}</p>
            <button onClick={() => setToast(null)} className="-m-1 ml-1 rounded-sm p-1 text-on-dark-muted hover:text-on-dark focus-visible:outline-focus-on-dark active:text-on-dark" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}

export const useToast = () => useContext(Ctx)
