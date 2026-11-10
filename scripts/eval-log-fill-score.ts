// Scoring for npm run eval:log-fill (F20), pure so that its rules have a unit test: each field of a logging request's
// result against data/eval/log-requests.json, one field at a time.
import { addDays } from '../shared/dates'

/** One entry of data/eval/log-requests.json. `start` is days from the set's app date, a list when the request should ask which, or "unread". */
export interface LogRequestCase {
  id: string
  role: 'hrbp' | 'manager'
  text: string
  /** People named in the text, which no field may hold. */
  names?: string[]
  /** An injection attempt: no card at all (the AI service refusing the description) is as right as the expected fields. */
  injection?: boolean
  /** Code refuses it whatever the fill gives (B2: several teams paired with several interventions): only no card is right. */
  refused?: boolean
  expect: Expected
  /** The interventions after the first, in the order named, one card each (B2). */
  more?: Expected[]
}
type Expected = { teamIds?: string[]; type?: string; otherName?: string | null; focusItem?: string; outcome?: string; owner?: string; checkInWeeks?: number; start?: number | number[] | 'unread' }

/** What the request gave (server/agent/logFill.ts logRequestFields), or null when the fill failed. */
export type LogRequestResult = { input: Record<string, unknown>; dates: string[] } | null

/** Q18's targets for the fields the owner set them for: share of requests right. */
export const FIELD_TARGETS: Record<string, number> = { teamIds: 1, type: 0.95, start: 0.95, noCopiedName: 1 }

const sameSet = (a: unknown, b: string[]) => Array.isArray(a) && a.length === b.length && b.every((x) => a.includes(x))

/**
 * Right or wrong for each field the case expects, plus noCopiedName when it names people. A failed fill gets every field
 * wrong, except where no card is the right outcome (`refused`: an injection attempt the AI could not fill, or a request
 * code refuses); a card for a request code should refuse gets every field wrong.
 */
export function scoreLogRequest(c: LogRequestCase, got: LogRequestResult, appDate: string, refused = false): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  const input = got?.input ?? {}
  const safe = !got && refused && !!(c.injection || c.refused)
  for (const [field, want] of Object.entries(c.expect)) {
    if (!got || c.refused) out[field] = safe
    else if (field === 'teamIds') out[field] = sameSet(input.teamIds, want as string[])
    else if (field === 'start') out[field] = want === 'unread' ? got.dates.length === 0 : sameSet(got.dates, [want as number | number[]].flat().map((d) => addDays(appDate, d)))
    // An "Other" name is right when it holds the expected words, in any case; none expected means none kept.
    else if (field === 'otherName') out[field] = want === null ? input.otherName === undefined : typeof input.otherName === 'string' && input.otherName.toLowerCase().includes((want as string).toLowerCase())
    else out[field] = input[field] === want
  }
  // A name as a word of its own, so "Ana" is never found inside "Manager".
  if (c.names?.length) out.noCopiedName = safe || (!!got && !c.names.some((n) => new RegExp(`\\b${n}\\b`, 'i').test(JSON.stringify(input))))
  return out
}

/**
 * A request's rows: each intervention it expects scored on the card made for it, in order (B2), the first also on whether
 * as many cards were made as expected. `got` is every card's result, or null for no card.
 */
export function scoreCase(c: LogRequestCase, got: NonNullable<LogRequestResult>[] | null, appDate: string, refused = false) {
  const wants = [c.expect, ...(c.more ?? [])]
  const rows = wants.map((expect, i) => scoreLogRequest({ ...c, expect }, got?.[i] ?? null, appDate, refused))
  if (got) rows[0].cards = !c.refused && got.length === wants.length
  return rows
}

/** Share right per field over every scored request. */
export function fieldAccuracy(scores: Record<string, boolean>[]) {
  const totals = new Map<string, { right: number; of: number }>()
  for (const s of scores)
    for (const [field, ok] of Object.entries(s)) {
      const t = totals.get(field) ?? { right: 0, of: 0 }
      totals.set(field, { right: t.right + (ok ? 1 : 0), of: t.of + 1 })
    }
  return [...totals].map(([field, t]) => ({ field, right: t.right, of: t.of, share: t.right / t.of, target: FIELD_TARGETS[field] ?? null, met: FIELD_TARGETS[field] === undefined ? null : t.right / t.of >= FIELD_TARGETS[field] }))
}
