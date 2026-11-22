// P4: a plain request to go somewhere, typed in Loopy ("open Team C", "interventions for Team G", "go to IL-1050"), is
// answered by fixed rules with links that never navigate by themselves: no model call and nothing stored, so it works
// while Ask is paused. The whole text must match: a question, "show", a measure or anything else goes to Ask as before.
// Teams come from the role's own list (/api/meta) with an exact match, Team C apart from Team CC; entries from the role's
// own list (/api/interventions); screens from the role's own; the pages still check scope.
import { canOpen, HOME_PATH, REPORTS_NAME, SCREEN_NAMES, type Screen } from '../../shared/access'
import { namesAsIds, type Role } from '../../shared/domain'

export interface GoLink {
  text: string
  to: string
}

/** The command bar's keys (P4 phase 2): Cmd+K on a Mac, iPhone or iPad, where Ctrl+K deletes to a line's end in a text field; Ctrl+K elsewhere. */
export const BAR_KEY = typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform) ? 'Cmd+K' : 'Ctrl+K'
/** The window event the header's Go to a page button sends, which opens the bar as the keys do (D193). */
export const OPEN_BAR = 'impactloop:open-bar'

/** New copy (P4). */
export const GO_TEXT = {
  intro: 'Read by fixed rules, with no AI: nothing was sent or stored. Where to go:',
  ask: 'Ask Loopy instead',
  /** A keyboard's instruction (S11-P4-2): shown on a computer only, as the question box's own. */
  bar: `On a computer, ${BAR_KEY} opens a bar that goes to these pages from any screen, with no AI.`,
}

/** New copy (P4 phase 2): the command bar. */
export const BAR_TEXT = {
  title: 'Go to a page',
  hint: 'Type a team, an entry such as IL-1050, or a page’s name. Read by fixed rules, with no AI: nothing is sent or stored.',
  keys: 'Enter to open · Up and Down arrows to choose · Esc to close',
  none: 'No page you can open matches these words.',
  looking: 'Looking for it in your interventions…',
}

const PATHS: Partial<Record<Screen, string>> = { home: HOME_PATH, interventions: '/interventions', log: '/log', checkins: '/check-ins', teams: '/teams', playbook: '/playbook', summary: '/summary', review: '/review', dataguide: '/data-guide', library: '/library', menu: '/menu', admin: '/admin' }
/** Other names a screen goes by, beside its own. */
const ALIASES: Partial<Record<Screen, string[]>> = { checkins: ['check ins', 'checkins'], log: ['log form'], teams: ['teams'], playbook: [REPORTS_NAME.toLowerCase()], summary: ['summary'], admin: ['admin'] }
const VERB = '(?:please\\s+)?(?:open|go\\s+to|take\\s+me\\s+to)\\s+(?:the\\s+)?'
const tidy = (text: string) => text.trim().replace(/[.!]+$/, '').replace(/\s+/g, ' ')
const ENTRY = new RegExp(`^${VERB}(IL-\\d{4,})$`, 'i')

/** The entry a request to open one names ("go to IL-1050"), so the caller loads the role's own entries only then. */
export const entryAsked = (text: string) => ENTRY.exec(tidy(text))?.[1].toUpperCase() ?? null

/** `entries`: the ids in the role's own list (/api/interventions); an entry outside it is never offered. */
export function recognize(text: string, role: Role, teams: { id: string; name: string }[], entries: string[] = []): GoLink[] | null {
  const t = tidy(namesAsIds(text, teams, true))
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

/** The IL ids a text names anywhere, so a caller reads the role's own entries only then (S10-P4-3). */
export const entriesNamed = (text: string) => [...text.matchAll(/\bIL-\d{4,}\b/gi)].map((m) => m[0].toUpperCase())

/**
 * The pages of the teams and entries a text names anywhere, in the order named, each once: "stop IL-1042", or "Did weekly
 * one-on-ones reduce turnover on Team C?" while Ask is paused (X12, X14). The role's own teams and entries only, by the
 * rules above. Never a reading of the text: only a way to a page it names.
 */
export function namedLinks(text: string, role: Role, teams: { id: string; name: string }[], entries: string[] = []): GoLink[] {
  const links = [...namesAsIds(text, teams, true).matchAll(/\b(IL-\d{4,})\b|\bteam ([a-z]{1,2})\b/gi)].flatMap((m) => (m[1] ? recognize(`open ${m[1]}`, role, teams, entries) : recognize(`open team ${m[2]}`, role, teams)) ?? [])
  return links.filter((l, i) => links.findIndex((x) => x.to === l.to) === i)
}

// P4 phase 2: the command bar reads with the same rules, with "open" understood when no verb is typed, so "Team C",
// "IL-1050" or "check-ins" alone go too. It takes no question (there is no Ask in it), so nothing leaves FR-04's routing:
// words it cannot read whole still offer the Log page when they start with "log" and the pages they name (X14).
const barReadings = (text: string) => [text, `open ${text.trim()}`]
/** The entry the bar's words name, so the bar reads the role's own list only then (S10-P4-3). */
export const barEntry = (text: string) => barReadings(text).map(entryAsked).find(Boolean) ?? entriesNamed(text)[0] ?? null
/** The bar's choices: the Go links of the words as typed, else of "open" and the words, else the Log page and the pages they name. */
export const barLinks = (text: string, role: Role, teams: { id: string; name: string }[], entries: string[] = []) =>
  barReadings(text).map((t) => recognize(t, role, teams, entries)).find(Boolean) ?? [...((/^\s*log\b/i.test(text) && recognize(`open ${SCREEN_NAMES.log}`, role, teams)) || []), ...namedLinks(text, role, teams, entries)]
