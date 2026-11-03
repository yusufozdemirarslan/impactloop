import { useEffect, useRef } from 'react'
import { EntryBar } from '../components/layout/EntryBar'
import { Wordmark } from '../components/layout/Logo'
import { Button } from '../components/ui/primitives'

/**
 * Shown in place of the app when a screen fails to draw (K7), instead of React Router's developer screen: the app's own
 * error wording, and Try again, which loads the page again; Back still leaves it. Outside the app shell, which may be
 * what failed, so it keeps sign-in's frame with the Synthetic data label (UX-20).
 */
export default function RenderErrorPage() {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.title = 'This could not be loaded · ImpactLoop'
    // Focus that went with the screen that failed goes to the title, as after a page change (A11Y-01).
    if (!document.activeElement || document.activeElement === document.body) title.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <EntryBar />
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="w-full max-w-xl">
          <Wordmark />
          <h1 ref={title} tabIndex={-1} className="mt-8 text-balance font-serif text-3xl leading-display sm:text-4xl">
            This could not be loaded
          </h1>
          <p className="mt-3 text-pretty text-lg font-light text-ink">Something went wrong. Try again.</p>
          <Button className="mt-6" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      </main>
    </div>
  )
}
