// Unsaved changes (UX-03): leaving a page while an editor holds input that is not saved asks first, with the browser's
// own confirm dialog. One guard covers a page change inside the app (a link, Back or Forward), reload and closing the tab,
// and the full page loads the app starts itself (a role switch, Sign out).
import { useEffect, type ReactNode } from 'react'
import { useBlocker, type BlockerFunction, type Location } from 'react-router'

/** The question before a page change would drop unsaved input. */
export const LEAVE_MESSAGE = 'Leave this page? Changes you have not saved will be lost.'

/** Editors holding unsaved input right now. */
let held = 0
/** Set once the reader has chosen to leave through a full page load the app starts itself (confirmLeave). */
let leaving = false

/** Reload, closing the tab and any other full page load ask through the browser's own question, in its own words. */
function askOnUnload(e: BeforeUnloadEvent) {
  if (leaving) return
  e.preventDefault()
  // Older browsers ask only when returnValue is set.
  e.returnValue = true
}

/** Counts one editor as holding unsaved input until the returned function runs; the unload question is on only meanwhile. */
function hold() {
  if (held++ === 0) window.addEventListener('beforeunload', askOnUnload)
  let released = false
  return () => {
    if (released) return
    released = true
    if (--held === 0) window.removeEventListener('beforeunload', askOnUnload)
  }
}

/**
 * Marks an editor as holding unsaved input while `dirty` is true: from its first change until it is saved, cancelled or
 * closed. A form changed back to what it opened with is not dirty.
 */
export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => (dirty ? hold() : undefined), [dirty])
}

/**
 * Asks before a full page load the app starts itself after a call to the server (a role switch, Sign out). True when
 * nothing is unsaved or the reader chose to leave. Leaving switches the browser's own unload question off, which would
 * otherwise ask a second time, after the server had already switched the role or signed out.
 */
export function confirmLeave() {
  if (held > 0 && !window.confirm(LEAVE_MESSAGE)) return false
  leaving = true
  return true
}

/** The page stays after all (the server refused a role switch): reload and closing the tab ask again. */
export function cancelLeave() {
  leaving = false
}

/** A full page load the app starts with nothing to ask: the page is out of date with the server (K12, AuthContext.tsx). */
export function leaveWithoutAsking() {
  leaving = true
}

// Back and Forward can bring a page back from the browser's back-forward cache as it was when the reader left it. It is
// open again, so reload and closing the tab ask again while an editor still holds input (K8).
window.addEventListener('pageshow', (e) => {
  if (e.persisted) leaving = false
})

/** Whether a new address on the page's own path shows something else, from the page on screen whose address says. */
type ShowsOther = (current: Location, next: Location) => boolean
let showsOther: ShowsOther | null = null

/**
 * For a page whose address names what it shows (Ask's open conversation, ?c=, UX-07): `shows` tells whether a new
 * address on the same path shows something else, which drops an editor's input as leaving the page does, so the guard
 * asks then too. It holds while the page is on screen; keep it one function (useCallback).
 */
export function useAddressShows(shows: ShowsOther) {
  useEffect(() => {
    showsOther = shows
    return () => {
      if (showsOther === shows) showsOther = null
    }
  }, [shows])
}

/**
 * A page change inside the app asks only while an editor holds unsaved input, and only when the next address shows
 * something else: another page, or on Ask another conversation (useAddressShows). An address that only filters what a
 * page shows (a filter, a tab, a search) stays on the page and never asks.
 */
const leavesUnsaved: BlockerFunction = ({ currentLocation, nextLocation }) =>
  held > 0 && (currentLocation.pathname !== nextLocation.pathname || !!showsOther?.(currentLocation, nextLocation))

/**
 * The app's one navigation blocker (the router supports one at a time). A link, Back or Forward away from unsaved input
 * waits for the browser's confirm: OK goes on, Cancel stays on the page as it was.
 */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const blocker = useBlocker(leavesUnsaved)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(LEAVE_MESSAGE)) blocker.proceed()
    else blocker.reset()
  }, [blocker])
  return children
}
