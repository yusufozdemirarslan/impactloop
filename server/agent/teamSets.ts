// F14: a set of teams the asker names by site, function or department ("every customer service team in Ashford
// Center"), read by code from their own words and expanded with the organization (server/data/org.ts) within their
// scope, in name order. A department is its site and function ("Ashford Customer Service"). Never by results, verdicts
// or likeness to other teams (FR-04, FR-06, D48): such a request is refused, as is a set over 30 teams, which is never
// cut. Teams leave a set only when the asker names them ("except Team K"). HR business partners only (B4).
import { MAX_LOG_TEAMS, type FunctionName, type Role } from '../../shared/domain'
import { TEAMS, UNITS } from '../data/org'
import { KNOWN_TEAMS, teamsSaid, withTeamIds } from './check'

/** New copy (decisions.md S5b). */
export const TEAM_SET_TEXT = {
  byResults: 'Teams are chosen by site, function or name, never by results. Name a site, a function or teams.',
  tooMany: (n: number) => `That is ${n} teams, more than the ${MAX_LOG_TEAMS} one save can log. Name a site, or the teams to leave out.`,
}

/** Sites and functions to keep, none meaning all; `except` the teams the asker leaves out. */
export interface TeamSet {
  units: string[]
  functions: FunctionName[]
  except: string[]
}

const UNIT = `(?:${UNITS.map((u) => u.name.replace(/ Center$/, '').toLowerCase()).join('|')})(?:\\s+center)?`
const FUNCTIONS: [RegExp, FunctionName][] = [
  [/^customer\s+service$/, 'Customer service'],
  [/^card\s+disputes(?:\s+and\s+fraud)?$/, 'Card disputes and fraud'],
]
const FUNCTION = '(?:customer\\s+service|card\\s+disputes(?:\\s+and\\s+fraud)?)'
const UNITS_SAID = `${UNIT}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+(?:and|&)\\s+)(?:the\\s+)?${UNIT})*`
const IDS = `(?:teams?\\s+)?[a-z]{1,2}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+(?:and|&)\\s+)(?:teams?\\s+)?[a-z]{1,2})*`
// A set ends where a set does: a place, "I cover", the teams left out, a date, punctuation or the sentence's end. So
// "every team member", "each team's" or "every team meeting" is no set.
const SET_END = `(?=\\s*$|\\s*[.,;:!)]|\\s+(?:in|at|across|(?:that\\s+)?i\\s+(?:cover|support)|except|but\\s+not|other\\s+than|apart\\s+from|excluding|leaving\\s+out|from|starting|starts?|started|begins?|beginning|on|next|this|today|tomorrow|now)\\b)`
const SET = new RegExp(
  `\\b(?:every|each|all(?:\\s+of)?(?:\\s+the|\\s+my)?)\\s+(?:(${FUNCTION})\\s+)?teams?${SET_END}` +
    `(?:\\s+(?:in|at|across)\\s+(?:the\\s+)?(${UNITS_SAID})(?:\\s+(${FUNCTION}))?)?` +
    `(?:\\s+(?:that\\s+)?i\\s+(?:cover|support))?` +
    `(?:\\s*,?\\s*(?:except(?:\\s+for)?|but\\s+not|other\\s+than|apart\\s+from|excluding|leaving\\s+out)\\s+(${IDS}))?\\b`,
  'i',
)
/**
 * A set chosen by results or likeness: "similar teams", "teams whose Q04 fell", "every team with low scores", "the
 * best-scoring teams". A team the asker names and describes ("Team C, a team with high turnover") is chosen by name.
 */
const BY_RESULTS =
  /\b(?:similar|comparable)\s+teams?\b|\bteams?\s+(?:like|similar|comparable)\b|\b(?:teams|(?:every|each|any)\s+(?:[a-z]+\s+){0,3}?team)\s+(?:whose|where|that|which|with)\b[^.;:,]{0,40}?\b(?:scores?|scored|results?|verdicts?|fell|rose|dropped|declined|improved|grew|best|worst|highest|lowest|top|bottom|low|high|engagement)\b|\b(?:best|worst|top|bottom|highest|lowest|weakest|strongest)(?:[- ]\w+)?\s+teams?\b/i
/** Leaving out or offering instead, after a set: "every team in Ashford, not Team K", "... or Team D". */
const CUT = /\b(?:not|without|except|excluding|other\s+than|apart\s+from|leaving\s+out|or|nor)\b/i

const functionOf = (words: string) => FUNCTIONS.find(([re]) => re.test(words.toLowerCase().replace(/\s+/g, ' ')))![1]

/**
 * The team set in a sentence, with where it sits, so the rest can be read apart from it: `results` for a set chosen by
 * results or likeness, `null` for none, or for one it cannot read whole (a team it does not know left out, or two
 * functions that disagree), which is never guessed.
 */
export function teamSetSaid(text: string): { set: TeamSet; start: number; end: number } | 'results' | null {
  text = withTeamIds(text)
  if (BY_RESULTS.test(text)) return 'results'
  const m = SET.exec(text)
  // "every team in Springfield" names a place no site matches.
  if (!m || (!m[2] && /^\s+(?:in|at|across|within)\b/i.test(text.slice(m.index + m[0].length)))) return null
  const units = [...(m[2] ?? '').matchAll(new RegExp(UNIT, 'gi'))].map((u) => UNITS.find((x) => u[0].toLowerCase().startsWith(x.name.replace(/ Center$/, '').toLowerCase()))!.id)
  const functions = [...new Set([m[1], m[3]].filter(Boolean).map((f) => functionOf(f)))]
  // A team left out is named as a team ("Team K", "team k") or by its capital id ("Teams K and D"), never a stray "a".
  const left = [...(m[4] ?? '').matchAll(/\b(teams?\s+)?([a-z]{1,2})\b/gi)]
  const except = left.map((t) => t[2].toUpperCase())
  if (functions.length > 1 || left.some((t) => !KNOWN_TEAMS.has(t[2].toUpperCase()) || (!t[1] && t[2] !== t[2].toUpperCase()))) return null
  // A team left out or offered instead in words the set does not read ("not Team K", "except the Team K", "or Team D"):
  // the set is never used with only part of what leaves it.
  const tail = text.slice(m.index + m[0].length)
  const cut = CUT.exec(tail)
  if (cut && (teamsSaid(tail.slice(cut.index)).length || [...tail.slice(cut.index).matchAll(/\b[A-Z]{1,2}\b/g)].some((t) => KNOWN_TEAMS.has(t[0])))) return null
  return { set: { units, functions, except }, start: m.index, end: m.index + m[0].length }
}

/** The set's teams in the scope, in name order, or why it makes none (a manager's, or one over 30). */
export function resolveTeamSet(set: TeamSet, role: Role, scope: Set<string>): { ok: true; teamIds: string[] } | { ok: false; error: string } {
  // A manager logs one team at a time, in the save's own words.
  if (role !== 'hrbp') return { ok: false, error: 'Log one team at a time.' }
  const teams = TEAMS.filter((t) => scope.has(t.id) && (!set.units.length || set.units.includes(t.unitId)) && (!set.functions.length || set.functions.includes(t.function)) && !set.except.includes(t.id))
  if (teams.length > MAX_LOG_TEAMS) return { ok: false, error: TEAM_SET_TEXT.tooMany(teams.length) }
  return { ok: true, teamIds: teams.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).map((t) => t.id) }
}
