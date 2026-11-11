// P4: a plain request to go somewhere, typed in Loopy ("open Team C", "interventions for Team G", "go to IL-1050"), is
// answered by fixed rules with links that never navigate by themselves: no model call and nothing stored, so it works
// while Ask is paused. The whole text must match: a question, "show", a measure or anything else goes to Ask as before.
// Teams come from the role's own list (/api/meta) with an exact match, Team C apart from Team CC; entries from the role's
// own list (/api/interventions); screens from the role's own; the pages still check scope.
import { canOpen, HOME_PATH, SCREEN_NAMES, type Screen } from '../../shared/access'
import type { Role } from '../../shared/domain'

export interface GoLink {
  text: string
  to: string
}

/** New copy (P4). */
export const GO_TEXT = {
  intro: 'Read by fixed rules, with no AI: nothing was sent or stored. Where to go:',
  ask: 'Ask Loopy instead',
}

const PATHS: Partial<Record<Screen, string>> = { home: HOME_PATH, interventions: '/interventions', log: '/log', checkins: '/check-ins', teams: '/teams', playbook: '/playbook', summary: '/summary', review: '/review', dataguide: '/data-guide', library: '/library', menu: '/menu', admin: '/admin' }
/** Other names a screen goes by, beside its own. */
const ALIASES: Partial<Record<Screen, string[]>> = { checkins: ['check ins', 'checkins'], log: ['log form'], teams: ['teams'], summary: ['summary'], admin: ['admin'] }
const VERB = '(?:please\\s+)?(?:open|go\\s+to|take\\s+me\\s+to)\\s+(?:the\\s+)?'
const tidy = (text: string) => text.trim().replace(/[.!]+$/, '').replace(/\s+/g, ' ')
const ENTRY = new RegExp(`^${VERB}(IL-\\d{4,})$`, 'i')

/** The entry a request to open one names ("go to IL-1050"), so the caller loads the role's own entries only then. */
export const entryAsked = (text: string) => ENTRY.exec(tidy(text))?.[1].toUpperCase() ?? null

/** `entries`: the ids in the role's own list (/api/interventions); an entry outside it is never offered. */
export function recognize(text: string, role: Role, teams: { id: string; name: string }[], entries: string[] = []): GoLink[] | null {
  const t = tidy(text)
  const may = (screen: Screen) => canOpen(role, screen)
  const teamLinks = (id: string, which: 'teams' | 'interventions' | 'both') => {
    const team = teams.find((x) => x.id === id.toUpperCase())
    if (!team) return null
    const links = [
      ...(which !== 'interventions' && may('teams') ? [{ text: `Open Team results for ${team.name}`, to: `/teams/${team.id}` }] : []),
      ...(which !== 'teams' && may('interventions') ? [{ text: `Open ${team.name}’s interventions`, to: `/interventions?teamId=${team.id}` }] : []),
    ]
    return links.length ? links : null
  }
  const entry = entryAsked(t)
  if (entry) return may('interventions') && entries.includes(entry) ? [{ text: `Open ${entry}`, to: `/interventions/${entry}` }] : null
  let m: RegExpExecArray | null
  if ((m = new RegExp(`^${VERB}team ([a-z]{1,2})$`, 'i').exec(t))) return teamLinks(m[1], 'both')
  if ((m = new RegExp(`^(?:${VERB})?(team results|interventions) (?:for|on|of) team ([a-z]{1,2})$`, 'i').exec(t))) return teamLinks(m[2], m[1].toLowerCase() === 'interventions' ? 'interventions' : 'teams')
  if ((m = new RegExp(`^(?:${VERB})?team ([a-z]{1,2})['’]s (team results|interventions)$`, 'i').exec(t))) return teamLinks(m[1], m[2].toLowerCase() === 'interventions' ? 'interventions' : 'teams')
  if ((m = new RegExp(`^${VERB}(.+)$`, 'i').exec(t))) {
    const said = m[1].toLowerCase()
    const screen = (Object.keys(PATHS) as Screen[]).find((s) => SCREEN_NAMES[s].toLowerCase() === said || ALIASES[s]?.includes(said))
    return screen && may(screen) ? [{ text: `Open ${SCREEN_NAMES[screen]}`, to: PATHS[screen]! }] : null
  }
  return null
}
