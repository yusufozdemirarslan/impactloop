// Group buttons in the Log form's team picker (B4): one tap ticks a unit's teams in one function. Built by code from the
// teams in the asker's scope and their unit and function, never from results (FR-04, FR-06), and with no AI.
import { MAX_LOG_TEAMS, type MetaDto } from '../types'

export interface TeamGroup {
  key: string
  label: string
  /** The group's teams, in name order. */
  teamIds: string[]
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true })

/**
 * One group per unit and function among `teams`, by unit name then function. A group of one team is that team's own
 * button, and one larger than a save can log (MAX_LOG_TEAMS) is left out rather than cut.
 */
export function teamGroups(teams: MetaDto['teams'], units: MetaDto['units']): TeamGroup[] {
  const groups = new Map<string, TeamGroup>()
  for (const t of [...teams].sort(byName)) {
    const unit = units.find((u) => u.id === t.unitId)
    if (!unit) continue
    const key = `${t.unitId}:${t.function}`
    const group = groups.get(key) ?? { key, label: `${unit.name} · ${t.function}`, teamIds: [] }
    group.teamIds.push(t.id)
    groups.set(key, group)
  }
  return [...groups.values()].filter((g) => g.teamIds.length > 1 && g.teamIds.length <= MAX_LOG_TEAMS).sort((a, b) => a.label.localeCompare(b.label))
}
