import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { Bell, Calendar, ChevronDown, CircleHelp, Plus } from 'lucide-react'
import { noticeTarget, screenForPath, type Screen } from '../../../shared/access'
import type { NotificationsDto, Role } from '../../types'
import { ROLE_LABELS } from '../../types'
import { api, ApiError, useApi } from '../../lib/api'
import { formatDate, formatShortDate } from '../../lib/format'
import { wholeDates } from '../../lib/wholeDates'
import { useAuth } from './AuthContext'
import { Wordmark } from './Logo'
import { Container, cx, useEdgeFade } from '../ui/primitives'
import { useToast } from '../ui/Toast'

const NAV: { key: string; to: string; label: string }[] = [
  { key: 'home', to: '/', label: 'Home' },
  { key: 'ask', to: '/ask', label: 'Ask' },
  { key: 'interventions', to: '/interventions', label: 'Interventions' },
  { key: 'checkins', to: '/check-ins', label: 'Check-ins' },
  { key: 'teams', to: '/teams', label: 'Team results' },
  { key: 'playbook', to: '/playbook', label: 'Playbook' },
  { key: 'summary', to: '/summary', label: 'Leadership summary' },
  { key: 'review', to: '/review', label: 'Review queue' },
  { key: 'dataguide', to: '/data-guide', label: 'Data guide' },
  { key: 'admin', to: '/admin', label: 'Administration' },
  { key: 'menu', to: '/menu', label: 'Menu' },
  { key: 'library', to: '/library', label: 'Library' },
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
    setBusy(true)
    switchRole(choice).catch((e: unknown) => {
      setBusy(false)
      setChoice(user.role)
      toast(e instanceof ApiError ? e.message : 'The role could not be switched. Check your connection and try again.', 'error')
    })
  }
  return (
    // If the select and "Switch" don't fit side by side on a narrow phone, "Switch" wraps below rather than widening the page.
    <div
      className="inline-flex max-w-full shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 lg:border-l lg:border-line-strong lg:pl-5"
      onKeyDown={(e) => {
        // Escape keeps the current role.
        if (e.key !== 'Escape' || busy || choice === user.role) return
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
          className="h-6 rounded-t-sm border-0 border-b-2 border-ink-soft bg-surface px-1.5 text-xs font-semibold normal-case tracking-normal text-ink focus:border-brand max-sm:h-8 max-sm:text-base"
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
          className="h-6 rounded-sm border border-brand bg-brand px-2 font-medium text-ink transition-colors hover:bg-canvas active:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
        >
          Switch
        </button>
      )}
    </div>
  )
}

function UtilityBar() {
  const { meta, user } = useAuth()
  const { pathname } = useLocation()
  return (
    // Gallup's utility bar: white, small tracked capitals, items set apart by thin rules from sm up.
    <div className="no-print border-b border-line bg-canvas text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
      {/* Below lg the bar wraps instead of overlapping: phones drop the workspace name, never the synthetic label or the date. */}
      <Container className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1.5 py-1.5 sm:gap-x-5 lg:flex-nowrap lg:py-0">
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden truncate text-ink md:inline">{meta.workspace}</span>
          <span className="shrink-0 rounded-sm border border-ink-soft px-1.5 py-px text-ink">Synthetic data</span>
        </div>
        {/* Every screen shows the current date, phones included (PRD Screens and devices). */}
        <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <Calendar className="h-3.5 w-3.5" aria-hidden /> <span className="sr-only sm:not-sr-only">Current date:</span> <span className="text-ink">{formatDate(meta.currentDate)}</span>
        </span>
        {/* Library is reached through Help for these roles, so Help shows when it is the current screen. */}
        <Link
          to="/library"
          className={cx(
            'inline-flex h-6 min-w-6 shrink-0 items-center justify-center gap-1.5 no-underline hover:text-brand-strong hover:no-underline active:text-brand-strong lg:border-l lg:border-line-strong lg:pl-5',
            pathname.startsWith('/library') && (user.role === 'hrbp' || user.role === 'manager') ? 'text-brand-strong' : 'text-ink',
          )}
        >
          <CircleHelp className="h-3.5 w-3.5" aria-hidden /> <span className="sr-only sm:not-sr-only">Help</span>
        </Link>
        {/* A role chosen but not switched to is dropped when the page changes. */}
        {user.roles.length > 1 && <RoleSwitch key={pathname} />}
      </Container>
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
  return { open, setOpen, ref, button, onBlur }
}

function Notices() {
  const { user } = useAuth()
  const { open, setOpen, ref, button, onBlur } = useMenu()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { data, reload } = useApi<NotificationsDto>(`/notifications?at=${encodeURIComponent(pathname)}`)
  const unread = data?.unread ?? 0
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
      <button ref={button} onClick={toggle} className="relative flex h-9 w-9 items-center justify-center rounded-sm text-ink transition-colors hover:bg-surface active:bg-surface aria-expanded:bg-surface" aria-label={unread ? `${unread} unread notices` : 'Notices'} aria-expanded={open}>
        <Bell className="size-4.5" />
        {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-2xs font-bold text-on-dark">{unread}</span>}
      </button>
      {open && (
        <div className="absolute inset-x-6 top-full z-40 mt-2 rounded-sm border border-line bg-canvas shadow-pop sm:inset-x-auto sm:right-0 sm:w-80">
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
                    {to ? (
                      <button
                        className="block w-full px-4 py-3 text-left text-sm leading-snug text-ink-soft hover:bg-surface focus-visible:-outline-offset-2 active:bg-surface"
                        onClick={() => {
                          setOpen(false)
                          navigate(to)
                        }}
                      >
                        {body}
                      </button>
                    ) : (
                      <p className="px-4 py-3 text-sm leading-snug text-ink-soft">{body}</p>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="px-4 py-4 text-sm text-muted">No notices yet. Quarterly results, reviews and new logs appear here, never by email or text.</p>
          )}
        </div>
      )}
    </div>
  )
}

function UserMenu() {
  const { user, signOut } = useAuth()
  const { open, setOpen, ref, button, onBlur } = useMenu()
  return (
    <div ref={ref} onBlur={onBlur} className="relative">
      <button ref={button} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 rounded-sm py-1 pl-1 pr-1.5 transition-colors hover:bg-surface active:bg-surface aria-expanded:bg-surface" aria-expanded={open} aria-label={`${user.name}, ${user.roleLabel}`}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-deep text-xs font-bold text-on-dark">{user.initials}</span>
        <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-sm border border-line bg-canvas p-4 shadow-pop">
          <p className="text-sm font-semibold text-ink">{user.name}</p>
          <p className="text-sm text-muted">{user.roleLabel}</p>
          <p className="mt-2 text-sm text-ink-soft">{user.scope}</p>
          <p className="mt-4 text-sm text-ink-soft">ImpactLoop information never feeds ratings, rankings, or pay.</p>
          <button onClick={signOut} className="mt-2 inline-flex min-h-6 items-center text-sm font-semibold text-brand-strong transition-colors hover:text-brand-hover hover:underline active:text-brand-hover active:underline">
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}

/** Screens with a primary action of their own: saving a log, asking, adding a menu option, requesting or approving a summary. */
const OWN_PRIMARY: Screen[] = ['log', 'ask', 'menu', 'summary']

function TopNav() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const navRef = useRef<HTMLElement>(null)
  // On phones the nav scrolls sideways; its edges fade where more items wait, as the tab rows do. Touch screens hide its
  // scrollbar; a mouse or trackpad (pointer: fine) gets a thin one, so a narrow desktop window can scroll it by dragging.
  const [fade] = useEdgeFade(navRef)
  // The header's Log shortcut steps back to the secondary style where the page has its own primary action, and on the
  // not-found and not-available pages, whose one primary action leads home, so each screen keeps one primary action.
  const screen = screenForPath(pathname)
  const quietLog = screen === null || !user.screens.includes(screen) || OWN_PRIMARY.includes(screen)
  // Library and Menu stay reachable through Help and in-page links, keeping the bar uncrowded.
  const compact = user.role === 'hrbp' || user.role === 'manager'
  const items = NAV.filter((n) => user.screens.includes(n.key) && !(compact && (n.key === 'menu' || n.key === 'library')))
  // When the nav scrolls sideways (narrow screens), keep the current screen's item in view; only the nav moves, never the page.
  useEffect(() => {
    const nav = navRef.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2
  }, [pathname])
  return (
    // Gallup's sticky nav: solid white, a 1 px rule and its shadow, 52 px tall on a computer.
    <div className="no-print sticky top-0 z-30 border-b border-line bg-canvas shadow-pop">
      {/* Below lg the nav takes its own full-width row under the logo, scrolling sideways, so phones keep every item (PRD Screens and devices).
          Phones drop the logo's gap and tighten the actions, so the logo and actions share the first row down to 360 px wide. */}
      <Container className="flex flex-wrap items-center sm:gap-x-4 lg:h-13 lg:flex-nowrap xl:gap-x-8">
        <Link to={user.home} className="flex h-14 shrink-0 items-center no-underline hover:no-underline lg:h-auto" aria-label="ImpactLoop home">
          <Wordmark />
        </Link>
        <nav
          ref={navRef}
          style={fade}
          aria-label="Main"
          className="relative order-last -mx-6 flex h-11 w-[calc(100%+3rem)] items-center gap-5 overflow-x-auto border-t border-line px-6 [scrollbar-width:none] pointer-fine:[scrollbar-color:var(--color-line-strong)_transparent] pointer-fine:[scrollbar-width:thin] lg:order-none lg:mx-0 lg:h-auto lg:w-auto lg:min-w-0 lg:flex-1 lg:gap-3.5 lg:self-stretch lg:border-t-0 lg:px-0 xl:gap-5"
        >
          {items.map((n) => (
            <NavLink
              key={n.key}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                cx('flex h-full shrink-0 items-center whitespace-nowrap border-b-3 pt-0.75 text-sm text-ink no-underline transition-colors hover:no-underline focus-visible:-outline-offset-2', isActive ? 'border-brand' : 'border-transparent hover:border-line-strong active:border-line-strong')
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Notices />
          {user.screens.includes('log') && (
            <NavLink
              to="/log"
              title="Log intervention"
              className={cx(
                'ml-1 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-sm border border-brand px-2.5 text-xs font-medium uppercase tracking-kicker text-ink no-underline transition-colors hover:no-underline xl:px-3.5',
                quietLog ? 'bg-canvas hover:bg-surface active:bg-surface' : 'bg-brand hover:bg-canvas active:bg-surface',
              )}
            >
              <Plus className="h-4 w-4" aria-hidden /> <span className="hidden xl:inline">Log intervention</span>
              <span className="sr-only xl:hidden">Log intervention</span>
            </NavLink>
          )}
          <UserMenu />
        </div>
      </Container>
    </div>
  )
}

function Footer() {
  const { meta } = useAuth()
  return (
    // Gallup's footer: white under a full-width green rule.
    <footer className="mt-24 border-t-4 border-brand bg-canvas text-ink-soft">
      <Container className="py-10">
        <Wordmark />
        <div className="mt-6 border-t border-line pt-6 text-sm leading-relaxed">
          <p className="max-w-4xl font-semibold text-ink">All data shown is synthetic: a fictional bank&rsquo;s contact centers with no real employees.</p>
          <p className="mt-1 max-w-4xl">ImpactLoop reports at team level only, never claims proof of causation, and leaves decisions to people. {meta.gallupNotice}</p>
        </div>
      </Container>
    </footer>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-sm focus:bg-canvas focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-pop">
        Skip to content
      </a>
      <UtilityBar />
      <TopNav />
      <main id="main" className="flex-1">
        {children}
      </main>
      <Footer />
    </div>
  )
}
