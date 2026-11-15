import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react'
import type { MeDto, MetaDto, Role, SessionUser } from '../../types'
import { api, onForbidden, useApi } from '../../lib/api'
import { pauseTracking } from '../../lib/metrics'
import { confirmLeave, leaveWithoutAsking } from '../../lib/unsaved'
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
  // Requested with /auth/me, not after it: the server sends this page only to a signed-in reader (server/app.ts), so
  // the two answers arrive in one round trip instead of two.
  const meta = useApi<MetaDto>('/meta', { live: true })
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
  // Another tab can switch the role, sign out or sign in as someone else too, since every tab shares the session. When
  // the reader comes back to this tab, or a request here is refused, the page asks who is signed in the same way and
  // loads again in the session now in use (K12, auth-3). Here the reader has not chosen to leave, so unsaved input asks
  // first (UX-03); if the reader keeps it, the page stays, and asks again at the next return or refusal. No check on
  // window focus: a declined question gives the window its focus back, which would ask again at once.
  const id = me.data?.user.id
  const role = me.data?.user.role
  useEffect(() => {
    if (id === undefined) return
    /** Whether the session is now nobody's, another account's or another role's; unanswered counts as unchanged. */
    const changed = async () => {
      const now = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
        .then(async (r) => (r.status === 401 ? null : r.ok ? ((await r.json()) as MeDto).user : undefined))
        .catch(() => undefined)
      return now !== undefined && !(now && now.id === id && now.role === role)
    }
    // A page the back-forward cache brings back is shown again too, so both checks start: this one decides then, and its
    // reload asks nothing (K12).
    let restoring = false
    const restored = async (e: PageTransitionEvent) => {
      if (!e.persisted) return
      restoring = true
      if (!left.current && !(await changed())) {
        restoring = false
        return
      }
      left.current = true
      leaveWithoutAsking()
      window.location.reload()
    }
    // One question at a time: refusals that arrive together ask the server once.
    let asking = false
    const recheck = async () => {
      if (left.current || asking || restoring) return
      asking = true
      try {
        if (!(await changed()) || left.current || restoring || !confirmLeave()) return
        left.current = true
        // R-11: a screen still loading reports nothing in a session it was not opened in.
        pauseTracking(true)
        window.location.reload()
      } finally {
        asking = false
      }
    }
    const shown = () => {
      if (document.visibilityState === 'visible') void recheck()
    }
    window.addEventListener('pageshow', restored)
    document.addEventListener('visibilitychange', shown)
    const stop = onForbidden(() => void recheck())
    return () => {
      window.removeEventListener('pageshow', restored)
      document.removeEventListener('visibilitychange', shown)
      stop()
    }
  }, [id, role])
  const error = me.error ?? meta.error
  // 401 and 428 go to sign in and the data-use notice (src/lib/api.ts), so the page waits meanwhile.
  if (error && error.status !== 401 && error.status !== 428)
    return (
      <Container className="py-16">
        {/* Both load at once, so both can have failed: one Try again loads each failed one again. */}
        <ErrorState
          error={error}
          onRetry={() => {
            if (me.error) me.reload()
            if (meta.error) meta.reload()
          }}
        />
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
