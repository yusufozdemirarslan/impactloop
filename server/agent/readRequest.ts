// N1: a plainly worded logging request read by fixed rules, with no model call, so it costs nothing and works while
// Ask is paused or at a limit. Every word must be read: menu options by name, teams by id ("Team C", any letter case,
// Team C apart from Team CC), a team set (F14), date phrases (F15), an owner, an interval of weeks, a focus item by id
// and an outcome by name, and a few words that change nothing ("log", "for", "starting"). Anything else, as a person,
// "my team", "monthly" or a question, means the sentence is not read here and goes to the AI fill: half a reading is
// never used. Several options are read only when they share one team and one date phrase.
import { COUNTS, datePhrasesIn } from '../../shared/dates'
import { OUTCOMES } from '../../shared/domain'
import { KNOWN_TEAMS, SAID_LIST } from './check'
import { teamSetSaid, type TeamSet } from './teamSets'

export interface RulesRead {
  /** Menu options, in the order the sentence names them. */
  types: string[]
  teamIds: string[]
  set: TeamSet | null
  focusItem?: string
  outcome?: string
  owner?: string
  checkInWeeks?: number
}

/** Words that change no field. */
const FILLER = new Set('log please add new intervention interventions entry entries for the a an and with starting starts start started begins begin began beginning from on to will is are we run runs running launch launches launching'.split(' '))
const NUMBER = `\\d{1,2}|${COUNTS.slice(1).join('|')}`
const weeksOf = (word: string) => (/^\d+$/.test(word) ? Number(word) : COUNTS.indexOf(word.toLowerCase()))
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Each check-in interval the words state as "every N weeks" (H2 reads a correction's this way). */
export const weeksIn = (text: string) => [...text.matchAll(new RegExp(`\\bevery\\s+(${NUMBER})\\s+weeks?\\b`, 'gi'))].map((m) => weeksOf(m[1]))

/** The sentence's fields, `results` for teams chosen by results (F14), or null when any word is left unread. */
export function readLogRequest(text: string, menuTypes: string[]): RulesRead | 'results' | null {
  if (text.includes('?')) return null
  let rest = text
  const blank = (start: number, end: number) => void (rest = rest.slice(0, start) + ' '.repeat(end - start) + rest.slice(end))
  /** Every match of `re` in what is left, each blanked once read; any letter case unless `flags` says otherwise. */
  const take = (re: RegExp, flags = 'gi') => {
    const found = [...rest.matchAll(new RegExp(re.source, flags))]
    for (const m of found) blank(m.index, m.index + m[0].length)
    return found
  }

  const said = teamSetSaid(text)
  if (said === 'results') return 'results'
  if (said) blank(said.start, said.end)
  let at = 0
  for (const phrase of datePhrasesIn(rest)) {
    at = rest.toLowerCase().indexOf(phrase.toLowerCase(), at)
    blank(at, at + phrase.length)
  }
  // Longest first, so an option whose name holds another's is read whole; hyphens and spaces alike ("one on ones").
  const types = [...menuTypes]
    .sort((a, b) => b.length - a.length)
    .flatMap((type) => take(new RegExp(`\\b${escape(type).replace(/[-\s]+/g, '[-\\s]+')}s?\\b`)).map((m) => ({ type, at: m.index })))
    .sort((a, b) => a.at - b.at)
    .map((t) => t.type)
  const teamIds: string[] = []
  // Its own letter cases: a lower-case "a" is the article, left as a word ("Team C and a focus on Q04"), never Team A.
  for (const m of take(SAID_LIST, 'g')) {
    // "Team C or Team D" leaves the choice open.
    const ids = m[1].toUpperCase().split(/[^A-Z]+/).filter((w) => w && w !== 'AND' && w !== 'TEAM' && w !== 'TEAMS')
    if (ids.some((t) => !KNOWN_TEAMS.has(t))) return null
    teamIds.push(...ids)
  }
  const weeks = [...take(new RegExp(`\\b(?:with\\s+)?(?:check[-\\s]?ins?\\s+)?every\\s+(${NUMBER})\\s+weeks?\\b`)).map((m) => weeksOf(m[1])), ...take(/\b(?:with\s+)?(?:weekly\s+check[-\s]?ins?|check[-\s]?ins?\s+(?:weekly|every\s+week))\b/).map(() => 1)]
  const owners = take(/\b(?:owned\s+by|owner(?:\s+is)?:?)\s+(?:the\s+|a\s+)?(manager|team\s+member)\b/).map((m) => (m[1].toLowerCase().startsWith('team') ? 'Team member' : 'Manager'))
  const focus = take(/\b(?:with\s+)?(?:a\s+|the\s+)?focus(?:\s+item)?(?:\s+is)?(?:\s+on)?:?\s+(q(?:0[1-9]|1[0-2]))\b/).map((m) => m[1].toUpperCase())
  const outcomes = take(new RegExp(`\\b(?:(?:with\\s+)?(?:an?\\s+|the\\s+)?(?:intended\\s+)?outcome(?:\\s+is)?:?|aimed\\s+at)\\s+(?:the\\s+)?(${OUTCOMES.flatMap((o) => [o.name, o.id]).join('|')})\\b`)).map((m) => OUTCOMES.find((o) => o.name.toLowerCase() === m[1].toLowerCase() || o.id === m[1].toLowerCase())!.id)

  const words = rest.toLowerCase().match(/[a-z0-9'’]+/g) ?? []
  if (!types.length || words.some((w) => !FILLER.has(w)) || [weeks, owners, focus, outcomes].some((f) => f.length > 1)) return null
  // Which team or date goes with which option is not read here.
  if (types.length > 1 && (teamIds.length + (said ? 1 : 0) > 1 || datePhrasesIn(text).length > 1)) return null
  return { types, teamIds: [...new Set(teamIds)], set: said?.set ?? null, focusItem: focus[0], outcome: outcomes[0], owner: owners[0], checkInWeeks: weeks[0] }
}

/** FR-03's three answers. */
const ANSWER = /\b(?:done\s+as\s+planned|partly\s+done|not\s+done)\b/gi
/** Words a typed check-in may hold beside its team, its option and its own words: none of them changes which check-in. */
const CHECK_IN_FILLER = new Set('record recorded mark please the a an our its it this that last week today yesterday so far was were is are has have had been got we as for on of in'.split(' '))

/**
 * N1: a check-in typed plainly, every word read: one team, one menu option (retired ones too, as entries keep them) and a
 * check-in's own words, FR-03's answer ("done as planned", "partly done", "not done") or "check-in", as in "Team G's
 * recognition routine was done as planned this week" or "Record the check-in for Recognition routine on Team G". The
 * answer is never taken: the row opens with its three equal answers (R-02), and only a confirmed card records one.
 */
export function readCheckIn(text: string, menuTypes: string[]): { teamId: string; type: string } | null {
  if (text.includes('?')) return null
  // A possessive ("Team G's") names the team.
  let rest = text.replace(/\b(teams?\s+[a-z]{1,2})['’]s\b/gi, '$1')
  // Options first, so one whose name holds a check-in's own words ("Pulse check-in") is still read whole.
  const types = [...menuTypes].sort((a, b) => b.length - a.length).filter((type) => {
    const re = new RegExp(`\\b${escape(type).replace(/[-\s]+/g, '[-\\s]+')}s?\\b`, 'gi')
    const hit = re.test(rest)
    rest = rest.replace(re, ' ')
    return hit
  })
  // Two different answers leave which one open.
  const answers = new Set([...rest.matchAll(ANSWER)].map((m) => m[0].toLowerCase().replace(/\s+/g, ' ')))
  if (answers.size > 1 || (!answers.size && !/\bcheck[-\s]?ins?\b/i.test(rest))) return null
  rest = rest.replace(ANSWER, ' ').replace(/\bcheck[-\s]?ins?\b/gi, ' ')
  const ids = [...rest.matchAll(SAID_LIST)].flatMap((m) => m[1].toUpperCase().split(/[^A-Z]+/).filter((w) => w && w !== 'AND' && w !== 'TEAM' && w !== 'TEAMS'))
  rest = rest.replace(SAID_LIST, ' ')
  const words = rest.toLowerCase().match(/[a-z0-9'’]+/g) ?? []
  if (types.length !== 1 || ids.length !== 1 || !KNOWN_TEAMS.has(ids[0]) || words.some((w) => !CHECK_IN_FILLER.has(w))) return null
  return { teamId: ids[0], type: types[0] }
}
