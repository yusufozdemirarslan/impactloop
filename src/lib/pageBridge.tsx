// The page bridge (F10): the page in view lends Loopy typed handlers that fill its form and never write. There is no Save,
// Confirm, Approve or Record handler, and a name not listed here is refused, so the page's own Save stays the only way
// such a form saves (B3). Loopy fills only on purpose: a card's Put these in the form, then a sentence typed beside it.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LogFormState } from '../../shared/api'

/** A log card's fields as its Edit in the form carries them: the Log link's address and its router state (F9). */
export interface LogFill {
  form: string
  state?: LogFormState
}
export interface PageHandlers {
  /** Fills the open Log form with a card's fields: the fields it filled, or null when the reader kept what they had entered. */
  fillLog(fill: LogFill): string[] | null
  /** A follow-up sentence for the filled Log form, read by the no-store fill with the form's current values only: what Loopy says it changed. */
  refineLog(sentence: string): Promise<string>
}
type Name = keyof PageHandlers
/** Every handler a page may lend Loopy. Each one fills; none saves. */
export const PAGE_HANDLERS: readonly string[] = ['fillLog', 'refineLog'] satisfies Name[]

/** The handlers lent now; `changed` hears every handler lent or taken back. */
export function pageRegistry(changed: () => void) {
  const handlers: Partial<PageHandlers> = {}
  return {
    handlers,
    register<N extends Name>(name: N, fn: PageHandlers[N]) {
      if (!PAGE_HANDLERS.includes(name)) throw new Error(`No page handler is named ${name}.`)
      handlers[name] = fn
      changed()
      return () => {
        if (handlers[name] !== fn) return
        delete handlers[name]
        changed()
      }
    },
  }
}

type Registry = ReturnType<typeof pageRegistry>
const Bridge = createContext<{ registry: Registry; handlers: Partial<PageHandlers> } | null>(null)

/** Holds the bridge for the shell: the page in main lends, Loopy calls. */
export function PageBridgeProvider({ children }: { children: ReactNode }) {
  const [handlers, setHandlers] = useState<Partial<PageHandlers>>({})
  const [registry] = useState(() => {
    const r = pageRegistry(() => setHandlers({ ...r.handlers }))
    return r
  })
  const value = useMemo(() => ({ registry, handlers }), [registry, handlers])
  return <Bridge.Provider value={value}>{children}</Bridge.Provider>
}

/** What the page in view lends Loopy now. */
export const usePageHandlers = (): Partial<PageHandlers> => useContext(Bridge)?.handlers ?? {}

/** Lends Loopy `fn` while the calling component shows; a call always reaches its latest render. */
export function usePageHandler<N extends Name>(name: N, fn: PageHandlers[N]) {
  const registry = useContext(Bridge)?.registry
  const latest = useRef(fn)
  useLayoutEffect(() => {
    latest.current = fn
  })
  useEffect(() => registry?.register(name, ((arg: never) => (latest.current as (a: never) => unknown)(arg)) as PageHandlers[N]), [registry, name])
}
