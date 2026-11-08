import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { AlertCircle, Loader2 } from 'lucide-react'
import type { MeDto } from '../types'
import { api, ApiError } from '../lib/api'
import { EntryBar } from '../components/layout/EntryBar'
import { Wordmark } from '../components/layout/Logo'
import { Button, Eyebrow } from '../components/ui/primitives'
import { safeNext } from '../lib/safeNext'

/** FR-17: the data-use notice, accepted at first sign-in. */
export default function WelcomePage() {
  const [params] = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Outside the app shell, which titles every other screen (WCAG 2.4.2); the PRD's name for this page.
  useEffect(() => {
    document.title = 'Data-use notice · ImpactLoop'
  }, [])
  const accept = async () => {
    setBusy(true)
    try {
      const { user } = await api<MeDto>('/auth/accept-notice', { method: 'POST' })
      window.location.assign(safeNext(params.get('next'), user.home, window.location.origin))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The server could not be reached. Try again.')
      setBusy(false)
    }
  }
  const signOut = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
    window.location.assign('/login')
  }
  return (
    // Sign-in's frame: the utility bar, then the notice centered in the space below it (UX-20).
    <div className="flex min-h-screen flex-col bg-canvas">
      <EntryBar />
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="w-full max-w-xl">
          <Wordmark />
          <Eyebrow tone="brand" className="mt-8">
            Before you start
          </Eyebrow>
          <h1 className="mt-2 text-balance font-serif text-3xl leading-display sm:text-4xl">How ImpactLoop uses this information</h1>
          {/* A ruled list in ink, not a checkmark feature list. */}
          <ul className="mt-6 divide-y divide-line border-y border-line text-base leading-relaxed text-ink">
            {[
              'ImpactLoop shows team-level results only. It never shows individual answers, who responded, or groups of fewer than 4 people.',
              'Please do not type people’s names into questions or forms.',
              'ImpactLoop information never feeds ratings, rankings, or pay, and it never evaluates managers.',
              'Fixed rules produce every number and verdict; the AI only explains them, and people decide what to do next.',
              'All data in this release is synthetic: a fictional bank’s contact centers with no real employees.',
            ].map((t) => (
              <li key={t} className="py-3 text-pretty">
                {t}
              </li>
            ))}
          </ul>
          {error && (
            <p role="alert" className="mt-4 flex items-start gap-2 border-l-3 border-danger px-3 py-2.5 text-sm text-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Button size="lg" onClick={accept} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              I understand and agree
            </Button>
            <button onClick={signOut} className="inline-flex min-h-6 items-center text-sm font-semibold text-brand-strong transition-colors hover:text-brand-hover hover:underline active:text-brand-hover active:underline">
              Sign out
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}
