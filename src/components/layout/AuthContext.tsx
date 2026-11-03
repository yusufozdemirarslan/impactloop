import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react'
import type { MeDto, MetaDto, Role, SessionUser } from '../../types'
import { api, useApi } from '../../lib/api'
import { pauseTracking } from '../../lib/metrics'
import { leaveWithoutAsking } from '../../lib/unsaved'
import { Container } from '../ui/primitives'
import { ErrorState, LoadingState } from '../ui/states'

interface AuthValue {
  user: SessionUser
  meta: MetaDto
  reloadMeta: () => void
  signOut: () => Promise<void>
  /** Switches the all-roles account to another role and opens that role's home screen. */
  switchRole: (role: Role) => Promise<void>
}

const Ctx = createContext<AuthValue | null>(null)

/** The signed-in user and organization metadata. The server enforces access; this only shapes the UI. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const me = useApi<MeDto>('/auth/me')
  const meta = useApi<MetaDto>(me.data ? '/meta' : null)
  // Set once this page starts a full page load of its own, Sign out or a role switch (K12).
  const left = useRef(false)
  const signOut = useCallback(async () => {
    left.current = true
    // R-11: a screen still loading reports nothing once the visit has ended.
    pauseTracking(true)
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
    window.location.assign('/login')
  }, [])
  const switchRole = useCallback(async (role: Role) => {
    left.current = true
    // R-11: a screen still loading reports nothing in a role it was not opened in; a failed switch keeps the page and its events.
    pauseTracking(true)
    try {
      const r = await api<MeDto>('/auth/role', { body: { role } })
      // A full load, so every screen and the organization metadata come back for the new role.
      window.location.assign(r.user.home)
    } catch (e) {
      left.current = false
      pauseTracking(false)
      throw e
    }
  }, [])
  // Back and Forward can bring this page back from the browser's back-forward cache just as it was drawn (K12). A page
  // that Sign out or a role switch left loads again at once; any other asks the server who is signed in, and loads again
  // when that is nobody, another account or another role, so it never shows what the session no longer allows. Input
  // it held was given up when the reader left, so the reload asks nothing (src/lib/unsaved.tsx).
  const id = me.data?.user.id
  const role = me.data?.user.role
  useEffect(() => {
    if (id === undefined) return
    const restored = async (e: PageTransitionEvent) => {
      if (!e.persisted) return
      if (!left.current) {
        const now = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
          .then(async (r) => (r.status === 401 ? null : r.ok ? ((await r.json()) as MeDto).user : undefined))
          .catch(() => undefined)
        // Unanswered, or the same account in the same role: the page stays as it is.
        if (now === undefined || (now && now.id === id && now.role === role)) return
      }
      leaveWithoutAsking()
      window.location.reload()
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [id, role])
  const error = me.error ?? meta.error
  // 401 and 428 go to sign in and the data-use notice (src/lib/api.ts), so the page waits meanwhile.
  if (error && error.status !== 401 && error.status !== 428)
    return (
      <Container className="py-16">
        <ErrorState error={error} onRetry={() => (me.error ? me.reload() : meta.reload())} />
      </Container>
    )
  if (!me.data || !meta.data)
    return (
      <Container>
        <LoadingState label="Loading ImpactLoop" />
      </Container>
    )
  return <Ctx.Provider value={{ user: me.data.user, meta: meta.data, reloadMeta: meta.reload, signOut, switchRole }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth must be used inside AuthProvider')
  return v
}
