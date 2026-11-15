// The Ask widget (D165): Ask in a floating window instead of a page of its own. A navy launcher with ImpactLoop's symbol
// sits at the bottom right of every screen of the roles that ask (HR business partner, people manager); it can be dragged
// to either side and up or down. It opens a compact window, which can be expanded to cover the page with everything the Ask
// page showed. On phones, short windows and at high zoom it opens full screen instead. The conversation (AskChat) is
// mounted once and kept, so it survives closing, the switch between views and page changes. The widget never changes the
// address: /ask and its old links open it.
import { Component, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react'
import { Link, useLocation } from 'react-router'
import { ArrowDown, ArrowLeftToLine, ArrowRightToLine, ArrowUp, CircleHelp, Maximize2, Minimize2, Move, RotateCcw, X } from 'lucide-react'
import { useAuth } from '../layout/AuthContext'
import { FooterContent, FooterNote } from '../layout/FooterContent'
import { FLAT_SYMBOL_SRC, SYMBOL_SRC } from '../layout/Logo'
import { Button, cx, Eyebrow } from '../ui/primitives'
import { setToastAvoid, ToastScope } from '../ui/Toast'
import { useDemoBar } from '../../lib/demoBar'
import { useMediaQuery } from '../../lib/media'
import { UnsavedScopeProvider } from '../../lib/unsaved'
import { AskChat, type AskChatHandle, type AskRequest, type AskView } from './AskChat'
import { readAskAddress, type AskAddress } from './address'

/** The compact window needs this much room. Anything smaller (phones, landscape phones, 200 % zoom) opens full screen. */
const ROOMY = '(min-width: 40rem) and (min-height: 37.5rem)'
/** From this width the page beside the compact window stays readable, so a link inside the window leaves it open. */
const WIDE = '(min-width: 64rem)'
/** The launcher's diameter, and its distance from the window's edges (16 px on phones). */
const LAUNCHER = 60
const EDGE = 24
const EDGE_PHONE = 16
/** How far Move up and Move down step. */
const STEP = 96
/** The gap kept below the page's header (the demo bar or its tab, and the sticky nav: --chrome-top). */
const GAP = 24
/** The compact window's tallest, a chat window's height, and the shortest it gets when the launcher sits high (both in px). */
const WINDOW_MAX = 640
const WINDOW_MIN = 440

type Side = 'left' | 'right'
/** Where the launcher sits: a side, and its distance from the bottom of the window. */
interface Placement {
  side: Side
  bottom: number
}
type Shown = 'closed' | AskView

const placementKey = (userId: number) => `impactloop.ask.launcher.${userId}`

function readPlacement(userId: number): Placement | null {
  try {
    const raw = JSON.parse(window.localStorage.getItem(placementKey(userId)) ?? 'null') as Partial<Placement> | null
    if (raw && (raw.side === 'left' || raw.side === 'right') && typeof raw.bottom === 'number' && Number.isFinite(raw.bottom)) return { side: raw.side, bottom: raw.bottom }
  } catch {
    // Storage blocked or garbled: the launcher keeps its default place.
  }
  return null
}

function savePlacement(userId: number, placement: Placement | null) {
  try {
    if (placement) window.localStorage.setItem(placementKey(userId), JSON.stringify(placement))
    else window.localStorage.removeItem(placementKey(userId))
  } catch {
    // Storage blocked: the place holds until the page reloads.
  }
}

/** The bottom of the page's header at the top of the page (the utility bar and the sticky nav), as AppShell measures it. */
const chromeTop = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chrome-top')) || 90
/** The highest the launcher's bottom edge may sit: its top stays a gap below the header. */
const maxBottom = () => window.innerHeight - chromeTop() - GAP - LAUNCHER
/** The highest the compact window's bottom edge can go, at its shortest: Move up stops there, where the window stops. */
const windowTopBottom = (edge: number) => {
  const room = window.innerHeight - chromeTop() - GAP
  return room - Math.min(WINDOW_MIN, room - edge)
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
/** Whether a select's list is open (the :open state, where the browser knows it). */
function pickerOpen(t: EventTarget | null) {
  if (!(t instanceof HTMLSelectElement)) return false
  try {
    return t.matches(':open')
  } catch {
    return false
  }
}
/** The views that read as a chat (D168): the small window, and the full screen on a phone. */
const isChat = (view: AskView, phone: boolean) => view === 'compact' || (view === 'full' && phone)

/** Focus on the page's title, as after a page change (A11Y-01): the title holds focus only until it loses it. */
function focusPageTitle() {
  const title = document.querySelector<HTMLElement>('main h1')
  if (!title) return
  if (!title.hasAttribute('tabindex')) {
    title.setAttribute('tabindex', '-1')
    title.addEventListener('blur', () => title.removeAttribute('tabindex'), { once: true })
  }
  title.focus({ preventScroll: true })
}

/** What the rest of the app reads: AppShell for inert, the title, the Log shortcut and the footer; /ask to open it. */
export interface AskWidgetState {
  /** Open in any view. */
  open: boolean
  /** Covering the page (expanded, or full screen): the page is inert and its scroll locked meanwhile. */
  covering: boolean
  /** Opens Ask as an /ask address asks (expanded, full screen on small screens), on the page the address is replaced with. */
  openFromAddress(address: AskAddress, at: string): void
  /** The compact window shows beside the page, from 1024 px: where Loopy may fill the page's form (B3). */
  beside: boolean
  /** The side the docked window takes, which the page keeps clear of (F17), or null. */
  dock: Side | null
  /** Docks the compact window beside the page in view, until it closes, expands or the page changes (F17). */
  dockBeside(): void
}
const PublicContext = createContext<AskWidgetState | null>(null)
/** The Ask widget's state, or null for roles that do not ask. */
export const useAskWidget = () => useContext(PublicContext)

interface Internal {
  shown: Shown
  /** What the window draws: what shows, or, for the moment its close runs (D199), the view that just closed. */
  drawn: Shown
  lastView: AskView
  roomy: boolean
  wide: boolean
  /** Under 640 px wide: the full screen is a phone's, which reads as a chat (D168). */
  phone: boolean
  edge: number
  placement: Placement
  moved: boolean
  mounted: boolean
  /** Counts the times the window failed to draw, so it starts afresh on the next opening. */
  failures: number
  visit: number
  request: AskRequest | null
  unread: boolean
  fullBox: { top: number; height: number } | null
  /** Back to Loopy shows (F17). */
  resumable: boolean
  launcherRef: RefObject<HTMLButtonElement | null>
  dialogRef: RefObject<HTMLDivElement | null>
  scrollerRef: RefObject<HTMLDivElement | null>
  chatRef: RefObject<AskChatHandle | null>
  openFromLauncher(): void
  resume(): void
  close(focusLauncher: boolean): void
  toggleExpanded(): void
  move(next: Placement | null): void
  markAnswer(): void
  reset(): void
  noteInside(inside: boolean): void
  noteScroll(): void
  onDialogClick(e: ReactMouseEvent): void
}
const InternalContext = createContext<Internal | null>(null)

/** Holds the widget's state for the whole shell. For roles that do not ask it does nothing and shows nothing. */
export function AskWidgetProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const roomy = useMediaQuery(ROOMY)
  const wide = useMediaQuery(WIDE)
  const phone = !useMediaQuery('(min-width: 40rem)')
  const coarse = useMediaQuery('(pointer: coarse)')
  const edge = phone ? EDGE_PHONE : EDGE

  // The view the reader chose. Covering views belong to the page they opened on (coverAt): a page change collapses the
  // expanded view to compact and closes the full-screen one, in the same render as the new page, so the new page's
  // title takes focus (A11Y-01). An /ask address opens on the page it is replaced with (pendingAt), once that shows.
  const [view, setView] = useState<'closed' | 'compact' | 'expanded'>('closed')
  const [coverAt, setCoverAt] = useState<string | null>(null)
  const [pendingAt, setPendingAt] = useState<string | null>(null)
  // The conversation mounts on the first open and then stays (Ask's reads start only when someone opens it).
  const [mounted, setMounted] = useState(false)
  const [visit, setVisit] = useState(0)
  const [request, setRequest] = useState<AskRequest | null>(null)
  const requests = useRef(0)
  const [stored, setStored] = useState<Placement | null>(() => (enabled ? readPlacement(user.id) : null))
  const [unread, setUnread] = useState(false)
  const placement: Placement = stored ?? { side: 'right', bottom: edge }
  // Below 1024 px a link in the compact window to another page closes it once that page shows (leaveFrom is the page it
  // was followed from), never before: a leave the reader cancels keeps the window and the link's focus.
  const [leaveFrom, setLeaveFrom] = useState<string | null>(null)
  const leaving = useRef<string | null>(null)
  leaving.current = leaveFrom
  // The window failed to draw: it closes, and the next opening draws it afresh (WidgetBoundary's key).
  const [failures, setFailures] = useState(0)
  // F17: the page Loopy filled a form on, which the docked window keeps beside it (B3).
  const [dockAt, setDockAt] = useState<string | null>(null)
  // F17: below 1024 px, the page whose showing closed the window offers Back to Loopy, until Loopy opens or the page changes.
  const [resumeAt, setResumeAt] = useState<string | null>(null)

  const launcherRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const chatRef = useRef<AskChatHandle>(null)
  // Where focus goes once the widget shows, and whether it returns to the launcher once it closes.
  const focusNext = useRef<'box' | 'dialog' | null>(null)
  const focusLauncherNext = useRef(false)
  // A link to the page underneath closed the full screen: the page's title takes focus, as after a page change.
  const focusTitleNext = useRef(false)
  // Whether focus is in the widget, and whether the last press was: for a crossing to full screen and for Escape.
  const inside = useRef(false)
  const pressedInside = useRef(false)
  // The reader's place: the turn at the top of the view and its offset, kept as they scroll, so a switch between views
  // (which reflows the conversation between one and two columns) shows the same place.
  const anchor = useRef<{ el: Element; offset: number } | null>(null)
  // Noted once a frame at most, after the scroll: the measuring reads layout.
  const noting = useRef(0)
  const noteScroll = () => {
    if (noting.current) return
    noting.current = requestAnimationFrame(() => {
      noting.current = 0
      const box = scrollerRef.current
      if (!box || box.closest('[hidden]')) return
      const top = box.getBoundingClientRect().top
      const turn = [...box.querySelectorAll('section[aria-label="Conversation"] article')].find((a) => a.getBoundingClientRect().bottom > top + 1)
      anchor.current = turn ? { el: turn, offset: turn.getBoundingClientRect().top - top } : null
    })
  }
  useEffect(() => () => cancelAnimationFrame(noting.current), [])
  const roomyBefore = useRef(roomy)

  const pending = pendingAt !== null && pendingAt !== pathname
  // A compact window open when the window becomes too small for it goes full screen if focus is in it; otherwise it
  // closes (keeping everything), so the page the reader is in never turns inert under them.
  const crossingToSmall = !roomy && roomyBefore.current
  let shown: Shown
  if (!enabled || view === 'closed' || pending) shown = 'closed'
  else if (!roomy) shown = coverAt === pathname || (crossingToSmall && inside.current) ? 'full' : 'closed'
  else shown = view === 'expanded' && coverAt === pathname ? 'expanded' : 'compact'
  if (shown === 'compact' && leaveFrom !== null && leaveFrom !== pathname) shown = 'closed'
  const covering = shown === 'expanded' || shown === 'full'
  const beside = shown === 'compact' && wide
  const dock = beside && dockAt === pathname ? placement.side : null
  const lastView = useRef<AskView>('compact')
  if (shown !== 'closed') lastView.current = shown
  const shownNow = useRef<Shown>(shown)
  shownNow.current = shown

  // The state follows what shows: a stale covering view is dropped, so Back to its page never brings it back.
  useLayoutEffect(() => {
    roomyBefore.current = roomy
    if (pendingAt !== null && pendingAt === pathname) setPendingAt(null)
    if (resumeAt !== null && resumeAt !== pathname) setResumeAt(null)
    if (dockAt !== null && dock === null) setDockAt(null)
    if (leaveFrom !== null && leaveFrom !== pathname) {
      setLeaveFrom(null)
      if (view === 'compact' && shown === 'closed') {
        setView('closed')
        setCoverAt(null)
        setResumeAt(pathname)
        return
      }
    }
    if (view === 'closed' || pending) return
    if (!roomy) {
      if (shown === 'full' && coverAt !== pathname) setCoverAt(pathname)
      else if (shown === 'closed') {
        // A page change closed the full screen (not a window grown too small for it): Back to Loopy.
        if (coverAt !== null && coverAt !== pathname) setResumeAt(pathname)
        setView('closed')
        setCoverAt(null)
      }
    } else if (view === 'expanded' && coverAt !== pathname) {
      setView('compact')
      setCoverAt(null)
    } else if (view === 'compact' && coverAt !== null) {
      // Back from full screen to the compact window: the page the full screen covered no longer counts, so a later
      // shrink goes full screen again only with focus in the window.
      setCoverAt(null)
    }
  })

  const nextRequest = (address: AskAddress | null): AskRequest | null => {
    if (!address || (!address.conversation && address.draft === null && !address.briefing && !address.logging)) return null
    requests.current += 1
    return { id: requests.current, ...address }
  }

  /** Opens the widget, as a visit: everything Ask shows loads again. */
  const show = useCallback(
    (how: 'compact' | 'expanded', at: string, address: AskAddress | null, wasClosed: boolean) => {
      setMounted(true)
      setUnread(false)
      setResumeAt(null)
      setVisit((v) => v + 1)
      const req = nextRequest(address)
      if (req) setRequest(req)
      if (wasClosed || how === 'expanded') {
        setView(how)
        setCoverAt(how === 'expanded' || !roomy ? at : null)
      }
      // Touch screens open without raising the on-screen keyboard over the conversation.
      focusNext.current = coarse ? 'dialog' : 'box'
    },
    [roomy, coarse],
  )

  const openFromLauncher = () => show('compact', pathname, null, true)
  // Back where the reader left it: the newest turn, as a touch screen's opening shows it (F17).
  const resume = () => {
    show('compact', pathname, null, true)
    focusNext.current = 'dialog'
  }
  const dockBeside = useCallback(() => setDockAt(pathname), [pathname])
  const openFromAddress = useCallback(
    (address: AskAddress, at: string) => {
      show('expanded', at, address, true)
      setPendingAt(at)
    },
    [show],
  )
  const close = (focusLauncher: boolean) => {
    focusLauncherNext.current = focusLauncher
    setView('closed')
    setCoverAt(null)
  }
  const toggleExpanded = () => {
    if (shown === 'expanded') {
      setView('compact')
      setCoverAt(null)
    } else {
      setView('expanded')
      setCoverAt(pathname)
    }
  }
  const move = (next: Placement | null) => {
    const p = next && { side: next.side, bottom: Math.round(clamp(next.bottom, edge, Math.max(edge, maxBottom()))) }
    setStored(p)
    savePlacement(user.id, p)
  }
  const markAnswer = useCallback(() => {
    if (shownNow.current === 'closed') setUnread(true)
  }, [])
  const reset = useCallback(() => {
    focusLauncherNext.current = true
    setView('closed')
    setCoverAt(null)
    setPendingAt(null)
    setLeaveFrom(null)
    setMounted(false)
    setFailures((n) => n + 1)
  }, [])

  // Links to /ask anywhere in the app (Home's Ask Loopy button, Start here, the bell's review notices, Your conversations) open the
  // widget in place instead of leaving the page, so the page and any unsaved input on it stay. Only a plain click: a new
  // tab or window still opens the address, which opens the widget there. Capture runs before React Router's Link, which
  // then sees the click as handled; the link's own onClick (a first-run step, closing the bell) still runs.
  useEffect(() => {
    if (!enabled) return
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href]')
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname !== '/ask' || a.getAttribute('aria-disabled') === 'true') return
      e.preventDefault()
      const address = readAskAddress(url.search)
      // A link inside the widget opens its conversation where the reader is, without a new visit.
      if (dialogRef.current?.contains(a)) {
        const req = nextRequest(address)
        if (req) setRequest(req)
        return
      }
      show('compact', window.location.pathname, address, shownNow.current === 'closed')
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [enabled, show])

  // A link inside the widget to a page of the app (not /ask). Another page: the covering views give way to it as it shows,
  // and so, below 1024 px, does the compact window, which would cover half of it. The page underneath: no page change
  // follows, so the expanded view collapses beside it at once, and the full screen (or the narrow compact window) closes,
  // handing focus to the page's title. Bubble phase: the link has already started the page change.
  const onDialogClick = (e: ReactMouseEvent) => {
    if (shown === 'closed' || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = (e.target as Element).closest('a[href]')
    if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
    const url = new URL(a.href, window.location.href)
    if (url.origin !== window.location.origin || url.pathname === '/ask') return
    if (url.pathname === pathname) {
      if (shown === 'expanded') {
        setView('compact')
        setCoverAt(null)
      } else if (shown === 'full' || !wide) {
        focusTitleNext.current = true
        close(false)
        // The page opens afresh (a Log link's fields, F9), so the way back is offered as after a page change.
        setResumeAt(pathname)
      }
      return
    }
    if (shown === 'compact' && !wide) setLeaveFrom(pathname)
  }

  // Focus: into the widget once it shows (the question box, or on touch screens the dialog itself); back to the launcher
  // when the reader closes it. A close or collapse that comes with a page change never moves focus (A11Y-01 places it).
  const shownBefore = useRef<Shown>('closed')
  // Whether the open widget read as a chat: the full screen changes between the chat and the Ask page's layout as the
  // window crosses 640 px wide (a phone turned), a change of view all the same (D182).
  const chatBefore = useRef<boolean | null>(null)
  useLayoutEffect(() => {
    const was = shownBefore.current
    shownBefore.current = shown
    const chatNow = shown === 'closed' ? null : isChat(shown, phone)
    const relaid = chatNow !== chatBefore.current
    chatBefore.current = chatNow
    if (shown !== 'closed' && focusNext.current) {
      const target = focusNext.current
      focusNext.current = null
      if (target === 'box') chatRef.current?.focusBox()
      else {
        dialogRef.current?.focus({ preventScroll: true })
        chatRef.current?.showNewest()
      }
    } else if (shown === 'closed' && was !== 'closed' && focusLauncherNext.current) {
      focusLauncherNext.current = false
      launcherRef.current?.focus()
    } else if (shown === 'closed' && was !== 'closed' && focusTitleNext.current) {
      focusTitleNext.current = false
      focusPageTitle()
    } else if ((shown !== was || relaid) && shown !== 'closed' && was !== 'closed') {
      const box = scrollerRef.current
      const place = anchor.current
      if (box && place?.el.isConnected) box.scrollTop += place.el.getBoundingClientRect().top - box.getBoundingClientRect().top - place.offset
      // Between views: a control drawn in one layout only (New conversation has a place in each) hands focus to its twin:
      // the same text and name in a list of the same name, and the same one of its look-alikes, since a conversation's
      // delete button has no text (its name is its label, D171) and two conversations can share a title.
      const el = document.activeElement
      const dialog = dialogRef.current
      if (el instanceof HTMLElement && dialog?.contains(el) && !el.checkVisibility()) {
        // The chat's starters sit inside the Conversation, the expanded view's beside it, so that section names no list (A6);
        // a turn's own controls, one copy in both layouts, never stand in for a starter's twin.
        const list = (e: Element) => {
          const at = e.closest('section[aria-label]:not([aria-label="Conversation"]), article')
          return at?.tagName === 'ARTICLE' ? 'turn' : at?.getAttribute('aria-label')
        }
        const alike = [...dialog.querySelectorAll<HTMLElement>('button, a[href]')].filter((b) => b.textContent === el.textContent && b.getAttribute('aria-label') === el.getAttribute('aria-label') && list(b) === list(el))
        const shownAlike = alike.filter((b) => b.checkVisibility())
        const twin = shownAlike[alike.filter((b) => !b.checkVisibility()).indexOf(el)] ?? shownAlike[0]
        const fallback = dialog.querySelector<HTMLElement>('#ask-question')
        ;(twin ?? fallback)?.focus({ preventScroll: true })
      }
      const focused = document.activeElement
      if (focused && dialog?.contains(focused)) {
        // A control the switch moved comes into view, clear of the docked question box. The box itself, docked in view at
        // the window's foot, needs no scrolling: brought "into view" all the same, it could only move the conversation off
        // the place just put back (client-a-4).
        const form = focused.closest('form')
        const docked = form?.querySelector('#ask-question') ? form.getBoundingClientRect() : null
        const frame = box?.getBoundingClientRect()
        if (!(docked && frame && docked.top >= frame.top && docked.bottom <= frame.bottom + 1)) focused.scrollIntoView({ block: 'nearest' })
      } else if (covering) dialog?.focus({ preventScroll: true })
    }
  })

  // While the widget covers the page: the page cannot scroll behind it, and the system Back gesture or Escape closes it
  // where the browser offers a close watcher (Chromium), without adding a history entry.
  // The lock holds while a covering view's close runs too (D199), so the page's scrollbar never returns under it mid-fade.
  const closing = useLeaving(shown === 'closed')
  const locked = covering || (closing && lastView.current !== 'compact')
  useLayoutEffect(() => {
    if (!locked) return
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = before
    }
  }, [locked])
  useEffect(() => {
    const Watcher = (window as unknown as { CloseWatcher?: new () => { onclose: (() => void) | null; destroy(): void } }).CloseWatcher
    if (!covering || !Watcher) return
    let watcher: InstanceType<typeof Watcher>
    try {
      watcher = new Watcher()
    } catch {
      return
    }
    watcher.onclose = () => {
      if (shownNow.current === 'expanded') {
        setView('compact')
        setCoverAt(null)
      } else {
        focusLauncherNext.current = true
        setView('closed')
        setCoverAt(null)
      }
    }
    return () => watcher.destroy()
  }, [covering])

  // Escape: one rule with the header's menus and the role switch, which mark the key as theirs. The expanded view
  // collapses; the full-screen view and the compact window close. Pressed in the page (focus outside the compact window),
  // it closes the window without moving focus, so the window never hides the control that has focus (WCAG 2.4.11).
  useEffect(() => {
    if (shown === 'closed') return
    // The reader's next press or key after a link's leave was cancelled: the window stays where it is.
    const dropLeave = () => {
      if (leaving.current !== null) setLeaveFrom(null)
    }
    const onPress = (e: PointerEvent) => {
      pressedInside.current = !!dialogRef.current?.contains(e.target as Node)
      dropLeave()
    }
    const onKey = (e: KeyboardEvent) => {
      dropLeave()
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return
      const t = e.target
      // An open select's list, and a search box with text, take Escape themselves.
      if (pickerOpen(t) || (t instanceof HTMLInputElement && t.type === 'search' && t.value !== '')) return
      const within = t instanceof Node && t !== document.body ? !!dialogRef.current?.contains(t) : pressedInside.current
      e.preventDefault()
      if (shownNow.current === 'expanded') {
        setView('compact')
        setCoverAt(null)
        return
      }
      focusLauncherNext.current = within
      setView('closed')
      setCoverAt(null)
    }
    document.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [shown])

  // The app's toast keeps clear of the compact window.
  useLayoutEffect(() => {
    setToastAvoid(shown === 'compact' ? placement.side : null)
    return () => setToastAvoid(null)
  }, [shown, placement.side])

  // A full-screen view on a touch screen follows the visible part of the window, so the on-screen keyboard never hides
  // the question box (iOS does not resize fixed boxes for it).
  const [fullBox, setFullBox] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (shown !== 'full' || !coarse || !vv) {
      setFullBox(null)
      return
    }
    const update = () => setFullBox({ top: vv.offsetTop, height: vv.height })
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [shown, coarse])

  const publicState = useMemo<AskWidgetState>(
    () => ({ open: shown !== 'closed', covering, openFromAddress, beside, dock, dockBeside }),
    [shown, covering, openFromAddress, beside, dock, dockBeside],
  )
  const internal: Internal = {
    shown,
    drawn: closing ? lastView.current : shown,
    lastView: lastView.current,
    roomy,
    wide,
    phone,
    edge,
    placement,
    moved: stored !== null,
    mounted,
    failures,
    visit,
    request,
    unread,
    fullBox,
    resumable: shown === 'closed' && resumeAt === pathname,
    launcherRef,
    dialogRef,
    scrollerRef,
    chatRef,
    openFromLauncher,
    resume,
    close,
    toggleExpanded,
    move,
    markAnswer,
    reset,
    noteInside: (on) => {
      inside.current = on
    },
    noteScroll,
    onDialogClick,
  }
  return (
    <PublicContext.Provider value={enabled ? publicState : null}>
      <InternalContext.Provider value={enabled ? internal : null}>{children}</InternalContext.Provider>
    </PublicContext.Provider>
  )
}

/**
 * A window that fails to draw takes nothing else with it: it closes and leaves the page in use, with focus on the
 * launcher, and the next opening draws it afresh (D165).
 */
class WidgetBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('The Ask widget stopped working', error, info.componentStack)
    this.props.onError()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/** The widget where AppShell places it: after the main navigation, outside main, the same on every screen (WCAG 3.2.6). */
export function AskWidgetSlot() {
  const w = useContext(InternalContext)
  if (!w) return null
  return (
    <>
      <Launcher />
      {w.resumable && <Resume />}
      {/* An answer that arrives while the widget is closed is announced here, outside the hidden conversation, in the
          assistant's name (D170). */}
      <div className="sr-only" aria-live="polite">
        {w.unread ? 'Loopy has an answer ready.' : ''}
      </div>
      {w.mounted && (
        <WidgetBoundary key={w.failures} onError={w.reset}>
          <Panel />
        </WidgetBoundary>
      )}
    </>
  )
}

/** The launcher's bottom edge: where it was placed, kept below the page's header. */
const launcherBottom = (edge: number, bottom: number) => `max(${edge}px, min(${bottom}px, calc(100dvh - var(--chrome-top, 90px) - ${GAP + LAUNCHER}px)))`

/**
 * F17: below 1024 px, a page change from a link in Loopy closes it; Back to Loopy, beside the launcher at its height, opens
 * it again at the newest turn, until it opens or the page changes again. 44 px tall, centered on the 60 px launcher.
 */
function Resume() {
  const w = useContext(InternalContext)!
  return (
    <Button
      variant="secondary"
      aria-haspopup="dialog"
      onClick={w.resume}
      className="no-print fixed z-20 h-11 shadow-pop"
      style={{ [w.placement.side]: w.edge + LAUNCHER + 8, bottom: `calc(${launcherBottom(w.edge, w.placement.bottom)} + 8px)` }}
    >
      Back to Loopy
    </Button>
  )
}

/**
 * The launcher: a navy disc with the brand's flat symbol (the package's compact control for dark surfaces), 60 px, so
 * the 48 px symbol keeps its clearspace. A press of less than 5 px (10 px by touch or pen) opens Ask on release; a longer
 * one drags it, and on release it settles on the nearer side at the height it was let go. A 2 px white ring sits between
 * it and the focus outline; the transparent border draws the disc's edge in forced-colors mode, where the navy fill is dropped.
 */
function Launcher() {
  const w = useContext(InternalContext)!
  const { launcherRef: ref, placement, edge } = w
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number; atLeft: number; atTop: number; moved: boolean; threshold: number } | null>(null)
  // A real drag ends in a click on the launcher, which must not open Ask (WCAG 2.5.2); a keyboard click always opens it.
  const dragged = useRef(false)
  // Where the launcher was let go, so it slides from there to the side it settles on (none with reduced motion).
  const flip = useRef<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const from = flip.current
    const el = ref.current
    if (!from || !el) return
    flip.current = null
    el.style.transition = 'none'
    el.style.transform = ''
    const r = el.getBoundingClientRect()
    el.style.transform = `translate(${from.x - r.left}px, ${from.y - r.top}px)`
    el.getBoundingClientRect()
    el.style.transition = ''
    el.style.transform = ''
  })

  const finish = (commit: boolean) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    try {
      ref.current?.releasePointerCapture(d.id)
    } catch {
      // The pointer is already gone.
    }
    document.documentElement.style.removeProperty('cursor')
    const el = ref.current
    if (!el || !d.moved) return
    if (!commit) {
      el.style.transition = ''
      el.style.transform = ''
      return
    }
    // The drag's transform stays, with no transition, until the settled place is drawn: the slide starts where it was let go.
    dragged.current = true
    flip.current = { x: d.atLeft, y: d.atTop }
    w.move({ side: d.atLeft + LAUNCHER / 2 < window.innerWidth / 2 ? 'left' : 'right', bottom: window.innerHeight - (d.atTop + LAUNCHER) })
  }

  return (
    <button
      ref={ref}
      type="button"
      hidden={w.shown !== 'closed'}
      aria-label={w.unread ? 'Open Loopy: new answer' : 'Open Loopy'}
      aria-haspopup="dialog"
      title="Open Loopy"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        dragged.current = false
        flip.current = null
        const r = e.currentTarget.getBoundingClientRect()
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top, atLeft: r.left, atTop: r.top, moved: false, threshold: e.pointerType === 'mouse' ? 5 : 10 }
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // A pointer that is already gone: no drag.
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || e.pointerId !== d.id) return
        const dx = e.clientX - d.x
        const dy = e.clientY - d.y
        if (!d.moved) {
          if (Math.hypot(dx, dy) < d.threshold) return
          d.moved = true
          e.currentTarget.style.transition = 'none'
          document.documentElement.style.cursor = 'grabbing'
        }
        d.atLeft = clamp(d.left + dx, 8, window.innerWidth - LAUNCHER - 8)
        d.atTop = clamp(d.top + dy, chromeTop() + GAP, window.innerHeight - LAUNCHER - 8)
        e.currentTarget.style.transform = `translate(${d.atLeft - d.left}px, ${d.atTop - d.top}px)`
      }}
      onPointerUp={(e) => {
        if (e.pointerId === drag.current?.id) finish(true)
      }}
      onPointerCancel={(e) => {
        if (e.pointerId === drag.current?.id) finish(false)
      }}
      onLostPointerCapture={(e) => {
        if (e.pointerId === drag.current?.id) finish(true)
      }}
      onClick={(e) => {
        if (dragged.current && e.detail !== 0) {
          dragged.current = false
          return
        }
        dragged.current = false
        w.openFromLauncher()
      }}
      className="no-print fixed z-20 flex size-15 cursor-pointer touch-none select-none items-center justify-center rounded-full border-2 border-transparent bg-brand-deep shadow-pop transition-[background-color,transform,opacity] duration-150 ease-standard starting:opacity-0 [-webkit-touch-callout:none] ring-2 ring-canvas hover:bg-brand-deep-hover active:bg-brand-deep-active"
      style={{ [placement.side]: edge, bottom: launcherBottom(edge, placement.bottom) }}
    >
      <img src={FLAT_SYMBOL_SRC} alt="" width={1008} height={500} draggable={false} className="pointer-events-none block h-auto w-12" />
      {/* A new answer arrived while the widget was closed: a mint dot, as the bell marks unread notices. */}
      {/* Its transparent 6 px border fills it in forced-colors mode, where fills and rings are dropped. */}
      {w.unread && <span aria-hidden className="absolute right-0.5 top-0.5 size-3 rounded-full border-6 border-transparent bg-accent-on-dark ring-2 ring-canvas" />}
    </button>
  )
}

/** How long the window's close runs (D199): --motion-fast in theme.css. */
const LEAVE_MS = 150

/**
 * Whether the window is still running its close (D199): it stays drawn, inert, for LEAVE_MS after it closed, so the close
 * shows in every browser (Firefox cannot animate `display`). Never with reduced motion, where it closes at once.
 */
function useLeaving(closed: boolean) {
  const [leaving, setLeaving] = useState(false)
  const [wasClosed, setWasClosed] = useState(closed)
  // Decided in the render that closes it: a commit that hid it first would let the launcher's focus() compute it as
  // display:none, and its close could then only start from @starting-style, which is where it ends.
  if (closed !== wasClosed) {
    setWasClosed(closed)
    setLeaving(closed && window.matchMedia('(prefers-reduced-motion: no-preference)').matches)
  }
  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => setLeaving(false), LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [leaving])
  return leaving
}

/** One window: compact (floating), expanded (covering the page) or full screen. Its nodes never change between views. */
function Panel() {
  const w = useContext(InternalContext)!
  const shown = w.drawn
  const leaving = w.drawn !== w.shown
  // A switch between open views (Expand, Collapse, a phone's full screen) fades the new one in from 40 %, opacity only, so
  // nothing Ask measures moves (D199); none with reduced motion.
  const was = useRef(shown)
  const fade = useRef<Animation | undefined>(undefined)
  useLayoutEffect(() => {
    const from = was.current
    was.current = shown
    const el = w.dialogRef.current
    if (!el || from === shown || from === 'closed' || shown === 'closed') return
    if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) fade.current = el.animate?.([{ opacity: 0.4 }, { opacity: 1 }], { duration: 150, easing: 'cubic-bezier(0, 0, 0, 1)' })
  }, [shown, w.dialogRef])
  // A close during that fade runs its own: the fade, a Web Animation, would otherwise hold the window bright.
  useLayoutEffect(() => {
    if (leaving) fade.current?.cancel()
  }, [leaving])
  const compact = shown === 'compact'
  const covering = shown === 'expanded' || shown === 'full'
  const view = shown === 'closed' ? w.lastView : shown
  const chat = isChat(view, w.phone)
  // The compact window sits where the launcher sits: its bottom at the launcher's, below the header. Placed high, it is
  // shorter, down to a floor, under which it stays as near the launcher as the header allows.
  const room = `(100dvh - var(--chrome-top, 90px) - ${GAP}px)`
  const height = `max(min(${WINDOW_MAX}px, calc(${room} - ${w.placement.bottom}px)), min(${WINDOW_MIN}px, calc(${room} - ${w.edge}px)))`
  const bottom = `clamp(${w.edge}px, ${w.placement.bottom}px, calc(${room} - ${height}))`
  const lift = `calc(${launcherBottom(w.edge, w.placement.bottom)} - ${bottom})`
  const corner = `calc(100% - ${LAUNCHER}px)`
  const style = compact
    ? {
        [w.placement.side]: w.edge,
        width: `min(25rem, calc(100vw - ${2 * w.edge}px))`,
        height,
        bottom,
        // Where it grows from and closes to (D199, global.css): the launcher's disc on its side, lifted by however far the
        // window's bottom sits under the launcher's when the window is clamped below the header.
        '--ask-from': w.placement.side === 'right' ? `inset(calc(${corner} - ${lift}) 0 ${lift} ${corner} round ${LAUNCHER / 2}px)` : `inset(calc(${corner} - ${lift}) ${corner} ${lift} 0 round ${LAUNCHER / 2}px)`,
      }
    : shown === 'full' && w.fullBox
      ? { top: w.fullBox.top, height: w.fullBox.height, bottom: 'auto' }
      : undefined
  return (
    <div
      ref={w.dialogRef}
      role="dialog"
      aria-labelledby="ask-widget-title"
      aria-describedby="ask-lede"
      tabIndex={-1}
      hidden={shown === 'closed'}
      inert={leaving}
      onFocus={() => w.noteInside(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) w.noteInside(false)
      }}
      onClick={w.onDialogClick}
      className={cx(
        // The dialog's own focus ring, as the window takes focus on a touch screen: outside the small window's frame, on the
        // page, and inside a covering view, which fills the window.
        '@container/ask fixed flex flex-col bg-canvas focus-visible:outline-2 focus-visible:outline-focus',
        compact ? 'focus-visible:outline-offset-2' : 'focus-visible:-outline-offset-2',
        // The small window's frame (D168): 4 px corners the navy bar follows, the hairline that edges it over the page,
        // and the floating window's lift.
        // Clipped, not hidden: never a scroll container, so no focus scroll can slide the bar out of view (D193).
        compact ? 'no-print z-20 overflow-clip rounded-md border border-line shadow-float' : 'inset-0 z-40 print:static print:inset-auto print:z-auto print:block',
        // Opening and closing (D199, global.css): the small window grows from its launcher, a covering view fades in.
        compact ? 'ask-grow' : 'motion-fade',
        leaving && 'ask-leave',
      )}
      style={style}
    >
      <ToastScope forward={w.shown === 'closed'}>
        {(outlet) => (
          <>
            {covering && <Strip />}
            <Bar outlet={outlet} />
            <div
              ref={w.scrollerRef}
              onScroll={w.noteScroll}
              // Firefox's own focus scroll leaves a control already partly in view half under the docked question box (it
              // ignores the scroll padding then), so one that lands under it is brought clear (WCAG 2.4.11, D193). Keyboard
              // focus only: a press that focused a control and then moved it would lose its click.
              onFocus={(e) => {
                if (!e.target.matches(':focus-visible')) return
                const form = e.target.closest('form')
                if (form?.querySelector('#ask-question')) return
                const dock = e.currentTarget.querySelector('#ask-question')?.closest('form')?.getBoundingClientRect()
                if (dock && e.target.getBoundingClientRect().bottom > dock.top + 1) e.target.scrollIntoView({ block: 'nearest' })
              }}
              className={cx(
                'min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] pointer-fine:[scrollbar-color:var(--color-line-strong)_transparent] print:overflow-visible',
                // The scrollbar's room is kept on one side, where the compact window's and the narrower expanded view's
                // insets line up with the bar; from xl the expanded view's column is centered, so the room is kept on both
                // sides and the column lines up with the bar's (D184).
                shown === 'expanded' && 'xl:[scrollbar-gutter:stable_both-edges]',
                // The docked question box's room as scroll padding (AskChat measures it), so a control brought into focus
                // clears the box (WCAG 2.4.11); none while focus is in the box itself, which the padding would count as
                // hidden under itself, so that Tab or a script's focus scrolled the conversation, by up to half the window
                // in Chromium (D182).
                'scroll-pb-[var(--ask-dock)] has-[form:focus-within_#ask-question]:scroll-pb-0',
                // A chat keeps its turns in place itself while the starters above them load (AskChat).
                chat && '[overflow-anchor:none]',
              )}
            >
              {/* Input typed here belongs to the widget, which keeps it across pages: only leaving the app asks first. */}
              <UnsavedScopeProvider value="widget">
                <AskChat ref={w.chatRef} view={view} chat={chat} visit={w.visit} request={w.request} scroller={w.scrollerRef} onAnswer={w.markAnswer} />
              </UnsavedScopeProvider>
              {/* The expanded view ends as the page did, with the footer's statement and Gallup's notice; a full screen ends
                  with one 12 px note of the two instead (X17), a phone's inside the chat, ahead of the docked question box
                  (AskChat). */}
              {shown === 'expanded' && (
                <div className="border-t-4 border-brand bg-canvas text-ink-soft">
                  <div className="mx-auto w-full max-w-page px-6 py-10 @min-[80rem]/ask:px-0">
                    <FooterContent />
                  </div>
                </div>
              )}
              {shown === 'full' && !chat && (
                <div className="mx-auto w-full max-w-page px-6 pb-6 @min-[80rem]/ask:px-0">
                  <FooterNote />
                </div>
              )}
            </div>
          </>
        )}
      </ToastScope>
    </div>
  )
}

/**
 * The covering views hide the demo bar, so they show its Help while the reader keeps the bar shown; hidden, the strip goes
 * with it (D167). The window's own label under the question box says the data is synthetic in every view (FR-26, X15),
 * so the strip does not say it a second time.
 */
function Strip() {
  const { shown } = useDemoBar()
  if (!shown) return null
  return (
    <div className="shrink-0 border-b border-line bg-canvas text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
      <div className="mx-auto flex min-h-9 w-full max-w-page flex-wrap items-center gap-x-4 gap-y-1.5 px-6 py-1.5 max-sm:min-h-11 max-sm:py-0 @min-[80rem]/ask:px-0">
        {/* As in the demo bar: the Library, where a page change leaves Ask's covering view beside it. */}
        <Link to="/library" className="ml-auto inline-flex h-6 min-w-6 shrink-0 max-sm:min-h-11 max-sm:min-w-11 items-center justify-center gap-1.5 text-ink no-underline hover:text-brand-strong hover:no-underline active:text-brand-strong">
          <CircleHelp className="h-3.5 w-3.5" aria-hidden /> <span className="sr-only sm:not-sr-only">Help</span>
        </Link>
      </div>
    </div>
  )
}

/** The bar's icon buttons: white on the navy bar of the chat views, with the white focus ring (the focus blue is 2.2:1 on navy);
 *  44 px on a phone. */
const iconButton = (navy: boolean) =>
  cx(
    'flex size-9 shrink-0 max-sm:size-11 items-center justify-center rounded-sm transition-colors print:hidden',
    navy ? 'text-on-dark hover:bg-brand-deep-hover active:bg-brand-deep-active aria-expanded:bg-brand-deep-hover focus-visible:outline-focus-on-dark' : 'text-ink hover:bg-surface active:bg-surface aria-expanded:bg-surface',
  )

/**
 * The window's bar: the symbol and "Loopy" (the dialog's name, D170), then Move, Expand or Collapse, and Close. The small
 * window and the full screen carry the launcher's navy with its flat symbol, so the two read as one (D168); the expanded
 * view keeps the page's white bar.
 */
function Bar({ outlet }: { outlet: ReactNode }) {
  const w = useContext(InternalContext)!
  // Drawn as the view that shows, or the one whose close is running (D199), so the bar keeps its look as it goes.
  const covering = w.drawn === 'expanded' || w.drawn === 'full'
  const expanded = w.drawn === 'expanded'
  const navy = w.drawn !== 'closed' && isChat(w.drawn, w.phone)
  return (
    <div className={cx('relative z-10 shrink-0 border-b', navy ? 'border-brand-deep bg-brand-deep' : 'border-line bg-canvas', covering && 'shadow-pop')}>
      <div className={cx('flex items-center gap-1', covering ? 'mx-auto h-14 w-full max-w-page px-6 @min-[40rem]/ask:h-13 @min-[80rem]/ask:px-0' : 'h-13 pl-4 pr-2')}>
        <img src={navy ? FLAT_SYMBOL_SRC : SYMBOL_SRC} alt="" width={1008} height={500} className="block h-auto w-12 shrink-0" />
        <Eyebrow tone={navy ? 'muted' : 'brand'} id="ask-widget-title" className={cx('ml-2 min-w-0 flex-1 truncate', navy && '!text-on-dark')}>
          Loopy
        </Eyebrow>
        {!expanded && <MoveMenu />}
        {/* One button that flips between Expand and Collapse, so focus stays on it. */}
        {w.roomy && (
          <button type="button" onClick={w.toggleExpanded} aria-label={expanded ? 'Collapse' : 'Expand'} title={expanded ? 'Collapse' : 'Expand'} className={iconButton(navy)}>
            {expanded ? <Minimize2 className="size-4.5" aria-hidden /> : <Maximize2 className="size-4.5" aria-hidden />}
          </button>
        )}
        <button type="button" onClick={() => w.close(true)} aria-label="Close" title="Close" className={iconButton(navy)}>
          <X className="size-4.5" aria-hidden />
        </button>
      </div>
      {/* Ask's toasts hang below the bar, over the top of the conversation, never over the question box. */}
      <div className="pointer-events-none absolute inset-x-0 top-full flex justify-center px-4 pt-3">{outlet}</div>
    </div>
  )
}

/**
 * Moves the launcher without dragging it (WCAG 2.5.7, 2.1.1): to the other side, up or down a step, or back to its
 * default place. The compact window follows it.
 */
function MoveMenu() {
  const w = useContext(InternalContext)!
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      // The key is the menu's: the widget stays open.
      e.preventDefault()
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  // Measured only while the menu shows (they read the window and the header's height): where the launcher shows (a kept
  // place the window has since grown too short for shows lower, and the steps start there), and how high Move up takes
  // it: as high as the compact window can follow it.
  const top = open ? Math.max(w.edge, maxBottom()) : 0
  const ceiling = open ? Math.max(w.edge, Math.min(top, windowTopBottom(w.edge))) : 0
  const side = w.placement.side
  const bottom = clamp(w.placement.bottom, w.edge, top)
  const act = (next: Placement | null) => {
    w.move(next)
    setOpen(false)
    button.current?.focus()
  }
  const item = 'flex w-full items-center gap-2.5 rounded-sm px-3 py-2 max-sm:min-h-11 text-left text-sm text-ink transition-colors not-disabled:hover:bg-surface not-disabled:active:bg-surface disabled:cursor-not-allowed disabled:text-on-disabled [&:disabled_svg]:text-on-disabled'
  return (
    <div
      ref={ref}
      className="relative"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button ref={button} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Move" title="Move" className={iconButton(w.drawn !== 'closed' && isChat(w.drawn, w.phone))}>
        <Move className="size-4.5" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-1 w-56 rounded-sm border border-line bg-canvas p-1 shadow-pop motion-drop">
          <button type="button" className={item} onClick={() => act({ side: side === 'right' ? 'left' : 'right', bottom })}>
            {side === 'right' ? <ArrowLeftToLine className="size-4 shrink-0 text-muted" aria-hidden /> : <ArrowRightToLine className="size-4 shrink-0 text-muted" aria-hidden />}
            {side === 'right' ? 'Move to the left' : 'Move to the right'}
          </button>
          <button type="button" className={item} disabled={bottom >= ceiling} onClick={() => act({ side, bottom: Math.min(ceiling, bottom + STEP) })}>
            <ArrowUp className="size-4 shrink-0 text-muted" aria-hidden />
            Move up
          </button>
          <button type="button" className={item} disabled={bottom <= w.edge} onClick={() => act({ side, bottom: bottom - STEP })}>
            <ArrowDown className="size-4 shrink-0 text-muted" aria-hidden />
            Move down
          </button>
          <button type="button" className={item} disabled={!w.moved} onClick={() => act(null)}>
            <RotateCcw className="size-4 shrink-0 text-muted" aria-hidden />
            Reset position
          </button>
        </div>
      )}
    </div>
  )
}
