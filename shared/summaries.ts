// Which version a leadership summary is (B10, D98), in one place: summaries that read alike, for one quarter and the
// same units, approved (or requested) on the same day, are versions of one summary, numbered in the order they were
// requested. The Summary list and the sheet (src/pages/LeadershipSummaryPage.tsx) and the download
// (server/routes/summaries.ts) number them by this rule, among the summaries their reader can see, so they never disagree.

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
