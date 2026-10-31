import { useAuth } from '../components/layout/AuthContext'
import { ButtonLink, Container } from '../components/ui/primitives'

export default function NotFoundPage() {
  const { user } = useAuth()
  return (
    <Container className="py-24">
      <div className="mx-auto max-w-xl text-center">
        <p className="eyebrow">Page not found</p>
        <h1 className="mt-3 font-serif text-[36px] leading-[1.1]">This page does not exist</h1>
        <p className="mt-3 text-ink-soft">The link may be out of date. Start again from your home screen.</p>
        {/* Each role has its own home: reviewers start at the review queue and administrators at Administration (R-16). */}
        <ButtonLink to={user.home} className="mt-6">
          Go to my home screen
        </ButtonLink>
      </div>
    </Container>
  )
}
