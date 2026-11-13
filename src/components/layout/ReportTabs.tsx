import { NavLink } from 'react-router'
import { REPORTS_NAME, SCREEN_NAMES } from '../../../shared/access'
import { useAuth } from './AuthContext'
import { Container, cx } from '../ui/primitives'

const TABS = [
  { key: 'playbook', to: '/playbook' },
  { key: 'summary', to: '/summary' },
] as const

/**
 * Playbook and Leadership summary as the two tabs of Reports, for a role that opens both (D193). Links, not ARIA tabs:
 * each screen keeps its own address, title and server check, so Back, reload and the unsaved-wording check (UX-03) work
 * as on any page change. Each page draws its own copy, so the pressed link leaves with its page and focus moves to the
 * new page's title, as after any link.
 */
export function ReportTabs() {
  const { user } = useAuth()
  if (!TABS.every((t) => user.screens.includes(t.key))) return null
  return (
    <Container className="no-print pt-6">
      <nav aria-label={REPORTS_NAME} className="flex gap-6 border-b border-line">
        {TABS.map((t) => (
          <NavLink
            key={t.key}
            to={t.to}
            // In its letter case, as the routes match (App.tsx), like the main navigation (auth-4).
            caseSensitive
            className={({ isActive }) =>
              // The Tabs look at 16 px, 43 px tall. Forced colors give the current tab's rule the system's Highlight and the
              // other's the page's Canvas (a11y-1).
              cx(
                '-mb-px border-b-3 pb-3 pt-1 text-base font-semibold no-underline transition-colors hover:no-underline',
                isActive ? 'border-brand text-ink forced-colors:border-[Highlight]' : 'border-transparent text-muted hover:text-ink active:text-ink forced-colors:border-[Canvas]',
              )
            }
          >
            {SCREEN_NAMES[t.key]}
          </NavLink>
        ))}
      </nav>
    </Container>
  )
}
