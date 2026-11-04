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
 * Takes each named parameter the screen reads as its default out of the address, in place (B24): a value the screen does
 * not offer, from an old or edited link, or the default itself. The address then names only what the screen shows, so a
 * link shared later never carries a value that showed nothing beside the filters chosen since.
 */
export function useDefaultsLeftOut(atDefault: Record<string, boolean>) {
  const [params] = useSearchParams()
  const write = useWriteParams()
  const drop = Object.keys(atDefault)
    .filter((key) => atDefault[key] && params.has(key))
    .join(' ')
  // Checked again after every change of address, since another part of the page may have written it meanwhile.
  const search = params.toString()
  useEffect(() => {
    if (drop) write(Object.fromEntries(drop.split(' ').map((key) => [key, null])))
  }, [drop, search, write])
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
  useDefaultsLeftOut({ [key]: value === fallback })
  const choose = useCallback((v: T) => write({ [key]: v === fallback ? null : v }), [write, key, fallback])
  return [value, choose]
}

/**
 * What a select kept in the address shows (N2). A choice writes the address at once, but the router draws the new address
 * a moment later, in a transition, and until then a select bound to it would go back to its previous value. It shows the
 * value chosen instead, while the select still offers it, until the router draws any address after the choice: the one
 * the choice wrote, which holds it, or one that Back, Forward or a link brought, which wins. From then on it shows
 * `value`, the screen's reading of the address, where a value the screen does not offer reads as its default (B24).
 */
export function useShownChoice(value: string, offered: readonly string[]): [string, (chosen: string) => void] {
  const { key } = useLocation()
  const [chosen, setChosen] = useState<{ value: string; at: string } | null>(null)
  // The router has drawn another address since the choice.
  if (chosen && chosen.at !== key) setChosen(null)
  const shown = chosen?.at === key && offered.includes(chosen.value) ? chosen.value : value
  const choose = useCallback((v: string) => setChosen({ value: v, at: key }), [key])
  return [shown, choose]
}

/** How long typing pauses before a search reaches the address (UX-16). */
const SEARCH_PAUSE_MS = 300

/**
 * A typed search kept in the address (?key=). The box keeps its own text, since the router applies an address change a
 * moment later and a box bound to the address could drop keystrokes. The text reaches the address once typing pauses,
 * so typing redraws the page once (UX-16), and at once when the box loses focus, as when the reader follows a link, so
 * Back returns to the list with its search. A link, Back or Forward that changes the address while the list stays open
 * puts its search in the box, and a write still waiting then, or when the list closes, is dropped, so it never lands on
 * another address. Without `enabled` (a scope too small for a search) the box stays empty, and a search in the address
 * leaves it, as an empty one does.
 */
export function useUrlSearch(key: string, enabled = true) {
  const [params] = useSearchParams()
  const write = useWriteParams()
  const location = useLocation()
  const navigation = useNavigationType()
  const [text, setText] = useState(() => (enabled ? (params.get(key) ?? '') : ''))
  useDefaultsLeftOut({ [key]: !enabled || !params.get(key)?.trim() })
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
