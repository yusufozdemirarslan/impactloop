// Which version a leadership summary is (B10, D98), in one place: summaries that read alike, for one quarter and the
// same units, approved (or requested) on the same day, are versions of one summary, numbered in the order they were
// requested. The Summary list and the sheet (src/pages/LeadershipSummaryPage.tsx) and the download
// (server/routes/summaries.ts) number them by this rule, among the summaries their reader can see, so they never disagree.
import type { VerdictLabel } from './domain'

/** What the rule reads of a summary: the browser has its dates as ISO strings, the server as dates. */
export interface VersionFacts {
  id: number
  quarterId: string
  units: string[]
  status: string
  approvedAt: Date | string | null
  createdAt: Date | string
}

/** The day a summary reads as: an approved one's approval, a draft's request. Its UTC day is the app day (UX-04). */
function shownDay(x: VersionFacts) {
  const at = x.status === 'Approved' ? x.approvedAt : x.createdAt
  return at === null ? '' : typeof at === 'string' ? at.slice(0, 10) : at.toISOString().slice(0, 10)
}

const alike = (a: VersionFacts, b: VersionFacts) => a.quarterId === b.quarterId && a.units.join() === b.units.join() && a.status === b.status && shownDay(a) === shownDay(b)

/**
 * "version 2 of 3" when other summaries its reader can see (`visible`: an HR business partner's own requests, a leader's
 * approved summaries) read alike, numbered by id, which is the order they were requested; null when none does.
 */
export function summaryVersion(x: VersionFacts, visible: VersionFacts[]) {
  const versions = [x, ...visible.filter((y) => y.id !== x.id && alike(x, y))].sort((a, b) => a.id - b.id)
  return versions.length > 1 ? `version ${versions.indexOf(x) + 1} of ${versions.length}` : null
}

/** The four figures' words, on the sheet, in the download and beside a draft in Loopy (G4). */
export const COUNT_LABEL: Record<VerdictLabel, string> = {
  'Meaningful improvement': 'teams with a meaningful improvement',
  'No meaningful change': 'teams with no meaningful change',
  'Mixed result': 'teams with a mixed result',
  Decline: 'teams with a decline',
}

/** New copy (G4): Loopy's draft beside the last approved, frozen summary (src/components/ask/SummaryCompare.tsx); never "approved", which holds "proved". */
export const COMPARE_TEXT = {
  heading: 'Beside the last frozen summary',
  none: 'No frozen summary of an earlier quarter covers the same units.',
}

/** The connecting wording's four parts, named as the sheet's editor and the wording check name them ("Intro: ..."). */
export const WORDING_PARTS = { intro: 'Intro', results: 'Results', caveats: 'Caveats', closing: 'Closing' } as const

/**
 * G4: the approved summary Loopy sets beside `x`: the newest one of an earlier quarter for exactly the same units, never
 * one for more or fewer units, where a small team could be told apart across quarters (D179); null when there is none.
 */
export function previousApproved<T extends { id: number; quarterId: string; units: string[]; status: string }>(x: T, list: T[]): T | null {
  const units = (u: string[]) => [...u].sort().join('\n')
  return list.filter((y) => y.status === 'Approved' && y.quarterId < x.quarterId && units(y.units) === units(x.units)).sort((a, b) => b.quarterId.localeCompare(a.quarterId) || b.id - a.id)[0] ?? null
}
