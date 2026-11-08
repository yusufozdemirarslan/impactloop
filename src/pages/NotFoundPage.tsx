import { useEffect } from 'react'
import { NOT_FOUND_TITLE } from '../../shared/access'
import { useAuth } from '../components/layout/AuthContext'
import { ButtonLink, Container, Eyebrow } from '../components/ui/primitives'

/** An unknown path, and an intervention or team that does not exist (E2E-04). */
export default function NotFoundPage() {
  const { user } = useAuth()
  // The shell titles an unknown path so already; a detail page's own title named the record (E2E-04).
  useEffect(() => {
    document.title = NOT_FOUND_TITLE
  }, [])
  return (
    <Container className="py-24">
      <div className="mx-auto max-w-xl text-center">
        <Eyebrow tone="brand">Page not found</Eyebrow>
        <h1 className="mt-2 text-balance font-serif text-3xl leading-display sm:text-4xl">This page does not exist</h1>
        {/* Centered, so balanced at every width (PageHeader's left-aligned ledes stay text-pretty on a phone). */}
        <p className="mt-3 text-balance text-lg font-light text-ink">The link may be out of date. Start again from your home screen.</p>
        {/* Each role has its own home: reviewers start at the review queue and administrators at Administration (R-16). */}
        <ButtonLink to={user.home} className="mt-6">
          Go to your home screen
        </ButtonLink>
      </div>
    </Container>
  )
}
