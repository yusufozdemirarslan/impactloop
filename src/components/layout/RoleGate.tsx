import { useEffect, type ReactNode } from 'react'
import { NOT_AVAILABLE_TITLE } from '../../../shared/access'
import { useLeadsHome } from './AppShell'
import { useAuth } from './AuthContext'
import { midSentence } from '../../lib/format'
import { ButtonLink, Container } from '../ui/primitives'

/** Shows a screen only to roles allowed to open it (PRD Section 4). The server enforces the same rule. */
export function RoleGate({ screen, children }: { screen: string; children: ReactNode }) {
  const { user } = useAuth()
  if (user.screens.includes(screen)) return <>{children}</>
  return <NotAvailable />
}

/**
 * The page in place of a screen the role may not open, or of a record outside its scope, whose reason the server gives
 * ("This team is outside your scope.", E2E-04). Its one action leads home.
 */
export function NotAvailable({ reason }: { reason?: string }) {
  const { user } = useAuth()
  useLeadsHome()
  // The shell titles a screen the role may not open so already; a detail page's own title named the record (E2E-04).
  useEffect(() => {
    document.title = NOT_AVAILABLE_TITLE
  }, [])
  return (
    <Container className="py-24">
      <div className="mx-auto max-w-xl text-center">
        <h1 className="text-balance font-serif text-3xl leading-display sm:text-4xl">Not available for the {midSentence(user.roleLabel)} role</h1>
        <p className="mt-3 text-balance text-lg font-light text-ink">
          {reason && `${reason} `}
          {user.roles.length > 1 ? 'Each role sees only what it needs. Choose another demo role at the top of the screen.' : 'Each account has one role, and each role sees only what it needs.'}
        </p>
        <ButtonLink to={user.home} className="mt-6">
          Go to your home screen
        </ButtonLink>
      </div>
    </Container>
  )
}
