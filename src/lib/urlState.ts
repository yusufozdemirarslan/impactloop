// Filters, tabs and searches kept in the address (UX-07), by the rules Interventions set first: a change replaces the
// history entry, so trying filters adds no Back steps, and a default stays out of the address, so a plain link opens a
// screen as it always has. Back, Forward, a reload and a shared link then keep them. A change also keeps the scroll
// position, where ScrollRestoration would otherwise take the page to its top as it does for a new address.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router'

/** Writes query parameters in place, replacing the history entry; an empty value leaves its parameter out. */
export function useWriteParams() {
  const [, setParams] = useSearchParams()
  return useCallback(
    (changes: Record<string, string | null>) => {
      // Built on the live address: the router's copy can lag a render behind a quick second change.
      const now = new URLSearchParams(window.location.search)
      const next = new URLSearchParams(now)
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      if (next.toString() !== now.toString()) setParams(next, { replace: true, preventScrollReset: true })
    },
    [setParams],
  )
}

/**
 * One choice kept in the address (?key=value), such as a tab or a select. A value the screen does not offer, from an old
 * or edited link, reads as the default, which the address leaves out.
 */
export function useUrlChoice<T extends string>(key: string, fallback: T, allowed?: readonly T[]): [T, (value: T) => void] {
  const [params] = useSearchParams()
  const write = useWriteParams()
  const raw = params.get(key)
  const value = raw !== null && (!allowed || allowed.includes(raw as T)) ? (raw as T) : fallback
  const choose = useCallback((v: T) => write({ [key]: v === fallback ? null : v }), [write, key, fallback])
  return [value, choose]
}

/** How long typing pauses before a search reaches the address (UX-16). */
const SEARCH_PAUSE_MS = 300

/**
 * A typed search kept in the address (?key=). The box keeps its own text, since the router applies an address change a
 * moment later and a box bound to the address could drop keystrokes. The text reaches the address once typing pauses,
 * so typing redraws the page once (UX-16), and at once when the box loses focus, as when the reader follows a link, so
 * Back returns to the list with its search. A link, Back or Forward that changes the address while the list stays open
 * puts its search in the box, and a write still waiting then, or when the list closes, is dropped, so it never lands on
 * another address. Without `enabled` (a scope too small for a search) the box stays empty.
 */
export function useUrlSearch(key: string, enabled = true) {
  const [params] = useSearchParams()
  const write = useWriteParams()
  const location = useLocation()
  const navigation = useNavigationType()
  const [text, setText] = useState(() => (enabled ? (params.get(key) ?? '') : ''))
  const waiting = useRef<{ timer: number; text: string } | null>(null)
  const drop = useCallback(() => {
    if (waiting.current) window.clearTimeout(waiting.current.timer)
    waiting.current = null
  }, [])
  useEffect(() => {
    // The box's own writes replace the history entry; any other change of address brings its search.
    if (navigation === 'REPLACE') return
    drop()
    setText(enabled ? (new URLSearchParams(location.search).get(key) ?? '') : '')
  }, [location.key, location.search, navigation, enabled, key, drop])
  useEffect(() => drop, [drop])
  const type = (v: string) => {
    setText(v)
    drop()
    const timer = window.setTimeout(() => {
      waiting.current = null
      write({ [key]: v.trim() })
    }, SEARCH_PAUSE_MS)
    waiting.current = { timer, text: v }
  }
  /** Writes a search still waiting now: the box has lost focus, as it does when the reader follows a link. */
  const flush = () => {
    const w = waiting.current
    if (!w) return
    drop()
    write({ [key]: w.text.trim() })
  }
  /** Empties the box with nothing waiting; the caller clears the address, with any other filters. */
  const clear = () => {
    drop()
    setText('')
  }
  return { text, type, flush, clear }
}
