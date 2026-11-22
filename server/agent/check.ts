// Automated answer check (FR-21): fixed checks on every AI-written explanation, plus helpers
// to collect the numbers and teams an answer may mention.
import { monthOf } from '../../shared/dates'
import { causalPhrasesIn, ITEM_IDS, ITEM_META, VERDICT_LABELS, measureMeta, namesAsIds } from '../../shared/domain'
import { formatChange } from '../../shared/format'
import { teamName, TEAMS } from '../data/org'

export const KNOWN_TEAMS = new Set(TEAMS.map((t) => t.id))
/** Text with every team's name written as "Team <id>", its length kept (namesAsIds, D201). */
export const withTeamIds = (text: string) => namesAsIds(text, TEAMS)

/** One list of teams in text ("Team C", "Teams C, F, and AA", "teams AA and C"), with where it ends. */
const TEAM_LIST = /\b[Tt]eams?\s+([A-Z]{1,2}(?:(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|&)\s+)[A-Z]{1,2})*)\b/g
const teamIdsIn = (list: string) => list.split(/[^A-Z]+/).filter((t) => KNOWN_TEAMS.has(t))

/** Team ids named in text: a team's name, "Team C", "Teams C, F, and AA", "teams AA and C". */
export function teamsNamed(text: string) {
  const out: string[] = []
  for (const m of withTeamIds(text).matchAll(TEAM_LIST)) out.push(...teamIdsIn(m[1]))
  return [...new Set(out)]
}

// An id in an asker's words, in any letter case, but never the article "a" ("Team C and a check-in", "team a routine").
const SAID_ID = '(?:[A-Z]{1,2}|(?!a\\b)[a-z]{1,2})'
/** One list of teams in an asker's words, in any letter case ("teams c and g", "Team C and team D"); an id joined to more ("team Q&A") is a word. */
export const SAID_LIST = new RegExp(`\\b[Tt]eams?\\s+(${SAID_ID}(?:(?:\\s*,\\s*(?:and\\s+|or\\s+)?|\\s+(?:and|or|&)\\s+)(?:[Tt]eams?\\s+)?${SAID_ID})*)\\b(?![&'’-]\\w)`, 'g')

/** Team ids an asker's own words name in any letter case ("team c", "Teams cc and D"), Team C still apart from Team CC (F4's gate). */
export function teamsSaid(text: string) {
  const out: string[] = []
  // A possessive ("Mortgage Servicing's", "Team G's") names the team.
  for (const m of withTeamIds(text).replace(/\b(teams?\s+[a-z]{1,2})['’]s\b/gi, '$1').matchAll(SAID_LIST)) out.push(...teamIdsIn(m[1].toUpperCase()))
  return [...new Set(out)]
}

/** Whether the asker's words hold one of the values, as a whole word in any case, hyphens and spaces alike. */
export const inWords = (text: string, ...values: (string | null | undefined)[]) => values.some((v) => v && new RegExp(`\\b${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-\s]+/g, '[-\\s]+')}\\b`, 'i').test(text))

/** Claims of proof or certainty. Negations are fine: results "do not prove" causation (FR-12). */
export function overstates(text: string) {
  return /(?<!\b(?:not|never|cannot|can't|can’t|doesn't|doesn’t|don't|don’t|didn't|didn’t|no)\s+(?:yet\s+)?)\b(?:prove|proves|proof that)\b/i.test(text) || /\b(?:definitely|certainly|guarantees?|guaranteed)\b/i.test(text)
}

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec'
const MONTH_THEN_DAY = new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?!\\d)(?:,\\s*\\d{4})?`, 'g')
const DAY_THEN_MONTH = new RegExp(`(?<![\\d.,])\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS})\\b`, 'g')

/**
 * Text with each date's day taken out, so no check reads it as a figure: a day written after its month ("January 8,
 * 2026", "Sept. 3") or before it ("12 January", "the 3rd of March"). A month written with its year ("January 2026") is
 * no day "January 20" followed by the year's last two digits: the year stays, for the checks' year rule (D141, D149).
 * The answer check and the summary wording check both read dates this way.
 */
export const withoutDays = (text: string) => text.replace(MONTH_THEN_DAY, ' ').replace(DAY_THEN_MONTH, ' ')

/** A calendar date written in text: "July 1, 2027", "Jan 18", "18 January 2027", "2027-01-18" (never a month alone). */
const DATE_WRITTEN = `\\b(${MONTHS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,?\\s*(\\d{4}))?|(?<![\\d.,])\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS})\\b(?:,?\\s*(\\d{4}))?|\\b(\\d{4})-(\\d{2})-(\\d{2})\\b`
const pad = (n: number) => String(n).padStart(2, '0')
/**
 * Each date written in text as "MM-DD" with its year, or null when none is written. A month is read capitalized, as
 * MONTH_THEN_DAY reads it, so "4 may show" is no date; `anyCase` reads an asker's own words, typed in any case.
 */
function datesIn(text: string, anyCase = false) {
  return [...text.matchAll(new RegExp(DATE_WRITTEN, anyCase ? 'gi' : 'g'))].map((m) => {
    const [month, day, year] = m[7] ? [Number(m[8]), Number(m[9]), m[7]] : m[1] ? [monthOf(m[1]) + 1, Number(m[2]), m[3]] : [monthOf(m[5]) + 1, Number(m[4]), m[6]]
    return { text: m[0], monthDay: `${pad(month)}-${pad(day)}`, year: year ?? null }
  })
}
/**
 * The dates a value holds, as ISO dates: ISO strings, and dates written out with their year (the rules' sentences). With
 * `yearless`, a date written with no year too, as "0000-MM-DD", which allows its month and day alone (an asker's words,
 * read in any case).
 */
export const collectDates = (value: unknown, yearless = false) => datesIn(JSON.stringify(value ?? null), yearless).flatMap((d) => (d.year || yearless ? [`${d.year ?? '0000'}-${d.monthDay}`] : []))
/**
 * FR-21 for dates (E3, F15): the dates text writes that no allowed date matches. One written with its year must be an
 * allowed date; one without, an allowed date's month and day. The model computes no date: each comes from code.
 */
export function unlistedDates(text: string, allowed: string[]) {
  const iso = new Set(allowed)
  const monthDays = new Set(allowed.map((d) => d.slice(5)))
  return datesIn(text).filter((d) => (d.year ? !iso.has(`${d.year}-${d.monthDay}`) : !monthDays.has(d.monthDay))).map((d) => d.text)
}

/**
 * Every number that appears anywhere in tool results, so explanations can only repeat them. A share or a rate kept as a
 * fraction (a key ending in Share or Rate) may also be written as a percentage; no other value may be multiplied by 100,
 * so a 0.46-point rise never passes as "46 points" (audit 10). A digit in someone's name for an entry is no figure: a marked
 * name is skipped, and `names` are cut from text that quotes one, as the rules' caveats do (I2).
 */
// In any case: the rules' sentences lower a label's first letter.
const withoutNames = (text: string, names: string[]) => names.reduce((t, n) => t.replace(new RegExp(escapeRe(n), 'gi'), ' '), text)

export function collectNumbers(value: unknown, out = new Set<number>(), fraction = false, names: string[] = []): Set<number> {
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.add(value)
    if (fraction && Math.abs(value) <= 1.5) out.add(value * 100)
  } else if (typeof value === 'string') {
    for (const m of withoutNames(value, names).matchAll(/-?\d+(?:\.\d+)?/g)) out.add(Number(m[0]))
  } else if (Array.isArray(value)) {
    out.add(value.length)
    for (const v of value) collectNumbers(v, out, fraction, names)
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) if (k !== 'stored_name' && k !== 'stored_intervention_names') collectNumbers(v, out, /(?:share|rate)$/i.test(k), names)
  }
  return out
}

/**
 * The numbers in an explanation, each with whether it was written with a sign ("−78", "+0.46"). A hyphen between two
 * figures ("11.7-144.3") is a range dash, not a minus sign. A date's day is no figure (`withoutDays`), and nor is its
 * year.
 */
function numbersIn(text: string) {
  const labelsOut = text
    .replace(/\bQ(?:0\d|1[0-2])\b/g, ' ')
    .replace(/\bQ[1-4]\s+'?\d{2,4}\b/g, ' ')
    .replace(/\b\d{4}Q[1-4]\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
  const stripped = withoutDays(labelsOut)
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\bIL-\d+\b/g, ' ')
    .replace(/\bTier\s+[1-3]\b/gi, ' ')
  return [...stripped.matchAll(/(?:(?<![\w.])([+−-]))?(\d+(?:[.,]\d+)?)(\s*(?:%|pp\b|pts?\b|points?\b|percentage points?\b))?/gi)].map((m) => ({
    n: Number(`${m[1] === '−' ? '-' : (m[1] ?? '')}${m[2].replace(',', '')}`),
    signed: !!m[1],
    // A unit after it makes it a measurement, not a count.
    measured: !!m[3],
  }))
}

/** The figures written in text as the checks read them, such as an asker's question, whose figures an answer may repeat. */
export const numbersWritten = (text: string) => numbersIn(text).map(({ n }) => n)

/**
 * The figures in text that none of the allowed numbers gives. Whole numbers up to 12 written as counts need none ("3 of 4
 * after quarters"), but not as measurements ("fell 9 points", audit 10), and nor do quarters, Q items, dates, years, IL
 * ids and tiers. A figure written without a sign may repeat a fall ("fell 54.7"); one written with
 * a sign must have the allowed number's sign. A stored name the text quotes (`names`) is no figure (I2).
 */
export function unlistedNumbers(text: string, allowedNumbers: number[], names: string[] = []) {
  const allowed = allowedNumbers.filter((n) => Number.isFinite(n))
  return numbersIn(withoutNames(text, names))
    .filter(({ n, signed: withSign, measured }) => !(Number.isInteger(n) && Math.abs(n) <= 12 && !measured) &&!allowed.some((a) => Math.abs(a - n) <= Math.max(0.051, Math.abs(a) * 0.005) || (!withSign && Math.abs(Math.abs(a) - Math.abs(n)) <= 0.051)))
    .map(({ n }) => n)
}

export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length

/** Verdict labels named in text: multi-word labels anywhere, the single word "Decline" only when written as a label (capitalized). */
export function labelsNamed(text: string) {
  const lower = text.toLowerCase()
  return VERDICT_LABELS.filter((l) => (l === 'Decline' ? /\bDecline\b/.test(text) : lower.includes(l.toLowerCase())))
}

// ---------------------------------------------------------------- direction (FR-21: an explanation never contradicts results)

/** A result line as the direction check reads it: its measure and the changes the analysis gives for it. */
export interface LineFacts {
  measure: string
  /** The headline change (against similar teams at Tier 3, against the team's own baseline otherwise). */
  estimate: number
  beforeAfter: number
  comparisonChange: number | null
  broaderTrendChange?: number | null
  decimals: number
  /** The line's own result, as its card prints it: improved, declined or no meaningful change (govern-7). */
  direction?: string
}

/** One result in an answer: its team, its verdict label (none below a verdict) and its two headline lines. */
export interface VerdictFacts {
  teamId: string
  label: string | null
  lines: LineFacts[]
}

/** A leadership summary's started counts, as the model read them, with its quarter (loopy-2). */
export interface SummaryCounts {
  quarterLabel: string
  counts: number[]
}

/** What an explanation is checked against beyond its numbers and teams: the label, tier, confidence and direction of each result. */
export interface CheckFacts {
  labels?: string[]
  confidences?: string[]
  tiers?: number[]
  verdicts?: VerdictFacts[]
  /** A verdict answer, whose explanation never opens with a yes or a no (loopy-3). */
  verdictAnswer?: boolean
  /** The leadership summaries the answer read, whose started counts run to each quarter's end (FR-12, loopy-2). */
  summaries?: SummaryCounts[]
  /** Stored names holding digits, which the text may quote without the digits counting as figures (I2). */
  names?: string[]
  /** An answer with a result card follows the fixed format: its last sentence begins "Next step:" (S3). */
  fixedFormat?: boolean
  /** S11: the ISO dates the answer's facts and the asker's words hold, the only dates it may write; unchecked when absent. */
  dates?: string[]
}

type AnswerVerdictLike = {
  teamId: string
  assessment: { label?: string | null; confidence?: string | null; tier: number; lines?: (LineFacts & { broaderTrendChange?: number | null })[] }
}

/** The facts a verdict or completion answer's explanation must agree with; other answers state no result, so they have none. */
export function answerFacts(answerType: string, verdicts: AnswerVerdictLike[]): CheckFacts | undefined {
  if (answerType !== 'verdict' && answerType !== 'completion') return undefined
  return {
    labels: verdicts.map((v) => v.assessment.label).filter((x): x is string => !!x),
    confidences: verdicts.map((v) => v.assessment.confidence).filter((x): x is string => !!x),
    tiers: verdicts.map((v) => v.assessment.tier),
    verdicts: verdicts.map((v) => ({
      teamId: v.teamId,
      label: v.assessment.label ?? null,
      lines: (v.assessment.lines ?? []).map((l) => ({ measure: l.measure, estimate: l.estimate, beforeAfter: l.beforeAfter, comparisonChange: l.comparisonChange, broaderTrendChange: l.broaderTrendChange ?? null, decimals: l.decimals, direction: l.direction })),
    })),
    // Only a verdict answers whether an intervention worked: a completion answer may say "Yes, check-ins show it was
    // carried out" (loopy-3).
    verdictAnswer: answerType === 'verdict',
  }
}

type Claim = 'rise' | 'fall' | 'better' | 'worse'

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]")
/** How text names each measure: an item by its id, its name or both ("Q03 Do What I Do Best"), an outcome by its name. */
const MEASURE_MENTIONS: { measure: string; re: RegExp }[] = [
  ...ITEM_IDS.map((id) => ({ measure: id, re: new RegExp(`\\b${id}\\b(?:\\s+${escapeRe(ITEM_META[id].name)}\\b)?|\\b${escapeRe(ITEM_META[id].name)}\\b`, 'gi') })),
  { measure: 'turnover', re: /\b(?:voluntary\s+)?turnover\b/gi },
  { measure: 'absenteeism', re: /\babsenteeism\b/gi },
  { measure: 'productivity', re: /\bproductivity\b/gi },
  { measure: 'csat', re: /\bcustomer[\s-]+satisfaction\b|\bCSAT\b/gi },
  // Not a result line, but a measure all the same: a claim after it is not the previous measure's.
  { measure: 'engagement', re: /\bengagement(?:\s+score)?\b/gi },
  { measure: 'response', re: /\bresponse\s+rates?\b/gi },
]

interface Mention {
  start: number
  end: number
  measure: string
  text: string
}

/** Measures named in a sentence, in order, without overlaps. */
function measureMentions(sentence: string): Mention[] {
  const all: Mention[] = []
  for (const { measure, re } of MEASURE_MENTIONS) for (const m of sentence.matchAll(re)) all.push({ start: m.index, end: m.index + m[0].length, measure, text: m[0] })
  all.sort((a, b) => a.start - b.start || b.end - a.end)
  const out: Mention[] = []
  for (const m of all) if (!out.length || m.start >= out[out.length - 1].end) out.push(m)
  return out
}

/** Words that say which way a figure moved, and words that say whether a change was good or bad for the team. */
const CLAIM_WORDS: [Claim, RegExp][] = [
  ['rise', /^(?:rose|rise|rises|rising|risen|increased|increase|increases|increasing|grew|grow|grows|growing|grown|climbed|climbs|climbing|jumped|surged|surging|soared|soars|soaring|spiked|spiking|doubled|tripled|gained|leapt|leaped|swelled|higher|up)$/i],
  ['fall', /^(?:fell|fall|falls|falling|fallen|declined|declines|declining|dropped|drop|drops|dropping|decreased|decrease|decreases|decreasing|reduction|lower|lowered|reduced|shrank|shrunk|dipped|slipped|plunged|plunging|plummeted|plummeting|tumbled|tumbling|sank|sinking|sunk|slid|sliding|slumped|eased|easing|halved|cut|lessened|dwindled|receded|down)$/i],
  ['better', /^(?:improved|improve|improves|improving|improvement|better|favorable|favourable)$/i],
  ['worse', /^(?:worsened|worsen|worsens|worsening|worse|deteriorated|deterioration|unfavorable|unfavourable)$/i],
]
/**
 * Nouns that say which way a figure moved when they come before the measure: "a 78 pp drop in voluntary turnover", "a
 * rise of 2 pp in absenteeism", "an improvement in Q05".
 */
const CLAIM_NOUNS: [Claim, RegExp][] = [
  ['rise', /^(?:rise|rises|increase|increases|gain|gains|jump|jumps|climb|climbs|surge|surges|spike|spikes|uptick|upturn)$/i],
  ['fall', /^(?:fall|falls|drop|drops|decline|declines|decrease|decreases|reduction|reductions|dip|dips|cut|cuts|plunge|plunges|slide|slides|downturn|downtick)$/i],
  ['better', /^(?:improvement|improvements)$/i],
  ['worse', /^(?:deterioration|worsening)$/i],
]
/** Written as a label, "Decline" says the result got worse ("a Decline in turnover"); written plainly, a fall. */
const nounClaim = (word: string): Claim | null => (/^Declines?$/.test(word) ? 'worse' : (CLAIM_NOUNS.find(([, re]) => re.test(word))?.[0] ?? null))
/**
 * A noun phrase that ends just before a measure and may hold a claim: an article, a figure, the noun, "of" and a figure,
 * then "in", "on" or "for" ("a 78 pp drop in ", "a drop of 78 pp in the ", "an improvement in Team C's ").
 */
const PRE_CLAIM =
  /(?:\b(?:[Aa]n?|[Tt]he)\s+)?(?:([+−-]?\d+(?:[.,]\d+)?)[\s-]*(?:pp|pts?|points?|percentage[\s-]+points?|%)?[\s-]+)?\b([A-Za-z]+)(?:\s+of\s+(?:about\s+|around\s+|roughly\s+|nearly\s+|almost\s+|some\s+)?([+−-]?\d+(?:[.,]\d+)?)\s*(?:pp|pts?|points?|percentage\s+points?|%)?)?\s+(?:in|on|for)\s+(?:(?:the|its|their)\s+|[Tt]eams?\s+[A-Z]{1,2}['’]s\s+)?$/
/** Where the clause that leads into a claim noun starts. */
const LEAD_START = /[;:,]|\s(?:and|but|while|whereas|although|though|however|yet)\s/i
/** A goal or a possibility in the words before a claim noun: "aimed at a drop in", "the goal was a rise in", "meant to bring a cut in". */
const GOAL_BEFORE = /\b(?:meant|aim|aims|aimed|aiming|intend|intends|intended|goal|goals|target|targets|targeted|targeting|expect|expects|expected|expecting|hope|hoped|hopes|hoping|plan|plans|planned|want|wants|wanted|seek|seeks|sought|should|would|could|might|may|will|to|toward|towards)\b(?:\s+\S+){0,3}\s*$/i
/** Measures listed with the one before them, so they share its claim noun ("a drop in Q03 and voluntary turnover"). */
const LISTED_WITH = /^\s*,?\s*(?:and|&|as well as|plus)\s+(?:(?:in|on|for)\s+)?(?:(?:the|its|their)\s+)?$/i
/** A claim as a check note restates it: "declined", "dropped" and "is down" all say the figure fell. */
const CLAIM_SAID: Record<Claim, string> = { rise: 'rose', fall: 'fell', better: 'improved', worse: 'got worse' }
/** "decline" is a fall in a measure ("a decline in turnover"); written as a label, "Decline", it says the result got worse. */
function claimOf(word: string): Claim | null {
  if (word === 'Decline') return 'worse'
  if (/^decline$/i.test(word)) return 'fall'
  return CLAIM_WORDS.find(([, re]) => re.test(word))?.[0] ?? null
}
const NEGATION = /\b(?:not|no|never|neither|nor|without|cannot|none|nothing)\b|n['’]t\b/i
/** A goal or a possibility, not a result: "meant to fall", "aimed to lower", "should rise", "to improve". */
const NOT_A_RESULT = /\b(?:meant|aim|aims|aimed|intend|intends|intended|goal|target|targets|targeted|expect|expects|expected|hope|hoped|hopes|should|would|could|might|may|will|to)\s+$/i
/** A question, a hypothesis or a restated question states no result: "You asked whether turnover fell", "if absenteeism rises". */
const NO_RESULT_SENTENCE = /\b(?:whether|if|unless|asked|asks|question)\b|\?/i
/** Where a claim about the subject ends: the next clause. */
const CLAUSE_END = /;|\s(?:but|while|whereas|although|though|however|yet)\b/i
const NUMBER_AFTER = /^\s*(?:by\s+|of\s+)?(?:about\s+|around\s+|roughly\s+|nearly\s+|almost\s+|just\s+|only\s+|some\s+)?([+−-]?\d+(?:[.,]\d+)?)/
const NUMBER_BEFORE = /([+−-]?\d+(?:[.,]\d+)?)\s*(?:pp|pts?|points?|percentage\s+points?|%)?\s*$/i
/** A claim word just before a measure is about that measure ("lower voluntary turnover", "a rise in absenteeism", "improved on Q04"). */
const MODIFIER_TAIL = /\b[A-Za-z]+(?:\s+(?:in|on|for|at)(?:\s+(?:the|its|their))?)?\s*$/

/** The first claim word in a stretch of text, unless something before it negates it or makes it a goal. */
function firstClaim(text: string): { claim: Claim; word: string; index: number } | null {
  for (const m of text.matchAll(/[A-Za-z]+/g)) {
    const claim = claimOf(m[0])
    if (!claim) continue
    const before = text.slice(0, m.index)
    // "up" and "down" count only beside a figure ("down 2.4 pp") or a verb of movement ("went up").
    if (/^(?:up|down)$/i.test(m[0]) && !NUMBER_AFTER.test(text.slice(m.index + m[0].length)) && !/\b(?:went|gone|go|goes|going|moved|is|was|were|are)\s+$/i.test(before)) continue
    if (NEGATION.test(before) || NOT_A_RESULT.test(before)) return null
    return { claim, word: m[0], index: m.index }
  }
  return null
}

const parseNumber = (s: string) => Math.abs(Number(s.replace('−', '-').replace(',', '')))

/** A claim noun phrase before a measure: where it starts in the text before the measure, and its claim (none when negated or a goal). */
interface PreClaim {
  at: number
  claim: Claim | null
  word: string
  figure: number | null
}

/** The claim noun phrase that ends `before` (the text up to a measure), if any. */
function preClaim(before: string): PreClaim | null {
  const m = PRE_CLAIM.exec(before)
  const claim = m ? nounClaim(m[2]) : null
  if (!m || !claim) return null
  // Only the clause that leads into it: "no drop in", "without a rise in" or "aimed at a drop in" states no result.
  const lead = before.slice(0, m.index).split(LEAD_START).pop() ?? ''
  const figure = m[1] ?? m[3]
  return { at: m.index, claim: NEGATION.test(lead) || GOAL_BEFORE.test(lead) ? null : claim, word: m[2], figure: figure ? parseNumber(figure) : null }
}
const holds = (claim: Claim, v: number, direction: number) => (claim === 'rise' ? v > 0 : claim === 'fall' ? v < 0 : claim === 'better' ? v * direction > 0 : v * direction < 0)

/**
 * Whether a line's changes allow a claim, and if not, the change it contradicts. A figure written beside the claim picks
 * the changes it repeats ("fell 54.7"); otherwise any of the line's changes may be the one meant (the headline,
 * before/after, similar teams or the broader trend), so only a claim that none of them supports fails. A change that
 * rounds to zero allows any claim.
 */
function lineCheck(claim: Claim, line: LineFacts, figure: number | null): { ok: boolean; value: number } {
  const changes = [line.estimate, line.beforeAfter, line.comparisonChange, line.broaderTrendChange].filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const repeated = figure === null ? [] : changes.filter((v) => Math.abs(Math.abs(v) - figure) <= Math.max(0.051, Math.abs(v) * 0.005))
  const pool = repeated.length ? repeated : changes
  const tiny = 0.5 * 10 ** -line.decimals
  return { ok: pool.some((v) => Math.abs(v) < tiny || holds(claim, v, measureMeta(line.measure).direction)), value: repeated[0] ?? line.estimate }
}

const signed = (v: number, decimals: number, measure: string) => formatChange(v, decimals, measureMeta(measure).unit)

/**
 * Hedges that make "improved" or "declined" fit a result with no meaningful change: by how little ("improved slightly"),
 * or no more than other teams ("no more than similar teams", "like similar teams", "as similar teams did").
 */
const HEDGE = /\b(?:slight(?:ly)?|a little|marginal(?:ly)?|(?:not|no)\s+(?:by\s+)?(?:a\s+)?meaningful(?:ly)?|no more than|as much|so did|as did|matched|like|in line with|same as|along with|normal variation)\b|\bas\s+(?:the\s+)?(?:\d+\s+)?(?:similar|other)\s+teams\s+did\b/i

/**
 * Direction problems (FR-21): a measure said to rise or fall, or to get better or worse, against the sign of every change
 * the analysis gives for it ("voluntary turnover declined 78 pp" when it rose 78 pp), and a team said to improve or
 * decline against its verdict label ("Team F improved" with No meaningful change).
 */
export function directionProblems(text: string, verdicts: VerdictFacts[]): string[] {
  const problems: string[] = []
  const lines = (measure: string, teams: string[]) => {
    const own = verdicts.filter((v) => !teams.length || teams.includes(v.teamId))
    return (own.length ? own : verdicts).flatMap((v) => v.lines.filter((l) => l.measure === measure))
  }
  // Team names read as "Team <id>" everywhere below.
  for (const sentence of withTeamIds(text).split(/(?<=[.!?;])\s+/)) {
    if (NO_RESULT_SENTENCE.test(sentence)) continue
    const named = teamsNamed(sentence).filter((t) => verdicts.some((v) => v.teamId === t))
    const mentions = measureMentions(sentence)
    // A claim noun phrase that ends at a measure ("a 78 pp drop in voluntary turnover") belongs to that measure, so the
    // measure before it never reads it as its own. Each starts where the text before its measure starts, plus `at`.
    const starts = mentions.map((_, i) => (i ? mentions[i - 1].end : 0))
    const pres = mentions.map((m, i) => preClaim(sentence.slice(starts[i], m.start)))
    const preStart = (i: number) => (pres[i] ? starts[i] + pres[i]!.at : mentions[i].start)
    // Each measure's claim: the first claim word after it, up to the next measure or clause. A measure followed only by
    // "and" shares the next one's claim ("Q03 and voluntary turnover moved in an unfavorable direction").
    const claims: ({ claim: Claim; word: string; figure: number | null; shared?: boolean; pre?: boolean } | null)[] = new Array(mentions.length).fill(null)
    for (let i = mentions.length - 1; i >= 0; i--) {
      const next = mentions[i + 1]
      let rest = sentence.slice(mentions[i].end, next ? preStart(i + 1) : sentence.length)
      if (next && !pres[i + 1] && /^\s*(?:,\s*)?(?:and|&|as well as|plus)?\s*(?:both\s+)?$/i.test(rest)) {
        claims[i] = claims[i + 1] && { ...claims[i + 1]!, figure: null, shared: true }
        continue
      }
      const cut = rest.search(CLAUSE_END)
      if (cut >= 0) rest = rest.slice(0, cut)
      else if (next) rest = rest.replace(MODIFIER_TAIL, (tail) => (firstClaim(tail) ? '' : tail))
      // A comparison that turns the sign around ("fell 2 pp less than at similar teams") is left to the AI review.
      if (/\b(?:less|smaller|fewer)\s+than\b|\bnot as much\b/i.test(rest)) continue
      const found = firstClaim(rest)
      if (!found) continue
      const after = NUMBER_AFTER.exec(rest.slice(found.index + found.word.length))
      const before = /^(?:higher|lower|better|worse)$/i.test(found.word) ? NUMBER_BEFORE.exec(rest.slice(0, found.index)) : null
      const figure = after ? parseNumber(after[1]) : before ? parseNumber(before[1]) : null
      claims[i] = { claim: found.claim, word: found.word, figure }
    }
    // A claim noun before a measure counts when the measure says nothing after it, or only shares the next one's claim,
    // and so do the measures listed with it ("a drop in Q03 and voluntary turnover").
    for (let i = 0; i < mentions.length; i++) {
      const pre = pres[i]
      if (pre) {
        if (pre.claim && (!claims[i] || claims[i]!.shared)) claims[i] = { claim: pre.claim, word: pre.word, figure: pre.figure, pre: true }
      } else if (!claims[i] && i && claims[i - 1]?.pre && LISTED_WITH.test(sentence.slice(mentions[i - 1].end, mentions[i].start))) {
        claims[i] = { ...claims[i - 1]!, figure: null }
      }
    }
    mentions.forEach((m, i) => {
      const c = claims[i]
      const candidates = lines(m.measure, named)
      if (!c || !candidates.length) return
      const checked = candidates.map((l) => ({ l, ...lineCheck(c.claim, l, c.figure) }))
      if (checked.some((x) => x.ok)) return
      const { l, value } = checked[0]
      const numeric = c.claim === 'rise' || c.claim === 'fall'
      const shown = numeric ? (value > 0 ? 'rose' : 'fell') : value * measureMeta(l.measure).direction > 0 ? 'improved' : 'got worse'
      // An outcome's name may open the sentence ("Voluntary turnover fell"); an item keeps its own capitals.
      const name = /^Q\d\d/.test(l.measure) ? m.text : m.text.charAt(0).toLowerCase() + m.text.slice(1)
      problems.push(`Says ${name} ${CLAIM_SAID[c.claim]}, but the analysis shows it ${shown} (${signed(value, l.decimals, l.measure)}).`)
    })

    // A team said to improve or get worse, with no measure named for it, must agree with its verdict label.
    const teamLists = [...sentence.matchAll(TEAM_LIST)]
    teamLists.forEach((t, k) => {
      const end = t.index + t[0].length
      // Up to the next team, or the next measure and any claim noun phrase that leads into it ("a drop in turnover").
      const j = mentions.findIndex((m) => m.start >= end)
      const stop = Math.min(teamLists[k + 1]?.index ?? sentence.length, j < 0 ? sentence.length : Math.max(end, preStart(j)))
      let rest = sentence.slice(end, stop)
      const cut = rest.search(/;|\s(?:but|while|whereas|although|though|however|yet|than|like)\b|\b(?:similar|other)\s+teams\b|\bcomparison\b/i)
      if (cut >= 0) rest = rest.slice(0, cut)
      else if (stop < sentence.length) rest = rest.replace(MODIFIER_TAIL, (tail) => (firstClaim(tail) ? '' : tail))
      const found = firstClaim(rest)
      // Said of a team, "declined" means its results got worse.
      const claim = found && /^declin/i.test(found.word) ? 'worse' : found?.claim
      if (!found || (claim !== 'better' && claim !== 'worse')) return
      for (const team of teamIdsIn(t[1])) {
        const labels = verdicts.filter((v) => v.teamId === team).map((v) => v.label).filter((x): x is string => !!x)
        if (!labels.length) continue
        const fits = (l: string) => l === 'Mixed result' || l === (claim === 'better' ? 'Meaningful improvement' : 'Decline') || (l === 'No meaningful change' && HEDGE.test(sentence))
        if (!labels.some(fits)) problems.push(`Says ${teamName(team)} ${found.word}, but its result is ${labels.join(' or ')}.`)
      }
    })
  }
  // Each note once, though a measure is named twice with the same claim: the review queue lists them as they come (govern-10).
  return [...new Set(problems)]
}

/**
 * The words of a verdict label that say one measure's own result, as its card prints it (verdict.tsx): "voluntary turnover
 * showed no meaningful change" when that line has no meaningful change, "Q06 showed a meaningful improvement" when it
 * improved (govern-7).
 */
const LINE_RESULT_WORDS: Record<string, string> = { 'no meaningful change': 'no meaningful change', improved: 'meaningful improvement' }

/**
 * A measure's own result in a label's words, said right after it, with nothing between but a colon, comma or dash, a verb
 * and "a": "voluntary turnover showed no meaningful change", "voluntary turnover: no meaningful change" (govern-7, agent-1).
 */
const LINE_RESULT_AT = (words: string) => new RegExp(`^(\\s*[:,(–—-]?\\s*(?:(?:showed|shows|show|showing|had|has|have|saw|sees|was|is|with|registered|recorded)\\s+)?(?:an?\\s+)?)(${words})\\b`, 'i')
/**
 * Words after a measure's own result that carry it over to something else ("…, and so did customer satisfaction", "…,
 * like the result overall"), and words before the measure that set it apart from what is said ("Apart from voluntary
 * turnover, no meaningful change"): the label's words then speak of more than the measure (govern-7, D177).
 */
const CARRIED_OVER = /\b(?:so|neither|nor)\s+(?:did|does|do|was|were|is|are|had|has|have)\b|\bas\s+(?:did|does|do|was|were|had|has)\b|\b(?:likewise|too|as well|like)\b/i
const SET_APART = /\b(?:apart from|aside from|except(?:\s+for)?|other than|besides|beyond)\s*$/i

/**
 * Text with each measure's own result left out where it is written in a verdict label's words right after the measure
 * (LINE_RESULT_AT), and that measure's line has that result in a result with a label, so the label check reads only what
 * is said of a result (govern-7). A negated result ("Q06 showed no meaningful improvement"), the words said later in the
 * clause of a team or the whole result ("…, so the result was no meaningful change"), the words said after measures listed
 * together when one of their lines has another result ("Q03 and voluntary turnover showed no meaningful change"), a team's
 * result in those words ("Workload rebalancing on Team PP showed no meaningful change"), the words before a measure ("no
 * meaningful change in Q03") and any of them under a reviewer mode (moded results have no label) are still read as the
 * result's label (agent-1).
 */
export function withoutLineLabels(text: string, verdicts: VerdictFacts[]) {
  return text
    .split(/(?<=[.!?;])\s+/)
    .map((sentence) => {
      // As the direction check reads a measure: the teams the sentence names, or every result when it names none.
      const named = teamsNamed(sentence).filter((t) => verdicts.some((v) => v.teamId === t))
      const labelled = verdicts.filter((v) => v.label && (!named.length || named.includes(v.teamId)))
      const mentions = measureMentions(sentence)
      const hasResult = (measure: string, words?: string) => labelled.some((v) => v.lines.some((x) => x.measure === measure && !!x.direction && LINE_RESULT_WORDS[x.direction] === words))
      let out = sentence
      mentions.forEach((m, i) => {
        let rest = sentence.slice(m.end, mentions[i + 1]?.start ?? sentence.length)
        const cut = rest.search(CLAUSE_END)
        if (cut >= 0) rest = rest.slice(0, cut)
        // The measures listed with it share what is said after it ("Q03 and voluntary turnover showed no meaningful
        // change"), so the words are its own result only when each of their lines has that result too (agent-1).
        let first = i
        while (first > 0 && LISTED_WITH.test(sentence.slice(mentions[first - 1].end, mentions[first].start))) first--
        const listed = mentions.slice(first, i)
        for (const l of labelled.flatMap((v) => v.lines.filter((x) => x.measure === m.measure))) {
          const words = l.direction ? LINE_RESULT_WORDS[l.direction] : undefined
          // Only right after the measure, once: never negated ("showed no meaningful improvement"), never a team's or the
          // whole result's words later in the clause (agent-1).
          const at = words ? LINE_RESULT_AT(words).exec(rest) : null
          // Nor when it is carried over to something else, or the measure is set apart from it (D177).
          const ownOnly = !!at && !CARRIED_OVER.test(rest.slice(at[0].length)) && !SET_APART.test(sentence.slice(0, mentions[first].start))
          // Blanked with spaces, so every place in the sentence stays where it was.
          if (at && ownOnly && listed.every((x) => hasResult(x.measure, words))) out = out.slice(0, m.end + at[1].length) + ' '.repeat(at[2].length) + out.slice(m.end + at[1].length + at[2].length)
        }
      })
      return out
    })
    .join(' ')
}

/** An explanation that opens with a yes or a no ("Yes. Team C's…"); a label such as "No meaningful change: …" is neither (loopy-3). */
export const answersYesOrNo = (text: string) => /^[\s"'“‘]*(?:yes|no)\s*[,.;:!—–-]/i.test(text)

/** The fixed format's last sentence (S3): it begins a sentence, says something, and nothing follows it. */
export const endsWithNextStep = (text: string) => /(?:^|[.!?]\s+)Next step:\s*\S(?:(?![.!?]\s+\S).)*$/s.test(text.trim())
export const NO_NEXT_STEP = 'Does not end with one sentence that begins "Next step:".'

/** The check's note on a verdict explanation that answers "did it work?" with a yes or a no (PRD Section 2, FR-07, loopy-3). */
export const YES_OR_NO = 'Opens with a yes or a no, which reads as saying the intervention made the difference; say what coincided with it instead.'

/** A sentence about the summary's quarter ("In Q3 2026", "last quarter") that says how many started. */
const QUARTER_WORDS = /\b(?:this|last|that|the)\s+quarter\b/i
const STARTED_WORDS = /\b(?:start(?:ed|ing)?|began|begun|launched)\b/i
/**
 * Words that put the count at the quarter's end, or over a longer stretch: "by the end of Q3 2026", "at Q3 2026's end",
 * "before the close of", "quarter-end", "Q3 2026 closed with", "through", "so far" (agent-3).
 */
const UP_TO_THE_END = /\b(?:by|at|before)\s+(?:the\s+|its\s+|that\s+|this\s+)?(?:quarter['’]s\s+|Q[1-4]\s+\d{4}['’]s\s+)?(?:end|close)\b|\bquarter[\s-]end\b|\b(?:closed|ended)\s+(?:out\s+)?with\b|\b(?:through|up to|as of|to date|so far|in total|since|cumulative(?:ly)?)\b/i
/** A started word in a relative clause: "teams that started an intervention", "interventions which had begun" (agent-3). */
const STARTED_RELATIVE = /\b(?:that|which|who)\s+(?:had\s+|have\s+|has\s+)?(?:start(?:ed|ing)?|began|begun|launched)\b/gi
/**
 * Whether the words right after a started word, or after its object, put the start inside the quarter: "in Q3 2026",
 * "interventions during the quarter", "this quarter" (agent-3).
 */
const inTheQuarter = (after: string, quarterLabel: string) =>
  new RegExp(`^\\s+(?:(?:(?:an?|their|its)\\s+)?(?:interventions?|them|one)\\s+)?(?:(?:in|during|within)\\s+(?:the\\s+)?(?:quarter|${escapeRe(quarterLabel)})\\b|(?:this|last|that|the)\\s+quarter\\b)`, 'i').test(after)

/** The check's note on a summary count said to have started during its quarter (FR-12, loopy-2). */
export const startedInQuarterNote = (n: number, quarterLabel: string) => `Says ${n} started in ${quarterLabel}, but the summary counts every intervention started by the end of ${quarterLabel}.`

/**
 * Sentences that put a leadership summary's started counts inside its quarter ("In Q3 2026, 85 interventions started on
 * 47 teams"): the summary counts every intervention started by the quarter's end (FR-12, B02, B13), as its page and the
 * download say; of the 85 started by the end of Q3 2026, 11 started during it (loopy-2).
 */
export function startedInQuarter(text: string, s: SummaryCounts): string[] {
  const problems: string[] = []
  for (const sentence of text.split(/(?<=[.!?;])\s+/)) {
    // A started word in a relative clause says which teams ("teams that started an intervention"), not how many started,
    // unless the quarter comes right after it or its object ("the 85 interventions that started in Q3 2026") (agent-3).
    const said = sentence.replace(STARTED_RELATIVE, (w, at: number) => (inTheQuarter(sentence.slice(at + w.length), s.quarterLabel) ? w : ' '))
    if (!(sentence.includes(s.quarterLabel) || QUARTER_WORDS.test(sentence)) || !STARTED_WORDS.test(said) || UP_TO_THE_END.test(sentence)) continue
    const n = numbersWritten(sentence).find((x) => s.counts.includes(x))
    if (n !== undefined) problems.push(startedInQuarterNote(n, s.quarterLabel))
  }
  return problems
}

/**
 * Fixed checks: banned causal wording, numbers not from the analysis, teams outside scope, length, label, tier, confidence
 * and direction, a verdict answered with a yes or a no (loopy-3), and a summary's started counts placed inside its
 * quarter (loopy-2).
 */
export function checkExplanation(text: string, allowedNumbers: number[], allowedTeams: string[], facts?: CheckFacts): string[] {
  const problems: string[] = []
  for (const p of causalPhrasesIn(text)) problems.push(`Uses causal wording ("${p}").`)
  if (overstates(text)) problems.push('Overstates certainty.')
  for (const n of unlistedNumbers(text, allowedNumbers, facts?.names)) problems.push(`Mentions a number (${n}) that is not in the analysis.`)
  if (facts?.dates) for (const d of unlistedDates(text, facts.dates)) problems.push(`Mentions a date (${d}) that is not in the analysis.`)
  const teams = new Set(allowedTeams)
  for (const t of teamsNamed(text)) if (!teams.has(t)) problems.push(outsideScope(t))
  if (wordCount(text) > 80) problems.push(`Is longer than 80 words (${wordCount(text)}).`)
  if (facts?.confidences?.length) {
    // "High confidence", "high-confidence", "confidence is High", "confidence: Low", "confidence level is Moderate".
    for (const c of ['High', 'Moderate', 'Low']) {
      const said = new RegExp(`\\b${c}[-\\s]+confidence\\b|\\bconfidence(?:\\s+(?:is|was|remains|stays|of|at|level|rated|now))*\\s*:?\\s+${c}\\b`, 'i').test(text)
      if (said && !facts.confidences.includes(c)) problems.push(`States ${c} confidence, which the analysis does not give.`)
    }
  }
  if (facts?.tiers?.length) {
    for (const m of text.matchAll(/\bTier\s+([1-3])\b/gi)) if (!facts.tiers.includes(Number(m[1]))) problems.push(`Says Tier ${m[1]}, which the analysis does not give.`)
  }
  // A measure's own result in a label's words is what its card prints for that line, not a label (govern-7).
  if (facts?.labels) for (const l of labelsNamed(withoutLineLabels(text, facts.verdicts ?? []))) if (!facts.labels.includes(l)) problems.push(`Says "${l}", which the analysis does not give.`)
  if (facts?.verdicts?.length) problems.push(...directionProblems(text, facts.verdicts))
  if (facts?.verdictAnswer && answersYesOrNo(text)) problems.push(YES_OR_NO)
  if (facts?.fixedFormat && !endsWithNextStep(text)) problems.push(NO_NEXT_STEP)
  for (const s of facts?.summaries ?? []) problems.push(...startedInQuarter(text, s))
  return [...new Set(problems)]
}

/** The privacy problem of a team named outside an answer's scope. */
export const outsideScope = (team: string) => `Mentions ${teamName(team)}, which is outside this answer's scope.`

/** Problems that make the answer unsafe to show at all (withheld rather than rewritten). */
export const isPrivacyProblem = (p: string) => p.endsWith("which is outside this answer's scope.")
