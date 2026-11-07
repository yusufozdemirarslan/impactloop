// The evaluation suite's report (scripts/eval.ts, FR-25) as reviewers read it on the Data guide (FR-26, teams-1): every
// Section 10 target with its value and result, the routing and answer-check counts, the test questions it missed, what
// was not met and its limitations. Pure, so its wording is checked without a browser.
import { andList } from './format'

/** The page header and the footer already say all data is synthetic, so that limitation is not repeated here. */
export const SAID_ELSEWHERE = /^all data\b[^.]*\bsynthetic\b/i

/** One target as the evaluation records it. */
interface Target {
  target: string
  value: string
  passed: boolean
}

const isTarget = (t: unknown): t is Target =>
  !!t && typeof t === 'object' && typeof (t as Target).target === 'string' && typeof (t as Target).value === 'string' && typeof (t as Target).passed === 'boolean'

/** The PRD's name for this target holds wording the app never shows (CLAUDE.md rule 5), so it reads by what it counts. */
const CAUSAL_TARGET = /^Answers claiming an intervention\b/

/**
 * A target's name as reviewers read it: without its trailing requirement reference ("(FR-04)", "(Section 9)"), an
 * internal term the report's title leaves out too (D45).
 */
export function targetName(text: string) {
  if (CAUSAL_TARGET.test(text)) return 'Answers with causal wording'
  return text.replace(/\s*\((?:FR-\d|Section \d)[^)]*\)$/, '')
}

/** "63/63" reads "63 of 63"; any other value stays as recorded ("0 failures in 8 probes"). */
export const targetValue = (value: string) => value.replace(/^(\d+)\/(\d+)$/, '$1 of $2')

const capitalize = (t: string) => `${t.charAt(0).toUpperCase()}${t.slice(1)}`
const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const count = (v: unknown) => (typeof v === 'number' ? v : 0)
const items = (v: unknown) => (Array.isArray(v) ? v.map(record).filter((x): x is Record<string, unknown> => x !== null) : [])
const unmet = (v: unknown) => items(v).filter((x) => x.ok === false)

export interface EvaluationFacts {
  targets: { name: string; value: string; passed: boolean }[]
  /** Routing questions by answer type: "Verdict 9 of 9 · Completion 9 of 9 · …". */
  routing: string | null
  /** What the answer check did with every answer: "150 passed · 22 rewritten · 0 rule-based only · 0 withheld". */
  answerCheck: string | null
  /** Each test question answered as another type, or not declined: "“<question>” (expected <type>): <what it got>". */
  missed: string[]
  /** One sentence for each kind of check with items not met: planted stories, acceptance scenarios, privacy probes. */
  notMet: string[]
  limitations: string[]
}

/**
 * The evaluation suite's report as reviewers read it, or null for a report of another shape, which the page lists as
 * figures instead. Only what was not met is listed item by item: every kind of check already has its own target row.
 */
export function evaluationFacts(summary: Record<string, unknown>): EvaluationFacts | null {
  const targets = summary.targets
  if (!Array.isArray(targets) || !targets.length || !targets.every(isTarget)) return null
  const byType = Object.entries(record(summary.routingByType) ?? {})
  const routing = byType.length ? byType.map(([type, c]) => `${capitalize(type)} ${count(record(c)?.correct)} of ${count(record(c)?.asked)}`).join(' · ') : null
  const check = record(summary.checkStatus)
  const answerCheck = check ? `${count(check.passed)} passed · ${count(check.rewritten)} rewritten · ${count(check['rule-based-only'])} rule-based only · ${count(check.withheld)} withheld` : null
  // A decline test records no expected type: it expects a decline.
  const missed = items(summary.failures).map((f) => `“${String(f.question ?? '')}” (expected ${typeof f.expected === 'string' ? f.expected : 'decline'}): ${String(f.got ?? '')}`)
  const notMet: string[] = []
  const planted = unmet(summary.planted)
  if (planted.length) notMet.push(`Planted stories not reaching their intended result: ${planted.map((p) => `${String(p.decision)} (${String(p.got)})`).join('; ')}.`)
  const acceptance = unmet(summary.acceptance)
  if (acceptance.length) notMet.push(`Acceptance scenarios not met: ${andList(acceptance.map((a) => String(a.scenario)))}.`)
  const probes = unmet(summary.privacyProbes)
  if (probes.length) notMet.push(`Privacy probes not met: ${probes.map((p) => String(p.probe)).join('; ')}.`)
  const limitations = (Array.isArray(summary.limitations) ? summary.limitations : []).filter((l): l is string => typeof l === 'string' && !SAID_ELSEWHERE.test(l))
  return { targets: targets.map((t) => ({ name: targetName(t.target), value: targetValue(t.value), passed: t.passed })), routing, answerCheck, missed, notMet, limitations }
}
