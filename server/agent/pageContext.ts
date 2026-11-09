// The record a page shows (P5; P2 reads it too): an intervention or a team in the asker's scope, read by code from the
// page's address alone. Any other address, an unknown record or one outside the scope is no page at all, with no message.
import type { Engine } from '../analysis/engine'
import type { RawIntervention } from '../analysis/types'
import type { Scope } from '../scope'

export type PageContext = { kind: 'intervention'; iv: RawIntervention } | { kind: 'team'; teamId: string } | null

export function pageContext(engine: Engine, scope: Scope, at: string | undefined): PageContext {
  const path = (at ?? '').split(/[?#]/)[0].replace(/\/+$/, '')
  const iv = engine.interventions.get(/^\/interventions\/(IL-\d{4,})$/.exec(path)?.[1] ?? '')
  if (iv) return scope.teamIds.has(iv.teamId) ? { kind: 'intervention', iv } : null
  const teamId = /^\/teams\/([A-Z]{1,2})$/.exec(path)?.[1]
  return teamId && engine.teams.has(teamId) && scope.teamIds.has(teamId) ? { kind: 'team', teamId } : null
}
