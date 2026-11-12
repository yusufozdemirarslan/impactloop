// Leadership summaries (FR-12): facts from the rules, connecting wording drafted by the AI (or a
// rule-based template), editable and rechecked, frozen on approval, viewable and downloadable.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { Router } from 'express'
import { z } from 'zod'
import { ALL_QUARTERS, quarterById } from '../../shared/calendar'
import { formatDate } from '../../shared/dates'
import { causalPhrasesIn, outcomeDef, PLAYBOOK_MIN, SYNTHETIC_NOTICE, VERDICT_LABELS, type Confidence, type VerdictLabel } from '../../shared/domain'
import { impactLoopTokens } from '../../shared/impactloop.tokens'
import { VERDICT_PAINT } from '../../shared/verdictPaint'
import { summaryMissingText } from '../../shared/briefing'
import { andList, formatChange } from '../../shared/format'
import { COUNT_LABEL, summaryVersion } from '../../shared/summaries'
import { requireRole, type AuthUser } from '../auth'
import { readSummaryFacts, storeSummaryFacts, summaryFacts, type SummaryFacts } from '../analysis/reports'
import { inWords, overstates, teamsNamed, withoutDays } from '../agent/check'
import { PAUSED_SUMMARY_NOTE } from '../agent/history'
import { aiDeadline, withAiDeadline } from '../agent/llm'
import { STORED_TEXT_RULE } from '../agent/prompt'
import { TEAMS } from '../data/org'
import { aiLimited, aiLimitPassed, aiRateLimits } from '../ratelimit'
import type { Services } from '../services'
import { userOf } from '../services'
import { appNow, onAppDate } from '../services/clock'
import { isRowId } from '../validation'
import { planned, refuse, type WriteOpts } from './read'

export const WORDING_KEYS = ['intro', 'results', 'caveats', 'closing'] as const
export type Wording = Record<(typeof WORDING_KEYS)[number], string>

/** Rule-based connecting wording: the fallback when the AI is unavailable or fails the check, and the seeded example's wording (R-08). */
export function templateWording(f: SummaryFacts): Wording {
  const improved = f.verdictCounts.find((v) => v.label === 'Meaningful improvement')?.teams
  const expand = f.byType.filter((t) => t.recommendation === 'Consider expanding').map((t) => t.type.toLowerCase())
  return {
    intro: `This summary covers interventions started by the end of ${f.quarterLabel} in ${andList(f.units)}. Each figure covers at least 4 teams and names no team or person.`,
    results: improved ? `Meaningful improvements coincided with interventions on ${improved} teams, alongside results that showed no meaningful change.` : 'Verdicts so far are spread across too few teams per result to show each one.',
    caveats: 'These results describe what coincided with each intervention. They are not proof, and teams that chose an intervention may differ from teams that did not.',
    closing: expand.length ? `The rules point to considering wider use of ${andList(expand)}; teams and managers decide what to do next.` : 'Teams and managers decide what to do next, using these results in their team reviews.',
  }
}

const TEAM_IDS = new Set(TEAMS.map((t) => t.id))

/**
 * Teams that summary wording names (FR-12): Ask's teamsNamed, plus ids in any letter case after "team" ("team cc", "TEAM
 * CC", "Team-CC", "teams cc and dd") and before it ("The CC team"). teamsNamed itself stays as it is, since Ask withholds
 * a whole answer on a match. A doubled-letter id counts in any case; a single letter only as a capital, and before "team"
 * only after "the", so "each team a chance" and "A team that logged" name no team (govern-4).
 */
export function summaryTeamsNamed(text: string) {
  const id = (t: string) => TEAM_IDS.has(t.toUpperCase()) && (t.length === 2 || t === t.toUpperCase())
  const out = new Set(teamsNamed(text))
  for (const m of text.matchAll(/\bteams?[\s-]+([a-z]{1,2}(?:(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|&)\s+)[a-z]{1,2})*)\b/gi))
    for (const t of m[1].split(/[^A-Za-z]+/)) if (t && id(t)) out.add(t.toUpperCase())
  for (const m of text.matchAll(/\b(the\s+)?([a-z]{1,2})[\s-]+teams?\b/gi)) if (id(m[2]) && (m[2].length === 2 || m[1])) out.add(m[2].toUpperCase())
  return [...out]
}

/** One pattern per word of every account's name, in any letter case: how wording and saved names spot a person (govern-4, G7). */
export const peoplePatterns = async (s: Pick<Services, 'db'>) =>
  (await s.db.user.findMany({ select: { name: true } }))
    .flatMap((u) => u.name.split(/\s+/))
    .filter((n) => n.length > 2)
    .map((n) => new RegExp(`\\b${escapeRe(n)}\\b`, 'i'))

/** Rechecks connecting wording (FR-12): no team or person names, no money, no numbers outside the facts, no causal words. */
export async function checkWording(s: Pick<Services, 'db'>, w: Wording, facts: SummaryFacts): Promise<string[]> {
  const problems: string[] = []
  const people = await peoplePatterns(s)
  for (const key of WORDING_KEYS) {
    const text = typeof w[key] === 'string' ? w[key] : ''
    const where = key.charAt(0).toUpperCase() + key.slice(1)
    if (text.trim().split(/\s+/).filter(Boolean).length < 3) problems.push(`${where}: write at least one short sentence.`)
    if (text.split(/\s+/).filter(Boolean).length > 90) problems.push(`${where}: keep it under 90 words.`)
    if (summaryTeamsNamed(text).length) problems.push(`${where}: summaries never name a team.`)
    // A name in any letter case ("priya raman", "PRIYA RAMAN"), read as written (govern-4).
    for (const p of people) if (p.test(text)) problems.push(`${where}: summaries never name a person.`)
    // Any currency, by sign, code or word (govern-4).
    if (/[$€£¥]|\b(dollars?|usd|eur|euros?|gbp|pounds?|sterling|yen|cents?|cost|budget|roi|return on investment|savings?)\b/i.test(text)) problems.push(`${where}: summaries show no money figures.`)
    for (const p of causalPhrasesIn(text)) problems.push(`${where}: avoid causal wording ("${p}").`)
    if (overstates(text)) problems.push(`${where}: results are not proof.`)
    problems.push(...figureProblems(where, text, facts))
  }
  return [...new Set(problems)]
}

// ---------------------------------------------------------------- numbers in the wording (FR-12, D126)
const UNIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TEN_WORDS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
/** A number written as words, "three" or "twenty-four". */
const NUMBER_WORD = new RegExp(`\\b(?:(${TEN_WORDS.join('|')})(?:[-\\s](${UNIT_WORDS.slice(1, 10).join('|')}))?|(${UNIT_WORDS.join('|')}))\\b`, 'gi')
/** A number written in digits, with its sign, decimals and a following percent or point unit, which make it a value. */
const DIGITS = /(?<!\w)([+−-])?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\s*(?:%|percent\b|pp\b|percentage points?\b|points?\b))?/gi
/** A range of values with the unit written once ("89–97%"), so its first end reads as a value too. */
const RANGE = /(\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)(\s*(?:%|percent\b|pp\b))/gi
/** Nouns that make "one" a count ("one team", "one of the teams", "one mixed result"), not "each one" or "one-page". */
const COUNTED = /^(?:teams?|types?|interventions?|units?|sites?|cent(?:er|re)s?|departments?|functions?|verdicts?|results?|improvements?|declines?|members?|employees?|people|persons?|managers?|check-ins?|groups?)$/i
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Numbers that are no counts or figures: quarters, Q12 items, tiers, dates, years, entry ids and the privacy minimum. A
 * date's day is read as the answer check reads it, so "January 2026" is a month and its year (`withoutDays`, D149).
 */
const withoutLabels = (text: string) =>
  withoutDays(
    text
      .replace(RANGE, '$1$3 to $2$3')
      .replace(/\bQ[1-4](?:\s+'?\d{2,4})?\b/g, ' ')
      .replace(/\b\d{4}\s*Q[1-4]\b/g, ' ')
      .replace(/\bQ(?:0\d|1[0-2])\b/g, ' ')
      .replace(/\bTiers?\s+[1-3](?:\s*(?:,|and|or|to)\s*[1-3])*\b/gi, ' '),
  )
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\bIL-\d+\b/g, ' ')
    .replace(/\b(?:at least|fewer than|less than|under|below|minimum of)\s+(?:4|four)\b/gi, ' ')

/** The numbers a sentence states: a count (a whole number written plainly, or in words) or a value (a share, a change). */
function statedNumbers(text: string) {
  const out: { raw: string; n: number; count: boolean }[] = []
  for (const m of text.matchAll(DIGITS)) out.push({ raw: m[0].trim(), n: Number(`${m[2].replace(/,/g, '')}${m[3] ?? ''}`), count: !m[1] && !m[3] && !m[4] })
  for (const m of text.matchAll(NUMBER_WORD)) {
    const word = (m[1] ?? m[3]).toLowerCase()
    const n = m[3] ? UNIT_WORDS.indexOf(word) : (TEN_WORDS.indexOf(word) + 2) * 10 + (m[2] ? UNIT_WORDS.indexOf(m[2].toLowerCase()) : 0)
    // "One" counts only before what it counts, within three words.
    if (n === 1 && !(text.slice(m.index! + m[0].length).match(/[A-Za-z][A-Za-z-]*/g) ?? []).slice(0, 3).some((w) => COUNTED.test(w))) continue
    out.push({ raw: m[0], n, count: true })
  }
  return out
}

/**
 * Numbers in connecting wording (FR-12) must be the summary's own figures as it shows them, so no edit or drafted
 * sentence states what the facts hide. A count below 4 is never a figure (D26), in digits or words. A count in a sentence
 * that names intervention types must be one of the counts shown for those types: a type whose verdict counts are hidden
 * (B04) shows only its teams started and carried out. Shares, changes and turnover must match a figure as shown (D126).
 */
function figureProblems(where: string, text: string, f: SummaryFacts) {
  const present = (ns: (number | null | undefined)[]) => ns.filter((n): n is number => typeof n === 'number')
  const typeCounts = (t: SummaryFacts['byType'][number]) => present([t.started, t.completedTeams, t.verdictTeams, ...(t.counts ? Object.values(t.counts) : []), t.outcomeChange?.teams])
  const counts = present([f.teamsCovered, f.started, f.startedTeams, ...f.verdictCounts.map((v) => v.teams), ...f.completion.map((c) => c.teams), ...f.followThrough.map((u) => u.teams), ...f.byType.flatMap(typeCounts)])
  const values = present([...f.turnoverByQuarter.map((p) => p.value), ...f.byType.map((t) => (t.outcomeChange ? Math.abs(t.outcomeChange.value) : null))])
  const shares = present(f.followThrough.flatMap((u) => [u.onTimeShare, u.carriedOutShare]))
  const isFigure = (n: number) => [...counts, ...values].some((a) => Math.abs(a - n) < 0.051) || shares.some((a) => Math.abs(a * 100 - n) < 0.6)
  // The summary's own units and types, counted as such ("the four sites", "five intervention types"), are no figures.
  const asWritten = (n: number) => `${n}${n < UNIT_WORDS.length ? `|${UNIT_WORDS[n]}` : ''}`
  const ownCounts = [new RegExp(`\\b(?:${asWritten(f.units.length)})\\s+(?:sites?|cent(?:er|re)s?|units?)\\b`, 'gi'), new RegExp(`\\b(?:${asWritten(f.byType.length)})\\s+(?:intervention\\s+)?types?\\b`, 'gi')]
  const problems: string[] = []
  for (const sentence of text.split(/(?<=[.!?;])\s+/)) {
    const named = f.byType.filter((t) => new RegExp(`\\b${escapeRe(t.type)}\\b`, 'i').test(sentence))
    const rest = withoutLabels(ownCounts.reduce((s, re) => s.replace(re, ' '), named.reduce((s, t) => s.replace(new RegExp(`\\b${escapeRe(t.type)}\\b`, 'gi'), ' '), sentence)))
    for (const { raw, n, count } of statedNumbers(rest)) {
      if (count && n > 0 && n < PLAYBOOK_MIN) problems.push(`${where}: ${raw} is a count below 4, and summaries show no count that small.`)
      else if (count && named.length) {
        if (!named.some((t) => typeCounts(t).includes(n))) problems.push(`${where}: ${raw} is not one of the figures shown for ${andList(named.map((t) => t.type))}.`)
      } else if (count ? !counts.includes(n) : !isFigure(n)) problems.push(`${where}: ${raw} is not one of the summary's figures.`)
    }
  }
  return problems
}

const WORDING_RULES =
  'You write the connecting sentences of a one-page leadership summary of engagement intervention results. Use only the facts given. Never name a team or person, never mention money, never use causal words (caused, proved, because of, due to, led to, drove, resulted in); say "coincided with". Each part is one or two plain sentences. Use each number only as the facts give it, for what they say it counts; never add numbers together or work out a new one.'

/**
 * The facts the model drafts from: the sheet header's figures too, so a team total never has to be worked out from the
 * verdict counts (govern-12). The started totals count everything started by the quarter's end, and their names say so
 * (as loopy-2 found, a bare "started" beside the quarter reads as started during it).
 */
const modelFacts = (facts: SummaryFacts) => ({
  quarter: facts.quarterLabel,
  units: facts.units,
  teamsCovered: facts.teamsCovered,
  interventionsStartedByQuarterEnd: facts.started,
  teamsWithInterventionsStartedByQuarterEnd: facts.startedTeams,
  verdictCounts: facts.verdictCounts,
  byType: facts.byType.map((t) => ({ stored_name: t.type, recommendation: t.recommendation, verdictTeams: t.verdictTeams })),
  followThrough: facts.followThrough,
})

/** The model's wording once it passes the check; null when the rule-based wording stands instead (unavailable, failed or refused by the check). */
async function draftWording(s: Services, facts: SummaryFacts): Promise<Wording | null> {
  if (!s.llm.available()) return null
  try {
    const res = await s.llm.chat({
      messages: [
        { role: 'system', content: `${WORDING_RULES} ${STORED_TEXT_RULE}` },
        { role: 'user', content: JSON.stringify(modelFacts(facts)) },
      ],
      jsonSchema: { name: 'wording', schema: { type: 'object', properties: { intro: { type: 'string' }, results: { type: 'string' }, caveats: { type: 'string' }, closing: { type: 'string' } }, required: [...WORDING_KEYS], additionalProperties: false } },
      maxTokens: 1200,
      reasoningEffort: 'low',
    })
    const w = JSON.parse(res.content ?? '{}') as Wording
    return (await checkWording(s, w, facts)).length ? null : w
  } catch {
    return null
  }
}

function view(x: { id: number; quarterId: string; unitIds: string; status: string; facts: string; wording: string; approvedAt: Date | null; approvedById: number | null; createdAt: Date; updatedAt: Date }, approver?: string | null) {
  return {
    id: x.id,
    quarterId: x.quarterId,
    quarterLabel: quarterById(x.quarterId)!.label,
    units: JSON.parse(x.unitIds),
    status: x.status,
    // Facts stored before B04 leave the server, on screen and in the download, only as far as its rule allows.
    facts: readSummaryFacts(x.facts),
    wording: JSON.parse(x.wording) as Wording,
    approvedAt: x.approvedAt,
    approvedBy: approver ?? null,
    createdAt: x.createdAt,
    updatedAt: x.updatedAt,
  }
}

/** The summaries a reader can see: an HR business partner's own requests, a leader's approved summaries. */
const visibleTo = (user: AuthUser) => (user.role === 'hrbp' ? { requestedById: user.id } : { status: 'Approved' })

/**
 * Which of those summaries the reader's units cover now. An HR business partner keeps reading their own only while
 * their units still hold every unit it summarizes, as Ask hides a stored summary whose units left the scope (D49, D73,
 * govern-11). A summary stores its units by name. A leader's scope holds every unit.
 */
async function coveredFor(s: Services, user: AuthUser) {
  if (user.role !== 'hrbp') return () => true
  const { unitIds } = await s.scope(user)
  const names = new Set((await s.db.unit.findMany({ where: { id: { in: [...unitIds] } }, select: { name: true } })).map((u) => u.name))
  return (x: { unitIds: string }) => (JSON.parse(x.unitIds) as string[]).every((n) => names.has(n))
}

/** G4's get_summaries: the reader's Summary list by the same rules as GET /summaries, by quarter and status, with no figure or wording. */
export async function summaryList(s: Services, user: AuthUser) {
  const covered = await coveredFor(s, user)
  return (await s.db.leadershipSummary.findMany({ where: visibleTo(user), orderBy: { id: 'desc' } })).filter(covered).map((x) => ({ quarter: quarterById(x.quarterId)!.label, quarter_id: x.quarterId, status: x.status, units: JSON.parse(x.unitIds) as string[] }))
}

/** G4: the asker's newest draft of this quarter for exactly the units they cover now, which Loopy opens rather than requesting another; or null. */
export async function draftFor(s: Services, user: AuthUser, quarterId: string) {
  const { unitIds } = await s.scope(user)
  const mine = (await s.db.unit.findMany({ where: { id: { in: [...unitIds] } }, select: { name: true } })).map((u) => u.name).sort().join('\n')
  const drafts = await s.db.leadershipSummary.findMany({ where: { requestedById: user.id, status: 'Draft', quarterId }, orderBy: { id: 'desc' } })
  return drafts.find((x) => (JSON.parse(x.unitIds) as string[]).sort().join('\n') === mine)?.id ?? null
}

/** While reviewers pause verdicts, summaries wait, as in Ask: their figures and wording give verdict counts (FR-24, govern-1). */
const paused = async (s: Services) => (await s.data.state()).pauseVerdicts

/**
 * Loopy's agenda line (C1): the newest quarter has no summary this HR business partner may open, by the rules above, so
 * one is still to request. Nothing for other roles, or while summaries wait on paused verdicts.
 */
export async function summaryDue(s: Services, user: AuthUser) {
  if (user.role !== 'hrbp' || (await paused(s))) return null
  const { loadedThrough } = await s.data.state()
  const covered = await coveredFor(s, user)
  const mine = await s.db.leadershipSummary.findMany({ where: { ...visibleTo(user), quarterId: loadedThrough }, select: { unitIds: true } })
  return mine.some(covered) ? null : { text: summaryMissingText(quarterById(loadedThrough)!.label), link: '/summary' }
}

async function loadVisible(s: Services, id: number, user: AuthUser) {
  // An id past PostgreSQL's integer range finds nothing, as any unknown id does (api-4).
  const x = isRowId(id) ? await s.db.leadershipSummary.findUnique({ where: { id } }) : null
  if (!x) return { status: 404 as const }
  if (user.role === 'hrbp' && (x.requestedById !== user.id || !(await coveredFor(s, user))(x))) return { status: 403 as const }
  if (user.role === 'leader' && x.status !== 'Approved') return { status: 403 as const }
  const approver = x.approvedById ? (await s.db.user.findUnique({ where: { id: x.approvedById } }))?.name : null
  return { status: 200 as const, x, approver }
}

/** `useAi` false gives the rule-based wording, as whenever the AI is not used; a dry run never calls the model. */
export async function requestSummary(s: Services, user: AuthUser, input: unknown, useAi: boolean, opts: WriteOpts<null> = {}, once = false) {
  const st = await s.data.state()
  if (st.pauseVerdicts) return refuse(409, 'Reviewers have paused verdicts, so new leadership summaries wait until they resume.')
  // No quarter means the latest; one that is sent but is not a quarter id is refused, never taken as the latest (api-8).
  const sent = (input as { quarterId?: unknown } | null | undefined)?.quarterId
  if (sent !== undefined && sent !== null && typeof sent !== 'string') return refuse(400, 'Choose a quarter whose data has arrived.')
  const quarterId: string = typeof sent === 'string' ? sent : st.loadedThrough
  const q = await s.db.quarter.findUnique({ where: { id: quarterId } })
  if (!q?.loaded) return refuse(400, 'Choose a quarter whose data has arrived.')
  const scope = await s.scope(user)
  const engine = await s.data.engineAsOf(quarterId)
  const facts = summaryFacts(engine, scope.unitIds, quarterId, await s.menuTypes())
  if (opts.dryRun) return planned({}, { quarterId, units: facts.units })
  // `once` (a Loopy card, G5): the asker's draft of this quarter for these units already there is opened, never made twice,
  // as two tabs' cards for one quarter would (gap-5). Checked again under the lock, where two Confirms meet.
  const exists = () => refuse(409, WORDING_TEXT.draftExists(q.label))
  if (once && (await draftFor(s, user, quarterId)) !== null) return exists()
  const drafted = useAi ? await draftWording(s, facts) : null
  const wording = drafted ?? templateWording(facts)
  const units = [...facts.units].sort().join('\n')
  // Requested and approved on the app's clock, as the sheet shows both dates beside the app's date (UX-04).
  const x = await s.db.$transaction(async (tx) => {
    await s.data.lock(tx)
    if (once && (await tx.leadershipSummary.findMany({ where: { requestedById: user.id, status: 'Draft', quarterId }, select: { unitIds: true } })).some((d) => (JSON.parse(d.unitIds) as string[]).sort().join('\n') === units)) return null
    const created = await tx.leadershipSummary.create({ data: { quarterId, unitIds: JSON.stringify(facts.units), status: 'Draft', facts: storeSummaryFacts(facts), wording: JSON.stringify(wording), requestedById: user.id, createdAt: onAppDate(st.currentDate) } })
    await s.data.bump(tx, opts.epoch)
    return created
  })
  if (!x) return exists()
  await opts.committed?.(null)
  await s.audit(user.id, 'request leadership summary', String(x.id), { quarterId })
  // A Loopy card's receipt says when the draft has the rule-based wording, as its card said the AI drafts it (X11).
  return { ok: true as const, status: 201, body: { ...view(x), ...(once && !drafted ? { message: WORDING_TEXT.ruleBased } : {}) }, undo: null }
}

/**
 * A summary requested from a Loopy card's Confirm (G5): its AI request counts on the session's shared limits (Q11b) as
 * the route's limiters count it, a request over either gets the rule-based wording with no model call, and the model call
 * keeps to the request deadline (contract section A).
 */
export async function requestSummaryCounted(s: Services, user: AuthUser, input: unknown, sessionHash: string, opts: WriteOpts<null>) {
  const useAi = s.llm.available() && !(await aiLimitPassed(s.db, s.cfg, sessionHash, user.id))
  return withAiDeadline(s.cfg.aiRequestDeadlineMs, () => requestSummary(s, user, input, useAi, opts, true))
}

type WordingKey = (typeof WORDING_KEYS)[number]

/** New copy (G4): what Loopy's wording card and its refusals say. */
export const WORDING_TEXT = {
  noDraft: 'You have no draft leadership summary to edit. Request one first.',
  noDraftFor: (quarter: string) => `You have no ${quarter} draft leadership summary to edit. Request one first.`,
  oneQuarter: 'Name one quarter’s draft at a time.',
  /** G4: a request for a quarter whose draft for the same units the asker already has. */
  draftExists: (quarter: string) => `You already have a ${quarter} draft for these units. Open it on the Leadership summary page; its wording and approval are there.`,
  openDraft: (quarter: string) => `Open the ${quarter} draft`,
  parts: 'Say which part to change: the intro, results, caveats or closing.',
  checked: 'This wording passes the wording check, and the server checks it again when you save.',
  approve: 'Approval stays on the Leadership summary page.',
  kept: 'Loopy kept to what the facts say rather than strengthening them.',
  template: 'Loopy could not draft new wording just now, so this is the rule-based wording.',
  /** A requested draft's receipt when the AI did not draft its wording (X11). */
  ruleBased: 'Draft requested. The AI could not draft its wording just now, so it has the rule-based wording; edit it on the Leadership summary page.',
  title: (quarter: string) => `${quarter} leadership summary draft`,
}

/** The parts of the wording the asker's words name. */
const PART_SAID: Record<WordingKey, RegExp> = { intro: /\bintro(?:duction)?\b/i, results: /\bresults?\b/i, caveats: /\bcaveats?\b/i, closing: /\bclosing\b/i }
export const partsSaid = (words: string) => WORDING_KEYS.filter((k) => PART_SAID[k].test(words))
/** Words that ask for wording that sounds stronger than its facts, which Loopy never writes (FR-12, G4). */
const STRONGER = /\b(?:strong(?:er)?|more\s+(?:positive|impressive|convincing|upbeat)|sound\s+better|bolder)\b/i

/** The model's new wording for `parts`, or null when it fails or leaves a part out. */
async function rewordParts(s: Services, facts: SummaryFacts, current: Wording, parts: WordingKey[], request: string): Promise<Partial<Wording> | null> {
  try {
    const res = await s.llm.chat({
      messages: [
        { role: 'system', content: `${WORDING_RULES} Rewrite only the parts that rewrite lists, as the request asks wherever that keeps to these rules; never make a result sound stronger, surer or wider than the facts. ${STORED_TEXT_RULE}` },
        { role: 'user', content: JSON.stringify({ ...modelFacts(facts), stored_wording: current, rewrite: parts, request }) },
      ],
      jsonSchema: { name: 'reworded', schema: { type: 'object', properties: Object.fromEntries(parts.map((k) => [k, { type: 'string' }])), required: parts, additionalProperties: false } },
      maxTokens: 1200,
      reasoningEffort: 'low',
    })
    const w = JSON.parse(res.content ?? '{}') as Partial<Wording>
    return parts.every((k) => typeof w[k] === 'string') ? w : null
  } catch {
    return null
  }
}

/**
 * G4: new connecting wording for the parts the asker's words name, of their newest draft that they may still edit, drafted
 * from its facts as their words ask (Section 9: the AI writes summary connecting sentences from fixed facts). The model
 * call counts on the session's shared AI limits (Q11b) and keeps to the request deadline. Over a limit, with no session
 * (an evaluation script), or when the model fails or its wording fails the wording check, those parts get the rule-based
 * wording. Writes nothing: Loopy's card shows it only once the wording check passes again in editSummary's dry run.
 */
export async function suggestWording(s: Services, user: AuthUser, words: string, parts: WordingKey[], sessionHash?: string) {
  if (await paused(s)) return { error: PAUSED_SUMMARY_NOTE }
  // The quarter the words name, never one code picks for them: the newest draft only when they name none.
  const named = ALL_QUARTERS.filter((q) => inWords(words, q.label, q.id))
  if (named.length > 1) return { error: WORDING_TEXT.oneQuarter }
  const covered = await coveredFor(s, user)
  const draft = (await s.db.leadershipSummary.findMany({ where: { requestedById: user.id, status: 'Draft', ...(named.length ? { quarterId: named[0].id } : {}) }, orderBy: { id: 'desc' } })).find(covered)
  if (!draft) return { error: named.length ? WORDING_TEXT.noDraftFor(named[0].label) : WORDING_TEXT.noDraft }
  const facts = readSummaryFacts(draft.facts)
  const from = wordingSchema.parse(JSON.parse(draft.wording))
  const take = (w: Partial<Wording>) => ({ ...from, ...Object.fromEntries(parts.map((k) => [k, w[k]])) }) as Wording
  const useAi = !!sessionHash && s.llm.available() && !(await aiLimitPassed(s.db, s.cfg, sessionHash, user.id))
  const drafted = useAi ? await withAiDeadline(s.cfg.aiRequestDeadlineMs, () => rewordParts(s, facts, from, parts, words)) : null
  const passed = drafted !== null && !(await checkWording(s, take(drafted), facts)).length
  return { summaryId: draft.id, wording: passed ? take(drafted) : take(templateWording(facts)), from, template: !passed, kept: STRONGER.test(words) }
}

type SummaryEditUndo = { id: number; input: { wording: Wording }; from: { wording: string } }

const STALE_SUMMARY = 'This summary changed while it was checked. Reload it and try again.'

/** A whole connecting wording, its four parts. */
export const wordingSchema = z.object(Object.fromEntries(WORDING_KEYS.map((k) => [k, z.string()])) as Record<(typeof WORDING_KEYS)[number], z.ZodString>)
/** `from`: the wording as the screen showed it. A screen from before sends none, and goes ahead on what the draft holds. */
const wordingShown = wordingSchema.optional()
/** Key by key, since a drafted summary stores its parts in the model's order and the screen's copy is a re-serialized object (I1). */
const changedSince = (from: Wording | undefined, stored: string) => {
  const seen = JSON.parse(stored) as Wording
  return !!from && WORDING_KEYS.some((k) => from[k] !== seen[k])
}

export async function editSummary(s: Services, user: AuthUser, id: number, input: unknown, opts: WriteOpts<SummaryEditUndo, { wording: string }> = {}) {
  const v = await loadVisible(s, id, user)
  if (v.status !== 200) return refuse(v.status, v.status === 404 ? 'No summary with that id.' : 'You cannot edit this summary.')
  if (await paused(s)) return refuse(409, PAUSED_SUMMARY_NOTE)
  if (v.x.status === 'Approved') return refuse(409, 'Approved summaries are frozen.')
  const parsed = z.object({ wording: z.object(Object.fromEntries(WORDING_KEYS.map((k) => [k, z.string().max(900)])) as Record<(typeof WORDING_KEYS)[number], z.ZodString>), from: wordingShown }).safeParse(input)
  if (!parsed.success) return refuse(400, 'Only the connecting wording can be edited.')
  if (changedSince(parsed.data.from, v.x.wording)) return refuse(409, STALE_SUMMARY)
  // The write below guards the raw string this read saw, so an edit landing after this check is refused too (I1).
  const guard = opts.from ?? (parsed.data.from ? { wording: v.x.wording } : undefined)
  const problems = await checkWording(s, parsed.data.wording, readSummaryFacts(v.x.facts))
  if (problems.length) return refuse(422, 'The wording did not pass the check.', { problems })
  const wording = JSON.stringify(parsed.data.wording)
  // A Loopy card's target is the summary, so an Undo is only ever of its latest wording change (G4).
  if (opts.dryRun) return planned({ wording: v.x.wording }, { wording }, { target: `summary-wording:${v.x.id}`, teams: [], title: WORDING_TEXT.title(quarterById(v.x.quarterId)!.label), form: '/summary', notes: [], units: JSON.parse(v.x.unitIds) })
  // Written only while still a draft: an approval that landed during the check above keeps the wording it froze.
  const saved = await s.db.$transaction(async (tx) => {
    await s.data.lock(tx)
    const { count } = await tx.leadershipSummary.updateMany({ where: { ...guard, id: v.x.id, status: 'Draft' }, data: { wording } })
    if (!count) return false
    await s.data.bump(tx, opts.epoch)
    return true
  })
  if (!saved) return refuse(409, guard ? STALE_SUMMARY : 'Approved summaries are frozen.')
  const undo = { id: v.x.id, input: { wording: JSON.parse(v.x.wording) as Wording }, from: { wording } }
  await opts.committed?.(undo)
  const x = await s.db.leadershipSummary.findUniqueOrThrow({ where: { id: v.x.id } })
  await s.audit(user.id, 'edit leadership summary', String(x.id))
  return { ok: true as const, status: 200, body: view(x), undo }
}

export function summaryRoutes(s: Services) {
  const r = Router()
  const hrbp = requireRole('hrbp')

  // Newest request first, by id: requests are dated on the app's clock (UX-04), where a request made today can carry an
  // earlier time of day than the example summary's noon stamp (R-08).
  r.get('/summaries', requireRole('hrbp', 'leader'), async (req, res) => {
    const user = userOf(req)
    const loaded = await s.db.quarter.findMany({ where: { loaded: true }, orderBy: { id: 'desc' } })
    const quarters = loaded.map((q) => ({ id: q.id, label: q.label }))
    if (await paused(s)) return void res.json({ summaries: [], quarters, paused: true })
    const covered = await coveredFor(s, user)
    const list = (await s.db.leadershipSummary.findMany({ where: visibleTo(user), orderBy: { id: 'desc' } })).filter(covered)
    const names = new Map((await s.db.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]))
    res.json({ summaries: list.map((x) => view(x, x.approvedById ? names.get(x.approvedById) : null)), quarters, paused: false })
  })

  // A new summary's wording is an AI request: it counts toward the session's AI limits (Q11b) with Ask and the AI fill
  // (server/ratelimit.ts), and its model call keeps to the deployment's time limit. Over a limit no model is called and
  // the summary gets its rule-based wording, as whenever the AI is not used, so requesting a summary always works.
  r.post('/summaries', hrbp, ...aiRateLimits(s.db, s.cfg, 'fallback', () => !s.llm.available()), aiDeadline(s.cfg.aiRequestDeadlineMs), async (req, res) => {
    const result = await requestSummary(s, userOf(req), req.body, !aiLimited(res))
    res.status(result.status).json(result.body)
  })

  r.get('/summaries/:id', requireRole('hrbp', 'leader'), async (req, res) => {
    const v = await loadVisible(s, Number(req.params.id), userOf(req))
    if (v.status !== 200) return void res.status(v.status).json({ error: v.status === 404 ? 'No summary with that id.' : 'You cannot open this summary.' })
    if (await paused(s)) return void res.status(409).json({ error: PAUSED_SUMMARY_NOTE })
    res.json(view(v.x, v.approver))
  })

  r.patch('/summaries/:id', hrbp, async (req, res) => {
    const result = await editSummary(s, userOf(req), Number(req.params.id), req.body)
    res.status(result.status).json(result.body)
  })

  r.post('/summaries/:id/approve', hrbp, async (req, res) => {
    const user = userOf(req)
    const v = await loadVisible(s, Number(req.params.id), user)
    if (v.status !== 200) return void res.status(v.status).json({ error: v.status === 404 ? 'No summary with that id.' : 'You cannot approve this summary.' })
    // Paused, nothing is approved, so no leader is told a summary is ready (govern-1).
    if (await paused(s)) return void res.status(409).json({ error: PAUSED_SUMMARY_NOTE })
    if (v.x.status === 'Approved') return void res.status(409).json({ error: 'Already approved.' })
    // Frozen for good, so never wording the approver's screen did not show (I1).
    const from = wordingShown.safeParse(req.body?.from)
    if (!from.success || changedSince(from.data, v.x.wording)) return void res.status(409).json({ error: STALE_SUMMARY })
    const problems = await checkWording(s, JSON.parse(v.x.wording), readSummaryFacts(v.x.facts))
    if (problems.length) return void res.status(422).json({ error: 'Fix the wording before approving.', problems })
    // Approved only as the draft that was checked: a second approval, or an edit since the read above, gets a 409.
    const approvedAt = await appNow(s.db)
    const approved = await s.db.$transaction(async (tx) => {
      await s.data.lock(tx)
      const { count } = await tx.leadershipSummary.updateMany({ where: { id: v.x.id, status: 'Draft', wording: v.x.wording }, data: { status: 'Approved', approvedById: user.id, approvedAt } })
      if (!count) return false
      await s.data.bump(tx)
      return true
    })
    if (!approved) return void res.status(409).json({ error: STALE_SUMMARY })
    const x = await s.db.leadershipSummary.findUniqueOrThrow({ where: { id: v.x.id } })
    // Every account holding the leader role, the all-roles demo account too (D35), so "Leaders have a notice" holds.
    await s.notify(await s.roleHolders('leader'), 'summary', `The ${quarterById(x.quarterId)!.label} leadership summary is approved and ready to read.`, '/summary')
    await s.audit(user.id, 'approve leadership summary', String(x.id))
    res.json(view(x, user.name))
  })

  r.get('/summaries/:id/download', requireRole('hrbp', 'leader'), async (req, res) => {
    const user = userOf(req)
    const v = await loadVisible(s, Number(req.params.id), user)
    if (v.status !== 200) return void res.status(v.status).json({ error: v.status === 404 ? 'No summary with that id.' : 'You cannot open this summary.' })
    if (await paused(s)) return void res.status(409).json({ error: PAUSED_SUMMARY_NOTE })
    const doc = view(v.x, v.approver)
    // Which version it is, as the Summary list numbers it among the summaries this reader can see there (B10), the
    // reader's units included (govern-11).
    const covered = await coveredFor(s, user)
    const visible = (await s.db.leadershipSummary.findMany({ where: visibleTo(user), select: { id: true, quarterId: true, unitIds: true, status: true, approvedAt: true, createdAt: true } })).filter(covered)
    const version = summaryVersion(doc, visible.map((y) => ({ ...y, units: JSON.parse(y.unitIds) as string[] })))
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="impactloop-summary-${doc.quarterId}.html"`)
    res.send(renderSummaryHtml({ ...doc, version }))
  })

  return r
}

// ---------------------------------------------------------------- the downloaded copy (FR-12)
// The same one page as the screen (src/pages/LeadershipSummaryPage.tsx, Sheet): its sections, order and wording, with
// both charts as inline SVG and no script or outside file. A downloaded file cannot load the app's stylesheet, so it
// carries the theme's colors as values, read from the brand package's TypeScript tokens (shared/impactloop.tokens.ts,
// D163) under the theme's names; tests/unit/summary.test.ts keeps each equal to what src/styles/theme.css names.
const LIGHT = impactLoopTokens.themes.light
export const SUMMARY_COLORS = {
  ink: LIGHT.text,
  'ink-soft': LIGHT['text-secondary'],
  muted: LIGHT['text-muted'],
  line: LIGHT.border,
  'line-strong': LIGHT['border-control'],
  canvas: LIGHT.surface,
  surface: LIGHT['surface-muted'],
  'brand-strong': LIGHT.link,
  'brand-tint': LIGHT['primary-subtle'],
  'on-brand-tint': LIGHT['on-primary-subtle'],
  caution: LIGHT.warning,
  'caution-tint': LIGHT['warning-bg'],
  'chart-team': LIGHT['chart-1'],
  'chart-grid': LIGHT.border,
  'chart-improve': LIGHT['chart-1'],
  'chart-neutral': LIGHT.border,
  'chart-neutral-edge': LIGHT['border-control'],
  'chart-mixed': LIGHT['chart-3'],
  'chart-decline': LIGHT.error,
} as const
export const SUMMARY_FONTS = { sans: "'Archivo Variable', 'Segoe UI', Arial, Helvetica, sans-serif", serif: "'Source Serif 4 Variable', Charter, 'Bitstream Charter', Cambria, serif" } as const
/**
 * The two latin font files the screen loads (src/main.tsx; index.html preloads them): Archivo's weight axis and Source
 * Serif 4's optical-size cut. The download embeds them as base64, so it keeps the theme's fonts offline and on machines
 * without them, with the stacks' system fonts after them (CNT-11). Both are OFL, which allows embedding the unmodified
 * files. Read once, when the server starts: about 157 KB of fonts, 210 KB as base64.
 */
export const SUMMARY_FONT_FILES = {
  'Archivo Variable': { file: '@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2', weights: '100 900' },
  'Source Serif 4 Variable': { file: '@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2', weights: '200 900' },
} as const
const fromPackages = createRequire(import.meta.url)
const FONT_FACES = Object.entries(SUMMARY_FONT_FILES)
  .map(([family, f]) => `@font-face{font-family:'${family}';font-style:normal;font-weight:${f.weights};font-display:swap;src:url(data:font/woff2;base64,${readFileSync(fromPackages.resolve(f.file)).toString('base64')}) format('woff2-variations')}`)
  .join('')
const C = SUMMARY_COLORS
const RECOMMENDATION_TONE: Record<string, string> = { 'Consider expanding': 'brand', 'Keep testing': 'neutral', 'Review or retire': 'caution' }
const CONFIDENCE_ORDER: Confidence[] = ['High', 'Moderate', 'Low']

const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const r1 = (v: number) => Math.round(v * 10) / 10
const day = (d: Date | string | null) => (d ? formatDate(new Date(d).toISOString().slice(0, 10)) : '')
const teamFigure = (n: number | null) => (n === null ? '<span class="muted">Fewer than 4</span>' : String(n))
const share = (v: number | null) => (v === null ? '<span class="muted">None yet</span>' : `${Math.round(v * 100)}%`)
const words = (text: string, quiet = false) => (text ? `<p class="${quiet ? 'quiet' : 'words'}">${esc(text)}</p>` : '')

// Sizes are in rem, so one root size scales the printed page, as on the screen's print (src/styles/global.css): on screen
// the root is the browser's 16 px and the sizes match the screen's. Rules and borders stay in px. Printed, it takes two
// pages with no section split across them (UX-05): Letter or A4, 12 mm margins, a 12 px root, half the section padding,
// both paired sections side by side, and table rows closed up.
const CSS = `${FONT_FACES}
body{margin:1.5rem auto;max-width:60rem;padding:0 1rem;background:${C.canvas};color:${C.ink};font-family:${SUMMARY_FONTS.sans};font-size:.875rem;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1,h2{margin:0;font-family:${SUMMARY_FONTS.serif};font-weight:600;color:${C.ink}}h1{margin-top:.5rem;font-size:2.4375rem;line-height:1.1}h2{font-size:1.5rem;line-height:1.2}p{margin:0}
header{padding-bottom:1.5rem;border-bottom:3px solid ${C.ink}}section{padding:2rem 0;break-inside:avoid}.rule{border-top:1px solid ${C.line}}
.counts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1.5rem;border-bottom:1px solid ${C.line}}
.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem}
.eyebrow{font-size:.6875rem;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:${C['brand-strong']}}
.tag{padding:1px .375rem;border:1px solid ${C['line-strong']};border-radius:2px;font-size:.6875rem;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:${C.muted}}
.lede{margin-top:.5rem;color:${C['ink-soft']}}.status{margin-top:1rem;font-size:.875rem;color:${C['ink-soft']}}
.chip{display:inline-block;margin-right:.75rem;padding:.125rem .5rem;border-radius:2px;font-size:.75rem;font-weight:600}.brand{background:${C['brand-tint']};color:${C['on-brand-tint']}}.neutral{background:${C.surface};color:${C['ink-soft']}}.caution{background:${C['caution-tint']};color:${C.caution}}
.big{font-family:${SUMMARY_FONTS.serif};font-size:3.25rem;font-weight:600;line-height:1;font-variant-numeric:tabular-nums}.few{display:flex;align-items:flex-end;height:3.25rem;font-family:${SUMMARY_FONTS.serif};font-size:1.25rem;line-height:1.2;color:${C.muted}}.label{margin-top:.5rem;font-size:.875rem;color:${C['ink-soft']}}
.words{font-size:1rem}.quiet{color:${C['ink-soft']}}h2+.words,h2+.quiet{margin-top:.75rem}.cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2.5rem}.cols>div{min-width:0}
table{width:100%;margin-top:1rem;border-collapse:collapse;font-size:.875rem}.scroll{overflow-x:auto;margin-top:1.25rem}.scroll table{min-width:40rem;margin-top:0}
th{padding:.5rem .75rem .5rem 0;border-bottom:1px solid ${C.ink};text-align:left;font-size:.75rem;font-weight:600;color:${C.ink}}td{padding:.5rem .75rem .5rem 0;border-bottom:1px solid ${C.line};vertical-align:top}
.num{text-align:right;font-variant-numeric:tabular-nums}.soft{color:${C['ink-soft']}}.muted{color:${C.muted}}.ink{color:${C.ink}}.sub{display:block;font-size:.6875rem;color:${C.muted}}.note{margin-top:.75rem;font-size:.75rem;color:${C.muted}}.empty{margin-top:1rem;font-size:.875rem;color:${C['ink-soft']}}
.key{display:flex;flex-wrap:wrap;gap:.25rem 1rem;margin-top:1rem;font-size:.75rem;color:${C['ink-soft']}}.key i{display:inline-block;box-sizing:border-box;width:.625rem;height:.625rem;margin-right:.375rem;border-radius:1px;vertical-align:-1px}
.chart{display:block;width:100%;height:auto;margin-top:.5rem}.ends{display:flex;justify-content:space-between;gap:1rem;margin-top:.25rem;font-size:.75rem;color:${C.muted};font-variant-numeric:tabular-nums}
ul{margin:1rem 0 0;padding-left:1.25rem;font-size:.875rem;color:${C['ink-soft']}}li+li{margin-top:.5rem}footer p{margin-top:1rem;font-size:.6875rem;color:${C.muted}}
@media (max-width:767px){.counts{grid-template-columns:repeat(2,minmax(0,1fr))}.cols{grid-template-columns:1fr}}
@page{margin:12mm}@media print{html{font-size:12px}body{margin:0;max-width:none;padding:0}header{padding-bottom:1rem}section{padding:1rem 0}.counts{grid-template-columns:repeat(4,minmax(0,1fr))}.cols{grid-template-columns:repeat(2,minmax(0,1fr))}td{padding-top:.375rem;padding-bottom:.375rem}}`

/** One row of the results table, as on the screen (ResultRow). */
function resultRow(t: SummaryFacts['byType'][number]) {
  const recommendation = t.recommendation ? `<span class="chip ${RECOMMENDATION_TONE[t.recommendation]}">${esc(t.recommendation)}</span>` : '<span class="muted">None yet</span>'
  const name = `<td><strong>${esc(t.type)}</strong></td>`
  // Only a type with verdicts from at least 4 teams gets a recommendation; its counts show only when each covers at
  // least 4 teams (B04), its tiers, outcome change and recommendation either way.
  if (!t.recommendation) return `<tr>${name}<td colspan="3" class="muted">Fewer than 4 teams with a verdict</td><td>${recommendation}</td></tr>`
  const counts = t.counts
  const verdicts = counts
    ? `${VERDICT_LABELS.filter((l) => counts[l] > 0)
        .map((l) => `${counts[l]} ${l.toLowerCase()}`)
        .join(', ')}${t.verdictTeams !== null ? `<span class="sub">from ${t.verdictTeams} teams</span>` : ''}`
    : '<span class="muted">Not shown, so smaller groups cannot be worked out</span>'
  const confidences = [...t.confidences].sort((a, b) => CONFIDENCE_ORDER.indexOf(a) - CONFIDENCE_ORDER.indexOf(b))
  const tiers = t.tiers.length === 0 ? '' : t.tiers.length === 1 ? `Tier ${t.tiers[0]}` : `Tiers ${andList(t.tiers.map(String))}`
  const oc = t.outcomeChange
  const change = oc ? `${esc(formatChange(oc.value, outcomeDef(oc.measure)?.decimals ?? 1, oc.unit))}<span class="sub">${esc(oc.name.toLowerCase())}</span>` : '<span class="muted">Fewer than 4 Tier 3 teams</span>'
  return `<tr>${name}<td class="soft">${verdicts}</td><td class="soft">${tiers}${confidences.length ? `<span class="sub">${andList(confidences)} confidence</span>` : ''}</td><td class="num">${change}</td><td>${recommendation}</td></tr>`
}

/** Verdicts per type as stacked bars, like the screen's VerdictBars: verdict colors and a whole-number axis. */
function verdictBarsSvg(bars: { name: string; counts: Record<VerdictLabel, number> }[]) {
  const W = 440
  const LEFT = 150
  const RIGHT = 12
  const ROW = 26
  const GAP = 12
  const most = Math.max(1, ...bars.map((b) => VERDICT_LABELS.reduce((n, l) => n + b.counts[l], 0)))
  const step = most <= 10 ? 1 : most <= 20 ? 2 : 5
  const top = Math.ceil(most / step) * step
  const x = (v: number) => r1(LEFT + (v / top) * (W - LEFT - RIGHT))
  const plot = bars.length * (ROW + GAP)
  const grid = Array.from({ length: top / step + 1 }, (_, i) => i * step)
    .map((v) => `<line x1="${x(v)}" x2="${x(v)}" y1="0" y2="${plot}" stroke="${C['chart-grid']}"/><text x="${x(v)}" y="${plot + 16}" text-anchor="middle" font-size="11" fill="${C.muted}">${v}</text>`)
    .join('')
  const rows = bars.map((b, i) => {
    const y = i * (ROW + GAP) + GAP / 2
    let at = 0
    const segments = VERDICT_LABELS.filter((l) => b.counts[l] > 0).map((l) => {
      const rect = `<rect x="${x(at)}" y="${y}" width="${r1(x(at + b.counts[l]) - x(at))}" height="${ROW}" fill="${C[VERDICT_PAINT[l].fill]}" stroke="${C[VERDICT_PAINT[l].edge]}"/>`
      at += b.counts[l]
      return rect
    })
    // Long menu names are cut in the chart only; the tables keep them whole.
    const name = b.name.length > 24 ? `${b.name.slice(0, 23)}…` : b.name
    return `<text x="${LEFT - 8}" y="${y + ROW / 2 + 4}" text-anchor="end" font-size="12" fill="${C.ink}">${esc(name)}</text>${segments.join('')}`
  })
  const label = `Verdicts by intervention type. ${bars
    .map(
      (b) =>
        `${b.name}: ${VERDICT_LABELS.filter((l) => b.counts[l] > 0)
          .map((l) => `${b.counts[l]} ${l.toLowerCase()}`)
          .join(', ')}`,
    )
    .join('. ')}.`
  return `<svg class="chart" viewBox="0 0 ${W} ${plot + 22}" role="img" aria-label="${esc(label)}">${grid}${rows.join('')}</svg>`
}

/** Turnover by quarter as a line, like the screen's TrendChart: no value axis, and a gap where fewer than 4 teams reported. Called only with at least one value. */
function turnoverSvg(points: { label: string; value: number | null }[]) {
  const W = 440
  const H = 180
  const LEFT = 8
  const RIGHT = 432
  const TOP = 10
  const BOTTOM = 150
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]))
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const pad = (hi - lo) * 0.2 || 0.5
  const y0 = Math.max(0, lo - pad)
  const y1 = hi + pad
  const gap = points.length > 1 ? (RIGHT - LEFT) / (points.length - 1) : 0
  const x = (i: number) => r1(points.length > 1 ? LEFT + i * gap : (LEFT + RIGHT) / 2)
  const y = (v: number) => r1(BOTTOM - ((v - y0) / (y1 - y0)) * (BOTTOM - TOP))
  const grid = [0, 1, 2, 3]
    .map((k) => r1(TOP + (k * (BOTTOM - TOP)) / 3))
    .map((gy) => `<line x1="${LEFT}" x2="${RIGHT}" y1="${gy}" y2="${gy}" stroke="${C['chart-grid']}"/>`)
    .join('')
  let path = ''
  let pen = false
  points.forEach((p, i) => {
    if (p.value === null) pen = false
    else {
      path += `${pen ? 'L' : 'M'}${x(i)} ${y(p.value)} `
      pen = true
    }
  })
  const dots = points.map((p, i) => (p.value === null ? '' : `<circle cx="${x(i)}" cy="${y(p.value)}" r="2.5" fill="${C['chart-team']}"/>`)).join('')
  // Quarter labels need about 44 units each; when they would crowd, every few, counted back from the latest.
  const every = points.length < 2 || gap >= 44 ? 1 : Math.ceil(44 / gap)
  const labels = points
    .map((p, i) =>
      (points.length - 1 - i) % every ? '' : `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}" font-size="11" fill="${C.muted}">${esc(p.label)}</text>`,
    )
    .join('')
  const shown = points.flatMap((p) => (p.value === null ? [] : [{ label: p.label, value: p.value }]))
  const end = shown[shown.length - 1]
  const label = `Voluntary turnover by quarter: ${shown[0].label} ${shown[0].value.toFixed(1)}%${shown.length > 1 ? ` to ${end.label} ${end.value.toFixed(1)}%` : ''}.`
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}<path d="${path.trim()}" fill="none" stroke="${C['chart-team']}" stroke-width="2.25" stroke-linejoin="round"/>${dots}${labels}</svg>`
}

/**
 * A self-contained, one-page HTML copy of a summary: the screen's sections, labeled synthetic, with no script or outside
 * file. `version` is the one the Summary list gives it (summaryVersion), when another summary reads alike (B10).
 */
export function renderSummaryHtml(doc: { quarterLabel: string; units: string[]; status: string; facts: SummaryFacts; wording: Wording; approvedAt: Date | string | null; approvedBy: string | null; createdAt: Date | string; version?: string | null }) {
  const f = doc.facts
  const q = esc(doc.quarterLabel)
  // The totals are hidden beside a shown unit row when they would leave 1 to 3 teams for the hidden units (api-10); with
  // every row hidden, fewer than 4 teams started at all.
  const started =
    f.started !== null && f.startedTeams !== null
      ? `${f.started} interventions started on ${f.startedTeams} teams by the end of ${doc.quarterLabel}`
      : f.followThrough.some((u) => u.teams !== null)
        ? `Interventions started by the end of ${doc.quarterLabel} (totals hidden to protect small groups)`
        : `Fewer than 4 teams started an intervention by the end of ${doc.quarterLabel}`
  const version = doc.version ? ` · ${esc(doc.version)}` : ''
  const status =
    doc.status === 'Approved'
      ? `<span class="chip brand">Frozen</span>Approved ${esc(day(doc.approvedAt))}${doc.approvedBy ? ` by ${esc(doc.approvedBy)}` : ''}${version}`
      : `<span class="chip caution">Draft · ready for approval</span>Requested ${esc(day(doc.createdAt))}${version}`
  const counts = f.verdictCounts.map((v) => `<div>${v.teams === null ? '<p class="few">Fewer than 4</p>' : `<p class="big">${v.teams}</p>`}<p class="label">${COUNT_LABEL[v.label]}</p></div>`).join('')
  const shownCompletion = f.completion.filter((c) => c.teams !== null).map((c) => `${c.teams} ${c.label.toLowerCase()}`)
  const hiddenCompletion = f.completion.filter((c) => c.teams === null).map((c) => c.label.toLowerCase())
  const completion = [shownCompletion.length ? `Teams by completion, all types: ${shownCompletion.join('; ')}.` : '', hiddenCompletion.length ? `Fewer than 4 teams each, so not shown: ${andList(hiddenCompletion)}.` : '']
    .filter(Boolean)
    .join(' ')
  const tried = f.byType.map((t) => `<tr><td>${esc(t.type)}</td><td class="num soft">${teamFigure(t.started)}</td><td class="num soft">${teamFigure(t.completedTeams)}</td></tr>`).join('')
  const bars = f.byType.flatMap((t) => (t.counts ? [{ name: t.type, counts: t.counts }] : []))
  const verdictChart = bars.length
    ? `<div class="key">${VERDICT_LABELS.map((l) => `<span><i style="background:${C[VERDICT_PAINT[l].fill]}${VERDICT_PAINT[l].edge === 'canvas' ? '' : `;border:1px solid ${C[VERDICT_PAINT[l].edge]}`}"></i>${l}</span>`).join('')}</div>${verdictBarsSvg(bars)}`
    : '<p class="empty">No intervention type has verdict counts of at least 4 teams each yet.</p>'
  const reported = f.turnoverByQuarter.flatMap((p) => (p.value === null ? [] : [{ label: p.label, value: p.value }]))
  const last = reported[reported.length - 1]
  const turnover = reported.length
    ? `${turnoverSvg(f.turnoverByQuarter)}<p class="ends"><span>${esc(reported[0].label)}: ${reported[0].value.toFixed(1)}%</span>${reported.length > 1 ? `<span>${esc(last.label)}: <span class="ink">${last.value.toFixed(1)}%</span></span>` : ''}</p>`
    : '<p class="empty">Not shown: fewer than 4 teams reported turnover in each quarter.</p>'
  const follow = f.followThrough
    .map((u) => `<tr><td>${esc(u.unit)}</td>${u.teams === null ? '<td colspan="3" class="num muted">Fewer than 4 teams</td>' : `<td class="num soft">${u.teams}</td><td class="num soft">${share(u.onTimeShare)}</td><td class="num soft">${share(u.carriedOutShare)}</td>`}</tr>`)
    .join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ImpactLoop leadership summary, ${q}</title><style>${CSS}</style></head><body>
<header><div class="top"><p class="eyebrow">Leadership summary · ${q}</p><span class="tag">Synthetic data</span></div>
<h1>Engagement interventions: what was tried and what followed</h1>
<p class="lede">${esc(andList(doc.units))} · ${f.teamsCovered} teams · ${esc(started)}, with verdicts as of that quarter</p>
<p class="status">${status}</p></header>
<section aria-label="Verdict counts" class="counts">${counts}</section>
<section>${words(doc.wording.intro)}</section>
<section class="rule cols"><div><h2>What was tried and completed</h2><table><thead><tr><th>Intervention type</th><th class="num">Teams started</th><th class="num">Carried out</th></tr></thead><tbody>${tried}</tbody></table>${completion ? `<p class="note">${esc(completion)}</p>` : ''}</div><div><h2>Verdicts by intervention type</h2>${verdictChart}<p class="note">Verdicts per type, where each count covers at least 4 teams and no smaller group can be worked out.</p></div></section>
<section class="rule"><h2>What improved, what did not, and what to do next</h2>${words(doc.wording.results)}<div class="scroll"><table><thead><tr><th>Intervention type</th><th>Verdicts</th><th>Tiers · confidence</th><th class="num">Outcome change vs similar teams</th><th>Recommendation</th></tr></thead><tbody>${f.byType.map(resultRow).join('')}</tbody></table></div><p class="note">Tier 2 Before/after uses the team’s own baseline; Tier 3 Compared with similar teams. Outcome change is the average intended-outcome result of Tier 3 verdicts.</p></section>
<section class="rule cols"><div><h2>Voluntary turnover by quarter</h2><p class="note">Average across reportable teams in these units, annualized.</p>${turnover}</div><div><h2>Follow-through by unit</h2><table><thead><tr><th>Unit</th><th class="num">Teams</th><th class="num">On-time check-ins</th><th class="num">Carried out</th></tr></thead><tbody>${follow}</tbody></table></div></section>
<section class="rule"><h2>Main caveats</h2>${words(doc.wording.caveats, true)}<ul>${f.caveats.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></section>
<section class="rule">${words(doc.wording.closing)}<footer><p>ImpactLoop · Figures come from fixed rules, each covers at least 4 teams, and no team is named. Only the connecting wording is written or edited.</p><p>${esc(SYNTHETIC_NOTICE)}</p></footer></section>
</body></html>`
}
