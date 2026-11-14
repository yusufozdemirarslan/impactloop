import { useEffect, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { NOT_AVAILABLE_TITLE, screenForPath } from '../../../shared/access'
import { useAuth } from './AuthContext'
import { useDemoBar } from '../../lib/demoBar'
import { midSentence } from '../../lib/format'
import NotFoundPage from '../../pages/NotFoundPage'
import { ButtonLink, Container } from '../ui/primitives'

/** Shows a screen only to roles allowed to open it (PRD Section 4). The server enforces the same rule. */
export function RoleGate({ screen, children }: { screen: string; children: ReactNode }) {
  const { user } = useAuth()
  const { pathname } = useLocation()
  // As the server answers the address (D108): one it does not know, such as /interventions/IL-abc, is Page not found for
  // every role, before the role is checked (home-9).
  if (!screenForPath(pathname)) return <NotFoundPage />
  if (user.screens.includes(screen)) return <>{children}</>
  return <NotAvailable />
}

/**
 * The page in place of a screen the role may not open, or of a record outside its scope, whose reason the server gives
 * ("This team is outside your scope.", E2E-04). Its one action leads home.
 */
export function NotAvailable({ reason }: { reason?: string }) {
  const { user } = useAuth()
  // The role switch lives in the demo bar, which the reader may have hidden (D167).
  const bar = useDemoBar()
  // The shell titles a screen the role may not open so already; a detail page's own title named the record (E2E-04).
  useEffect(() => {
    document.title = NOT_AVAILABLE_TITLE
  }, [])
  return (
    <Container className="py-24">
      <div className="mx-auto max-w-xl text-center">
        {/* The role name stays on one line from 640 px; on a phone "HR business partner role" is wider than the column. */}
        <h1 className="text-balance font-serif text-3xl leading-display sm:text-4xl">
          Not available for the <span className="sm:whitespace-nowrap">{midSentence(user.roleLabel)}</span> role
        </h1>
        {/* Centered, so balanced at every width (PageHeader's left-aligned ledes stay text-pretty on a phone). */}
        <p className="mt-3 text-balance text-lg font-light text-ink">
          {reason && `${reason} `}
          {user.roles.length > 1 ? (bar.shown ? 'Choose another demo role at the top of the screen.' : 'Show the demo bar, under the header at the right, to choose another demo role.') : 'Each role sees only what it needs.'}
        </p>
        <ButtonLink to={user.home} className="mt-6">
          Go to your home screen
        </ButtonLink>
      </div>
    </Container>
  )
}
