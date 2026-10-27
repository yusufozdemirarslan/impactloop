import { createContext, useCallback, useContext, type ReactNode } from 'react'
import type { MeDto, MetaDto, SessionUser } from '../../types'
import { api, useApi } from '../../lib/api'
import { Container } from '../ui/primitives'
import { ErrorState, LoadingState } from '../ui/states'

interface AuthValue {
  user: SessionUser
  meta: MetaDto
  reloadMeta: () => void
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthValue | null>(null)

/** The signed-in user and organization metadata. The server enforces access; this only shapes the UI. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const me = useApi<MeDto>('/auth/me')
  const meta = useApi<MetaDto>(me.data ? '/meta' : null)
  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
    window.location.assign('/login')
  }, [])
  const error = me.error ?? meta.error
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
  return <Ctx.Provider value={{ user: me.data.user, meta: meta.data, reloadMeta: meta.reload, signOut }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth must be used inside AuthProvider')
  return v
}
