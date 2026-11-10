// Unsaved changes (UX-03): leaving a page while an editor holds input that is not saved asks first, with the browser's
// own confirm dialog. One guard covers a page change inside the app (a link, Back or Forward), reload and closing the tab,
// and the full page loads the app starts itself (a role switch, Sign out).
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { useBlocker, type BlockerFunction } from 'react-router'

/** The question before a page change would drop unsaved input. */
export const LEAVE_MESSAGE = 'Leave this page? Changes you have not saved will be lost.'

/**
 * Where an editor lives. A page's editors go with the page, so a page change asks. The Ask widget (D165) stays open
 * across page changes, so its editors (a flag's reason) ask only when they would really be lost: on a full page load
 * (reload, closing the tab, a role switch, Sign out) and when the widget opens another conversation in their place.
 */
export type UnsavedScope = 'page' | 'widget'
const Scope = createContext<UnsavedScope>('page')
/** Marks the editors inside it as the Ask widget's. */
export const UnsavedScopeProvider = Scope.Provider

/** Editors holding unsaved input right now, by where they live. */
const held: Record<UnsavedScope, number> = { page: 0, widget: 0 }
const holding = () => held.page + held.widget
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
function hold(scope: UnsavedScope) {
  if (holding() === 0) window.addEventListener('beforeunload', askOnUnload)
  held[scope] += 1
  let released = false
  return () => {
    if (released) return
    released = true
    held[scope] -= 1
    if (holding() === 0) window.removeEventListener('beforeunload', askOnUnload)
  }
}

/**
 * Marks an editor as holding unsaved input while `dirty` is true: from its first change until it is saved, cancelled or
 * closed. A form changed back to what it opened with is not dirty.
 */
export function useUnsavedChanges(dirty: boolean) {
  const scope = useContext(Scope)
  useEffect(() => (dirty ? hold(scope) : undefined), [dirty, scope])
}

/**
 * Asks before a full page load the app starts itself after a call to the server (a role switch, Sign out). True when
 * nothing is unsaved or the reader chose to leave. Leaving switches the browser's own unload question off, which would
 * otherwise ask a second time, after the server had already switched the role or signed out.
 */
export function confirmLeave() {
  if (holding() > 0 && !window.confirm(LEAVE_MESSAGE)) return false
  leaving = true
  return true
}

/**
 * Asks before the Ask widget replaces what holds its editors' input (another conversation, New conversation), as a page
 * change asks for a page's editors: true when nothing in the widget is unsaved or the reader chose to go on. The page
 * stays, so reload and closing the tab still ask afterwards.
 */
export function confirmWidgetDiscard() {
  return held.widget === 0 || window.confirm(LEAVE_MESSAGE)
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

/**
 * A page change inside the app asks only while a page's editor holds unsaved input, and only when the next address is
 * another page, or the same page with fields in router state, which open its form afresh (Loopy's Edit in the form on the
 * Log page, F9), or with a panel to open (?panel=, P1), which replaces the entry page's open panel. An address that only
 * filters what a page shows (a filter, a tab, a search) stays on the page and never asks, and the Ask widget's editors
 * stay open across page changes, so they never make a page change ask.
 */
const leavesUnsaved: BlockerFunction = ({ currentLocation, nextLocation }) =>
  held.page > 0 && (currentLocation.pathname !== nextLocation.pathname || nextLocation.state != null || new URLSearchParams(nextLocation.search).has('panel'))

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
