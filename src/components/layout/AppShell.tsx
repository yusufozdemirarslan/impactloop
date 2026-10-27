import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { Bell, ChevronDown, CircleHelp, Plus, Search, Calendar } from 'lucide-react'
import type { Role } from '../../types'
import { getDashboard, getGallupNotice, getOrg, getUsers } from '../../lib/api'
import { formatDate } from '../../lib/dates'
import { ROLE_HOME, ROLE_SCREENS, useRole } from './RoleContext'
import { Wordmark } from './Logo'
import { Container, cx } from '../ui/primitives'
import { useDemoNotice } from '../ui/DemoNotice'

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

function UtilityBar() {
  const { role, setRole } = useRole()
  const navigate = useNavigate()
  const notice = useDemoNotice()
  const org = getOrg()
  return (
    <div className="no-print bg-utility text-[13px] text-on-dark-muted">
      <Container className="flex h-9 items-center justify-between gap-6">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-on-dark">{org.workspace}</span>
          <span className="rounded-sm border border-on-dark-muted/40 px-1.5 py-px text-[11px] font-semibold uppercase tracking-[0.08em] text-on-dark-muted">Synthetic data</span>
        </div>
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" aria-hidden /> Current date: <span className="text-on-dark">{formatDate(org.currentDate)}</span>
          </span>
          <button onClick={() => notice('Search is not part of this prototype.')} className="inline-flex items-center gap-1.5 text-on-dark-muted hover:text-on-dark">
            <Search className="h-3.5 w-3.5" aria-hidden /> Search
          </button>
          <Link to="/library" className="inline-flex items-center gap-1.5 text-on-dark-muted hover:text-on-dark">
            <CircleHelp className="h-3.5 w-3.5" aria-hidden /> Help
          </Link>
          <label className="inline-flex items-center gap-2">
            <span>Demo role</span>
            <select
              value={role}
              onChange={(e) => {
                const r = e.target.value as Role
                setRole(r)
                navigate(ROLE_HOME[r])
              }}
              className="h-6 rounded-sm border border-on-dark-muted/40 bg-utility px-1.5 text-[13px] font-semibold text-on-dark"
            >
              {getUsers().map((u) => (
                <option key={u.role} value={u.role}>
                  {u.roleLabel}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Container>
    </div>
  )
}

function UserMenu() {
  const { user } = useRole()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const notice = useDemoNotice()
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 rounded-sm py-1 pl-1 pr-1.5 hover:bg-surface" aria-expanded={open} aria-label={`${user.name}, ${user.roleLabel}`} title={`${user.name} · ${user.roleLabel}`}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-deep text-[12px] font-bold text-on-dark">{user.initials}</span>
        <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-sm border border-line bg-canvas p-4 shadow-pop">
          <p className="text-sm font-semibold text-ink">{user.name}</p>
          <p className="text-[13px] text-muted">{user.roleLabel}</p>
          <p className="mt-2 text-[13px] text-ink-soft">{user.scope}</p>
          <div className="mt-3 border-t border-line pt-3 text-[13px] text-ink-soft">
            Data-use notice accepted at first sign-in. ImpactLoop information never feeds ratings, rankings, or pay.
          </div>
          <button onClick={() => notice('Sign-out is not part of this prototype.')} className="mt-3 text-[13px] font-semibold text-brand-strong">
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}

function TopNav() {
  const { role } = useRole()
  const allowed = ROLE_SCREENS[role]
  // Library and Menu stay reachable through Help, the footer and in-page links, keeping the bar uncrowded.
  const compact = role === 'hrbp' || role === 'manager'
  const items = NAV.filter((n) => allowed.includes(n.key) && !(compact && (n.key === 'menu' || n.key === 'library')))
  const notices = role === 'hrbp' || role === 'manager' ? getDashboard(role).needsAttention.length : 0
  return (
    <div className="no-print sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur">
      <Container className="flex h-[68px] items-center gap-6 xl:gap-8">
        <Link to={ROLE_HOME[role]} className="shrink-0 no-underline hover:no-underline" aria-label="ImpactLoop home">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="flex min-w-0 flex-1 items-center gap-3.5 self-stretch xl:gap-5">
          {items.map((n) => (
            <NavLink
              key={n.key}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                cx(
                  'flex h-full items-center whitespace-nowrap border-b-[3px] pt-[3px] text-[14px] font-semibold no-underline hover:text-ink hover:no-underline',
                  isActive ? 'border-brand text-ink' : 'border-transparent text-ink-soft',
                )
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          {notices > 0 && (
            <Link to="/" className="relative flex h-9 w-9 items-center justify-center rounded-sm text-ink-soft hover:bg-surface" aria-label={`${notices} notices`}>
              <Bell className="h-[18px] w-[18px]" />
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-on-dark">{notices}</span>
            </Link>
          )}
          {allowed.includes('log') && (
            <Link to="/log" title="Log intervention" className="ml-1 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-sm bg-brand-strong px-2.5 xl:px-3.5 text-[13px] font-semibold text-on-dark no-underline hover:bg-brand-hover hover:no-underline">
              <Plus className="h-4 w-4" aria-hidden /> <span className="hidden xl:inline">Log intervention</span><span className="sr-only xl:hidden">Log intervention</span>
            </Link>
          )}
          <UserMenu />
        </div>
      </Container>
    </div>
  )
}

function Footer() {
  const { role } = useRole()
  const allowed = ROLE_SCREENS[role]
  const SCREEN_OF: Record<string, string> = { '/': 'home', '/playbook': 'playbook', '/summary': 'summary', '/library': 'library', '/data-guide': 'dataguide', '/menu': 'menu', '/review': 'review' }
  const visible = (links: [string, string][]) => links.filter(([, to]) => allowed.includes(SCREEN_OF[to]))
  return (
    <footer className="mt-24 bg-utility text-on-dark-muted">
      <Container className="py-12">
        <div className="grid grid-cols-[1.4fr_1fr_1fr_1fr] gap-10">
          <div>
            <Wordmark inverted />
            <p className="mt-4 max-w-sm text-[14px] leading-relaxed">
              Learn whether your team&rsquo;s engagement interventions made a difference, with the confidence and limits stated plainly.
            </p>
          </div>
          <FooterCol title="Product" links={visible([['Home', '/'], ['Playbook', '/playbook'], ['Leadership summary', '/summary']])} />
          <FooterCol title="How it works" links={visible([['Method notes', '/library'], ['Data guide', '/data-guide'], ['Intervention menu', '/menu']])} />
          <FooterCol title="Trust" links={visible([['Privacy minimum', '/library'], ['Review queue', '/review'], ['Risk register', '/review']])} />
        </div>
        <div className="mt-10 border-t border-on-dark-muted/25 pt-6 text-[13px] leading-relaxed">
          <p className="font-semibold text-on-dark">All data shown is synthetic: a fictional bank&rsquo;s contact centers with no real employees.</p>
          <p className="mt-1">
            ImpactLoop reports at team level only, never claims proof of causation, and leaves decisions to people. Front-end prototype on static data. {getGallupNotice()}
          </p>
        </div>
      </Container>
    </footer>
  )
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  if (links.length === 0) return <div />
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-on-dark">{title}</p>
      <ul className="mt-3 space-y-2 text-[14px]">
        {links.map(([l, to]) => (
          <li key={l}>
            <Link to={to} className="text-on-dark-muted hover:text-on-dark">
              {l}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:bg-canvas focus:p-2">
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
