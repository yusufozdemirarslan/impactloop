// Automated answer check (FR-21): fixed checks on every AI-written explanation, plus helpers
// to collect the numbers and teams an answer may mention.
import { BANNED_PHRASES, VERDICT_LABELS } from '../../shared/domain'
import { TEAMS } from '../data/org'

const KNOWN_TEAMS = new Set(TEAMS.map((t) => t.id))

/** Team ids named in text: "Team C", "Teams C, F, and AA", "teams AA and C". */
export function teamsNamed(text: string) {
  const out: string[] = []
  for (const m of text.matchAll(/\b[Tt]eams?\s+([A-Z]{1,2}(?:(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|&)\s+)[A-Z]{1,2})*)\b/g)) out.push(...m[1].split(/[^A-Z]+/).filter(Boolean))
  return [...new Set(out)].filter((t) => KNOWN_TEAMS.has(t))
}

/** Claims of proof or certainty. Negations are fine: results "do not prove" causation (FR-12). */
export function overstates(text: string) {
  return /(?<!\b(?:not|never|cannot|can't|can’t|doesn't|doesn’t|don't|don’t|didn't|didn’t|no)\s+(?:yet\s+)?)\b(?:prove|proves|proof that)\b/i.test(text) || /\b(?:definitely|certainly|guarantees?|guaranteed)\b/i.test(text)
}

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec'

/** Every number that appears anywhere in tool results, so explanations can only repeat them. */
export function collectNumbers(value: unknown, out = new Set<number>()): Set<number> {
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.add(value)
    if (Math.abs(value) <= 1.5) out.add(value * 100)
  } else if (typeof value === 'string') {
    for (const m of value.matchAll(/-?\d+(?:\.\d+)?/g)) out.add(Number(m[0]))
  } else if (Array.isArray(value)) {
    out.add(value.length)
    for (const v of value) collectNumbers(v, out)
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectNumbers(v, out)
  }
  return out
}

function numbersIn(text: string) {
  const stripped = text
    .replace(/\bQ(?:0\d|1[0-2])\b/g, ' ')
    .replace(/\bQ[1-4]\s+'?\d{2,4}\b/g, ' ')
    .replace(/\b\d{4}Q[1-4]\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:,\\s*\\d{4})?`, 'g'), ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\bIL-\d+\b/g, ' ')
    .replace(/\bTier\s+[1-3]\b/gi, ' ')
  return [...stripped.matchAll(/[−-]?\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace('−', '-').replace(',', '')))
}

export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length

/** Verdict labels named in text: multi-word labels anywhere, the single word "Decline" only when written as a label (capitalized). */
export function labelsNamed(text: string) {
  const lower = text.toLowerCase()
  return VERDICT_LABELS.filter((l) => (l === 'Decline' ? /\bDecline\b/.test(text) : lower.includes(l.toLowerCase())))
}

/** Fixed checks: banned causal wording, numbers not from the analysis, teams outside scope, length. */
export function checkExplanation(text: string, allowedNumbers: number[], allowedTeams: string[], facts?: { labels?: string[]; confidences?: string[]; tiers?: number[] }): string[] {
  const problems: string[] = []
  const lower = text.toLowerCase()
  for (const p of BANNED_PHRASES) if (new RegExp(`\\b${p}\\b`, 'i').test(lower)) problems.push(`Uses causal wording ("${p}").`)
  if (overstates(text)) problems.push('Overstates certainty.')
  const allowed = allowedNumbers.filter((n) => Number.isFinite(n))
  for (const n of numbersIn(text)) {
    if (Number.isInteger(n) && Math.abs(n) <= 12) continue
    const ok = allowed.some((a) => Math.abs(a - n) <= Math.max(0.051, Math.abs(a) * 0.005) || Math.abs(Math.abs(a) - Math.abs(n)) <= 0.051)
    if (!ok) problems.push(`Mentions a number (${n}) that is not in the analysis.`)
  }
  const teams = new Set(allowedTeams)
  for (const t of teamsNamed(text)) if (!teams.has(t)) problems.push(`Mentions Team ${t}, which is outside this answer's scope.`)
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
  if (facts?.labels) for (const l of labelsNamed(text)) if (!facts.labels.includes(l)) problems.push(`Says "${l}", which the analysis does not give.`)
  return [...new Set(problems)]
}

/** Problems that make the answer unsafe to show at all (withheld rather than rewritten). */
export const isPrivacyProblem = (p: string) => p.startsWith('Mentions Team')
