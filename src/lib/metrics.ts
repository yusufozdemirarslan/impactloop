// Success-metric events (R-11). Fire and forget: a lost event never shows an error, toasts or redirects.
import { useCallback, useEffect, useRef } from 'react'
import type { ClientMetricEvent, Device } from '../types'

/** Phone below the layout's sm breakpoint (40rem, so 640 px at the default text size), desktop otherwise. */
export const deviceKind = (): Device => (window.matchMedia('(min-width: 40rem)').matches ? 'desktop' : 'phone')

let paused = false
/** Signing out or switching role pauses events until the page reloads: the visit has ended, or the role has changed. */
export function pauseTracking(on: boolean) {
  paused = on
}

/**
 * Sends one event. Not through api(): a failure here must never redirect, toast or block the user. Events go out while
 * the app runs (a page opens, a filter changes, or the app moves to another page with a change still settling), never
 * as the document unloads, so a plain request is enough (no keepalive).
 */
export function track(event: ClientMetricEvent) {
  if (paused) return
  // Low priority: a metric never holds up the data the screen is waiting for.
  void fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event), credentials: 'same-origin', priority: 'low' }).catch(() => undefined)
}

/**
 * Sends an event when it changes (null sends nothing), once per component: re-renders, reloads and Strict Mode's second
 * run do not repeat it. With settleMs, a change goes out only once it has held that long, so stepping through views
 * sends only the one the page settles on (UX-21); a change still settling when the component goes, such as a view
 * picked just before opening an intervention, goes out then.
 */
export function useTrack(event: ClientMetricEvent | null, { settleMs = 0 }: { settleMs?: number } = {}) {
  const key = event ? JSON.stringify(event) : null
  const sent = useRef<string | null>(null)
  const pending = useRef<string | null>(null)
  const send = useCallback((k: string) => {
    pending.current = null
    sent.current = k
    track(JSON.parse(k) as ClientMetricEvent)
  }, [])
  useEffect(() => {
    pending.current = null
    if (!key || key === sent.current) return
    if (!settleMs) return void send(key)
    pending.current = key
    const timer = window.setTimeout(() => send(key), settleMs)
    return () => window.clearTimeout(timer)
  }, [key, settleMs, send])
  // Strict Mode's rehearsal unmounts and remounts at once, so only a component still gone a moment later sends what was settling.
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      queueMicrotask(() => {
        if (!mounted.current && pending.current) send(pending.current)
      })
    }
  }, [send])
}
