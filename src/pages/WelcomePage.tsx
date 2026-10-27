import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { ShieldCheck } from 'lucide-react'
import type { MeDto } from '../types'
import { api, ApiError } from '../lib/api'
import { Wordmark } from '../components/layout/Logo'
import { Button, Eyebrow } from '../components/ui/primitives'
import { safeNext } from '../lib/safeNext'

/** FR-17: the data-use notice, accepted at first sign-in. */
export default function WelcomePage() {
  const [params] = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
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
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-16">
      <div className="w-full max-w-xl">
        <Wordmark />
        <Eyebrow tone="brand" className="mt-8">
          Before you start
        </Eyebrow>
        <h1 className="mt-2 font-serif text-[34px] leading-tight">How ImpactLoop uses this information</h1>
        <ul className="mt-6 space-y-3 text-[15px] leading-relaxed text-ink-soft">
          {[
            'ImpactLoop shows team-level results only. It never shows individual answers, who responded, or groups of fewer than 4 people.',
            'Please do not type people’s names into questions or forms.',
            'ImpactLoop information never feeds ratings, rankings, or pay, and it never evaluates managers.',
            'Fixed rules produce every number and verdict; the AI only explains them, and people decide what to do next.',
            'All data in this release is synthetic: a fictional bank’s contact centers with no real employees.',
          ].map((t) => (
            <li key={t} className="flex gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden />
              {t}
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="mt-4 rounded-sm bg-danger-tint px-3 py-2.5 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <Button size="lg" onClick={accept} disabled={busy}>
            I understand and agree
          </Button>
          <button onClick={signOut} className="text-sm font-semibold text-brand-strong">
            Sign out
          </button>
        </div>
      </div>
    </main>
  )
}
