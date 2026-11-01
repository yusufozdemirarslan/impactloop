import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { useAuth } from './AuthContext'
import { midSentence } from '../../lib/format'
import { ButtonLink, Container } from '../ui/primitives'

/** Shows a screen only to roles allowed to open it (PRD Section 4). The server enforces the same rule. */
export function RoleGate({ screen, children }: { screen: string; children: ReactNode }) {
  const { user } = useAuth()
  if (user.screens.includes(screen)) return <>{children}</>
  return (
    <Container className="py-24">
      <div className="mx-auto max-w-xl text-center">
        <Lock className="mx-auto h-8 w-8 text-muted" aria-hidden />
        <h1 className="mt-4 text-balance font-serif text-3xl leading-[1.1] sm:text-4xl">Not available for the {midSentence(user.roleLabel)} role</h1>
        <p className="mt-3 text-balance text-lg font-light text-ink">
          {user.roles.length > 1 ? 'Each role sees only what it needs. Choose another demo role at the top of the screen.' : 'Each account has one role, and each role sees only what it needs.'}
        </p>
        <ButtonLink to={user.home} className="mt-6">
          Go to my home screen
        </ButtonLink>
      </div>
    </Container>
  )
}
