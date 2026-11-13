import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { AlertCircle, Loader2 } from 'lucide-react'
import type { MeDto } from '../types'
import { api, ApiError } from '../lib/api'
import { safeNext } from '../lib/safeNext'
import { EntryBar } from '../components/layout/EntryBar'
import { Wordmark } from '../components/layout/Logo'
import { useFocusAfterRender } from '../components/ui/fields'
import { Button, Eyebrow } from '../components/ui/primitives'

export default function LoginPage() {
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const emailField = useRef<HTMLInputElement>(null)
  const passwordField = useRef<HTMLInputElement>(null)
  const focusAfterRender = useFocusAfterRender()
  // Outside the app shell, which titles every other screen (WCAG 2.4.2).
  useEffect(() => {
    document.title = 'Sign in · ImpactLoop'
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    // On a problem the first empty field takes focus, otherwise Email; both fields read the message (A11Y-07).
    if (!email.trim() || !password) {
      setError('Enter your email and password.')
      focusAfterRender(() => (email.trim() ? passwordField : emailField).current)
      return
    }
    setBusy(true)
    try {
      const { user } = await api<MeDto>('/auth/login', { body: { email: email.trim(), password } })
      const next = safeNext(params.get('next'), user.home, window.location.origin)
      window.location.assign(user.noticeAccepted ? next : `/welcome?next=${encodeURIComponent(next)}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The server could not be reached. Try again.')
      setBusy(false)
      focusAfterRender(() => emailField.current)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <EntryBar />
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="w-full max-w-md">
          {/* Back to the public landing page, which the server sends, as the landing header's own wordmark leads there (D193). */}
          <a href="/" aria-label="ImpactLoop home" className="inline-flex no-underline hover:no-underline">
            <Wordmark />
          </a>
          <h1 className="mt-8 font-serif text-3xl leading-display sm:text-4xl">Sign in</h1>
          <form onSubmit={submit} noValidate className="mt-8 space-y-5">
            <label className="block">
              <Eyebrow>Email</Eyebrow>
              <input
                ref={emailField}
                type="email"
                name="email"
                autoComplete="username"
                // An address, not words: no spelling marks, and no capital letter added on phones (UX-19).
                spellCheck={false}
                autoCapitalize="none"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? 'login-error' : undefined}
                className="mt-1.5 h-11 w-full rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base text-ink transition-colors focus:border-focus aria-[invalid=true]:border-danger"
              />
            </label>
            <label className="block">
              <Eyebrow>Password</Eyebrow>
              <input
                ref={passwordField}
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? 'login-error' : undefined}
                className="mt-1.5 h-11 w-full rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base text-ink transition-colors focus:border-focus aria-[invalid=true]:border-danger"
              />
            </label>
            {error && (
              <p id="login-error" role="alert" className="flex items-start gap-2 border-l-3 border-danger px-3 py-2.5 text-sm text-danger">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {error}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Sign in
            </Button>
          </form>
          <p className="mt-6 text-sm leading-relaxed text-muted">One demo account holds every role.</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            The demo email and password are in <span className="font-semibold text-ink-soft">ACCOUNTS.md</span>, in the ImpactLoop project folder.
          </p>
        </div>
      </main>
    </div>
  )
}
