import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { Bell, ChevronDown, ChevronUp, CircleHelp, Plus, Search } from 'lucide-react'
import { HOME_PATH, noticeTarget, pageTitle, REPORTS_NAME, SCREEN_NAMES, screenForPath, type Screen } from '../../../shared/access'
import type { NotificationsDto, Role } from '../../types'
import { ROLE_LABELS } from '../../types'
import { api, ApiError, useApi } from '../../lib/api'
import { BAR_KEY, BAR_TEXT, OPEN_BAR } from '../../lib/commands'
import { formatShortDate, plural } from '../../lib/format'
import { DemoBarProvider, useDemoBar } from '../../lib/demoBar'
import { PageBridgeProvider } from '../../lib/pageBridge'
import { cancelLeave, confirmLeave } from '../../lib/unsaved'
import { wholeDates } from '../../lib/wholeDates'
import { useAuth } from './AuthContext'
import { CommandBar } from './CommandBar'
import { FooterContent } from './FooterContent'
import { Wordmark } from './Logo'
import { AskWidgetProvider, AskWidgetSlot, useAskWidget } from '../ask/AskWidget'
import { buttonColors, Container, cx, TEXT_ACTION, useEdgeFade, useFocusHandoff } from '../ui/primitives'
import { ErrorState, LoadingState } from '../ui/states'
import { useToast } from '../ui/Toast'

/**
 * The main navigation, labeled with the screen names the page titles use (shared/access.ts), so the two never drift. The
 * one label that is not a page title is Reports (REPORTS_NAME): Playbook and Leadership summary as one item, for a role
 * that holds both (D193). Ask is not here: it is the Ask widget, on every screen of the roles that ask (D165).
 */
const NAV: { key: Screen; to: string }[] = [
  { key: 'home', to: HOME_PATH },
  { key: 'interventions', to: '/interventions' },
  { key: 'checkins', to: '/check-ins' },
  { key: 'teams', to: '/teams' },
  { key: 'playbook', to: '/playbook' },
  { key: 'summary', to: '/summary' },
  { key: 'review', to: '/review' },
  { key: 'dataguide', to: '/data-guide' },
  { key: 'admin', to: '/admin' },
  { key: 'menu', to: '/menu' },
  { key: 'library', to: '/library' },
]

/** The approved demo role switch, for the account that holds every role. Choosing a role only selects it; "Switch" applies it, so arrow keys never reload the app or lose an unsaved form. The server applies the chosen role's limits. */
function RoleSwitch() {
  const { user, switchRole } = useAuth()
  const toast = useToast()
  const select = useRef<HTMLSelectElement>(null)
  const [choice, setChoice] = useState<Role>(user.role)
  // The chosen role stays shown while its home screen loads; a failed switch goes back to the current role and says why.
  const [busy, setBusy] = useState(false)
  // A failed switch also takes "Switch" away, so focus that fell to the page goes back to the select.
  const wasBusy = useRef(false)
  useEffect(() => {
    if (wasBusy.current && !busy && document.activeElement === document.body) select.current?.focus()
    wasBusy.current = busy
  }, [busy])
  const apply = () => {
    // The switch reloads the app, so unsaved input on the page asks first, before the server changes the role (UX-03).
    if (!confirmLeave()) return
    setBusy(true)
    switchRole(choice).catch((e: unknown) => {
      cancelLeave()
      setBusy(false)
      setChoice(user.role)
      toast(e instanceof ApiError ? e.message : 'The role could not be switched. Check your connection and try again.', 'error')
    })
  }
  return (
    // If the select and "Switch" don't fit side by side on a narrow phone, "Switch" wraps below rather than widening the page.
    // Below 640 px it always takes a row of its own, so the demo bar's hide arrow keeps the first row's end (D167).
    <div
      className="inline-flex max-w-full shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 max-sm:basis-full lg:border-l lg:border-line lg:pl-5"
      onKeyDown={(e) => {
        // Escape keeps the current role; the key is the role switch's, so the Ask widget leaves it alone.
        if (e.key !== 'Escape' || busy || choice === user.role) return
        e.preventDefault()
        setChoice(user.role)
        select.current?.focus()
      }}
    >
      <label className="inline-flex items-center gap-2">
        <span>Demo role</span>
        <select
          ref={select}
          value={choice}
          disabled={busy}
          onChange={(e) => setChoice(e.target.value as Role)}
          className="h-6 rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-1.5 text-xs font-semibold normal-case tracking-normal text-ink focus:border-focus max-sm:h-8 max-sm:text-base max-sm:font-medium"
        >
          {user.roles.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {/* Kept outside the label, so the select's name stays "Demo role". */}
      {choice !== user.role && (
        <button
          type="button"
          onClick={apply}
          disabled={busy}
          className={cx('h-6 rounded-sm border px-2 font-medium transition-colors disabled:cursor-not-allowed disabled:border-disabled-fill disabled:bg-disabled-fill disabled:text-on-disabled', buttonColors('primary'))}
        >
          Switch
        </button>
      )}
    </div>
  )
}

/** The icon buttons that hide the demo bar and bring it back: the light gray of the header's other icon buttons. */
const demoBarToggle = 'flex items-center justify-center rounded-sm text-ink-soft transition-colors hover:bg-surface hover:text-ink active:bg-surface active:text-ink'
/** The tab's height: while the bar is hidden it hangs below the header, and the Ask widget keeps clear of it too. */
const DEMO_TAB_HEIGHT = 24

/**
 * Gallup's utility bar, ImpactLoop's demo bar (D167): the workspace, the synthetic-data label, Help and the demo role,
 * ending with the arrow that hides it. The owner took the current date out of it.
 */
function UtilityBar({ hideRef, onHide }: { hideRef: RefObject<HTMLButtonElement | null>; onHide: () => void }) {
  const { meta, user } = useAuth()
  const { pathname } = useLocation()
  // Library is reached through Help and the account menu for these roles, so Help is the current page there, in color and
  // for screen readers.
  const helpCurrent = pathname.startsWith('/library') && (user.role === 'hrbp' || user.role === 'manager')
  return (
    // White, small tracked capitals, items set apart by thin rules from lg up.
    <div id="demo-bar" className="border-b border-line bg-canvas text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
      {/* Below lg the bar wraps instead of overlapping: phones drop the workspace name, never the synthetic label. From
          640 px to lg the hide arrow keeps the first row's end in room the bar's right padding saves for it, so it never
          wraps onto a row of its own; the role switch wraps whole when the row is full. From md to lg the gaps tighten, so
          at 768 px the bar keeps one row. */}
      <Container className="relative flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1.5 py-1.5 sm:gap-x-5 md:max-lg:gap-x-4 sm:max-lg:pr-14 lg:flex-nowrap lg:py-0">
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden truncate text-ink md:inline">{meta.workspace}</span>
          <span className="shrink-0 rounded-sm border border-ink-soft px-1.5 py-px text-ink">Synthetic data</span>
        </div>
        <Link
          to="/library"
          aria-current={helpCurrent ? 'page' : undefined}
          className={cx(
            // On phones the hide arrow takes the first row's end, beside Help (max-sm:mr-10), so the role switch's second row
            // keeps its room for Switch.
            'ml-auto inline-flex h-6 min-w-6 shrink-0 items-center justify-center gap-1.5 no-underline hover:text-brand-strong hover:no-underline active:text-brand-strong max-sm:mr-10',
            // The current page takes a 2 px teal rule, as the main nav's current item does, so it never shows by color alone,
            // under the icon too on phones; the 2 px top padding keeps it centered in the 24 px box. Forced colors draw the
            // rule in Highlight and keep the underline (a11y-1, D197 navbar).
            helpCurrent ? 'border-b-2 border-brand pt-0.5 text-brand-strong forced-colors:border-[Highlight] forced-colors:underline' : 'text-ink',
          )}
        >
          <CircleHelp className="h-3.5 w-3.5" aria-hidden /> <span className="sr-only sm:not-sr-only">Help</span>
        </Link>
        {/* A role chosen but not switched to is dropped when the page changes. */}
        {user.roles.length > 1 && <RoleSwitch key={pathname} />}
        <span className="flex shrink-0 items-center max-lg:absolute max-lg:right-6 max-lg:top-1.5 lg:border-l lg:border-line lg:pl-3">
          <button ref={hideRef} type="button" onClick={onHide} aria-expanded aria-controls="demo-bar" aria-label="Hide demo bar" title="Hide demo bar" className={cx(demoBarToggle, 'size-6')}>
            <ChevronUp className="h-4 w-4" aria-hidden />
          </button>
        </span>
      </Container>
    </div>
  )
}

/**
 * The demo bar's place above the header: the bar while it shows, or, while hidden, a tab that hangs from the header's
 * right end and brings it back (D167). The tab belongs to the top of the page, scrolling away with it under the sticky
 * header. Focus follows the reader's choice to the control that undoes it, as the one pressed is gone.
 */
function DemoBarPlace() {
  const { shown, setShown } = useDemoBar()
  const covering = !!useAskWidget()?.covering
  const hideRef = useRef<HTMLButtonElement>(null)
  const showRef = useRef<HTMLButtonElement>(null)
  const toggled = useRef(false)
  useLayoutEffect(() => {
    if (!toggled.current) return
    toggled.current = false
    ;(shown ? hideRef : showRef).current?.focus()
  }, [shown])
  const toggle = (next: boolean) => {
    toggled.current = true
    setShown(next)
  }
  return (
    <div inert={covering} className="no-print relative">
      {shown ? (
        <UtilityBar hideRef={hideRef} onHide={() => toggle(false)} />
      ) : (
        <div className="pointer-events-none absolute inset-x-0 top-(--header-height) z-20">
          <Container className="flex justify-end">
            <button
              ref={showRef}
              type="button"
              onClick={() => toggle(true)}
              aria-expanded={false}
              aria-label="Show demo bar"
              title="Show demo bar"
              className={cx(demoBarToggle, 'pointer-events-auto w-10 rounded-t-none border border-t-0 border-line bg-canvas shadow-pop')}
              style={{ height: DEMO_TAB_HEIGHT }}
            >
              <ChevronDown className="h-4 w-4" aria-hidden />
            </button>
          </Container>
        </div>
      )}
    </div>
  )
}

/** Header menus close on a click outside, on Escape (focus returns to the menu's button) and when keyboard focus moves out of them. */
function useMenu() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // The key is the menu's: the Ask widget leaves it alone.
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
  // Tab or Shift+Tab out of an open menu closes it; a click on the menu's own text moves focus nowhere and keeps it open.
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
  }
  // A link in the menu closes it with focus on the menu's button, so a page change it does not make (Cancel on unsaved
  // input, or the page already open) leaves focus there, not on the page (D193); a real one moves focus to the new title.
  const closeToButton = () => {
    button.current?.focus()
    setOpen(false)
  }
  return { open, setOpen, ref, button, onBlur, closeToButton }
}

function Notices() {
  const { user, meta } = useAuth()
  const { open, setOpen, ref, button, onBlur, closeToButton } = useMenu()
  const { pathname } = useLocation()
  // Loaded again on every page and whenever the data's revision moves on, as when Administration adds a quarter or resets
  // the data and reloads the metadata, so the list holds the notice that step sends without a page change (B19).
  const { data, error, loading, reload } = useApi<NotificationsDto>(`/notifications?at=${encodeURIComponent(pathname)}&rev=${meta.dataRevision}`)
  const unread = data?.unread ?? 0
  // Try again gives way to the loading list, so focus that fell to the page goes back to the bell once the list has
  // loaded, or failed again (UX-14).
  useFocusHandoff(open, { busy: loading, onFail: button })
  const toggle = async () => {
    const next = !open
    setOpen(next)
    if (next && unread > 0) {
      await api('/notifications/read', { method: 'POST' }).catch(() => undefined)
      reload()
    }
  }
  return (
    // On phones the panel spans the header (the bell sits mid-row, so a bell-aligned panel would run off the left edge).
    <div ref={ref} onBlur={onBlur} className="sm:relative">
      {/* "1 unread notice", "3 unread notices" (A11Y-12); the end-to-end tests find it by both forms and "Notices" (tests/e2e/fixtures.ts, BELL). */}
      <button ref={button} onClick={toggle} className="relative flex h-9 w-9 items-center justify-center rounded-sm text-ink transition-colors hover:bg-surface active:bg-surface aria-expanded:bg-surface" aria-label={unread ? plural(unread, 'unread notice') : 'Notices'} aria-expanded={open}>
        <Bell className="size-4.5" />
        {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-2xs font-bold text-on-dark">{unread}</span>}
      </button>
      {open && (
        <div className="absolute inset-x-6 top-full z-40 mt-2 rounded-sm border border-line bg-canvas motion-drop shadow-pop sm:inset-x-auto sm:right-0 sm:w-80">
          <p className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">Notices</p>
          {data && data.notifications.length > 0 ? (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto overscroll-contain">
              {data.notifications.map((n) => {
                // The bell opens only screens this role may open; a Home notice opens the role's own home (R-16).
                const to = noticeTarget(n.link, user.role)
                const body = (
                  <>
                    {wholeDates(n.text)}
                    <span className="mt-1 block text-xs text-muted">{formatShortDate(n.createdAt.slice(0, 10))}</span>
                  </>
                )
                return (
                  <li key={n.id}>
                    {/* A link, so it is announced as one, shows where it goes and can open in a new tab (A11Y-10). */}
                    {to ? (
                      <Link
                        to={to}
                        onClick={closeToButton}
                        className="block w-full break-words px-4 py-3 text-left text-sm leading-snug text-ink-soft no-underline hover:bg-surface hover:no-underline focus-visible:-outline-offset-2 active:bg-surface"
                      >
                        {body}
                      </Link>
                    ) : (
                      <p className="break-words px-4 py-3 text-sm leading-snug text-ink-soft">{body}</p>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : !data && error ? (
            <ErrorState error={error} onRetry={reload} className="m-4" />
          ) : !data && loading ? (
            <LoadingState label="Loading notices" className="px-4 py-4" />
          ) : (
            <p className="px-4 py-4 text-sm text-muted">No notices yet. Quarterly results, reviews and new logs appear here, never by email or text.</p>
          )}
        </div>
      )}
    </div>
  )
}

/** The account panel's actions, in Sign out's look (TEXT_ACTION), each on its own line; 44 px tall on phones. */
const PANEL_ACTION = cx('mt-3 flex min-h-6 items-center max-sm:min-h-11', TEXT_ACTION)

/** `compact`: a role whose nav leaves Library and Menu out, so the panel links them (D193). */
function UserMenu({ compact }: { compact: boolean }) {
  const { user, signOut } = useAuth()
  const { open, setOpen, ref, button, onBlur, closeToButton } = useMenu()
  return (
    // On phones the panel spans the header, as Notices' does, instead of hanging from the avatar near the screen's edge.
    <div ref={ref} onBlur={onBlur} className="sm:relative">
      {/* The name starts with the initials the button shows, then the user's name and role ("JE, Jordan Ellery, HR business
          partner"), so voice control finds it by what is on screen (WCAG 2.5.3, A11Y-03); tests find it by its ", ". */}
      <button ref={button} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 rounded-sm py-1 pl-1 pr-1.5 transition-colors hover:bg-surface active:bg-surface aria-expanded:bg-surface" aria-expanded={open} aria-label={`${user.initials}, ${user.name}, ${user.roleLabel}`}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-deep text-xs font-bold text-on-dark">{user.initials}</span>
        <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
      </button>
      {/* From 640 px the panel hangs from this 40 px trigger, 2 px lower than the 36 px bell, so 6 px opens it on Notices' line. */}
      {open && (
        <div className="absolute inset-x-6 top-full z-40 mt-2 rounded-sm border border-line bg-canvas p-4 motion-drop shadow-pop sm:inset-x-auto sm:right-0 sm:mt-1.5 sm:w-72">
          <p className="text-sm font-semibold text-ink">{user.name}</p>
          <p className="text-sm text-muted">{user.roleLabel}</p>
          {/* A hairline sets the account's facts apart from its actions. */}
          <p className="mt-2 border-b border-line pb-4 text-sm text-ink-soft">{user.scope}</p>
          {/* One tap away on every screen, with the demo bar and its Help hidden too (D193). */}
          {compact && (
            <Link to="/library" onClick={closeToButton} className={PANEL_ACTION}>
              {SCREEN_NAMES.library}
            </Link>
          )}
          {/* Named as the Menu page's kicker names it, not "Menu" inside a menu. */}
          {compact && user.screens.includes('menu') && (
            <Link to="/menu" onClick={closeToButton} className={PANEL_ACTION}>
              Intervention menu
            </Link>
          )}
          {/* Unsaved input on the page asks first, before the server signs out (UX-03). */}
          <button
            onClick={() => {
              if (confirmLeave()) void signOut()
            }}
            className={PANEL_ACTION}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}

function TopNav() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const { shown: barShown } = useDemoBar()
  const headerRef = useRef<HTMLElement>(null)
  const navRef = useRef<HTMLElement>(null)
  // The page's scroll padding clears this header (global.css), whose height it measures: on a narrow phone the actions
  // take a row of their own, so focus brought into view would otherwise stop under the header (E2E-13).
  // The Ask widget keeps clear of the whole header at the page's top (--chrome-top, D165): the demo bar above this nav,
  // or, while it is hidden, its tab below it (D167).
  useLayoutEffect(() => {
    const header = headerRef.current
    if (!header) return
    const root = document.documentElement
    const place = header.previousElementSibling instanceof HTMLElement ? header.previousElementSibling : null
    const measure = () => {
      root.style.setProperty('--header-height', `${header.offsetHeight}px`)
      root.style.setProperty('--chrome-top', `${header.offsetHeight + (place?.offsetHeight ?? 0) + (barShown ? 0 : DEMO_TAB_HEIGHT)}px`)
    }
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(header)
    if (place) resized.observe(place)
    return () => {
      resized.disconnect()
      root.style.removeProperty('--header-height')
      root.style.removeProperty('--chrome-top')
    }
  }, [barShown])
  // On phones the nav scrolls sideways; its edges fade where more items wait, as the tab rows do. Touch screens hide its
  // scrollbar; a mouse or trackpad (pointer: fine) gets a thin one, so a narrow desktop window can scroll it by dragging.
  // Firefox's Tab also stops on the scrolling nav itself: its ring is drawn inside it, at the screen's edges, and the
  // fade, which would hide it, steps aside meanwhile (E1).
  const [fade] = useEdgeFade(navRef)
  const ask = useAskWidget()
  // HR business partners and managers, the command bar's roles: the nav leaves Library and Menu to the account menu, Help
  // and in-page links (D193).
  const compact = user.role === 'hrbp' || user.role === 'manager'
  // A role that holds both report screens gets one Reports item for the two (D193).
  const reports = user.screens.includes('playbook') && user.screens.includes('summary')
  const items = NAV.filter((n) => user.screens.includes(n.key) && !(compact && (n.key === 'menu' || n.key === 'library')) && !(reports && n.key === 'summary'))
  // When the nav scrolls sideways (narrow screens), keep the current screen's item in view; only the nav moves, never the page.
  useEffect(() => {
    const nav = navRef.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2
  }, [pathname])
  return (
    // Gallup's sticky nav: solid white, a 1 px rule and its shadow, 52 px tall on a computer. The page's one banner
    // landmark; the demo bar stays outside it, so it stays sticky (D197). A short window (a phone turned sideways, a page
    // zoomed to 200 % and more) keeps it in the page's flow: sticky, its 101 to 141 px would cover a quarter of the screen
    // or more. Relative keeps it the box its panels hang from (D197, content-first-noise-reduction).
    <header ref={headerRef} inert={!!ask?.covering} className="no-print sticky top-0 z-30 border-b border-line bg-canvas shadow-pop [@media(height<30rem)]:relative">
      {/* Below lg the nav takes its own full-width row under the logo, scrolling sideways, so phones keep every item (PRD Screens and devices).
          Phones drop the logo's gap and tighten the actions, so the logo and actions share the first row down to 360 px wide. */}
      <Container className="flex flex-wrap items-center sm:gap-x-4 lg:h-13 lg:flex-nowrap xl:gap-x-8">
        <Link to={user.home} className="flex h-14 shrink-0 items-center no-underline hover:no-underline lg:h-auto" aria-label="ImpactLoop home">
          <Wordmark compact />
        </Link>
        <nav
          ref={navRef}
          style={fade}
          aria-label="Main"
          className="relative order-last -mx-6 flex h-11 w-[calc(100%+3rem)] items-center gap-5 overflow-x-auto border-t border-line px-6 [scrollbar-width:none] focus-visible:-outline-offset-2 focus-visible:mask-none! pointer-fine:[scrollbar-color:var(--color-line-strong)_transparent] pointer-fine:[scrollbar-width:thin] lg:order-none lg:mx-0 lg:h-auto lg:w-auto lg:min-w-0 lg:flex-1 lg:gap-3.5 lg:self-stretch lg:border-t-0 lg:px-0 xl:gap-5"
        >
          {items.map((n) => (
            <NavLink
              key={n.key}
              // Reports points at the tab on screen, so the router marks it current on both Playbook and Leadership summary.
              to={reports && n.key === 'playbook' && screenForPath(pathname) === 'summary' ? '/summary' : n.to}
              end={n.to === HOME_PATH}
              // In its letter case, as the routes match (App.tsx): /INTERVENTIONS is Page not found, not the current item (auth-4).
              caseSensitive
              className={({ isActive }) =>
                // At least 24 px wide, so a short name such as "Home" is a full-size target too (E2E-14). Forced colors paint
                // a transparent rule too, so there the current item's rule takes the system's Highlight and the others' the
                // page's Canvas; hover still shows a LinkText rule, apart from Highlight (a11y-1).
                cx(
                  'flex h-full min-w-6 shrink-0 items-center justify-center whitespace-nowrap border-b-3 pt-0.75 text-sm text-ink no-underline transition-colors hover:no-underline focus-visible:-outline-offset-2',
                  isActive ? 'border-brand forced-colors:border-[Highlight]' : 'border-transparent hover:border-line-strong active:border-line-strong forced-colors:border-[Canvas]',
                )
              }
            >
              {reports && n.key === 'playbook' ? REPORTS_NAME : SCREEN_NAMES[n.key]}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          {compact && (
            // The command bar in view (D193), from 640 px as its keys are a computer's, so phones keep the logo and the
            // actions on one row (D37). Closing the bar gives focus back here.
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(OPEN_BAR))}
              aria-label={`${BAR_TEXT.title} (${BAR_KEY})`}
              title={`${BAR_TEXT.title} (${BAR_KEY})`}
              aria-keyshortcuts={BAR_KEY === 'Cmd+K' ? 'Meta+K' : 'Control+K'}
              className="hidden h-9 w-9 items-center justify-center rounded-sm text-ink transition-colors hover:bg-surface active:bg-surface sm:flex"
            >
              <Search className="size-4.5" aria-hidden />
            </button>
          )}
          <Notices />
          {user.screens.includes('log') && (
            // Solid teal on every screen, whatever the page or the Ask widget shows, white only under the pointer and when
            // pressed (D166, retiring D45's quiet shortcut).
            <NavLink
              to="/log"
              title="Log intervention"
              caseSensitive
              className={cx(
                'ml-1 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-sm border px-2.5 text-xs font-medium uppercase tracking-kicker no-underline transition-colors hover:no-underline xl:px-3.5',
                buttonColors('primary'),
              )}
            >
              <Plus className="h-4 w-4" aria-hidden /> <span className="hidden xl:inline">Log intervention</span>
              <span className="sr-only xl:hidden">Log intervention</span>
            </NavLink>
          )}
          <UserMenu compact={compact} />
        </div>
      </Container>
    </header>
  )
}

function Footer() {
  const ask = useAskWidget()
  return (
    // Gallup's footer: white under a full-width teal rule. For the roles with the Ask widget, the footer ends far enough
    // below its text that the launcher never covers the notice, open or not, so opening Ask never moves the page (D165).
    <footer inert={!!ask?.covering} className={cx('mt-16 border-t-4 border-brand bg-canvas text-ink-soft', ask?.covering && 'print:hidden')}>
      <Container className={cx('py-10', ask && 'pb-24 sm:pb-28')}>
        <FooterContent />
      </Container>
    </footer>
  )
}

/**
 * After a page change inside the app, focus moves to the new page's title, so keyboard and screen-reader users start on
 * the new page and hear its name. A page that loads its data first shows its h1 later, so this waits for it (up to 10 s).
 * Focus a page has already placed in main (Check-ins at ?intervention=, Menu at ?entry=), or that the reader has moved
 * since the change, stays where it is. Returns a function that stops the wait.
 */
function focusPageTitle(main: HTMLElement) {
  // The page is inert under a covering Ask view (an /ask address opening it over the role's home): the widget holds focus.
  if (main.closest('[inert]')) return undefined
  // A header link keeps focus through the change; a link on the old page took focus with it, to the page itself.
  const from = document.activeElement
  const placed = () => {
    const now = document.activeElement
    return !!now && now !== document.body && (now !== from || main.contains(now))
  }
  const focusTitle = () => {
    if (placed()) return true
    const title = main.querySelector('h1')
    if (!title) return false
    // The title holds focus only until it loses it: its tabindex goes on blur, so Tab never stops on it.
    if (!title.hasAttribute('tabindex')) {
      title.setAttribute('tabindex', '-1')
      title.addEventListener('blur', () => title.removeAttribute('tabindex'), { once: true })
    }
    // The router has placed the page (its top after a link, where the reader was after Back or Forward, UX-07); the title
    // never moves it.
    title.focus({ preventScroll: true })
    return true
  }
  if (focusTitle()) return undefined
  const observer = new MutationObserver(() => {
    if (focusTitle()) stop()
  })
  const timer = window.setTimeout(stop, 10_000)
  function stop() {
    observer.disconnect()
    window.clearTimeout(timer)
  }
  observer.observe(main, { childList: true, subtree: true })
  return stop
}

/**
 * Skip to content moves focus to the main content itself instead of following its "#main" link: a link to a fragment
 * adds a history entry the router did not make, and Back into that entry would drop unsaved input without asking
 * (UX-03). main holds its tabindex only until it loses focus, as a page title does, so Tab never stops on it.
 */
function skipToContent(main: HTMLElement) {
  if (!main.hasAttribute('tabindex')) {
    main.setAttribute('tabindex', '-1')
    main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true })
  }
  main.focus({ preventScroll: true })
  // Where the link would have scrolled: the content's top, just below the sticky header (scroll-padding-top).
  main.scrollIntoView()
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  return (
    // The Ask widget, for the roles that ask (the Ask tab's roles until D165); nothing of it exists for the others.
    <DemoBarProvider userId={user.id}>
      <AskWidgetProvider enabled={user.screens.includes('ask')}>
        {/* F10: the page in main lends Loopy its fill handlers (B3). */}
        <PageBridgeProvider>
          <Shell>{children}</Shell>
        </PageBridgeProvider>
      </AskWidgetProvider>
    </DemoBarProvider>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { user, meta } = useAuth()
  const { pathname } = useLocation()
  const ask = useAskWidget()
  const covering = !!ask?.covering
  const main = useRef<HTMLElement>(null)
  // The path last shown: null before the first, whose focus stays as the browser gives it to a newly loaded page.
  const shown = useRef<string | null>(null)
  // Each screen names itself in the browser tab, history and bookmarks (WCAG 2.4.2). While the Ask widget covers the page,
  // the tab says Ask; when it collapses or closes on the same page, the page's own title (which a page may have set
  // itself, such as Not available) comes back.
  const titled = useRef<{ path: string | null; saved: string | null }>({ path: null, saved: null })
  useEffect(() => {
    const t = titled.current
    const pathChanged = t.path !== pathname
    t.path = pathname
    if (covering) {
      if (t.saved === null) t.saved = pathChanged ? pageTitle(pathname, user.screens, meta.teams) : document.title
      document.title = pageTitle('/ask', user.screens)
    } else if (t.saved !== null && !pathChanged) {
      document.title = t.saved
      t.saved = null
    } else {
      t.saved = null
      if (pathChanged) document.title = pageTitle(pathname, user.screens, meta.teams)
    }
  }, [pathname, user.screens, meta.teams, covering])
  useEffect(() => {
    const previous = shown.current
    // The same path again (React StrictMode runs this twice on the first load) changes nothing more.
    if (previous === pathname) return
    shown.current = pathname
    // Where the new page starts is ScrollRestoration's (App.tsx): at its top after a link, where the reader was on it
    // after Back or Forward (UX-07).
    if (previous === null || !main.current) return
    // Stops waiting for the title on the next page change.
    return focusPageTitle(main.current)
  }, [pathname, user.screens])
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <a
        href="#main"
        inert={covering}
        onClick={(e) => {
          if (!main.current) return
          e.preventDefault()
          skipToContent(main.current)
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-sm focus:bg-canvas focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-pop"
      >
        Skip to content
      </a>
      <DemoBarPlace />
      <TopNav />
      {/* Right after the main navigation, outside main: in Tab order where the Ask tab was, the same on every screen. */}
      <AskWidgetSlot />
      {/* F17: docked, the page keeps clear of the compact window (its 400 px, its 24 px edge and a 24 px gap), with the
          page's own 24 px gutter on the other side from xl, where the container drops its own. */}
      <main
        id="main"
        ref={main}
        inert={covering}
        className={cx('flex-1', covering && 'print:hidden', ask?.dock === 'right' && 'pr-112 xl:pl-6', ask?.dock === 'left' && 'pl-112 xl:pr-6')}
      >
        {children}
      </main>
      <Footer />
      {/* P4 phase 2: nothing of it is drawn until Ctrl+K (Cmd+K on a Mac) or the header's Go to a page button opens it. */}
      <CommandBar />
    </div>
  )
}
