import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { DemoUser, Role } from '../../types'
import { getUser } from '../../lib/api'

interface RoleState {
  role: Role
  user: DemoUser
  setRole: (r: Role) => void
}

const Ctx = createContext<RoleState | null>(null)
const KEY = 'impactloop-demo-role'

const readRole = (): Role => {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'hrbp' || v === 'manager' || v === 'leader' || v === 'reviewer' || v === 'admin') return v
  } catch {
    /* storage unavailable: fall back to the lead persona */
  }
  return 'hrbp'
}

export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRoleState] = useState<Role>(readRole)
  const setRole = useCallback((r: Role) => setRoleState(r), [])
  useEffect(() => {
    try {
      localStorage.setItem(KEY, role)
    } catch {
      /* ignore */
    }
  }, [role])
  return <Ctx.Provider value={{ role, user: getUser(role), setRole }}>{children}</Ctx.Provider>
}

export function useRole() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useRole must be used inside RoleProvider')
  return v
}

/** Which screens each role can open (PRD Section 4). */
export const ROLE_SCREENS: Record<Role, string[]> = {
  hrbp: ['home', 'ask', 'interventions', 'log', 'checkins', 'teams', 'playbook', 'summary', 'library', 'menu'],
  manager: ['home', 'ask', 'interventions', 'log', 'checkins', 'teams', 'playbook', 'library'],
  leader: ['home', 'summary'],
  reviewer: ['review', 'dataguide', 'playbook', 'library'],
  admin: ['admin', 'library', 'menu'],
}

export const ROLE_HOME: Record<Role, string> = {
  hrbp: '/',
  manager: '/',
  leader: '/',
  reviewer: '/review',
  admin: '/admin',
}
