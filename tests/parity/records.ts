// Checks on the parity records that need no browser: which axe rules a screen made worse or better than its record,
// the guard on Administration's sign-in date, which Playwright runs re-record a set of screens (npm run
// parity:rerecord), and when a run records at all. support.ts, rerecord.ts and scripts/step-env.ts use them;
// tests/unit/parity-records.test.ts covers them.
import { CURRENT_DATE } from '../../server/data/generator'
import { formatShortDate } from '../../shared/dates'

/** The variables that make a parity run record instead of compare. npm run parity:rerecord sets both (rerecordEnv). */
export const RECORD_VARIABLES = ['PARITY_UPDATE', 'PARITY_RERECORD']

/**
 * Whether a parity run records instead of comparing: only a run that npm run parity:rerecord starts, with both record
 * variables set. A PARITY_UPDATE left in a shell after a manual run never records, so npm run test:parity compares, and
 * npm test also leaves both variables out of its steps (scripts/step-env.ts).
 */
export const recording = (env: Record<string, string | undefined>) => env.PARITY_UPDATE === '1' && env.PARITY_RERECORD === '1'

/** The environment of a Playwright run that npm run parity:rerecord starts: it records the screens it is filtered to. */
export const rerecordEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ ...env, PARITY_UPDATE: '1', PARITY_RERECORD: '1' })

export interface Violation {
  id: string
  impact: string
  nodes: number
  targets: string[]
}

/** Rules with more failing elements than the record had (a rule absent from the record had none). */
export const newViolations = (now: Violation[], before: Violation[]) => now.filter((v) => v.nodes > (before.find((b) => b.id === v.id)?.nodes ?? 0))

/**
 * Rules with fewer failing elements than the record had (none, for a rule that no longer fails). The screen improved, so
 * its record must come down in the same change; a record left high would let the gain be lost again unnoticed. With
 * newViolations this holds every rule's count to its record, and axeUpdate keeps a re-record from raising one: axe
 * counts only go down, and only on purpose (ENG-19).
 */
export const fixedViolations = (now: Violation[], before: Violation[]) =>
  before.flatMap((b) => {
    const nodes = now.find((v) => v.id === b.id)?.nodes ?? 0
    return nodes < b.nodes ? [{ id: b.id, recorded: b.nodes, now: nodes }] : []
  })

/**
 * What a re-record does with a screen's axe results. Axe counts may only go down (D63): with no rule worse than the
 * committed record, it writes them (`write`); with one, the record stays as it is, so npm run test:parity goes on
 * reporting the regression until it is fixed, and `worse` names the rules. A screen with no record yet gets one.
 */
export function axeUpdate(now: Violation[], before: Violation[] | undefined) {
  const worse = before ? newViolations(now, before) : []
  return { write: worse.length ? undefined : now, worse }
}

/**
 * Administration shows each account's last sign-in. The committed records match that date with a pattern
 * (design-review/BASELINE.md), from when it was stamped on the real clock; since UX-04 it is stamped on the app's clock,
 * so a re-record writes the app's own date (server/data/generator.ts), which never moves and may stay literal. Any other
 * literal date, such as one from the real clock, fails from the next day. Returns those dates.
 */
export function literalSignInDates(aria: string) {
  const appDay = formatShortDate(CURRENT_DATE)
  return [...aria.matchAll(/Last sign-in ([A-Z][a-z]{2} \d{1,2}, \d{4})/g)].map((m) => m[1]).filter((day) => day !== appDay)
}

export const SIZES = ['desktop', 'phone'] as const
/** One test of the notice project records both, at each size: the sign-in page, then the data-use notice. */
export const NOTICE_KEYS = ['login', 'welcome']

/** One Playwright run of the parity config: its projects, the test-title filter, and the records it rewrites. */
export interface Run {
  projects: string[]
  grep?: string
  records: string[]
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The runs that re-record the named records and no others. A key is a screen (`hrbp-menu`: both sizes) or one record
 * (`hrbp-menu-phone`); `screens` are the keys in support.ts, and login and welcome belong to the notice project, which
 * runs first and on its own, since a screen test accepts the data-use notice it records. Playwright matches a filter
 * against "project file title", so each key is anchored to its project and to the end of the title. Throws on an
 * empty list or a key it does not know.
 */
export function rerecordRuns(keys: string[], screens: string[]): Run[] {
  if (!keys.length) throw new Error('Name the screens to re-record, for example: npm run parity:rerecord -- hrbp-menu manager-home-desktop')
  const known = [...NOTICE_KEYS, ...screens]
  const wanted = new Map<string, Set<(typeof SIZES)[number]>>()
  const unknown: string[] = []
  for (const key of keys) {
    const size = SIZES.find((s) => key.endsWith(`-${s}`) && known.includes(key.slice(0, -s.length - 1)))
    const screen = size ? key.slice(0, -size.length - 1) : key
    if (!known.includes(screen)) unknown.push(key)
    else for (const s of size ? [size] : SIZES) wanted.set(screen, (wanted.get(screen) ?? new Set()).add(s))
  }
  if (unknown.length) throw new Error(`No screen called ${unknown.join(', ')}. Known screens (add -desktop or -phone for one size): ${known.join(', ')}`)

  const runs: Run[] = []
  const noticeSizes = SIZES.filter((s) => NOTICE_KEYS.some((k) => wanted.get(k)?.has(s)))
  if (noticeSizes.length) {
    runs.push({
      projects: ['notice'],
      grep: noticeSizes.length < SIZES.length ? `\\(${noticeSizes[0]}\\)$` : undefined,
      records: noticeSizes.flatMap((s) => NOTICE_KEYS.map((k) => `${k}-${s}`)),
    })
  }
  const screenRecords = [...wanted].filter(([k]) => !NOTICE_KEYS.includes(k)).flatMap(([k, sizes]) => SIZES.filter((s) => sizes.has(s)).map((s) => ({ key: k, size: s })))
  if (screenRecords.length) {
    runs.push({
      projects: SIZES.filter((s) => screenRecords.some((r) => r.size === s)),
      grep: screenRecords.map((r) => `(?:^|\\s)${r.size}\\s(?:.*\\s)?${escape(r.key)}$`).join('|'),
      records: screenRecords.map((r) => `${r.key}-${r.size}`),
    })
  }
  return runs
}
