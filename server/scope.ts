// Data scope (PRD Section 4): which teams and units a signed-in user may see. Applied on the
// server before any result reaches a page, an answer or the AI.
import type { AuthUser } from './auth'
import type { Db } from './db'

export interface Scope {
  teamIds: Set<string>
  unitIds: Set<string>
  /** Leaders see unit-level figures only; admins see no results. */
  teamLevel: boolean
  label: string
}

const list = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

export async function scopeFor(db: Db, user: AuthUser): Promise<Scope> {
  const units = await db.unit.findMany({ orderBy: { name: 'asc' } })
  const teams = await db.team.findMany({ select: { id: true, name: true, unitId: true } })
  switch (user.role) {
    case 'hrbp': {
      const unitIds = new Set(user.unitIds)
      const teamIds = new Set(teams.filter((t) => unitIds.has(t.unitId)).map((t) => t.id))
      return { teamIds, unitIds, teamLevel: true, label: `${list(units.filter((u) => unitIds.has(u.id)).map((u) => u.name))} · ${teamIds.size} teams` }
    }
    case 'manager': {
      const teamIds = new Set(user.teamIds)
      const unitIds = new Set(teams.filter((t) => teamIds.has(t.id)).map((t) => t.unitId))
      return { teamIds, unitIds, teamLevel: true, label: list(user.teamIds.map((id) => teams.find((t) => t.id === id)?.name ?? id)) }
    }
    case 'leader':
      return { teamIds: new Set(), unitIds: new Set(units.map((u) => u.id)), teamLevel: false, label: 'Steering committee · all units, unit level only' }
    case 'reviewer':
      return { teamIds: new Set(teams.map((t) => t.id)), unitIds: new Set(units.map((u) => u.id)), teamLevel: true, label: 'People analytics · all units' }
    case 'admin':
      return { teamIds: new Set(), unitIds: new Set(), teamLevel: false, label: 'Application administration' }
  }
}
