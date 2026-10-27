import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { ROLE_HOME, ROLE_SCREENS, useRole } from './RoleContext'
import { ButtonLink, Container } from '../ui/primitives'

/** Shows a screen only to roles allowed to open it (PRD Section 4). */
export function RoleGate({ screen, children }: { screen: string; children: ReactNode }) {
  const { role, user } = useRole()
  if (ROLE_SCREENS[role].includes(screen)) return <>{children}</>
  return (
    <Container className="py-24">
      <div className="mx-auto max-w-xl text-center">
        <Lock className="mx-auto h-8 w-8 text-muted" aria-hidden />
        <h1 className="mt-4 font-serif text-[32px]">Not available for the {user.roleLabel.toLowerCase()} role</h1>
        <p className="mt-3 text-ink-soft">
          Each account has one role, and each role sees only what it needs. Switch the demo role in the bar above, or go to your home screen.
        </p>
        <ButtonLink to={ROLE_HOME[role]} className="mt-6">
          Go to my home screen
        </ButtonLink>
      </div>
    </Container>
  )
}
