// Domain vocabulary and fixed rule constants (PRD Sections 4, 7, 9 and 13).
// Shared by the server, the data generator and the front end.

export const RULE_VERSION = 'Rules v1.0'
export const PRIVACY_MIN = 4
export const COMPARISON_MIN = 5
export const PLAYBOOK_MIN = 4
export const SIMILAR_BAND = 0.3
export const ITEM_THRESHOLD = 0.2
export const Z90 = 1.645
/** Interval widening factor; 1.0 unless the false-start test exceeds its limit (PRD appendix). */
export const INTERVAL_SCALE = 1.0
export const LOW_RESPONSE_RATE = 0.6
export const MIN_COUNTING_RESPONSE_RATE = 0.5
export const LATE_DAYS = 7
/** Logging more than this many days after the start lowers a verdict's confidence one level (PRD Section 7); LATE_DAYS is the check-in rule. */
export const LOG_CAUTION_DAYS = 7
export const LOG_LIMIT_DAYS = 30
/** The baseline: the latest quarters whose surveys closed before the start (PRD Section 7). */
export const BASELINE_QUARTERS = 4
/** Baseline quarters with reportable results for both headline measures that any result needs (the evidence minimum). */
export const MIN_BASELINE_QUARTERS = 3
/** After quarters with reportable results that a verdict needs; Q12, a past-year question, needs four. */
export const MIN_AFTER_QUARTERS = 2
export const MIN_AFTER_QUARTERS_Q12 = 4
export const LOCK_DAYS = 14
export const MAX_FUTURE_START_DAYS = 90
/** How long before the day it is logged an intervention may start: the Log form's limit, which a correction keeps (B05). */
export const MAX_PAST_START_DAYS = 365
export const MIN_WEEKS_PER_QUARTER = 7
/** Most teams one save can log, one entry each (FR-02). */
export const MAX_LOG_TEAMS = 30
/** Characters an "Other" entry's short name may use: letters, numbers and simple punctuation (FR-01). */
export const OTHER_NAME_PATTERN = /^[\p{L}\p{N} '’&()/,.-]+$/u
/** Why a new menu option's name is refused (G7). */
export const NAME_REFUSALS = {
  characters: 'Use letters, numbers and simple punctuation only.',
  person: 'Use a name for the intervention, not a person’s name.',
}

export type Role = 'hrbp' | 'manager' | 'leader' | 'reviewer' | 'admin'
export const ROLE_LABELS: Record<Role, string> = {
  hrbp: 'HR business partner',
  manager: 'People manager',
  leader: 'Leader',
  reviewer: 'Reviewer',
  admin: 'Administrator',
}

export type FunctionName = 'Customer service' | 'Card disputes and fraud'
export const FUNCTIONS: FunctionName[] = ['Customer service', 'Card disputes and fraud']

/** Contacts (cases, for disputes) per paid hour that index to 100: each function's FY2023 average. */
export const PRODUCTIVITY_REFERENCE: Record<FunctionName, number> = { 'Customer service': 7.5, 'Card disputes and fraud': 2.2 }

export const ITEM_IDS = ['Q00', 'Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q06', 'Q07', 'Q08', 'Q09', 'Q10', 'Q11', 'Q12'] as const
export type ItemId = (typeof ITEM_IDS)[number]
export const Q12_ITEMS = ITEM_IDS.filter((i) => i !== 'Q00') as Exclude<ItemId, 'Q00'>[]

export const OUTCOME_IDS = ['turnover', 'absenteeism', 'productivity', 'csat'] as const
export type OutcomeId = (typeof OUTCOME_IDS)[number]
export type MeasureId = ItemId | OutcomeId | 'engagement' | 'response'

export interface OutcomeDef {
  id: OutcomeId
  name: string
  intendedOutcome: string
  unit: string
  /** -1 when lower is better. */
  direction: 1 | -1
  threshold: number
  decimals: number
}

export const OUTCOMES: OutcomeDef[] = [
  { id: 'turnover', name: 'Voluntary turnover', intendedOutcome: 'Lower voluntary turnover', unit: 'pp', direction: -1, threshold: 5, decimals: 1 },
  { id: 'absenteeism', name: 'Absenteeism', intendedOutcome: 'Lower absenteeism', unit: 'pp', direction: -1, threshold: 1, decimals: 1 },
  { id: 'productivity', name: 'Productivity', intendedOutcome: 'Higher productivity', unit: 'pts', direction: 1, threshold: 3, decimals: 1 },
  { id: 'csat', name: 'Customer satisfaction', intendedOutcome: 'Higher customer satisfaction', unit: 'pts', direction: 1, threshold: 3, decimals: 1 },
]
export const outcomeDef = (id: string) => OUTCOMES.find((o) => o.id === id)
export const isItem = (m: string): m is ItemId => /^Q(0\d|1[0-2])$/.test(m)

/** Item short names and levels (PRD glossary). Full Gallup wording lives in the database. */
export const ITEM_META: Record<ItemId, { name: string; level: string; foundation: boolean }> = {
  Q00: { name: 'Overall satisfaction', level: 'Overall satisfaction', foundation: false },
  Q01: { name: "Know What's Expected", level: 'Basic needs', foundation: true },
  Q02: { name: 'Materials and Equipment', level: 'Basic needs', foundation: true },
  Q03: { name: 'Do What I Do Best', level: 'Individual', foundation: true },
  Q04: { name: 'Recognition or Praise', level: 'Individual', foundation: true },
  Q05: { name: 'Someone Cares About Me', level: 'Individual', foundation: true },
  Q06: { name: 'Encourages My Development', level: 'Individual', foundation: true },
  Q07: { name: 'Opinions Count', level: 'Teamwork', foundation: false },
  Q08: { name: 'Mission or Purpose', level: 'Teamwork', foundation: false },
  Q09: { name: 'Committed to Quality', level: 'Teamwork', foundation: false },
  Q10: { name: 'Best Friend at Work', level: 'Teamwork', foundation: false },
  Q11: { name: 'Talk About Progress', level: 'Growth', foundation: false },
  Q12: { name: 'Learn and Grow', level: 'Growth', foundation: false },
}

export function measureName(m: MeasureId | string): string {
  if (isItem(m)) return `${m} ${ITEM_META[m].name}`
  if (m === 'engagement') return 'Engagement score'
  if (m === 'response') return 'Response rate'
  return outcomeDef(m)?.name ?? m
}

export function measureMeta(m: MeasureId | string) {
  const o = outcomeDef(m)
  if (o) return { unit: o.unit, decimals: o.decimals, direction: o.direction, threshold: o.threshold }
  if (m === 'response') return { unit: '%', decimals: 0, direction: 1 as const, threshold: Infinity }
  return { unit: '', decimals: 2, direction: 1 as const, threshold: ITEM_THRESHOLD }
}

export const MENU_TYPES = ['Weekly one-on-ones', 'Recognition routine', 'Coaching', 'Workload rebalancing', 'Work-schedule redesign'] as const

export const CHECK_IN_RESPONSES = ['Done as planned', 'Partly done', 'Not done'] as const
export type CheckInResponse = (typeof CHECK_IN_RESPONSES)[number]
export const OWNERS = ['Manager', 'Team member'] as const

export type VerdictLabel = 'Meaningful improvement' | 'No meaningful change' | 'Mixed result' | 'Decline'
export const VERDICT_LABELS: VerdictLabel[] = ['Meaningful improvement', 'No meaningful change', 'Mixed result', 'Decline']
export type Tier = 1 | 2 | 3
export const TIER_NAMES: Record<Tier, string> = { 1: 'Descriptive', 2: 'Before/after', 3: 'Compared with similar teams' }
export type Confidence = 'High' | 'Moderate' | 'Low'

export type ResultState = 'verdict' | 'descriptive' | 'not-reportable' | 'unreliable' | 'not-carried-out' | 'completion-unknown' | 'stopped'
export type Completion = 'Carried out' | 'Partly carried out' | 'Not carried out' | 'Completion unknown' | 'Not yet assessed'

/** The prompt-level vocabulary for a verdict, used in ground truth and plain-language summaries. */
export type Direction = 'positive' | 'negative' | 'mixed' | 'no clear impact' | 'too early to tell' | 'no verdict'

export const REVIEW_QUESTIONS = ['Did we complete the actions we said we would?', 'Did completing them make a difference?']

/** One banned-phrase list feeds prompts, checks and tests (PRD appendix). */
export const BANNED_PHRASES = ['caused', 'proved', 'because of', 'due to', 'led to', 'drove', 'resulted in']
const CAUSAL = new RegExp(`\\b(${BANNED_PHRASES.join('|')})\\b`, 'gi')
/** The causal phrases a text uses (whole words, any case), each once: the one rule for Ask, summaries and the checks. */
export const causalPhrasesIn = (text: string) => [...new Set([...text.matchAll(CAUSAL)].map((m) => m[1].toLowerCase()))]

/**
 * Text with each of the teams' names, with "the" before it and "team" after it or not ("Mortgage Servicing", "the
 * mortgage servicing team's"), written as "Team <id>", so every reader of "Team C" reads a name too (D201). A name with
 * "team" after it is read in any letter case; a bare one only as written, so everyday words ("complaint resolution",
 * "account opening") are never a team, unless `anyCase` (a role's own teams, read only to offer links). Each name keeps
 * its length, padded with spaces before it, so positions found in the result hold in the text; a possessive stays.
 */
export function namesAsIds(text: string, teams: readonly { id: string; name: string }[], anyCase = false) {
  if (!teams.length) return text
  const byName = new Map(teams.map((t) => [t.name.toLowerCase(), t.id]))
  // Longest first, so a name is always read whole.
  const names = teams.map((t) => t.name).sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|')
  const asId = (m: string, name: string) => `Team ${byName.get(name.toLowerCase().replace(/\s+/g, ' '))}`.padStart(m.length)
  const withTeam = new RegExp(`(?:\\bthe\\s+)?\\b(${names})\\s+team\\b`, 'gi')
  const bare = new RegExp(`(?:\\b[Tt]he\\s+)?\\b(${names})\\b`, anyCase ? 'gi' : 'g')
  return text.replace(withTeam, asId).replace(bare, asId)
}

export const SYNTHETIC_NOTICE = 'Synthetic data: a fictional bank’s contact centers with no real employees.'

/** The seven checks every quarterly data load runs (FR-16), in order. */
export const LOAD_CHECKS = [
  'Required fields present',
  'Valid values',
  'Responses within headcount',
  'Known teams',
  'Quarter order',
  'Synthetic marker',
  'No person-level fields or free text',
] as const
