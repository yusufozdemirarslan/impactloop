import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { Info, X } from 'lucide-react'

const Ctx = createContext<(message?: string) => void>(() => {})

/** Small "Demo only" toast used by every button and form that would change data. */
export function DemoNoticeProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const show = useCallback((message?: string) => {
    setMsg(message ?? 'This prototype runs on static, synthetic data, so nothing is saved.')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(null), 4200)
  }, [])
  return (
    <Ctx.Provider value={show}>
      {children}
      <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
        {msg && (
          <div role="status" className="pointer-events-auto flex max-w-lg items-start gap-3 rounded-md bg-utility px-4 py-3 text-sm text-on-dark shadow-pop">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
            <p>
              <span className="font-semibold">Demo only.</span> {msg}
            </p>
            <button onClick={() => setMsg(null)} className="ml-2 text-on-dark-muted hover:text-on-dark" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}

export const useDemoNotice = () => useContext(Ctx)
