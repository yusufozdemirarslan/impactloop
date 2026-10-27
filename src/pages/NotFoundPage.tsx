import { ButtonLink, Container } from '../components/ui/primitives'

export default function NotFoundPage() {
  return (
    <Container className="py-24">
      <div className="mx-auto max-w-xl text-center">
        <p className="eyebrow">Page not found</p>
        <h1 className="mt-3 font-serif text-[36px]">This page does not exist</h1>
        <p className="mt-3 text-ink-soft">The link may be out of date. Your home screen lists every intervention and notice for your role.</p>
        <ButtonLink to="/" className="mt-6">
          Go to Home
        </ButtonLink>
      </div>
    </Container>
  )
}
