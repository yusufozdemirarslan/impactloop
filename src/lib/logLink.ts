// Links into Log intervention that carry context (R-12): a team from its results page, or an intervention from a
// verdict or the playbook. The form keeps only the values that are valid for the user; the server checks every
// field again on save.
import type { LogFormState } from '../../shared/api'
import { isIsoDate } from '../../shared/dates'
import { OTHER_NAME_PATTERN, OWNERS } from '../../shared/domain'

/** ?team= a team id, ?type= an active menu option's name or Other, ?focus= Q01 to Q12, ?outcome= an intended outcome. */
export interface LogContext {
  team?: string
  type?: string
  focus?: string
  outcome?: string
}

/**
 * A link's router state: an "Other" entry's short name, kept out of the address, so it never shows in the URL, a copied
 * link or the browser's address history (UX-23). Older links carry it as ?name=, which the form still reads. Loopy's
 * "Edit in the form" adds the start date, owner and check-in interval (F9). The form reads it once (LogInterventionPage).
 */
export type LogLinkState = LogFormState

const KEYS = ['team', 'type', 'focus', 'outcome'] as const

/** The Log intervention path with the given fields filled in. */
export function logLink(c: LogContext) {
  const q = new URLSearchParams()
  for (const k of KEYS) {
    const v = c[k]
    if (v) q.set(k, v)
  }
  const s = q.toString()
  return s ? `/log?${s}` : '/log'
}

interface Choices {
  /** The user's teams (their scope). */
  teams: { id: string }[]
  /** The menu, retired options included: only an active option can be linked. */
  menu: { type: string; focusItem: string; outcome: string; status: string }[]
  /** Focus items that can be logged (Q01 to Q12). */
  items: { id: string }[]
  outcomes: { id: string }[]
  /** HR business partners log several teams at once, managers one. */
  multi: boolean
}

/** A link's router state, whatever it holds. */
const linkState = (state: unknown): LogLinkState => (state && typeof state === 'object' ? state : {})

/**
 * What the form starts with: each linked value that is valid for this user, else the usual default. A link may repeat
 * ?team= (a manager keeps the first in scope). An "Other" name comes from the link's router state, or from ?name= in an
 * older link. Anything else is dropped without a message.
 */
export function logPrefill(params: URLSearchParams, o: Choices, state?: unknown) {
  const { name: stateName } = linkState(state)
  const linked = [...new Set(params.getAll('team'))].filter((id) => o.teams.some((t) => t.id === id))
  const option = o.menu.find((m) => m.status === 'Active' && m.type === params.get('type'))
  const type = option?.type ?? (params.get('type') === 'Other' ? 'Other' : '')
  // The server's rule for an "Other" name: trimmed, 2 to 60 characters, letters, numbers and simple punctuation.
  const name = (typeof stateName === 'string' ? stateName : (params.get('name') ?? '')).trim()
  const focus = params.get('focus') ?? ''
  const outcome = params.get('outcome') ?? ''
  return {
    type,
    otherName: type === 'Other' && name.length >= 2 && name.length <= 60 && OTHER_NAME_PATTERN.test(name) ? name : '',
    teamIds: linked.length ? (o.multi ? linked : linked.slice(0, 1)) : o.teams.length === 1 ? [o.teams[0].id] : [],
    focus: o.items.some((i) => i.id === focus) ? focus : (option?.focusItem ?? ''),
    outcome: o.outcomes.some((x) => x.id === outcome) ? outcome : (option?.outcome ?? ''),
  }
}

/**
 * The start date, owner and check-in interval a link's router state gives the form (F9), each only as the form offers it,
 * else null for the form's default. A start date outside the form's limits is said at Save, as for one typed in.
 */
export function logStatePrefill(state?: unknown) {
  const { startDate, owner, checkInWeeks } = linkState(state)
  return {
    start: isIsoDate(startDate) ? startDate : null,
    owner: OWNERS.find((x) => x === owner) ?? null,
    weeks: Number.isInteger(checkInWeeks) && checkInWeeks! >= 2 && checkInWeeks! <= 8 ? checkInWeeks! : null,
  }
}
