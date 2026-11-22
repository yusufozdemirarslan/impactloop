// N1: a plainly worded logging request read by fixed rules, with no model call, so it costs nothing and works while
// Ask is paused or at a limit. Every word must be read: menu options by name, teams by name or id ("Mortgage Servicing",
// "Team C", any letter case, Team C apart from Team CC), a team set (F14), date phrases (F15), an owner, an interval of weeks, a focus item by id
// and an outcome by name, and a few words that change nothing ("log", "for", "starting"). Anything else, as a person,
// "my team", "monthly" or a question, means the sentence is not read here and goes to the AI fill: half a reading is
// never used. Several options are read only when they share one team and one date phrase.
import { COUNTS, datePhrasesIn, monthOf, MONTH_WORDS, resolveRelativeDate, toDate } from '../../shared/dates'
import { OUTCOMES, type CheckInResponse } from '../../shared/domain'
import { inWords, KNOWN_TEAMS, SAID_LIST, teamsSaid, withTeamIds } from './check'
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
  text = withTeamIds(text)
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
  let rest = withTeamIds(text).replace(/\b(teams?\s+[a-z]{1,2})['’]s\b/gi, '$1')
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

/** A3: which check-ins a part of a catch-up sentence is for, placed on the entry's open check-ins by placeRows. */
export type Placement = { last: number } | { first: number } | { before: number } | { rest: true } | { month: number } | { date: string }
/** A3: one answer and the check-ins it is for; a hedge ("mostly") has no answer, so its check-ins stay blank. */
export interface CatchUpPart {
  answer: CheckInResponse | null
  hedge?: string
  at: Placement[]
}
/** `type`: the menu option named whole; else `words`, words of an option's name ("routine"), which code matches to an open entry. */
export interface CatchUp {
  teamId: string
  type: string | null
  words: string[]
  parts: CatchUpPart[]
}

/** FR-03's answers as a catch-up says them: "as planned" alone is Done as planned. */
const SAID_ANSWERS: [RegExp, CheckInResponse][] = [
  [/\b(?:done\s+)?as\s+planned\b/gi, 'Done as planned'],
  [/\bpartly(?:\s+done)?\b/gi, 'Partly done'],
  [/\bnot\s+done\b/gi, 'Not done'],
]
/** Words that match no one answer: their check-ins stay blank, and Loopy asks. */
const HEDGE = /\b(mostly|largely|almost|nearly|half|somewhat)(?:\s+done)?\b/gi
/** FR-03's answers a sentence says, as a catch-up says them. */
export const answersSaid = (text: string) => new Set(SAID_ANSWERS.filter(([re]) => new RegExp(re.source, 'i').test(text)).map(([, a]) => a))
/** The first hedge a sentence says ("mostly"), lower-cased. */
export const hedgeSaid = (text: string) => new RegExp(HEDGE.source, 'i').exec(text)?.[1].toLowerCase()
/**
 * A3-8: a sentence that reports how check-ins went in words the readers here do not read whole ("Team G finished the
 * recognition routine as planned on September 28"): one team, one menu option named whole, one of FR-03's answers, no
 * question and no date after today, which a plan to log ("from November 18, as planned") names. The route sends it to the
 * catch-up only when that option runs on that team with check-ins open, so a request to log one the team does not run
 * still goes to the fill.
 */
export function checkInReport(text: string, menuTypes: readonly string[], today: string): { teamId: string; type: string } | null {
  if (text.includes('?') || !answersSaid(text).size) return null
  const plain = text.replace(/\b(teams?\s+[a-z]{1,2})['’]s\b/gi, '$1')
  const teams = teamsSaid(plain)
  const types = menuTypes.filter((t) => inWords(plain, t, `${t}s`))
  if (teams.length !== 1 || types.length !== 1) return null
  // A weekday alone ("on Monday") reads as the next one, as a start would; a report means the last one, so it rules nothing out.
  if (datePhrasesIn(plain).some((p) => !/^(?:on\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)day$/i.test(p) && resolveRelativeDate(p, today).some((d) => d > today))) return null
  return { teamId: teams[0], type: types[0] }
}
const COUNT = `\\d{1,2}|${COUNTS.slice(1).join('|')}`
const TIMES = '(?:times?|check[-\\s]?ins?|ones?)'
const LAST = new RegExp(`\\b(?:the\\s+)?(?:last|latest|most\\s+recent)(?:\\s+(${COUNT})(?:\\s+${TIMES})?|\\s+${TIMES})\\b`, 'gi')
const FIRST = new RegExp(`\\b(?:the\\s+)?(?:first|earliest)(?:\\s+(${COUNT})(?:\\s+${TIMES})?|\\s+${TIMES})\\b`, 'gi')
const BEFORE = new RegExp(`\\b(?:(?:the\\s+)?(?:(${COUNT})\\s+)?${TIMES}\\s+before(?:\\s+(?:that|those|them|then))?|before\\s+(?:that|those|them|then))\\b`, 'gi')
const REST = /\b(?:all(?:\s+(?:the\s+)?(?:others?|other\s+ones|of\s+them|times|check[-\s]?ins))?|(?:every|each)\s+(?:time|one|check[-\s]?in)|the\s+rest|the\s+others?)\b/gi
const MONTH = new RegExp(`\\b(?:in\\s+)?(${MONTH_WORDS})\\b`, 'gi')
export const countOf = (word?: string) => (!word ? 1 : /^\d+$/.test(word) ? Number(word) : COUNTS.indexOf(word.toLowerCase()))
const stem = (w: string) => w.replace(/(?:['’]s|s)$/, '')
/** Words a catch-up may hold beside its team, option, answers and check-ins: none changes which check-in. */
const CATCH_UP_FILLER = new Set([...CHECK_IN_FILLER, ...'only just both they them those due did'.split(' ')])

/**
 * A3: a catch-up typed in one sentence, every word read: one team, at most one menu option (or words of an option's
 * name), and parts that each give one of FR-03's answers ("as planned" alone is Done as planned) to check-ins named by
 * count ("the last two times", "the time before"), "all" or "the rest", a month or a date phrase (F15). Parts are split
 * at commas and "and", "but" or "then"; a part's check-ins may come before its answer ("September and October were
 * partly done"). A hedge ("mostly") is read as no answer. Null for anything else, or a question: code never guesses.
 */
export function readCatchUp(text: string, menuTypes: string[]): CatchUp | null {
  if (text.includes('?')) return null
  let rest = withTeamIds(text).replace(/\b(teams?\s+[a-z]{1,2})['’]s\b/gi, '$1')
  const ids = [...rest.matchAll(SAID_LIST)].flatMap((m) => m[1].toUpperCase().split(/[^A-Z]+/).filter((w) => w && w !== 'AND' && w !== 'TEAM' && w !== 'TEAMS'))
  if (ids.length !== 1 || !KNOWN_TEAMS.has(ids[0])) return null
  rest = rest.replace(SAID_LIST, ' ')
  const types = [...menuTypes].sort((a, b) => b.length - a.length).filter((type) => {
    const re = new RegExp(`\\b${escape(type).replace(/[-\s]+/g, '[-\\s]+')}s?\\b`, 'gi')
    const hit = re.test(rest)
    rest = rest.replace(re, ' ')
    return hit
  })
  if (types.length > 1) return null
  // Each date phrase becomes a mark, so its commas ("Monday, November 2") never split a part.
  const dates = datePhrasesIn(rest)
  for (const [i, d] of dates.entries()) rest = rest.replace(d, ` @${i} `)
  const named = new Set(menuTypes.flatMap((t) => t.toLowerCase().split(/[^a-z]+/)).filter(Boolean).map(stem))
  const words: string[] = []
  const parts: CatchUpPart[] = []
  // An answer said before its check-ins ("done as planned: the last two"), and check-ins said before their answer.
  let answer: Omit<CatchUpPart, 'at'> | null = null
  let waiting: Placement[] = []
  // Whether the last clause that said anything ended a part.
  let ended = false
  for (let clause of rest.split(/[,;:.!]|\b(?:and|but|then)\b/i)) {
    const take = (re: RegExp) => {
      const found = [...clause.matchAll(re)]
      clause = clause.replace(re, ' ')
      return found
    }
    const said: Omit<CatchUpPart, 'at'>[] = [...SAID_ANSWERS.flatMap(([re, a]) => take(re).map(() => ({ answer: a }))), ...take(HEDGE).map((m) => ({ answer: null, hedge: m[1].toLowerCase() }))]
    const at: Placement[] = [
      ...take(/@(\d+)/g).map((m) => ({ date: dates[Number(m[1])] })),
      ...take(LAST).map((m) => ({ last: countOf(m[1]) })),
      ...take(FIRST).map((m) => ({ first: countOf(m[1]) })),
      ...take(BEFORE).map((m) => ({ before: countOf(m[1]) })),
      ...take(REST).map(() => ({ rest: true as const })),
      ...take(MONTH).map((m) => ({ month: monthOf(m[1]) })),
    ]
    for (const w of clause.replace(/\bcheck[-\s]?ins?\b/gi, ' ').toLowerCase().match(/[a-z0-9'’]+/g) ?? []) {
      if (CATCH_UP_FILLER.has(w)) continue
      if (types.length || !named.has(stem(w))) return null
      words.push(w)
    }
    if (said.length > 1) return null
    if (said.length) {
      if (answer) return null
      ended = !!(at.length || waiting.length)
      if (ended) parts.push({ ...said[0], at: [...waiting, ...at] })
      else answer = said[0]
      waiting = []
    } else if (at.length) {
      // Check-ins with no answer just after a part with its own ("as planned in July and August but partly in September")
      // may go with either answer: code asks.
      if (ended) return null
      ended = !!answer
      if (answer) parts.push({ ...answer, at })
      else waiting.push(...at)
      answer = null
    }
  }
  if (answer || waiting.length || !parts.length) return null
  return { teamId: ids[0], type: types[0] ?? null, words, parts }
}

/**
 * A3: the check-ins each part is for, among one entry's open ones (as Check-ins lists them), by code: "last", "first" and
 * "before" (the ones just before the previous part's) count among the overdue ones, and "all" or "the rest" takes the
 * overdue ones no other part named; a month takes the overdue ones due in it, and a date phrase the one due that day, so a
 * check-in not yet overdue is answered only by its date. A hedge's check-ins map to null. Null when a part names
 * check-ins that are not there or one check-in gets two answers.
 */
export function placeRows(parts: CatchUpPart[], rows: { id: number; dueDate: string }[], today: string): Map<number, CheckInResponse | null> | null {
  const open = [...rows].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)
  const overdue = open.filter((r) => r.dueDate < today)
  const placed = new Map<number, CheckInResponse | null>()
  let earlier: typeof open = []
  const rowsAt = (at: Exclude<Placement, { rest: true }>) => {
    // "The last 0 times" names none (slice(-0) would take them all).
    if ('last' in at) return at.last >= 1 && at.last <= overdue.length ? overdue.slice(-at.last) : []
    if ('first' in at) return at.first <= overdue.length ? overdue.slice(0, at.first) : []
    if ('before' in at) {
      const i = earlier.length ? overdue.indexOf(earlier[0]) : -1
      return i >= at.before ? overdue.slice(i - at.before, i) : []
    }
    if ('month' in at) return overdue.filter((r) => toDate(r.dueDate).getUTCMonth() === at.month)
    const days = resolveRelativeDate(at.date, today)
    return days.length === 1 ? open.filter((r) => r.dueDate === days[0]) : []
  }
  const put = (found: typeof open, answer: CheckInResponse | null) => found.every((r) => (placed.has(r.id) && placed.get(r.id) !== answer ? false : !!placed.set(r.id, answer)))
  for (const p of parts) {
    const found = p.at.flatMap((at) => ('rest' in at ? [] : [rowsAt(at)]))
    if (found.some((f) => !f.length)) return null
    const all = open.filter((r) => found.flat().includes(r))
    if (all.length) earlier = all
    if (!put(all, p.answer)) return null
  }
  // "The rest" once every other part is placed.
  for (const p of parts.filter((x) => x.at.some((at) => 'rest' in at))) {
    const left = overdue.filter((r) => !placed.has(r.id))
    if (!left.length || !put(left, p.answer)) return null
  }
  return placed
}
