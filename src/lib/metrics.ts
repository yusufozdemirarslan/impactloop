// Success-metric events (R-11). Fire and forget: a lost event never shows an error, toasts or redirects.
import { useEffect, useRef } from 'react'
import type { ClientMetricEvent, Device } from '../types'

/** Phone below the layout's sm breakpoint (40rem, so 640 px at the default text size), desktop otherwise. */
export const deviceKind = (): Device => (window.matchMedia('(min-width: 40rem)').matches ? 'desktop' : 'phone')

let paused = false
/** Signing out or switching role pauses events until the page reloads: the visit has ended, or the role has changed. */
export function pauseTracking(on: boolean) {
  paused = on
}

/**
 * Sends one event. Not through api(): a failure here must never redirect, toast or block the user. Events go out when
 * a page opens or a filter changes, never as the page unloads, so a plain request is enough (no keepalive).
 */
export function track(event: ClientMetricEvent) {
  if (paused) return
  void fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event), credentials: 'same-origin' }).catch(() => undefined)
}

/** Sends an event when it changes (null sends nothing), once per component: re-renders, reloads and Strict Mode's second run do not repeat it. */
export function useTrack(event: ClientMetricEvent | null) {
  const key = event ? JSON.stringify(event) : null
  const last = useRef<string | null>(null)
  useEffect(() => {
    if (!key || key === last.current) return
    last.current = key
    track(JSON.parse(key) as ClientMetricEvent)
  }, [key])
}
